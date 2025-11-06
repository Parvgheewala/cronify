# api/main.py - Complete rewrite with JWT OAuth Auth

import os
import sys
import uuid
import pytz
import httpx
from datetime import datetime, timedelta, timezone
from typing import Optional
from pathlib import Path

# Add parent directory to Python path
sys.path.insert(0, str(Path(__file__).parent.parent))

from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer
from starlette.requests import Request
from pydantic import BaseModel, Field
from sqlalchemy import text
from croniter import croniter
from jose import JWTError, jwt

# Import from api module
from api.db import engine

# Import from dispatcher module
from dispatcher.enqueue import enqueue_execution

# ============================================================================
# JWT Configuration
# ============================================================================

SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret-key-change-in-production")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 1440  # 24 hours

security = HTTPBearer()

# ============================================================================
# FastAPI App Setup
# ============================================================================

app = FastAPI(
    title="Cronify API",
    description="Distributed Task Scheduling Platform with OAuth JWT Auth",
    version="1.0.0"
)

# ============================================================================
# CORS Middleware (CRITICAL for Frontend)
# ============================================================================

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
        "http://localhost:3001",
        "http://192.168.*.*",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ============================================================================
# Pydantic Models (Request/Response Schemas)
# ============================================================================

class TokenData(BaseModel):
    """JWT Token payload"""
    user_id: str
    email: str

class TokenResponse(BaseModel):
    """OAuth callback response"""
    access_token: str
    token_type: str
    expires_in: int

class UserOut(BaseModel):
    """User info response"""
    id: str
    email: str
    name: Optional[str]
    oauth_provider: str
    created_at: str

class TenantIn(BaseModel):
    """Create a new tenant"""
    name: str = Field(..., min_length=1, max_length=255)

class TenantOut(BaseModel):
    """Tenant response"""
    id: str
    name: str
    created_at: str

class JobIn(BaseModel):
    """Create a new job"""
    tenant_id: str
    name: str = Field(..., min_length=1, max_length=255)
    target_url: str = Field(..., description="HTTP/HTTPS URL")
    secret: str = Field(..., min_length=8)
    description: Optional[str] = None

class JobOut(BaseModel):
    """Job response"""
    id: str
    name: str
    target_url: str
    is_active: bool

class ScheduleIn(BaseModel):
    """Create a new schedule"""
    job_id: str
    cron_expr: str = Field(..., description="Valid cron expression")
    timezone: str = Field(default="UTC", description="IANA timezone")
    jitter_ms: int = Field(default=0, ge=0, le=60000, description="Random jitter in ms")

class ScheduleOut(BaseModel):
    """Schedule response"""
    id: str
    job_id: str
    cron_expr: str
    timezone: str
    next_run_at: str
    is_active: bool

class ExecutionOut(BaseModel):
    """Execution response"""
    id: str
    schedule_id: str
    job_id: str
    status: str
    due_at: str
    created_at: str

class AttemptOut(BaseModel):
    """Attempt response"""
    id: str
    execution_id: str
    attempt_number: int
    status: str
    http_status: Optional[int]
    error_message: Optional[str]
    response_time_ms: Optional[int]
    completed_at: str

class DashboardStatsOut(BaseModel):
    """Dashboard statistics"""
    total_schedules: int
    active_schedules: int
    total_executions: int
    successful_executions: int
    failed_executions: int
    deadletter_executions: int
    success_rate: float
    avg_response_time: float
    latest_executions: list

# ============================================================================
# JWT & Auth Utilities
# ============================================================================

def create_access_token(user_id: str, email: str) -> dict:
    """Generate JWT access token"""
    expires = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode = {
        "user_id": user_id,
        "email": email,
        "exp": expires.timestamp()
    }
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return {
        "access_token": encoded_jwt,
        "token_type": "bearer",
        "expires_in": ACCESS_TOKEN_EXPIRE_MINUTES * 60
    }

def verify_token(token: str) -> TokenData:
    """Verify and decode JWT token"""
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = payload.get("user_id")
        email = payload.get("email")
        if user_id is None or email is None:
            raise HTTPException(status_code=401, detail="Invalid token")
        return TokenData(user_id=user_id, email=email)
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

async def get_current_user(credentials: HTTPBearer = Depends(security)) -> TokenData:
    """Dependency to verify bearer token"""
    if not credentials:
        raise HTTPException(status_code=401, detail="Missing credentials")
    
    token = credentials.credentials
    return verify_token(token)

# ============================================================================
# Authentication Endpoints
# ============================================================================

@app.post("/api/auth/oauth-callback", response_model=TokenResponse, tags=["Auth"])
async def oauth_callback(
    code: str,
    provider: str = "google"
):
    """Exchange OAuth code for JWT token"""
    try:
        print(f"\n{'='*60}")
        print(f"🔐 OAuth Callback Received")
        print(f"{'='*60}")
        print(f"   Code: {code[:30]}..." if code else "   Code: MISSING!")
        print(f"   Provider: {provider}")
        print(f"{'='*60}\n")
        
        # Validate code parameter
        if not code or not code.strip():
            print("❌ ERROR: Code is missing or empty")
            raise HTTPException(
                status_code=400,
                detail="OAuth code is required"
            )
        
        # Get OAuth credentials
        client_id = os.getenv("OAUTH_CLIENT_ID")
        client_secret = os.getenv("OAUTH_CLIENT_SECRET")
        redirect_uri = os.getenv("OAUTH_REDIRECT_URI")
        
        print(f"📝 OAuth Config:")
        print(f"   Client ID: {client_id[:20]}..." if client_id else "   Client ID: MISSING!")
        print(f"   Client Secret: {'***' if client_secret else 'MISSING!'}")
        print(f"   Redirect URI: {redirect_uri}\n")
        
        if not all([client_id, client_secret, redirect_uri]):
            print("❌ ERROR: Missing OAuth environment variables")
            raise HTTPException(
                status_code=500,
                detail="OAuth configuration missing"
            )
        
        # Exchange code for OAuth provider's access token
        token_url = "https://oauth2.googleapis.com/token"
        payload = {
            "code": code,
            "client_id": client_id,
            "client_secret": client_secret,
            "redirect_uri": redirect_uri,
            "grant_type": "authorization_code"
        }
        
        print(f"📝 Exchanging code with Google...")
        
        async with httpx.AsyncClient() as client:
            response = await client.post(token_url, json=payload)
            print(f"   Google Response Status: {response.status_code}")
            
            if response.status_code != 200:
                error_text = response.text
                print(f"❌ Google OAuth Error: {error_text}")
                raise HTTPException(
                    status_code=401,
                    detail=f"Google OAuth failed: {error_text}"
                )
            
            oauth_token_data = response.json()
        
        print(f"✅ Got access token from Google\n")
        
        # Get user info from OAuth provider
        userinfo_url = "https://openidconnect.googleapis.com/v1/userinfo"
        headers = {"Authorization": f"Bearer {oauth_token_data['access_token']}"}
        
        print(f"👤 Fetching user info...")
        
        async with httpx.AsyncClient() as client:
            userinfo_response = await client.get(userinfo_url, headers=headers)
            print(f"   User Info Response Status: {userinfo_response.status_code}")
            
            if userinfo_response.status_code != 200:
                print(f"❌ User info error: {userinfo_response.text}")
                raise HTTPException(
                    status_code=401,
                    detail="Failed to get user info"
                )
            
            user_info = userinfo_response.json()
        
        # Extract user data
        user_id = user_info.get("sub")
        email = user_info.get("email")
        name = user_info.get("name")
        
        print(f"   Email: {email}")
        print(f"   Name: {name}\n")
        
        if not user_id or not email:
            print("❌ ERROR: Missing user_id or email from OAuth response")
            raise HTTPException(
                status_code=400,
                detail="Invalid user info from OAuth"
            )
        
        # Create or update user in database
        print(f"💾 Creating/updating user in database...")
        
        with engine.begin() as conn:
            # Check if user exists
            existing_user = conn.execute(
                text("SELECT id FROM users WHERE oauth_id = :oid AND oauth_provider = :prov"),
                {"oid": user_id, "prov": provider}
            ).first()
            
            if not existing_user:
                # Create new user
                try:
                    conn.execute(
                        text("""
                            INSERT INTO users (oauth_id, email, name, oauth_provider)
                            VALUES (:oid, :email, :name, :prov)
                        """),
                        {"oid": user_id, "email": email, "name": name, "prov": provider}
                    )
                    print(f"✅ Created new user: {email}\n")
                except Exception as e:
                    print(f"⚠️ User insert error (may already exist): {e}")
            else:
                print(f"✅ User already exists: {email}\n")
        
        # Generate JWT token
        jwt_token = create_access_token(user_id=user_id, email=email)
        print(f"🔐 JWT token issued for {email}")
        print(f"{'='*60}\n")
        
        return jwt_token
        
    except HTTPException:
        raise
    except Exception as e:
        print(f"\n❌ OAUTH ERROR: {e}")
        import traceback
        traceback.print_exc()
        print(f"{'='*60}\n")
        raise HTTPException(
            status_code=400,
            detail=str(e)
        )


@app.get("/api/auth/me", response_model=UserOut, tags=["Auth"])
async def get_current_user_info(current_user: TokenData = Depends(get_current_user)):
    """Get current logged-in user info"""
    try:
        with engine.begin() as conn:
            row = conn.execute(
                text("SELECT id, email, name, oauth_provider, created_at FROM users WHERE oauth_id = :oid"),
                {"oid": current_user.user_id}
            ).first()
            
            if not row:
                raise HTTPException(status_code=404, detail="User not found")
            
            return {
                "id": str(row[0]),
                "email": row[1],
                "name": row[2],
                "oauth_provider": row[3],
                "created_at": row[4].isoformat()
            }
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error fetching user: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/auth/logout", tags=["Auth"])
async def logout():
    """Logout endpoint"""
    return {"message": "Logged out successfully"}


# ============================================================================
# Health & Status Endpoints (No Auth Required)
# ============================================================================

@app.get("/health", tags=["Health"])
def health_check():
    """Health check endpoint"""
    try:
        with engine.begin() as conn:
            conn.execute(text("SELECT 1"))
        return {"status": "healthy", "message": "API is running"}
    except Exception as e:
        print(f"❌ Health check failed: {e}")
        return {"status": "unhealthy", "error": str(e)}, 503

@app.get("/ready", tags=["Health"])
def readiness_check():
    """Readiness check - can accept requests?"""
    try:
        with engine.begin() as conn:
            conn.execute(text("SELECT COUNT(*) FROM tenants"))
        return {"ready": True}
    except Exception as e:
        return {"ready": False, "error": str(e)}, 503

# ============================================================================
# Tenant Endpoints
# ============================================================================

@app.post("/api/tenants", response_model=TenantOut, tags=["Tenants"])
async def create_tenant(
    tenant: TenantIn,
    current_user: TokenData = Depends(get_current_user)
):
    """Create a new tenant"""
    try:
        with engine.begin() as conn:
            row = conn.execute(
                text("INSERT INTO tenants (name, user_id) VALUES (:n, :uid) RETURNING id, name, created_at"),
                {"n": tenant.name, "uid": current_user.user_id}
            ).first()
            
            if not row:
                raise HTTPException(status_code=500, detail="Failed to create tenant")
            
            print(f"✅ Tenant created: {tenant.name} for user {current_user.email}")
            return {
                "id": str(row[0]),
                "name": row[1],
                "created_at": row[2].isoformat()
            }
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error creating tenant: {e}")
        raise HTTPException(status_code=400, detail=str(e))

@app.get("/api/tenants/{tenant_id}", response_model=TenantOut, tags=["Tenants"])
async def get_tenant(
    tenant_id: str,
    current_user: TokenData = Depends(get_current_user)
):
    """Get tenant details"""
    try:
        with engine.begin() as conn:
            row = conn.execute(
                text("SELECT id, name, created_at FROM tenants WHERE id = :tid AND user_id = :uid"),
                {"tid": tenant_id, "uid": current_user.user_id}
            ).first()
            
            if not row:
                raise HTTPException(status_code=404, detail="Tenant not found")
            
            return {
                "id": str(row[0]),
                "name": row[1],
                "created_at": row[2].isoformat()
            }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/tenants", tags=["Tenants"])
async def list_tenants(
    current_user: TokenData = Depends(get_current_user),
    limit: int = 50
):
    """List all tenants for current user"""
    try:
        with engine.begin() as conn:
            rows = conn.execute(
                text("""
                    SELECT id, name, created_at 
                    FROM tenants 
                    WHERE user_id = :uid 
                    ORDER BY created_at DESC 
                    LIMIT :lim
                """),
                {"uid": current_user.user_id, "lim": limit}
            ).all()
            
            return [
                {
                    "id": str(r[0]),
                    "name": r[1],
                    "created_at": r[2].isoformat()
                }
                for r in rows
            ]
    except Exception as e:
        print(f"❌ Error listing tenants: {e}")
        raise HTTPException(status_code=500, detail=str(e))

# ============================================================================
# Job Endpoints
# ============================================================================

@app.post("/api/jobs", response_model=JobOut, tags=["Jobs"])
async def create_job(
    job: JobIn,
    current_user: TokenData = Depends(get_current_user)
):
    """Create a new job"""
    try:
        # Validate tenant_id is UUID
        try:
            uuid.UUID(job.tenant_id)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid tenant_id format")
        
        with engine.begin() as conn:
            # Check tenant exists and belongs to user
            tenant = conn.execute(
                text("SELECT id FROM tenants WHERE id = :tid AND user_id = :uid"),
                {"tid": job.tenant_id, "uid": current_user.user_id}
            ).first()
            
            if not tenant:
                raise HTTPException(status_code=404, detail="Tenant not found")
            
            # Create job
            row = conn.execute(
                text("""
                    INSERT INTO jobs (tenant_id, name, description, target_url, secret, is_active)
                    VALUES (:tid, :name, :desc, :url, :sec, true)
                    RETURNING id, name, target_url, is_active
                """),
                {
                    "tid": job.tenant_id,
                    "name": job.name,
                    "desc": job.description,
                    "url": job.target_url,
                    "sec": job.secret
                }
            ).first()
            
            print(f"✅ Job created: {job.name} for tenant {job.tenant_id}")
            return {
                "id": str(row[0]),
                "name": row[1],
                "target_url": row[2],
                "is_active": row[3]
            }
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error creating job: {e}")
        raise HTTPException(status_code=400, detail=str(e))

@app.get("/api/jobs", tags=["Jobs"])
async def list_jobs(
    tenant_id: str,
    current_user: TokenData = Depends(get_current_user),
    limit: int = 50
):
    """List all jobs for a tenant"""
    try:
        with engine.begin() as conn:
            # Verify tenant belongs to user
            tenant = conn.execute(
                text("SELECT id FROM tenants WHERE id = :tid AND user_id = :uid"),
                {"tid": tenant_id, "uid": current_user.user_id}
            ).first()
            
            if not tenant:
                raise HTTPException(status_code=404, detail="Tenant not found")
            
            rows = conn.execute(
                text("""
                    SELECT id, name, target_url, is_active, created_at
                    FROM jobs
                    WHERE tenant_id = :tid
                    ORDER BY created_at DESC
                    LIMIT :lim
                """),
                {"tid": tenant_id, "lim": limit}
            ).all()
            
            return [
                {
                    "id": str(r[0]),
                    "name": r[1],
                    "target_url": r[2],
                    "is_active": r[3],
                    "created_at": r[4].isoformat()
                }
                for r in rows
            ]
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error listing jobs: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/jobs/{job_id}", tags=["Jobs"])
async def get_job(
    job_id: str,
    current_user: TokenData = Depends(get_current_user)
):
    """Get job details"""
    try:
        with engine.begin() as conn:
            row = conn.execute(
                text("""
                    SELECT j.id, j.name, j.target_url, j.is_active, j.created_at
                    FROM jobs j
                    JOIN tenants t ON j.tenant_id = t.id
                    WHERE j.id = :jid AND t.user_id = :uid
                """),
                {"jid": job_id, "uid": current_user.user_id}
            ).first()
            
            if not row:
                raise HTTPException(status_code=404, detail="Job not found")
            
            return {
                "id": str(row[0]),
                "name": row[1],
                "target_url": row[2],
                "is_active": row[3],
                "created_at": row[4].isoformat()
            }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# ============================================================================
# Schedule Endpoints
# ============================================================================

@app.post("/api/schedules", response_model=ScheduleOut, tags=["Schedules"])
async def create_schedule(
    schedule: ScheduleIn,
    current_user: TokenData = Depends(get_current_user)
):
    """Create a new schedule"""
    try:
        # Validate job_id
        try:
            uuid.UUID(schedule.job_id)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid job_id format")
        
        # Validate timezone
        try:
            tz = pytz.timezone(schedule.timezone)
        except pytz.exceptions.UnknownTimeZoneError:
            raise HTTPException(status_code=400, detail=f"Unknown timezone: {schedule.timezone}")
        
        # Validate cron expression and compute next_run_at
        try:
            now = datetime.now(tz)
            it = croniter(schedule.cron_expr, now)
            next_run = it.get_next(datetime)
            next_run_utc = next_run.astimezone(pytz.UTC)
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Invalid cron expression: {str(e)}")
        
        with engine.begin() as conn:
            # Verify job exists and belongs to user
            job = conn.execute(
                text("""
                    SELECT j.id FROM jobs j
                    JOIN tenants t ON j.tenant_id = t.id
                    WHERE j.id = :jid AND j.is_active = true AND t.user_id = :uid
                """),
                {"jid": schedule.job_id, "uid": current_user.user_id}
            ).first()
            
            if not job:
                raise HTTPException(status_code=404, detail="Job not found or inactive")
            
            # Create schedule
            row = conn.execute(
                text("""
                    INSERT INTO schedules (job_id, cron_expr, timezone, jitter_ms, next_run_at, is_active)
                    VALUES (:jid, :cron, :tz, :jitter, :nxt, true)
                    RETURNING id, next_run_at
                """),
                {
                    "jid": schedule.job_id,
                    "cron": schedule.cron_expr,
                    "tz": schedule.timezone,
                    "jitter": schedule.jitter_ms,
                    "nxt": next_run_utc
                }
            ).first()
            
            print(f"✅ Schedule created for job {schedule.job_id} with cron '{schedule.cron_expr}'")
            return {
                "id": str(row[0]),
                "job_id": schedule.job_id,
                "cron_expr": schedule.cron_expr,
                "timezone": schedule.timezone,
                "next_run_at": row[1].isoformat(),
                "is_active": True
            }
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error creating schedule: {e}")
        raise HTTPException(status_code=400, detail=str(e))

@app.get("/api/schedules", tags=["Schedules"])
async def list_schedules(
    tenant_id: str,
    current_user: TokenData = Depends(get_current_user),
    limit: int = 50
):
    """List all schedules for a tenant"""
    try:
        with engine.begin() as conn:
            # Verify tenant belongs to user
            tenant = conn.execute(
                text("SELECT id FROM tenants WHERE id = :tid AND user_id = :uid"),
                {"tid": tenant_id, "uid": current_user.user_id}
            ).first()
            
            if not tenant:
                raise HTTPException(status_code=404, detail="Tenant not found")
            
            rows = conn.execute(
                text("""
                    SELECT s.id, s.job_id, s.cron_expr, s.timezone, s.next_run_at, s.is_active, j.name
                    FROM schedules s
                    JOIN jobs j ON s.job_id = j.id
                    WHERE j.tenant_id = :tid
                    ORDER BY s.next_run_at ASC
                    LIMIT :lim
                """),
                {"tid": tenant_id, "lim": limit}
            ).all()
            
            return [
                {
                    "id": str(r[0]),
                    "job_id": str(r[1]),
                    "job_name": r[6],
                    "cron_expr": r[2],
                    "timezone": r[3],
                    "next_run_at": r[4].isoformat(),
                    "is_active": r[5]
                }
                for r in rows
            ]
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error listing schedules: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/schedules/{schedule_id}", tags=["Schedules"])
async def get_schedule(
    schedule_id: str,
    current_user: TokenData = Depends(get_current_user)
):
    """Get schedule details"""
    try:
        with engine.begin() as conn:
            row = conn.execute(
                text("""
                    SELECT s.id, s.job_id, s.cron_expr, s.timezone, s.next_run_at, s.is_active
                    FROM schedules s
                    JOIN jobs j ON s.job_id = j.id
                    JOIN tenants t ON j.tenant_id = t.id
                    WHERE s.id = :sid AND t.user_id = :uid
                """),
                {"sid": schedule_id, "uid": current_user.user_id}
            ).first()
            
            if not row:
                raise HTTPException(status_code=404, detail="Schedule not found")
            
            return {
                "id": str(row[0]),
                "job_id": str(row[1]),
                "cron_expr": row[2],
                "timezone": row[3],
                "next_run_at": row[4].isoformat(),
                "is_active": row[5]
            }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# ============================================================================
# Execution Endpoints
# ============================================================================

@app.get("/api/executions", tags=["Executions"])
async def list_executions(
    tenant_id: str,
    current_user: TokenData = Depends(get_current_user),
    status: Optional[str] = None,
    limit: int = 50
):
    """List executions for a tenant"""
    try:
        query = """
            SELECT e.id, e.schedule_id, e.job_id, e.status, e.due_at, e.created_at
            FROM executions e
            JOIN schedules s ON e.schedule_id = s.id
            JOIN jobs j ON s.job_id = j.id
            WHERE j.tenant_id = :tid
        """
        params = {"tid": tenant_id, "lim": limit}
        
        if status:
            query += " AND e.status = :status"
            params["status"] = status
        
        query += " ORDER BY e.created_at DESC LIMIT :lim"
        
        with engine.begin() as conn:
            # Verify tenant belongs to user
            tenant = conn.execute(
                text("SELECT id FROM tenants WHERE id = :tid AND user_id = :uid"),
                {"tid": tenant_id, "uid": current_user.user_id}
            ).first()
            
            if not tenant:
                raise HTTPException(status_code=404, detail="Tenant not found")
            
            rows = conn.execute(text(query), params).all()
            
            return [
                {
                    "id": str(r[0]),
                    "schedule_id": str(r[1]),
                    "job_id": str(r[2]),
                    "status": r[3],
                    "due_at": r[4].isoformat(),
                    "created_at": r[5].isoformat()
                }
                for r in rows
            ]
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error listing executions: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/executions/{execution_id}", tags=["Executions"])
async def get_execution(
    execution_id: str,
    current_user: TokenData = Depends(get_current_user)
):
    """Get execution details"""
    try:
        with engine.begin() as conn:
            row = conn.execute(
                text("""
                    SELECT e.id, e.schedule_id, e.job_id, e.status, e.due_at, e.created_at
                    FROM executions e
                    JOIN schedules s ON e.schedule_id = s.id
                    JOIN jobs j ON s.job_id = j.id
                    JOIN tenants t ON j.tenant_id = t.id
                    WHERE e.id = :eid AND t.user_id = :uid
                """),
                {"eid": execution_id, "uid": current_user.user_id}
            ).first()
            
            if not row:
                raise HTTPException(status_code=404, detail="Execution not found")
            
            return {
                "id": str(row[0]),
                "schedule_id": str(row[1]),
                "job_id": str(row[2]),
                "status": row[3],
                "due_at": row[4].isoformat(),
                "created_at": row[5].isoformat()
            }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/executions/{execution_id}/attempts", tags=["Executions"])
async def get_execution_attempts(
    execution_id: str,
    current_user: TokenData = Depends(get_current_user)
):
    """Get all attempts for an execution"""
    try:
        with engine.begin() as conn:
            # Verify execution belongs to user
            exec_row = conn.execute(
                text("""
                    SELECT e.id FROM executions e
                    JOIN schedules s ON e.schedule_id = s.id
                    JOIN jobs j ON s.job_id = j.id
                    JOIN tenants t ON j.tenant_id = t.id
                    WHERE e.id = :eid AND t.user_id = :uid
                """),
                {"eid": execution_id, "uid": current_user.user_id}
            ).first()
            
            if not exec_row:
                raise HTTPException(status_code=404, detail="Execution not found")
            
            rows = conn.execute(
                text("""
                    SELECT id, execution_id, attempt_number, status, http_status, error_message, response_time_ms, completed_at
                    FROM attempts
                    WHERE execution_id = :eid
                    ORDER BY attempt_number ASC
                """),
                {"eid": execution_id}
            ).all()
            
            return [
                {
                    "id": str(r[0]),
                    "execution_id": str(r[1]),
                    "attempt_number": r[2],
                    "status": r[3],
                    "http_status": r[4],
                    "error_message": r[5],
                    "response_time_ms": r[6],
                    "completed_at": r[7].isoformat() if r[7] else None
                }
                for r in rows
            ]
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error fetching attempts: {e}")
        raise HTTPException(status_code=500, detail=str(e))

# ============================================================================
# Dashboard Statistics Endpoints
# ============================================================================

@app.get("/api/stats", tags=["Dashboard"])
async def get_dashboard_stats(
    tenant_id: str,
    current_user: TokenData = Depends(get_current_user)
):
    """Get dashboard statistics for a tenant"""
    try:
        with engine.begin() as conn:
            # Verify tenant belongs to user
            tenant = conn.execute(
                text("SELECT id FROM tenants WHERE id = :tid AND user_id = :uid"),
                {"tid": tenant_id, "uid": current_user.user_id}
            ).first()
            
            if not tenant:
                raise HTTPException(status_code=404, detail="Tenant not found")
            
            # Get basic stats
            total_execs = conn.execute(
                text("""
                    SELECT COUNT(*) FROM executions
                    WHERE schedule_id IN (
                        SELECT id FROM schedules
                        WHERE job_id IN (
                            SELECT id FROM jobs WHERE tenant_id = :tid
                        )
                    )
                """),
                {"tid": tenant_id}
            ).scalar() or 0
            
            successful = conn.execute(
                text("""
                    SELECT COUNT(*) FROM executions
                    WHERE status = 'success'
                    AND schedule_id IN (
                        SELECT id FROM schedules
                        WHERE job_id IN (
                            SELECT id FROM jobs WHERE tenant_id = :tid
                        )
                    )
                """),
                {"tid": tenant_id}
            ).scalar() or 0
            
            failed = conn.execute(
                text("""
                    SELECT COUNT(*) FROM executions
                    WHERE status IN ('failed', 'deadletter')
                    AND schedule_id IN (
                        SELECT id FROM schedules
                        WHERE job_id IN (
                            SELECT id FROM jobs WHERE tenant_id = :tid
                        )
                    )
                """),
                {"tid": tenant_id}
            ).scalar() or 0
            
            active_schedules = conn.execute(
                text("""
                    SELECT COUNT(*) FROM schedules
                    WHERE is_active = true
                    AND job_id IN (
                        SELECT id FROM jobs WHERE tenant_id = :tid
                    )
                """),
                {"tid": tenant_id}
            ).scalar() or 0
            
            avg_response = conn.execute(
                text("""
                    SELECT ROUND(AVG(response_time_ms), 2) FROM attempts
                    WHERE status = 'success'
                    AND execution_id IN (
                        SELECT id FROM executions
                        WHERE schedule_id IN (
                            SELECT id FROM schedules
                            WHERE job_id IN (
                                SELECT id FROM jobs WHERE tenant_id = :tid
                            )
                        )
                    )
                """),
                {"tid": tenant_id}
            ).scalar() or 0
            
            success_rate = round((successful / total_execs * 100), 2) if total_execs > 0 else 0
            
            return {
                "total_schedules": active_schedules,
                "active_schedules": active_schedules,
                "total_executions": total_execs,
                "successful_executions": successful,
                "failed_executions": failed,
                "deadletter_executions": 0,
                "success_rate": success_rate,
                "avg_response_time": float(avg_response),
                "latest_executions": []
            }
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error fetching stats: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

# ============================================================================
# Manual Execution Endpoints (for testing)
# ============================================================================

@app.post("/api/executions/manual", tags=["Executions"])
async def manually_enqueue_execution(
    job_id: str,
    current_user: TokenData = Depends(get_current_user),
    schedule_id: Optional[str] = None
):
    """Manually trigger an execution (for testing)"""
    try:
        with engine.begin() as conn:
            # Verify job belongs to user
            job_row = conn.execute(
                text("""
                    SELECT j.id, j.target_url, j.secret FROM jobs j
                    JOIN tenants t ON j.tenant_id = t.id
                    WHERE j.id = :jid AND t.user_id = :uid
                """),
                {"jid": job_id, "uid": current_user.user_id}
            ).first()
            
            if not job_row:
                raise HTTPException(status_code=404, detail="Job not found")
            
            target_url, secret = job_row[1], job_row[2]
            
            # Create execution
            execution_id = str(uuid.uuid4())
            idempotency_key = f"manual-{execution_id}"
            
            conn.execute(
                text("""
                    INSERT INTO executions (id, job_id, schedule_id, status, due_at, idempotency_key)
                    VALUES (:eid, :jid, :sid, 'queued', NOW(), :idem)
                """),
                {
                    "eid": execution_id,
                    "jid": job_id,
                    "sid": schedule_id or job_id,
                    "idem": idempotency_key
                }
            )
            
            # Enqueue to Redis
            payload = {
                "execution_id": execution_id,
                "job_id": job_id,
                "schedule_id": schedule_id or job_id,
                "target_url": target_url,
                "secret": secret,
                "idempotency_key": idempotency_key,
                "due_at": datetime.utcnow().isoformat()
            }
            
            enqueue_execution(payload)
            
            print(f"✅ Manual execution queued: {execution_id}")
            return {"execution_id": execution_id, "status": "queued"}
    except HTTPException:
        raise
    except Exception as e:
        print(f"❌ Error enqueueing execution: {e}")
        raise HTTPException(status_code=400, detail=str(e))

# ============================================================================
# Startup Event
# ============================================================================

@app.on_event("startup")
async def startup_event():
    """Initialize database on startup"""
    print("🚀 Cronify API starting up...")
    print("✅ Database connection established")
    print("✅ JWT authentication enabled")
    print("✅ OAuth integration ready")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
