import uuid
from datetime import datetime, timezone
from dispatcher.queue import enqueue_execution

# Generate valid UUIDs
execution_id = str(uuid.uuid4())
job_id = str(uuid.uuid4())
schedule_id = str(uuid.uuid4())

# Create test payload
payload = {
    "execution_id": execution_id,
    "job_id": job_id,
    "schedule_id": schedule_id,
    "target_url": "http://localhost:9000",
    "secret": "my-webhook-secret-key-2024",
    "idempotency_key": f"exec-{execution_id}-{datetime.now(timezone.utc).isoformat()}",
    "due_at": datetime.now(timezone.utc).isoformat(),
    "metadata": {
        "job_name": "Test Job",
        "description": "Testing worker execution"
    }
}

# Enqueue to Redis
result = enqueue_execution(payload)
print(f"✅ Enqueued execution: {execution_id}")
print(f"Result: {result}")
print(f"Payload: {payload}")