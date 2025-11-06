// worker/execution.ts

import crypto from "crypto";
import { PoolClient } from "pg";
import { query, withClient } from "./db";

export type ExecutionStatus =
  | "queued"
  | "running"
  | "success"
  | "failed"
  | "deadletter";

const UUID_RE = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function assertUuid(v: string, name = "id"): string {
  if (typeof v !== "string" || !UUID_RE.test(v)) {
    throw new Error(`${name} must be a valid UUID (got: ${String(v)})`);
  }
  return v;
}

/**
 * Mark execution status with optional info blob.
 * Uses UUID casting in SQL and never inserts bogus values.
 */
export async function markStatus(
  executionId: string,
  status: ExecutionStatus,
  info?: any
): Promise<void> {
  const id = assertUuid(executionId, "execution_id");
  await query(
    `
    UPDATE executions
    SET status = $2,
        updated_at = NOW(),
        info = COALESCE($3, info)
    WHERE id = $1::uuid
    `,
    [id, status, info ? JSON.stringify(info) : null]
  );
}

/**
 * Log a webhook delivery attempt to the database.
 */
export async function logAttempt(
  executionId: string,
  attemptNumber: number,
  status: "success" | "failed" | "timeout",
  httpStatus: number | null,
  errorMessage: string | null,
  responseTimeMs: number
): Promise<void> {
  const id = assertUuid(executionId, "execution_id");

  await query(
    `
    INSERT INTO attempts (
      execution_id, 
      attempt_number, 
      status, 
      http_status, 
      error_message, 
      response_time_ms,
      started_at,
      completed_at
    )
    VALUES ($1::uuid, $2, $3, $4, $5, $6, NOW(), NOW())
    ON CONFLICT (execution_id, attempt_number) 
    DO UPDATE SET
      status = EXCLUDED.status,
      http_status = EXCLUDED.http_status,
      error_message = EXCLUDED.error_message,
      response_time_ms = EXCLUDED.response_time_ms,
      completed_at = NOW()
    `,
    [id, attemptNumber, status, httpStatus, errorMessage, responseTimeMs]
  );
}

/**
 * Verify HMAC signature for webhook payload.
 * MUST use exact same serialization as dispatcher/enqueue.py
 * Uses JSON.stringify with sorted keys = json.dumps(sort_keys=True) in Python
 */
function verifyHmacSignature(
  payload: any,
  secret: string,
  receivedSignature: string
): boolean {
  try {
    // Remove signature from payload for verification
    const { hmac_signature, ...payloadWithoutSig } = payload;

    // Create canonical JSON string with sorted keys (matches Python json.dumps with separators)
    const sortedKeys = Object.keys(payloadWithoutSig).sort();
    const entries: string[] = [];

    for (const key of sortedKeys) {
      const value = payloadWithoutSig[key];
      const jsonValue = JSON.stringify(value);
      entries.push(`"${key}":${jsonValue}`);
    }

    const canonicalJson = "{" + entries.join(",") + "}";

    console.log("🔍 HMAC Verification:");
    console.log("  Keys (sorted):", sortedKeys);
    console.log("  Message (first 100 chars):", canonicalJson.substring(0, 100));
    console.log("  Secret:", secret.substring(0, 8) + "...");

    // Compute HMAC-SHA256
    const computedSignature = crypto
      .createHmac("sha256", secret)
      .update(canonicalJson)
      .digest("hex");

    console.log("  Received sig:", receivedSignature.substring(0, 16) + "...");
    console.log("  Computed sig:", computedSignature.substring(0, 16) + "...");

    const isValid = receivedSignature === computedSignature;

    if (isValid) {
      console.log("✅ HMAC signatures MATCH!");
    } else {
      console.error("❌ HMAC signatures DO NOT match");
      // Debug: show full message for comparison
      console.error("  Full computed message:", canonicalJson);
    }

    return isValid;
  } catch (err) {
    console.error("❌ HMAC verification error:", err);
    return false;
  }
}

/**
 * Deliver webhook with HMAC verification, retry logic, and attempt logging.
 * Returns true if delivery succeeded (2xx response), false otherwise.
 */
export async function deliverWebhook(
  targetUrl: string,
  secret: string,
  payload: any,
  idempotencyKey: string,
  executionId: string,
  attemptNumber: number
): Promise<boolean> {
  const startTime = Date.now();

  // Verify HMAC signature if present
  if (payload.hmac_signature) {
    console.log(
      `🔐 Verifying HMAC for execution ${executionId}, attempt ${attemptNumber}`
    );

    const isValid = verifyHmacSignature(
      payload,
      secret,
      payload.hmac_signature
    );

    if (!isValid) {
      const responseTime = Date.now() - startTime;
      console.error(
        `❌ HMAC verification FAILED for execution ${executionId}, attempt ${attemptNumber}`
      );
      await logAttempt(
        executionId,
        attemptNumber,
        "failed",
        null,
        "Invalid HMAC signature",
        responseTime
      );
      return false;
    }

    console.log(
      `✅ HMAC verification PASSED for execution ${executionId}, attempt ${attemptNumber}`
    );
  } else {
    console.warn("⚠️  No HMAC signature in payload - skipping verification");
  }

  try {
    console.log(
      `📤 Sending webhook to ${targetUrl} (execution: ${executionId}, attempt: ${attemptNumber})`
    );

    const res = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Idempotency-Key": idempotencyKey,
        "X-HMAC-Signature": payload.hmac_signature || "",
        "User-Agent": "Cronify-Worker/1.0",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000), // 10 second timeout
    });

    const responseTime = Date.now() - startTime;

    if (res.ok) {
      console.log(
        `✅ Webhook delivered successfully (${res.status}) in ${responseTime}ms`
      );
      await logAttempt(
        executionId,
        attemptNumber,
        "success",
        res.status,
        null,
        responseTime
      );
      return true;
    } else {
      const errorText = await res.text().catch(() => "");
      console.warn(
        `⚠️  Webhook failed with status ${res.status} in ${responseTime}ms`
      );

      if (errorText) {
        console.warn(
          `    Error body: ${errorText.substring(0, 200)}`
        );
      }

      await logAttempt(
        executionId,
        attemptNumber,
        "failed",
        res.status,
        `HTTP ${res.status}: ${errorText.substring(0, 500)}`,
        responseTime
      );
      return false;
    }
  } catch (err: any) {
    const responseTime = Date.now() - startTime;
    const errorMessage = err.name === "AbortError" 
      ? "Request timeout" 
      : err.message || String(err);

    console.error(
      `❌ Webhook delivery error (attempt ${attemptNumber}): ${errorMessage}`
    );

    await logAttempt(
      executionId,
      attemptNumber,
      err.name === "AbortError" ? "timeout" : "failed",
      null,
      errorMessage,
      responseTime
    );

    return false;
  }
}

/**
 * Record one delivery attempt (legacy helper - now integrated into deliverWebhook).
 */
export async function recordAttempt(
  executionId: string,
  attemptNum: number,
  ok: boolean,
  errMsg?: string
): Promise<void> {
  const id = assertUuid(executionId, "execution_id");
  await query(
    `
    INSERT INTO attempts (execution_id, attempt_number, status, error_message, completed_at)
    VALUES ($1::uuid, $2, $3, $4, NOW())
    ON CONFLICT (execution_id, attempt_number) DO NOTHING
    `,
    [id, attemptNum, ok ? "success" : "failed", errMsg || null]
  );
}
