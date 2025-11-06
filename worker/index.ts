// worker/index.ts

import { createClient } from "redis";
import { markStatus, deliverWebhook, assertUuid } from "./execution";
import { BACKOFF_MS, clamp } from "./scheduler";

/**
 * Environment / constants
 */
const STREAM_NAME = process.env.STREAM_NAME ?? "cronify:executions";
const GROUP = process.env.STREAM_GROUP ?? "cronify-workers";
const CONSUMER =
  process.env.WORKER_NAME ?? `worker-${Math.random().toString(36).slice(2, 8)}`;
const MAX_ATTEMPTS = Number(process.env.MAX_ATTEMPTS ?? 5);

/**
 * Types for Redis replies (node-redis v4 and ioredis)
 */
type RedisClient = ReturnType<typeof createClient>;

// node-redis v4 object-shaped reply
type NodeRedisMsg = { id: string; message: Record<string, any> };
type NodeRedisReply = Array<{ name: string; messages: NodeRedisMsg[] }>;

// ioredis array-shaped reply
type IOFields = Record<string, any>;
type IOMessage = [string, IOFields];
type IOReply = Array<[string, IOMessage[]]>;

/**
 * Decode a single message from either node-redis or ioredis shape.
 * Returns null if no message or malformed data.
 */
function decodeOne(
  res: NodeRedisReply | IOReply | null
): { streamId: string; payload: Record<string, any> } | null {
  if (!res || res.length === 0) return null;

  const first = res[0];

  // node-redis v4 shape
  if ("messages" in first) {
    const msgs = first.messages;
    if (!msgs || msgs.length === 0) return null;

    const msg = msgs[0];
    if (!msg || !msg.message) return null;

    const raw = msg.message.json || msg.message.payload;
    if (!raw) {
      console.warn("⚠️  No 'json' or 'payload' field in message:", msg.message);
      return null;
    }

    try {
      const payload = typeof raw === "string" ? JSON.parse(raw) : raw;

      if (!payload || typeof payload !== "object") {
        console.warn("⚠️  Payload is not a valid object");
        return null;
      }

      return { streamId: msg.id, payload };
    } catch (err) {
      console.error("❌ JSON parse error:", err);
      return null;
    }
  }

  // ioredis shape
  if (Array.isArray(first) && first.length === 2) {
    const [, messages] = first;
    if (!Array.isArray(messages) || messages.length === 0) return null;

    const [streamId, fields] = messages[0];
    if (!fields) return null;

    const raw = fields.json || fields.payload;
    if (!raw) {
      console.warn("⚠️  No 'json' or 'payload' field in fields:", fields);
      return null;
    }

    try {
      const payload = typeof raw === "string" ? JSON.parse(raw) : raw;

      if (!payload || typeof payload !== "object") {
        console.warn("⚠️  Payload is not a valid object");
        return null;
      }

      return { streamId, payload };
    } catch (err) {
      console.error("❌ JSON parse error:", err);
      return null;
    }
  }

  console.warn("⚠️  Unknown message format");
  return null;
}

/**
 * Validate required fields in payload.
 */
function validatePayload(payload: any): {
  valid: boolean;
  error?: string;
} {
  const required = [
    "execution_id",
    "target_url",
    "secret",
    "idempotency_key",
  ];

  for (const field of required) {
    if (!payload[field]) {
      return {
        valid: false,
        error: `Missing required field: ${field}`,
      };
    }
  }

  // Validate UUID format
  try {
    assertUuid(payload.execution_id, "execution_id");
  } catch (err: any) {
    return {
      valid: false,
      error: err.message,
    };
  }

  return { valid: true };
}

/**
 * Handle one job: deliver the webhook with retries & exponential backoff.
 */
async function handleJob(streamId: string, payload: any): Promise<void> {
  // Validate payload
  const validation = validatePayload(payload);
  if (!validation.valid) {
    console.error("❌ Invalid payload:", validation.error, payload);
    throw new Error(`Invalid payload: ${validation.error}`);
  }

  const executionId = payload.execution_id;
  const targetUrl = payload.target_url;
  const secret = payload.secret;
  const idempotencyKey = payload.idempotency_key;

  console.log(`🔄 Processing execution ${executionId}`);

  // Mark as running
  await markStatus(executionId, "running", {
    started_at: new Date().toISOString(),
    stream_id: streamId,
  });

  let attempt = 0;
  let lastError: string | null = null;

  while (attempt < MAX_ATTEMPTS) {
    attempt++;

    try {
      const success = await deliverWebhook(
        targetUrl,
        secret,
        payload,
        idempotencyKey,
        executionId,
        attempt
      );

      if (success) {
        await markStatus(executionId, "success", {
          delivered_at: new Date().toISOString(),
          total_attempts: attempt,
          final_status: "delivered",
        });
        console.log(
          `✅ Execution ${executionId} succeeded on attempt ${attempt}/${MAX_ATTEMPTS}`
        );
        return; // Success - exit function
      }

      lastError = `Webhook delivery failed (attempt ${attempt})`;
    } catch (err: any) {
      lastError = err.message;
      console.warn(
        `⚠️  Attempt ${attempt}/${MAX_ATTEMPTS} failed for ${executionId}:`,
        err.message
      );
    }

    // Wait before retry (except on last attempt)
    if (attempt < MAX_ATTEMPTS) {
      const delayMs = clamp(BACKOFF_MS, attempt - 1);
      console.log(
        `⏳ Retrying ${executionId} in ${delayMs}ms (next attempt: ${attempt + 1}/${MAX_ATTEMPTS})`
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  // All attempts failed → move to deadletter
  await markStatus(executionId, "deadletter", {
    error: lastError || "Max retries exceeded",
    failed_at: new Date().toISOString(),
    total_attempts: attempt,
    final_status: "deadletter",
  });

  console.error(
    `💀 Execution ${executionId} moved to deadletter after ${attempt} attempts`
  );
}

/**
 * Main loop: read from stream, process jobs, ack.
 */
async function main() {
  const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
  const redis = createClient({ url: redisUrl });

  redis.on("error", (err) => console.error("❌ Redis client error:", err));

  await redis.connect();
  console.log(`🚀 Worker ${CONSUMER} starting...`);
  console.log(`📍 Stream: ${STREAM_NAME}, Group: ${GROUP}`);

  // Create consumer group if not exists
  try {
    await redis.xGroupCreate(STREAM_NAME, GROUP, "0", { MKSTREAM: true });
    console.log(`✅ Created consumer group: ${GROUP}`);
  } catch (err: any) {
    if (!err.message?.includes("BUSYGROUP")) {
      throw err;
    }
    console.log(`✅ Consumer group already exists: ${GROUP}`);
  }

  console.log(`⏳ Waiting for messages...\n`);

  while (true) {
    try {
      const res = (await redis.xReadGroup(
        GROUP,
        CONSUMER,
        [{ key: STREAM_NAME, id: ">" }],
        { COUNT: 1, BLOCK: 5000 }
      )) as unknown as NodeRedisReply | IOReply | null;

      if (!res) {
        // Timeout - no messages
        continue;
      }

      const decoded = decodeOne(res);

      if (!decoded || !decoded.payload) {
        console.warn("⚠️  Skipping invalid message (failed to decode payload)");
        continue;
      }

      const { streamId, payload } = decoded;

      // Additional validation
      if (!payload.execution_id) {
        console.error("❌ Payload missing execution_id:", payload);
        // Acknowledge bad message to prevent infinite loop
        await redis.xAck(STREAM_NAME, GROUP, streamId);
        console.warn("⚠️  Acknowledged and skipped malformed message");
        continue;
      }

      // Process the job
      try {
        await handleJob(streamId, payload);

        // Acknowledge successful processing
        await redis.xAck(STREAM_NAME, GROUP, streamId);
        console.log(`✅ Acknowledged message: ${streamId}\n`);
      } catch (err: any) {
        console.error("❌ Job processing failed:", err.message);

        // Acknowledge even failed jobs to prevent infinite retry at Redis level
        // (Our app-level retry logic handles retries)
        await redis.xAck(STREAM_NAME, GROUP, streamId);
        console.warn("⚠️  Acknowledged failed job to prevent blocking\n");
      }
    } catch (err: any) {
      console.error("❌ Worker loop error:", err);
      // Wait before continuing to prevent tight error loops
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

// Graceful shutdown
process.on("SIGINT", async () => {
  console.log("\n🛑 Shutting down worker gracefully...");
  process.exit(0);
});

process.on("SIGTERM", async () => {
  console.log("\n🛑 Shutting down worker gracefully...");
  process.exit(0);
});

// Start the worker
main().catch((err) => {
  console.error("💥 Fatal error:", err);
  process.exit(1);
});
