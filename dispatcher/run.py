import os, time, uuid, hashlib, pytz, random, json, sys
from datetime import datetime, timedelta
from pathlib import Path
from dotenv import load_dotenv
from sqlalchemy import create_engine, text
import redis
from croniter import croniter
from uuid import UUID

# Add dispatcher directory to path
sys.path.insert(0, str(Path(__file__).parent))
from enqueue import enqueue_execution

# Load environment variables
load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")
REDIS_URL = os.getenv("REDIS_URL")

if not DATABASE_URL or not REDIS_URL:
    raise RuntimeError("DATABASE_URL or REDIS_URL not found in .env")

# Initialize DB + Redis
engine = create_engine(DATABASE_URL, future=True)
r = redis.from_url(REDIS_URL)

QUEUE = "cronify:jobs"
LOCK_KEY = "locks:dispatcher"
LOCK_TTL = 8000  # ms

def acquire_lock():
    """Try to acquire a short lock so only one dispatcher runs at a time."""
    return r.set(LOCK_KEY, "1", nx=True, px=LOCK_TTL)

def renew_lock():
    """Renew the dispatcher lock to stay leader."""
    r.pexpire(LOCK_KEY, LOCK_TTL)

def compute_next(cron_expr, tzname, jitter_ms):
    """Compute next run time based on cron + timezone."""
    tz = pytz.timezone(tzname)
    now = datetime.now(tz)
    it = croniter(cron_expr, now)
    base = it.get_next(datetime)
    
    if jitter_ms > 0:
        delta_ms = random.randint(0, jitter_ms)
        base += timedelta(milliseconds=delta_ms)
    
    return base.astimezone(pytz.UTC)

def dispatch_due():
    """Find schedules due now and create executions."""
    with engine.begin() as conn:
        rows = conn.execute(text("""
            SELECT s.id, s.job_id, s.cron_expr, s.timezone, s.jitter_ms, s.next_run_at,
                   j.target_url, j.secret
            FROM schedules s
            JOIN jobs j ON s.job_id = j.id
            WHERE s.is_active = TRUE
              AND j.is_active = TRUE
              AND s.next_run_at <= NOW()
            FOR UPDATE SKIP LOCKED
            LIMIT 50
        """)).fetchall()

        for row in rows:
            schedule_id, job_id, cron_expr, tzname, jitter_ms, old_next, target_url, secret = row
            
            execution_id = uuid.uuid4()
            idempotency_key = f"{schedule_id}-{old_next.isoformat()}"

            # Insert execution with ON CONFLICT DO NOTHING (idempotency protection)
            result = conn.execute(text("""
                INSERT INTO executions (id, job_id, schedule_id, status, due_at, idempotency_key)
                VALUES (:eid, :jid, :sid, 'queued', :due, :idem)
                ON CONFLICT (idempotency_key) DO NOTHING
                RETURNING id
            """), {
                "eid": execution_id,
                "jid": job_id,
                "sid": schedule_id,
                "due": old_next,
                "idem": idempotency_key
            })

            # Only enqueue if we actually inserted (not a duplicate)
            if result.rowcount > 0:
                # Enqueue to Redis
                enqueue_execution({
                    "execution_id": str(execution_id),
                    "job_id": str(job_id),
                    "schedule_id": str(schedule_id),
                    "target_url": target_url,
                    "secret": secret,
                    "idempotency_key": idempotency_key,
                    "due_at": old_next
                })

                print(f"✅ Dispatched {execution_id} for schedule {schedule_id}")
            else:
                print(f"⏭️  Skipped duplicate execution for schedule {schedule_id}")

            # Always update next_run_at to advance the schedule
            next_run = compute_next(cron_expr, tzname, jitter_ms)
            conn.execute(text("""
                UPDATE schedules
                SET next_run_at = :next
                WHERE id = :sid
            """), {"next": next_run, "sid": schedule_id})

def main():
    print("🚀 Dispatcher starting...")
    
    while True:
        try:
            if acquire_lock():
                print("🔒 Lock acquired, dispatching...")
            
            dispatch_due()
            renew_lock()
            time.sleep(5)  # Poll every 5 seconds
            
        except KeyboardInterrupt:
            print("\n🛑 Shutting down...")
            break
        except Exception as e:
            print(f"❌ Error: {e}")
            time.sleep(5)

if __name__ == "__main__":
    main()
