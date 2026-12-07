import { db } from "../db/schema";
import { logger } from "../utils/logger";
import { getNotificationEmailSettings } from "./notificationSettings";
import type { PoolClient } from "pg";
import { emailConfigurationError, emailProvider, sendQueuedEmail, QueuedEmail } from './emailDelivery';

interface EmailOutboxRow extends QueuedEmail {
  notification_log_id: number | null;
  attempts: number;
}

const MAX_ATTEMPTS = 5;
const BATCH_SIZE = 10;
// Keep idle fallback polling gentle (60s) so Neon can scale to zero when idle;
// new emails trigger immediate delivery via processEmailOutbox(true).
const WORKER_INTERVAL_MS = 60 * 1000;
const RESEND_MIN_CHUNK_MS = 1050;
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
let processing = false;
let rerunRequested = false;
let workerFailures = 0;
let nextWorkerAttemptAt = 0;

function resetWorkerBackoff() {
  workerFailures = 0;
  nextWorkerAttemptAt = 0;
}

export async function processEmailOutbox(immediate = false): Promise<void> {
  if (immediate) {
    nextWorkerAttemptAt = 0;
  }
  if (processing) {
    if (immediate) rerunRequested = true;
    return;
  }
  if (Date.now() < nextWorkerAttemptAt) return;
  processing = true;
  rerunRequested = false;
  let client: PoolClient | undefined;
  let locked = false;
  try {
    client = await db.pool.connect();
    // Local landing-page and desktop backends can both use the same queue.
    // A session lock keeps separate processes from sending the same message.
    const lock = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_lock(4476995, 1) AS locked");
    locked = lock.rows[0].locked;
    if (!locked) { resetWorkerBackoff(); return; }
    const messages = (await client.query<EmailOutboxRow>(`
      SELECT id, notification_log_id, to_email, subject, body_html, attempts, created_at
      FROM email_outbox
      WHERE status IN ('pending', 'failed') AND attempts < $1 AND next_attempt_at <= CURRENT_TIMESTAMP
      ORDER BY (status = 'pending') DESC, next_attempt_at ASC, created_at ASC
      LIMIT $2
    `, [MAX_ATTEMPTS, BATCH_SIZE])).rows;
    if (!messages.length) { resetWorkerBackoff(); return; }
    const settings = await getNotificationEmailSettings();
    const configurationError = emailConfigurationError(settings);
    if (configurationError) {
      await client.query(`
        UPDATE notification_log nl
        SET status = 'failed',
            details = jsonb_build_object('error', $2::text),
            updated_at = CURRENT_TIMESTAMP
        FROM email_outbox eo
        WHERE eo.notification_log_id = nl.id
          AND eo.status IN ('pending', 'failed')
          AND eo.attempts < $1
      `, [MAX_ATTEMPTS, configurationError]);
      await client.query(`
        UPDATE email_outbox
        SET status = 'failed', last_error = $2,
            next_attempt_at = CURRENT_TIMESTAMP + INTERVAL '1 minute'
        WHERE status IN ('pending', 'failed') AND attempts < $1
      `, [MAX_ATTEMPTS, configurationError]);
      resetWorkerBackoff();
      return;
    }

    const deliver = async (message: EmailOutboxRow) => {
      try {
        await sendQueuedEmail(message, settings);
        await db.query(`
          UPDATE email_outbox
          SET status = 'sent', attempts = attempts + 1, last_error = NULL, sent_at = CURRENT_TIMESTAMP
          WHERE id = $1
        `, [message.id]);
        if (message.notification_log_id) {
          await db.query("UPDATE notification_log SET status = 'sent', details = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [message.notification_log_id]);
        }
      } catch (error) {
        const lastError = error instanceof Error ? error.message.slice(0, 2000) : "Unknown email delivery error";
        const delaySeconds = [15, 60, 300, 900, 3600][Math.min(message.attempts, 4)];
        await db.query(`
          UPDATE email_outbox
          SET status = 'failed', attempts = attempts + 1, last_error = $1,
              next_attempt_at = CURRENT_TIMESTAMP + $3 * INTERVAL '1 second'
          WHERE id = $2
        `, [lastError, message.id, delaySeconds]);
        if (message.notification_log_id) {
          await db.query(`
            UPDATE notification_log
            SET status = 'failed', details = jsonb_build_object('error', $1::text), updated_at = CURRENT_TIMESTAMP
            WHERE id = $2
          `, [lastError, message.notification_log_id]);
        }
        logger.warn({ emailOutboxId: message.id, error: lastError }, "Email delivery failed; retained for retry");
      }
    };
    // Respect provider rate limits: Resend allows 2 req/s by default; SMTP pool handles 3 safely.
    const isResend = emailProvider() === "resend";
    const concurrency = isResend ? 2 : 3;
    for (let offset = 0; offset < messages.length; offset += concurrency) {
      const chunkStart = Date.now();
      await Promise.all(messages.slice(offset, offset + concurrency).map(deliver));
      if (isResend && offset + concurrency < messages.length) {
        const elapsed = Date.now() - chunkStart;
        if (elapsed < RESEND_MIN_CHUNK_MS) {
          await new Promise(resolve => setTimeout(resolve, RESEND_MIN_CHUNK_MS - elapsed));
        }
      }
    }
    if (messages.length === BATCH_SIZE) {
      rerunRequested = true;
    }
    resetWorkerBackoff();
  } catch (error) {
    const retryInMs = Math.min(15000 * 2 ** Math.min(workerFailures, 4), 120000);
    workerFailures++;
    nextWorkerAttemptAt = Date.now() + retryInMs;
    logger.error({ error, retryInMs }, "Email outbox worker failed; backing off before retry");
  } finally {
    if (client) {
      let releaseError: Error | undefined;
      if (locked) {
        try { await client.query("SELECT pg_advisory_unlock(4476995, 1)"); }
        catch { releaseError = new Error("Email worker lock release failed"); }
      }
      client.release(releaseError);
    }
    processing = false;
    if (rerunRequested) {
      rerunRequested = false;
      void processEmailOutbox(true);
    }
  }
}

export async function cleanupOldNotifications(): Promise<void> {
  try {
    const result = await db.run("DELETE FROM notifications WHERE created_at < CURRENT_TIMESTAMP - INTERVAL '90 days'");
    if (result.changes > 0) logger.info({ deleted: result.changes }, "Deleted expired notifications");
  } catch (error) {
    logger.error({ error }, "Notification cleanup failed");
  }
}

export function startNotificationJobs(): void {
  void processEmailOutbox();
  void cleanupOldNotifications();
  const workerTimer = setInterval(() => void processEmailOutbox(), WORKER_INTERVAL_MS);
  const cleanupTimer = setInterval(() => void cleanupOldNotifications(), CLEANUP_INTERVAL_MS);
  workerTimer.unref();
  cleanupTimer.unref();
}
