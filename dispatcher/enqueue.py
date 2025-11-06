# dispatcher/enqueue.py

import json
import os
import redis
import uuid
import hmac
import hashlib
from datetime import datetime

REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")
STREAM_NAME = os.getenv("STREAM_NAME", "cronify:executions")

r = redis.Redis.from_url(REDIS_URL)

def generate_hmac_signature(payload: dict, secret: str) -> str:
    """
    Generate HMAC-SHA256 signature for webhook payload.
    CRITICAL: Only hash the payload WITHOUT hmac_signature field.
    """
    # Create copy without hmac_signature field (it doesn't exist yet, but be safe)
    payload_for_signing = {k: v for k, v in payload.items() if k != "hmac_signature"}
    
    # Create canonical JSON (sorted keys) - MUST match worker exactly
    canonical_json = json.dumps(payload_for_signing, sort_keys=True, separators=(',', ':'))
    
    print(f"📝 Payload for HMAC (keys): {sorted(payload_for_signing.keys())}")
    print(f"📝 Message (first 100 chars): {canonical_json[:100]}")
    
    # Generate HMAC-SHA256
    signature = hmac.new(
        secret.encode('utf-8'),
        canonical_json.encode('utf-8'),
        hashlib.sha256
    ).hexdigest()
    
    print(f"🔐 Generated HMAC: {signature[:16]}...")
    
    return signature

def enqueue_execution(payload: dict):
    """
    Push execution to Redis Stream with HMAC signature.
    """
    required = [
        "execution_id", 
        "job_id", 
        "schedule_id", 
        "target_url", 
        "secret", 
        "idempotency_key", 
        "due_at"
    ]
    
    for k in required:
        if k not in payload:
            raise ValueError(f"{k} required")

    # Validate UUID fields
    for k in ("execution_id", "job_id", "schedule_id"):
        payload[k] = str(uuid.UUID(str(payload[k])))

    # Normalize due_at to ISO string
    if isinstance(payload["due_at"], datetime):
        payload["due_at"] = payload["due_at"].isoformat()

    # Generate HMAC signature BEFORE adding to payload
    secret = payload.get("secret", "")
    hmac_sig = generate_hmac_signature(payload, secret)
    
    # NOW add the signature to the payload
    payload["hmac_signature"] = hmac_sig

    # Serialize to JSON with sorted keys
    data = json.dumps(payload, sort_keys=True, separators=(',', ':'))
    
    # Push to Redis Stream
    stream_id = r.xadd(STREAM_NAME, {"json": data})
    
    print(f"✅ Enqueued execution {payload['execution_id']} with HMAC {hmac_sig[:16]}...\n")
    
    return {"status": "queued", "stream": STREAM_NAME, "stream_id": stream_id}
