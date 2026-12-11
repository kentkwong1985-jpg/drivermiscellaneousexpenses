import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import multer from 'multer';
import { authenticate, requireDriver, type AuthenticatedRequest } from '../auth.ts';
import { db, isWaybillMatchRequired, normalizeWaybillNo, UPLOADS_DIR } from '../db.ts';

const router = Router();

const ALLOWED_EXPENSE_TYPES = ['停車費', '過路費', '搬運費', '油費/充電費', '其他'] as const;
const MAX_UPLOAD_BYTES = Math.floor(1.05 * 1024 * 1024); // 1.05MB

const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = MIME_EXT[file.mimetype] || '.jpg';
    const randomName = `${Date.now()}_${crypto.randomBytes(8).toString('hex')}${ext}`;
    cb(null, randomName);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 3,
  },
  fileFilter: (_req, file, cb) => {
    if (!MIME_EXT[file.mimetype]) {
      cb(new Error('僅支援 JPG、PNG、WEBP 或 GIF 格式圖片'));
      return;
    }
    cb(null, true);
  },
});

function cleanupFiles(files: Express.Multer.File[] | undefined): void {
  if (!files) return;
  for (const file of files) {
    const resolved = path.resolve(UPLOADS_DIR, path.basename(file.filename));
    if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  }
}

function deleteStoredUrls(urls: string[]): void {
  for (const url of urls) {
    const filename = path.basename(url);
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  }
}

function formatYmdLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function validateExpensePayload(
  body: Record<string, unknown>,
  requireWaybillMatch: boolean
): {
  error?: string;
  waybillNo: string;
  expenseType: string;
  expenseDate: string;
  appliedAmount: number;
  driverRemark: string;
} {
  const rawWaybillNo = typeof body?.waybill_no === 'string' ? body.waybill_no : '';
  const waybillNo = normalizeWaybillNo(rawWaybillNo);
  const expenseType = typeof body?.expense_type === 'string' ? body.expense_type.trim() : '';
  const expenseDate = typeof body?.expense_date === 'string' ? body.expense_date.trim() : '';
  const rawAmountStr = typeof body?.applied_amount === 'string' ? body.applied_amount.trim() : String(body?.applied_amount ?? '');
  const appliedAmount = Number(rawAmountStr);
  const driverRemark = typeof body?.driver_remark === 'string' ? body.driver_remark.trim() : '';

  if (requireWaybillMatch && !waybillNo) {
    return { error: '請輸入配送單號', waybillNo: '', expenseType: '', expenseDate: '', appliedAmount: 0, driverRemark: '' };
  }

  if (waybillNo.length > 64) {
    return { error: '配送單號長度不可超過 64 字元', waybillNo, expenseType, expenseDate, appliedAmount: 0, driverRemark };
  }

  if (!ALLOWED_EXPENSE_TYPES.includes(expenseType as (typeof ALLOWED_EXPENSE_TYPES)[number])) {
    return { error: '請選擇有效的雜費類型', waybillNo, expenseType, expenseDate, appliedAmount: 0, driverRemark };
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
    return { error: '請選擇有效的發生日期 (YYYY-MM-DD)', waybillNo, expenseType, expenseDate, appliedAmount: 0, driverRemark };
  }

  const now = new Date();
  const todayStr = formatYmdLocal(now);
  const minDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 35);
  const minDateStr = formatYmdLocal(minDate);

  if (expenseDate > todayStr) {
    return { error: '發生日期不可選擇未來日期', waybillNo, expenseType, expenseDate, appliedAmount: 0, driverRemark };
  }

  if (expenseDate < minDateStr) {
    return { error: '發生日期最早僅能選擇 35 天內的日期', waybillNo, expenseType, expenseDate, appliedAmount: 0, driverRemark };
  }

  if (!/^\d+(\.\d{1,2})?$/.test(rawAmountStr) || !Number.isFinite(appliedAmount) || appliedAmount <= 0) {
    return { error: '金額必須大於 0，且最多小數點後兩位', waybillNo, expenseType, expenseDate, appliedAmount: 0, driverRemark };
  }

  if (driverRemark.length > 100) {
    return { error: '備註最多不可超過 100 字', waybillNo, expenseType, expenseDate, appliedAmount, driverRemark };
  }

  return { waybillNo, expenseType, expenseDate, appliedAmount, driverRemark };
}

function parseUrlArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === 'string') : [];
  } catch {
    return [];
  }
}

router.use(authenticate, requireDriver);

router.get('/config', (_req, res) => {
  res.json({ require_waybill_match: isWaybillMatchRequired() });
});

router.get('/expenses/check-waybill', (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const waybillNo = normalizeWaybillNo(typeof req.query.waybill_no === 'string' ? req.query.waybill_no : '');
  const excludeId = Number(req.query.exclude_id || 0);

  if (!waybillNo) {
    res.json({ waybill_no: '', exists: false, count: 0 });
    return;
  }

  let row: { count: number };
  if (Number.isInteger(excludeId) && excludeId > 0) {
    row = db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM expense_records
         WHERE driver_id = ? AND waybill_no = ? AND status != 'WITHDRAWN' AND id != ?`
      )
      .get(user.id, waybillNo, excludeId) as { count: number };
  } else {
    row = db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM expense_records
         WHERE driver_id = ? AND waybill_no = ? AND status != 'WITHDRAWN'`
      )
      .get(user.id, waybillNo) as { count: number };
  }

  res.json({
    waybill_no: waybillNo,
    exists: row.count > 0,
    count: row.count,
  });
});

router.get('/expenses', (req: AuthenticatedRequest, res) => {
  const driver = req.user!;
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';

  const validStatuses = ['PENDING_MATCH', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'WITHDRAWN'];
  let rows;
  if (statusFilter && validStatuses.includes(statusFilter)) {
    rows = db
      .prepare(
        `SELECT e.*, a.display_name AS reviewer_name
         FROM expense_records e
         LEFT JOIN admin_users a ON e.reviewed_by = a.id
         WHERE e.driver_id = ? AND e.status = ?
         ORDER BY e.created_at DESC, e.id DESC`
      )
      .all(driver.id, statusFilter);
  } else {
    rows = db
      .prepare(
        `SELECT e.*, a.display_name AS reviewer_name
         FROM expense_records e
         LEFT JOIN admin_users a ON e.reviewed_by = a.id
         WHERE e.driver_id = ?
         ORDER BY e.created_at DESC, e.id DESC`
      )
      .all(driver.id);
  }

  res.json({ expenses: rows });
});

router.post('/expenses', upload.array('images', 3), (req: AuthenticatedRequest, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) || [];
  const user = req.user!;
  if (user.userType !== 'DRIVER') {
    cleanupFiles(files);
    res.status(403).json({ error: '權限不足' });
    return;
  }

  const requireMatch = isWaybillMatchRequired();
  const validated = validateExpensePayload(req.body || {}, requireMatch);
  if (validated.error) {
    cleanupFiles(files);
    res.status(400).json({ error: validated.error });
    return;
  }

  // Optional reused images when resubmitting a REJECTED record
  const reusedRaw = parseUrlArray(req.body?.reused_image_urls);
  const copiedReusedUrls: string[] = [];

  if (reusedRaw.length > 0) {
    const ownedRows = db
      .prepare('SELECT image_urls FROM expense_records WHERE driver_id = ? AND image_purged = 0')
      .all(user.id) as Array<{ image_urls: string }>;
    const ownedUrlSet = new Set<string>();
    for (const r of ownedRows) {
      for (const u of parseUrlArray(r.image_urls)) {
        ownedUrlSet.add(u);
      }
    }

    for (const url of reusedRaw) {
      if (!ownedUrlSet.has(url)) continue;
      const srcName = path.basename(url);
      const srcPath = path.resolve(UPLOADS_DIR, srcName);
      if (srcPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(srcPath)) {
        const ext = path.extname(srcName) || '.jpg';
        const copyName = `${Date.now()}_${crypto.randomBytes(8).toString('hex')}${ext}`;
        const destPath = path.resolve(UPLOADS_DIR, copyName);
        if (destPath.startsWith(UPLOADS_DIR + path.sep)) {
          fs.copyFileSync(srcPath, destPath);
          copiedReusedUrls.push(`/api/uploads/${copyName}`);
        }
      }
    }
  }

  const uploadedUrls = files.map((f) => `/api/uploads/${path.basename(f.filename)}`);
  const finalUrls = [...copiedReusedUrls, ...uploadedUrls];

  if (finalUrls.length < 1 || finalUrls.length > 3) {
    cleanupFiles(files);
    deleteStoredUrls(copiedReusedUrls);
    res.status(400).json({ error: '憑證圖片為必填項目，請上傳 1 至 3 張圖片' });
    return;
  }

  const matchedWaybill = validated.waybillNo
    ? (db
        .prepare('SELECT id FROM imported_waybills WHERE driver_code = ? AND waybill_no = ?')
        .get(user.driver_code, validated.waybillNo) as { id: number } | undefined)
    : undefined;

  const isMatched = Boolean(matchedWaybill);
  const status = !requireMatch || isMatched ? 'PENDING_APPROVAL' : 'PENDING_MATCH';

  const result = db
    .prepare(
      `INSERT INTO expense_records (
        driver_id, waybill_no, expense_type, expense_date, applied_amount,
        driver_remark, image_urls, status, matched_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 1 THEN datetime('now', 'localtime') ELSE NULL END)`
    )
    .run(
      user.id,
      validated.waybillNo,
      validated.expenseType,
      validated.expenseDate,
      validated.appliedAmount,
      validated.driverRemark,
      JSON.stringify(finalUrls),
      status,
      isMatched ? 1 : 0
    );

  const created = db
    .prepare(
      `SELECT e.*, a.display_name AS reviewer_name
       FROM expense_records e
       LEFT JOIN admin_users a ON e.reviewed_by = a.id
       WHERE e.id = ?`
    )
    .get(result.lastInsertRowid);
  res.status(201).json({ expense: created });
});

router.patch('/expenses/:id', upload.array('images', 3), (req: AuthenticatedRequest, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) || [];
  const user = req.user!;
  if (user.userType !== 'DRIVER') {
    cleanupFiles(files);
    res.status(403).json({ error: '權限不足' });
    return;
  }

  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    cleanupFiles(files);
    res.status(400).json({ error: '無效的報銷單編號' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM expense_records WHERE id = ?')
    .get(id) as { id: number; driver_id: number; status: string; image_urls: string; image_purged: number } | undefined;

  if (!existing || existing.driver_id !== user.id) {
    cleanupFiles(files);
    res.status(404).json({ error: '找不到該報銷紀錄' });
    return;
  }

  if (existing.status !== 'PENDING_MATCH') {
    cleanupFiles(files);
    res.status(400).json({ error: '僅限「待匹配」狀態的報銷紀錄可編輯修改' });
    return;
  }

  const requireMatch = isWaybillMatchRequired();
  const validated = validateExpensePayload(req.body || {}, requireMatch);
  if (validated.error) {
    cleanupFiles(files);
    res.status(400).json({ error: validated.error });
    return;
  }

  const existingUrls = existing.image_purged === 1 ? [] : parseUrlArray(existing.image_urls);
  const keptInput = req.body?.kept_image_urls !== undefined
    ? parseUrlArray(req.body.kept_image_urls)
    : existingUrls;
  const keptUrls = keptInput.filter((u) => existingUrls.includes(u));
  const uploadedUrls = files.map((f) => `/api/uploads/${path.basename(f.filename)}`);
  const finalUrls = [...keptUrls, ...uploadedUrls];

  if (finalUrls.length < 1 || finalUrls.length > 3) {
    cleanupFiles(files);
    res.status(400).json({ error: '憑證圖片須維持 1 至 3 張' });
    return;
  }

  const removedUrls = existingUrls.filter((u) => !keptUrls.includes(u));
  deleteStoredUrls(removedUrls);

  const matchedWaybill = validated.waybillNo
    ? (db
        .prepare('SELECT id FROM imported_waybills WHERE driver_code = ? AND waybill_no = ?')
        .get(user.driver_code, validated.waybillNo) as { id: number } | undefined)
    : undefined;

  const isMatched = Boolean(matchedWaybill);
  const nextStatus = !requireMatch || isMatched ? 'PENDING_APPROVAL' : 'PENDING_MATCH';

  db.prepare(
    `UPDATE expense_records
     SET waybill_no = ?,
         expense_type = ?,
         expense_date = ?,
         applied_amount = ?,
         driver_remark = ?,
         image_urls = ?,
         status = ?,
         matched_at = CASE WHEN ? = 1 THEN datetime('now', 'localtime') ELSE NULL END,
         updated_at = datetime('now', 'localtime')
     WHERE id = ?`
  ).run(
    validated.waybillNo,
    validated.expenseType,
    validated.expenseDate,
    validated.appliedAmount,
    validated.driverRemark,
    JSON.stringify(finalUrls),
    nextStatus,
    isMatched ? 1 : 0,
    id
  );

  const updated = db
    .prepare(
      `SELECT e.*, a.display_name AS reviewer_name
       FROM expense_records e
       LEFT JOIN admin_users a ON e.reviewed_by = a.id
       WHERE e.id = ?`
    )
    .get(id);
  res.json({ expense: updated });
});

router.post('/expenses/:id/withdraw', (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: '無效的報銷單編號' });
    return;
  }

  const record = db
    .prepare('SELECT id, driver_id, status FROM expense_records WHERE id = ?')
    .get(id) as { id: number; driver_id: number; status: string } | undefined;

  if (!record || record.driver_id !== user.id) {
    res.status(404).json({ error: '找不到該報銷紀錄' });
    return;
  }

  if (record.status !== 'PENDING_MATCH' && record.status !== 'PENDING_APPROVAL') {
    res.status(400).json({ error: '僅限「待匹配」或「待審批」狀態的報銷單可撤回' });
    return;
  }

  db.prepare(
    `UPDATE expense_records
     SET status = 'WITHDRAWN', updated_at = datetime('now', 'localtime')
     WHERE id = ?`
  ).run(id);

  const updated = db
    .prepare(
      `SELECT e.*, a.display_name AS reviewer_name
       FROM expense_records e
       LEFT JOIN admin_users a ON e.reviewed_by = a.id
       WHERE e.id = ?`
    )
    .get(id);
  res.json({ expense: updated });
});

export default router;
