import fs from 'fs';
import path from 'path';
import cron, { type ScheduledTask } from 'node-cron';
import { db, UPLOADS_DIR } from '../db.ts';

export function getImageRetentionDays(): number {
  const raw = process.env.IMAGE_RETENTION_DAYS;
  const parsed = raw ? parseInt(raw, 10) : 365;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 365;
}

export interface RetentionCleanupResult {
  retentionDays: number;
  matchedRecords: number;
  purgedRecords: number;
  deletedFiles: number;
}

export function runImageRetentionCleanup(customDays?: number): RetentionCleanupResult {
  const retentionDays =
    typeof customDays === 'number' && Number.isFinite(customDays) && customDays >= 0
      ? Math.floor(customDays)
      : getImageRetentionDays();

  const modifier = `-${retentionDays} days`;

  const expiredRows = db
    .prepare(
      `SELECT id, image_urls
       FROM expense_records
       WHERE image_purged = 0
         AND datetime(created_at) <= datetime('now', 'localtime', ?)`
    )
    .all(modifier) as Array<{ id: number; image_urls: string }>;

  let purgedRecords = 0;
  let deletedFiles = 0;

  const updateRow = db.prepare(
    `UPDATE expense_records
     SET image_purged = 1,
         image_purged_at = datetime('now', 'localtime'),
         image_urls = '[]',
         updated_at = datetime('now', 'localtime')
     WHERE id = ?`
  );

  for (const row of expiredRows) {
    let urls: string[] = [];
    try {
      const parsed = JSON.parse(row.image_urls || '[]');
      urls = Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === 'string') : [];
    } catch {
      urls = [];
    }

    for (const url of urls) {
      const filename = path.basename(url);
      const resolved = path.resolve(UPLOADS_DIR, filename);
      if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
        try {
          fs.unlinkSync(resolved);
          deletedFiles += 1;
        } catch {
          // Safely skip if file cannot be removed
        }
      }
    }

    updateRow.run(row.id);
    purgedRecords += 1;
  }

  return {
    retentionDays,
    matchedRecords: expiredRows.length,
    purgedRecords,
    deletedFiles,
  };
}

let scheduledTask: ScheduledTask | null = null;

export function startImageRetentionCron(): void {
  if (scheduledTask) return;

  // Daily at 03:00 AM
  scheduledTask = cron.schedule('0 3 * * *', () => {
    try {
      const result = runImageRetentionCleanup();
      console.log(
        `[ImageRetentionCron] retentionDays=${result.retentionDays}, purgedRecords=${result.purgedRecords}, deletedFiles=${result.deletedFiles}`
      );
    } catch (err) {
      console.error('[ImageRetentionCron] Failed:', err);
    }
  });
}
