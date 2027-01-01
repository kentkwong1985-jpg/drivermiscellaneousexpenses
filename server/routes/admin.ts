import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { authenticate, requireAdminUser, requireSuperAdmin, type AuthenticatedRequest } from '../auth.ts';
import {
  db,
  isWaybillMatchRequired,
  normalizeDriverCode,
  normalizeWaybillNo,
  setWaybillMatchRequired,
  UPLOADS_DIR,
} from '../db.ts';
import { getImageRetentionDays, runImageRetentionCleanup } from '../jobs/imageRetention.ts';

const router = Router();
const spreadsheetUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

router.use(authenticate, requireAdminUser);

router.get('/stats', (_req, res) => {
  const counts = db
    .prepare(
      `SELECT
        COUNT(*) AS total_count,
        SUM(CASE WHEN status = 'PENDING_MATCH' THEN 1 ELSE 0 END) AS pending_match_count,
        SUM(CASE WHEN status = 'PENDING_APPROVAL' THEN 1 ELSE 0 END) AS pending_approval_count,
        SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) AS approved_count,
        SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected_count,
        COALESCE(SUM(CASE WHEN status = 'APPROVED' THEN approved_amount ELSE 0 END), 0) AS total_approved_amount,
        COALESCE(SUM(CASE WHEN status = 'PENDING_APPROVAL' THEN applied_amount ELSE 0 END), 0) AS pending_approval_amount
      FROM expense_records`
    )
    .get();

  const driverStats = db
    .prepare(
      `SELECT
        COUNT(*) AS total_drivers,
        SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) AS active_drivers
      FROM drivers`
    )
    .get();

  const waybillStats = db
    .prepare('SELECT COUNT(*) AS total_waybills FROM imported_waybills')
    .get();

  res.json({
    expenses: counts,
    drivers: driverStats,
    waybills: waybillStats,
  });
});

router.get('/expenses', (req, res) => {
  const tab = typeof req.query.tab === 'string' ? req.query.tab.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const waybillNo = typeof req.query.waybill_no === 'string' ? req.query.waybill_no.trim() : '';
  const driverQ = typeof req.query.driver_q === 'string' ? req.query.driver_q.trim() : '';
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const startDate = typeof req.query.start_date === 'string' ? req.query.start_date.trim() : '';
  const endDate = typeof req.query.end_date === 'string' ? req.query.end_date.trim() : '';

  const requireMatch = isWaybillMatchRequired();
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (tab === 'approval') {
    const allowedApprovalStatuses = ['PENDING_APPROVAL', 'APPROVED', 'REJECTED'];
    if (status === 'PENDING_APPROVAL') {
      if (requireMatch) {
        conditions.push("e.status = 'PENDING_APPROVAL'");
      } else {
        conditions.push("e.status IN ('PENDING_APPROVAL', 'PENDING_MATCH')");
      }
    } else if (status && allowedApprovalStatuses.includes(status)) {
      conditions.push('e.status = ?');
      params.push(status);
    } else if (requireMatch) {
      conditions.push("e.status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')");
    } else {
      conditions.push("e.status IN ('PENDING_MATCH', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED')");
    }
  } else if (tab === 'unmatched') {
    if (requireMatch) {
      conditions.push("e.status = 'PENDING_MATCH'");
    } else {
      conditions.push("e.matched_at IS NULL AND e.status IN ('PENDING_MATCH', 'PENDING_APPROVAL')");
    }
  } else {
    const validStatuses = ['PENDING_MATCH', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'WITHDRAWN'];
    if (status && validStatuses.includes(status)) {
      conditions.push('e.status = ?');
      params.push(status);
    }
  }

  if (waybillNo) {
    conditions.push('UPPER(e.waybill_no) LIKE UPPER(?)');
    params.push(`%${waybillNo}%`);
  }

  if (driverQ) {
    conditions.push('(UPPER(d.driver_code) LIKE UPPER(?) OR d.name LIKE ?)');
    params.push(`%${driverQ}%`, `%${driverQ}%`);
  }

  if (query) {
    const likePattern = `%${query}%`;
    conditions.push('(UPPER(e.waybill_no) LIKE UPPER(?) OR UPPER(d.driver_code) LIKE UPPER(?) OR d.name LIKE ? OR e.expense_type LIKE ?)');
    params.push(likePattern, likePattern, likePattern, likePattern);
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    conditions.push('e.expense_date >= ?');
    params.push(startDate);
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    conditions.push('e.expense_date <= ?');
    params.push(endDate);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT
        e.*,
        d.driver_code,
        d.name AS driver_name,
        d.username AS driver_username,
        a.display_name AS reviewer_name,
        CASE
          WHEN e.waybill_no != '' THEN (
            SELECT COUNT(*)
            FROM expense_records e2
            WHERE e2.waybill_no = e.waybill_no AND e2.status != 'WITHDRAWN'
          )
          ELSE 0
        END AS waybill_active_count,
        CAST(MAX(0, julianday('now', 'localtime') - julianday(e.created_at)) AS INTEGER) AS waiting_days
      FROM expense_records e
      JOIN drivers d ON e.driver_id = d.id
      LEFT JOIN admin_users a ON e.reviewed_by = a.id
      ${whereClause}
      ORDER BY
        CASE e.status
          WHEN 'PENDING_APPROVAL' THEN 1
          WHEN 'PENDING_MATCH' THEN 2
          ELSE 3
        END,
        e.created_at DESC,
        e.id DESC`
    )
    .all(...params);

  res.json({ expenses: rows, require_waybill_match: requireMatch });
});

router.get('/expenses/export-preview', (req, res) => {
  const startDate = typeof req.query.start_date === 'string' ? req.query.start_date.trim() : '';
  const endDate = typeof req.query.end_date === 'string' ? req.query.end_date.trim() : '';
  const driverIdRaw = typeof req.query.driver_id === 'string' ? req.query.driver_id.trim() : '';
  const onlyApproved = req.query.only_approved !== 'false';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';

  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    res.status(400).json({ error: '請選擇有效的費用發生日起訖區間 (YYYY-MM-DD)' });
    return;
  }

  if (startDate > endDate) {
    res.status(400).json({ error: '起始日期不可晚於結束日期' });
    return;
  }

  const baseConditions: string[] = ['e.expense_date >= ?', 'e.expense_date <= ?'];
  const baseParams: Array<string | number> = [startDate, endDate];

  const driverId = Number(driverIdRaw);
  if (driverIdRaw && Number.isInteger(driverId) && driverId > 0) {
    baseConditions.push('e.driver_id = ?');
    baseParams.push(driverId);
  }

  const baseWhere = `WHERE ${baseConditions.join(' AND ')}`;

  // 關帳防漏警示 counts within the selected expense_date range
  const warningRow = db
    .prepare(
      `SELECT
        SUM(CASE WHEN e.status = 'PENDING_APPROVAL' THEN 1 ELSE 0 END) AS pending_approval_count,
        SUM(CASE WHEN e.status = 'PENDING_MATCH' THEN 1 ELSE 0 END) AS pending_match_count
       FROM expense_records e
       ${baseWhere}`
    )
    .get(...baseParams) as { pending_approval_count: number | null; pending_match_count: number | null };

  // Sheet 1: 月結匯總表 (strictly aggregates APPROVED records in the date range)
  const summaryRows = db
    .prepare(
      `SELECT
        d.id AS driver_id,
        d.driver_code,
        d.name AS driver_name,
        COUNT(*) AS approved_count,
        COALESCE(SUM(e.applied_amount), 0) AS total_applied_amount,
        COALESCE(SUM(e.approved_amount), 0) AS total_approved_amount
       FROM expense_records e
       JOIN drivers d ON e.driver_id = d.id
       ${baseWhere} AND e.status = 'APPROVED'
       GROUP BY d.id, d.driver_code, d.name
       ORDER BY d.driver_code ASC`
    )
    .all(...baseParams);

  // Sheet 2: 雜費明細表
  const detailConditions = [...baseConditions];
  const detailParams = [...baseParams];
  const validStatuses = ['PENDING_MATCH', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'WITHDRAWN'];

  if (onlyApproved) {
    detailConditions.push("e.status = 'APPROVED'");
  } else if (status && validStatuses.includes(status)) {
    detailConditions.push('e.status = ?');
    detailParams.push(status);
  }

  const detailWhere = `WHERE ${detailConditions.join(' AND ')}`;
  const detailRows = db
    .prepare(
      `SELECT
        e.id,
        e.waybill_no,
        d.driver_code,
        d.name AS driver_name,
        e.expense_date,
        e.created_at,
        e.expense_type,
        e.applied_amount,
        e.approved_amount,
        e.status,
        e.driver_remark,
        a.display_name AS reviewer_name,
        e.reviewed_at,
        e.review_remark,
        e.image_urls,
        e.image_purged
       FROM expense_records e
       JOIN drivers d ON e.driver_id = d.id
       LEFT JOIN admin_users a ON e.reviewed_by = a.id
       ${detailWhere}
       ORDER BY e.expense_date ASC, e.id ASC`
    )
    .all(...detailParams);

  res.json({
    warningCounts: {
      pendingApproval: warningRow?.pending_approval_count || 0,
      pendingMatch: warningRow?.pending_match_count || 0,
    },
    summaryRows,
    detailRows,
  });
});

router.post('/expenses/:id/review', (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: '無效的報銷單編號' });
    return;
  }

  const action = req.body?.action;
  const reviewRemark = typeof req.body?.review_remark === 'string' ? req.body.review_remark.trim() : '';
  const rawApprovedAmount = req.body?.approved_amount;

  if (
    action !== 'APPROVE_DIRECT' &&
    action !== 'APPROVE_MODIFIED' &&
    action !== 'APPROVE' &&
    action !== 'REJECT'
  ) {
    res.status(400).json({ error: '無效的審批操作' });
    return;
  }

  const record = db
    .prepare('SELECT id, applied_amount, status FROM expense_records WHERE id = ?')
    .get(id) as { id: number; applied_amount: number; status: string } | undefined;

  if (!record) {
    res.status(404).json({ error: '找不到該報銷紀錄' });
    return;
  }

  const requireMatch = isWaybillMatchRequired();
  const canReview =
    record.status === 'PENDING_APPROVAL' ||
    (!requireMatch && record.status === 'PENDING_MATCH');

  if (!canReview) {
    res.status(400).json({
      error: requireMatch
        ? '僅限「待審批」狀態的報銷單可進行審批，已審批或未匹配紀錄不可修改'
        : '僅限「待審批」狀態的報銷單可進行審批，已審批紀錄不可修改',
    });
    return;
  }

  if (action === 'APPROVE_DIRECT') {
    db.prepare(
      `UPDATE expense_records
       SET status = 'APPROVED',
           approved_amount = ?,
           reviewed_by = ?,
           reviewed_at = datetime('now', 'localtime'),
           review_remark = ?,
           updated_at = datetime('now', 'localtime')
       WHERE id = ?`
    ).run(record.applied_amount, req.user!.id, reviewRemark, id);
  } else if (action === 'APPROVE_MODIFIED' || action === 'APPROVE') {
    const approvedAmount =
      rawApprovedAmount === undefined || rawApprovedAmount === null || rawApprovedAmount === ''
        ? record.applied_amount
        : Number(rawApprovedAmount);

    if (!Number.isFinite(approvedAmount) || approvedAmount <= 0) {
      res.status(400).json({ error: '修改後的核准金額必須大於 0' });
      return;
    }

    const rounded = Math.round(approvedAmount * 100) / 100;
    if (Math.abs(rounded - approvedAmount) > 0.0001) {
      res.status(400).json({ error: '核准金額最多小數點後兩位' });
      return;
    }

    if (action === 'APPROVE_MODIFIED' && !reviewRemark) {
      res.status(400).json({ error: '修改金額並通過時，必須填寫修改原因' });
      return;
    }

    db.prepare(
      `UPDATE expense_records
       SET status = 'APPROVED',
           approved_amount = ?,
           reviewed_by = ?,
           reviewed_at = datetime('now', 'localtime'),
           review_remark = ?,
           updated_at = datetime('now', 'localtime')
       WHERE id = ?`
    ).run(rounded, req.user!.id, reviewRemark, id);
  } else {
    if (!reviewRemark) {
      res.status(400).json({ error: '拒絕報銷單時必須填寫拒絕原因' });
      return;
    }

    db.prepare(
      `UPDATE expense_records
       SET status = 'REJECTED',
           approved_amount = 0,
           reviewed_by = ?,
           reviewed_at = datetime('now', 'localtime'),
           review_remark = ?,
           updated_at = datetime('now', 'localtime')
       WHERE id = ?`
    ).run(req.user!.id, reviewRemark, id);
  }

  const updated = db
    .prepare(
      `SELECT e.*, d.driver_code, d.name AS driver_name, a.display_name AS reviewer_name,
        CASE
          WHEN e.waybill_no != '' THEN (
            SELECT COUNT(*)
            FROM expense_records e2
            WHERE e2.waybill_no = e.waybill_no AND e2.status != 'WITHDRAWN'
          )
          ELSE 0
        END AS waybill_active_count
       FROM expense_records e
       JOIN drivers d ON e.driver_id = d.id
       LEFT JOIN admin_users a ON e.reviewed_by = a.id
       WHERE e.id = ?`
    )
    .get(id);

  res.json({ expense: updated });
});

router.post('/expenses/:id/purge-images', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: '無效的報銷單編號' });
    return;
  }

  const record = db
    .prepare('SELECT id, image_urls, image_purged FROM expense_records WHERE id = ?')
    .get(id) as { id: number; image_urls: string; image_purged: number } | undefined;

  if (!record) {
    res.status(404).json({ error: '找不到該報銷紀錄' });
    return;
  }

  let urls: string[] = [];
  try {
    urls = JSON.parse(record.image_urls || '[]');
  } catch {
    urls = [];
  }

  for (const url of urls) {
    if (typeof url !== 'string') continue;
    const filename = path.basename(url);
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  }

  db.prepare(
    `UPDATE expense_records
     SET image_urls = '[]',
         image_purged = 1,
         image_purged_at = datetime('now', 'localtime'),
         updated_at = datetime('now', 'localtime')
     WHERE id = ?`
  ).run(id);

  res.json({ message: '已清理該筆報銷單的憑證圖片檔案' });
});

router.get('/system/config', (_req, res) => {
  res.json({
    require_waybill_match: isWaybillMatchRequired(),
  });
});

router.patch('/system/config', requireSuperAdmin, (req, res) => {
  if (typeof req.body?.require_waybill_match !== 'boolean') {
    res.status(400).json({ error: '請提供有效的運單配對設定（布林值）' });
    return;
  }

  const required = req.body.require_waybill_match;
  const unlockPendingMatch = req.body?.unlock_pending_match === true;

  const applyConfig = db.transaction(() => {
    setWaybillMatchRequired(required);
    let unlockedCount = 0;
    if (!required && unlockPendingMatch) {
      const unlockRes = db
        .prepare(
          `UPDATE expense_records
           SET status = 'PENDING_APPROVAL',
               updated_at = datetime('now', 'localtime')
           WHERE status = 'PENDING_MATCH'`
        )
        .run();
      unlockedCount = unlockRes.changes;
    }
    return unlockedCount;
  });

  const unlockedCount = applyConfig();
  res.json({
    require_waybill_match: required,
    unlocked_count: unlockedCount,
  });
});

router.get('/system/retention-config', requireSuperAdmin, (_req, res) => {
  const retentionDays = getImageRetentionDays();
  const expiredPendingCount = (
    db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM expense_records
         WHERE image_purged = 0
           AND datetime(created_at) <= datetime('now', 'localtime', ?)`
      )
      .get(`-${retentionDays} days`) as { count: number }
  ).count;

  res.json({
    retentionDays,
    expiredPendingCount,
  });
});

router.post('/system/purge-expired-images', requireSuperAdmin, (req, res) => {
  const customDaysRaw = req.body?.retentionDays;
  const customDays =
    customDaysRaw !== undefined && customDaysRaw !== null && customDaysRaw !== ''
      ? Number(customDaysRaw)
      : undefined;

  if (customDays !== undefined && (!Number.isFinite(customDays) || customDays < 0)) {
    res.status(400).json({ error: '保留天數必須為大於或等於 0 的數字' });
    return;
  }

  const result = runImageRetentionCleanup(customDays);
  res.json(result);
});

router.get('/waybills/batches', (_req, res) => {
  const batches = db
    .prepare(
      `SELECT b.*, a.display_name AS imported_by_name
       FROM import_batches b
       LEFT JOIN admin_users a ON b.imported_by = a.id
       ORDER BY b.created_at DESC, b.id DESC
       LIMIT 50`
    )
    .all();

  res.json({ batches });
});

router.get('/waybills', (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  let waybills;
  if (query) {
    const like = `%${query}%`;
    waybills = db
      .prepare(
        `SELECT w.*, b.filename
         FROM imported_waybills w
         LEFT JOIN import_batches b ON w.import_batch_id = b.id
         WHERE UPPER(w.driver_code) LIKE UPPER(?) OR UPPER(w.waybill_no) LIKE UPPER(?)
         ORDER BY w.id DESC
         LIMIT 200`
      )
      .all(like, like);
  } else {
    waybills = db
      .prepare(
        `SELECT w.*, b.filename
         FROM imported_waybills w
         LEFT JOIN import_batches b ON w.import_batch_id = b.id
         ORDER BY w.id DESC
         LIMIT 200`
      )
      .all();
  }
  res.json({ waybills });
});

interface WaybillInputRow {
  driver_code: string;
  waybill_no: string;
}

function isHeaderCell(val: string, candidates: RegExp): boolean {
  return candidates.test(val.replace(/\s+/g, ''));
}

function parseSpreadsheetMatrix(matrix: unknown[][]): WaybillInputRow[] {
  const nonEmptyRows = matrix.filter(
    (row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim().length > 0)
  );
  if (nonEmptyRows.length === 0) return [];

  let driverColIdx = 0;
  let waybillColIdx = -1;
  let startIdx = 0;

  const firstRow = nonEmptyRows[0].map((c) => String(c ?? '').trim());
  const driverHeaderRe = /^(driver_code|drivercode|工號|司機工號)$/i;
  const waybillHeaderRe = /^(waybill_no|waybillno|waybill|配送單號|運單號|運單)$/i;

  const detectedDriverCol = firstRow.findIndex((c) => isHeaderCell(c, driverHeaderRe));
  const detectedWaybillCol = firstRow.findIndex((c) => isHeaderCell(c, waybillHeaderRe));

  if (detectedDriverCol !== -1 || detectedWaybillCol !== -1) {
    driverColIdx = detectedDriverCol !== -1 ? detectedDriverCol : 0;
    waybillColIdx = detectedWaybillCol !== -1 ? detectedWaybillCol : firstRow.length >= 3 ? 2 : 1;
    startIdx = 1;
  } else {
    driverColIdx = 0;
    waybillColIdx = firstRow.length >= 3 ? 2 : 1;
  }

  const rows: WaybillInputRow[] = [];
  for (let i = startIdx; i < nonEmptyRows.length; i++) {
    const r = nonEmptyRows[i];
    const driverCode = normalizeDriverCode(String(r[driverColIdx] ?? ''));
    const waybillNo = normalizeWaybillNo(String(r[waybillColIdx] ?? ''));
    rows.push({ driver_code: driverCode, waybill_no: waybillNo });
  }
  return rows;
}

function parseCsvText(text: string): WaybillInputRow[] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const matrix = lines.map((line) =>
    line.split(/[,;\t]/).map((p) => p.replace(/^["']|["']$/g, '').trim())
  );
  return parseSpreadsheetMatrix(matrix);
}

router.post('/waybills/import', spreadsheetUpload.single('file'), (req: AuthenticatedRequest, res) => {
  let filename = '手動批次導入';
  let rows: WaybillInputRow[] = [];

  if (req.file) {
    filename = req.file.originalname || 'waybills.xlsx';
    const ext = path.extname(filename).toLowerCase();
    try {
      if (ext === '.csv' || ext === '.txt') {
        const text = req.file.buffer.toString('utf8');
        rows = parseCsvText(text);
      } else if (ext === '.xlsx' || ext === '.xls') {
        const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
        const firstSheetName = workbook.SheetNames[0];
        if (firstSheetName) {
          const sheet = workbook.Sheets[firstSheetName];
          const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
          rows = parseSpreadsheetMatrix(matrix);
        }
      } else {
        res.status(400).json({ error: '僅支援 .xlsx、.xls 或 .csv 檔案格式' });
        return;
      }
    } catch {
      res.status(400).json({ error: '無法解析上傳的檔案，請確認格式是否為有效的 Excel 或 CSV 檔' });
      return;
    }
  } else if (Array.isArray(req.body?.rows)) {
    filename =
      typeof req.body?.filename === 'string' && req.body.filename.trim()
        ? req.body.filename.trim()
        : '手動批次貼上';
    rows = req.body.rows.map((item: { driver_code?: string; waybill_no?: string }) => ({
      driver_code: normalizeDriverCode(item?.driver_code || ''),
      waybill_no: normalizeWaybillNo(item?.waybill_no || ''),
    }));
  } else if (typeof req.body?.rawText === 'string') {
    filename = '文字貼上導入';
    rows = parseCsvText(req.body.rawText);
  }

  if (rows.length === 0) {
    res.status(400).json({ error: '檔案中未包含任何可解析的資料列' });
    return;
  }

  const runImport = db.transaction(() => {
    const driverRows = db.prepare('SELECT driver_code FROM drivers').all() as Array<{ driver_code: string }>;
    const validDriverCodes = new Set(driverRows.map((d) => normalizeDriverCode(d.driver_code)));

    const batchResult = db
      .prepare(
        `INSERT INTO import_batches (filename, imported_by, total_rows, success_rows, matched_expense_count)
         VALUES (?, ?, ?, 0, 0)`
      )
      .run(filename, req.user!.id, rows.length);

    const batchId = Number(batchResult.lastInsertRowid);
    const insertWaybill = db.prepare(
      'INSERT OR IGNORE INTO imported_waybills (driver_code, waybill_no, import_batch_id) VALUES (?, ?, ?)'
    );

    let successRows = 0;
    let skippedRows = 0;

    for (const row of rows) {
      if (!row.driver_code || !row.waybill_no || !validDriverCodes.has(row.driver_code)) {
        skippedRows += 1;
        continue;
      }
      const insertRes = insertWaybill.run(row.driver_code, row.waybill_no, batchId);
      if (insertRes.changes > 0) {
        successRows += 1;
      } else {
        skippedRows += 1;
      }
    }

    const matchPendingRes = db
      .prepare(
        `UPDATE expense_records
         SET status = 'PENDING_APPROVAL',
             matched_at = datetime('now', 'localtime'),
             updated_at = datetime('now', 'localtime')
         WHERE status = 'PENDING_MATCH'
           AND waybill_no != ''
           AND EXISTS (
             SELECT 1
             FROM drivers d
             JOIN imported_waybills w ON w.driver_code = d.driver_code
             WHERE d.id = expense_records.driver_id
               AND w.waybill_no = expense_records.waybill_no
           )`
      )
      .run();

    const matchApprovalRes = db
      .prepare(
        `UPDATE expense_records
         SET matched_at = datetime('now', 'localtime'),
             updated_at = datetime('now', 'localtime')
         WHERE status = 'PENDING_APPROVAL'
           AND matched_at IS NULL
           AND waybill_no != ''
           AND EXISTS (
             SELECT 1
             FROM drivers d
             JOIN imported_waybills w ON w.driver_code = d.driver_code
             WHERE d.id = expense_records.driver_id
               AND w.waybill_no = expense_records.waybill_no
           )`
      )
      .run();

    const matchedExpenseCount = matchPendingRes.changes + matchApprovalRes.changes;

    db.prepare(
      `UPDATE import_batches
       SET success_rows = ?, matched_expense_count = ?
       WHERE id = ?`
    ).run(successRows, matchedExpenseCount, batchId);

    const batch = db
      .prepare(
        `SELECT b.*, a.display_name AS imported_by_name
         FROM import_batches b
         LEFT JOIN admin_users a ON b.imported_by = a.id
         WHERE b.id = ?`
      )
      .get(batchId);

    return {
      batch,
      total_rows: rows.length,
      success_rows: successRows,
      skipped_rows: skippedRows,
      matched_expense_count: matchedExpenseCount,
    };
  });

  const summary = runImport();
  res.status(201).json(summary);
});

router.get('/drivers', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  let drivers;
  if (q) {
    const like = `%${q}%`;
    drivers = db
      .prepare(
        `SELECT d.id, d.driver_code, d.name, d.username, d.status, d.created_at,
          (SELECT COUNT(*) FROM expense_records e WHERE e.driver_id = d.id) AS expense_count
         FROM drivers d
         WHERE UPPER(d.driver_code) LIKE UPPER(?) OR d.name LIKE ? OR LOWER(d.username) LIKE LOWER(?)
         ORDER BY d.id ASC`
      )
      .all(like, like, like);
  } else {
    drivers = db
      .prepare(
        `SELECT d.id, d.driver_code, d.name, d.username, d.status, d.created_at,
          (SELECT COUNT(*) FROM expense_records e WHERE e.driver_id = d.id) AS expense_count
         FROM drivers d
         ORDER BY d.id ASC`
      )
      .all();
  }
  res.json({ drivers });
});

router.post('/drivers', (req, res) => {
  const driverCode = normalizeDriverCode(typeof req.body?.driver_code === 'string' ? req.body.driver_code : '');
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!driverCode || !name || !username || !password) {
    res.status(400).json({ error: '司機工號、姓名、登入用戶名與密碼皆為必填欄位' });
    return;
  }

  if (password.length < 6) {
    res.status(400).json({ error: '密碼長度至少需 6 個字元' });
    return;
  }

  const dupCode = db.prepare('SELECT id FROM drivers WHERE driver_code = ?').get(driverCode);
  if (dupCode) {
    res.status(409).json({ error: '司機工號已存在，請使用其他工號' });
    return;
  }
  const dupName = db.prepare('SELECT id FROM drivers WHERE name = ?').get(name);
  if (dupName) {
    res.status(409).json({ error: '司機姓名已存在，不可與現有司機重複' });
    return;
  }
  const dupUser = db.prepare('SELECT id FROM drivers WHERE username = ?').get(username);
  if (dupUser) {
    res.status(409).json({ error: '登入用戶名已存在，請使用其他帳號' });
    return;
  }

  const hash = bcrypt.hashSync(password, 10);
  const result = db
    .prepare(
      `INSERT INTO drivers (driver_code, name, username, password_hash, status)
       VALUES (?, ?, ?, ?, 'ACTIVE')`
    )
    .run(driverCode, name, username, hash);

  const created = db
    .prepare('SELECT id, driver_code, name, username, status, created_at FROM drivers WHERE id = ?')
    .get(result.lastInsertRowid);
  res.status(201).json({ driver: created });
});

router.patch('/drivers/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: '無效的司機編號' });
    return;
  }

  const existing = db
    .prepare('SELECT id, driver_code, name, username, status FROM drivers WHERE id = ?')
    .get(id) as { id: number; driver_code: string; name: string; username: string; status: string } | undefined;

  if (!existing) {
    res.status(404).json({ error: '找不到該司機帳號' });
    return;
  }

  const nextDriverCode =
    typeof req.body?.driver_code === 'string' && req.body.driver_code.trim()
      ? normalizeDriverCode(req.body.driver_code)
      : existing.driver_code;

  const nextName =
    typeof req.body?.name === 'string' && req.body.name.trim()
      ? req.body.name.trim()
      : existing.name;

  if (nextDriverCode !== existing.driver_code) {
    const dupCode = db
      .prepare('SELECT id FROM drivers WHERE driver_code = ? AND id != ?')
      .get(nextDriverCode, id);
    if (dupCode) {
      res.status(409).json({ error: '司機工號不可與現有紀錄重複' });
      return;
    }
  }

  if (nextName !== existing.name) {
    const dupName = db
      .prepare('SELECT id FROM drivers WHERE name = ? AND id != ?')
      .get(nextName, id);
    if (dupName) {
      res.status(409).json({ error: '司機姓名不可與現有紀錄重複' });
      return;
    }
  }

  if (typeof req.body?.password === 'string' && req.body.password.length > 0 && req.body.password.length < 6) {
    res.status(400).json({ error: '重設密碼長度至少需 6 個字元' });
    return;
  }

  const applyUpdate = db.transaction(() => {
    if (nextDriverCode !== existing.driver_code) {
      db.prepare('UPDATE drivers SET driver_code = ? WHERE id = ?').run(nextDriverCode, id);
      db.prepare('UPDATE OR IGNORE imported_waybills SET driver_code = ? WHERE driver_code = ?').run(
        nextDriverCode,
        existing.driver_code
      );
    }

    if (nextName !== existing.name) {
      db.prepare('UPDATE drivers SET name = ? WHERE id = ?').run(nextName, id);
    }

    if (req.body?.status === 'ACTIVE' || req.body?.status === 'DISABLED') {
      db.prepare('UPDATE drivers SET status = ? WHERE id = ?').run(req.body.status, id);
    }

    if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
      const hash = bcrypt.hashSync(req.body.password, 10);
      db.prepare('UPDATE drivers SET password_hash = ? WHERE id = ?').run(hash, id);
    }
  });

  applyUpdate();

  const updated = db
    .prepare(
      `SELECT d.id, d.driver_code, d.name, d.username, d.status, d.created_at,
        (SELECT COUNT(*) FROM expense_records e WHERE e.driver_id = d.id) AS expense_count
       FROM drivers d WHERE d.id = ?`
    )
    .get(id);
  res.json({ driver: updated });
});

router.get('/users', requireSuperAdmin, (_req, res) => {
  const users = db
    .prepare('SELECT id, display_name, username, role, status, created_at FROM admin_users ORDER BY id ASC')
    .all();
  res.json({ users });
});

router.post('/users', requireSuperAdmin, (req, res) => {
  const displayName = typeof req.body?.display_name === 'string' ? req.body.display_name.trim() : '';
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const role = req.body?.role === 'ADMIN' ? 'ADMIN' : req.body?.role === 'REVIEWER' ? 'REVIEWER' : '';

  if (!displayName || !username || !password || !role) {
    res.status(400).json({ error: '請填寫完整的使用者姓名、帳號、密碼與角色' });
    return;
  }

  if (password.length < 6) {
    res.status(400).json({ error: '密碼長度至少需 6 個字元' });
    return;
  }

  const hash = bcrypt.hashSync(password, 10);
  try {
    const result = db
      .prepare(
        `INSERT INTO admin_users (display_name, username, password_hash, role, status)
         VALUES (?, ?, ?, ?, 'ACTIVE')`
      )
      .run(displayName, username, hash, role);

    const created = db
      .prepare('SELECT id, display_name, username, role, status, created_at FROM admin_users WHERE id = ?')
      .get(result.lastInsertRowid);
    res.status(201).json({ user: created });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: '後台登入用戶名已存在' });
      return;
    }
    throw err;
  }
});

router.patch('/users/:id', requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: '無效的用戶編號' });
    return;
  }

  const existing = db.prepare('SELECT id FROM admin_users WHERE id = ?').get(id);
  if (!existing) {
    res.status(404).json({ error: '找不到該後台用戶' });
    return;
  }

  if (req.body?.status === 'ACTIVE' || req.body?.status === 'DISABLED') {
    if (id === req.user!.id && req.body.status === 'DISABLED') {
      res.status(400).json({ error: '無法停用目前登入中的自己的帳號' });
      return;
    }
    db.prepare('UPDATE admin_users SET status = ? WHERE id = ?').run(req.body.status, id);
  }

  if (req.body?.role === 'ADMIN' || req.body?.role === 'REVIEWER') {
    if (id === req.user!.id && req.body.role !== 'ADMIN') {
      res.status(400).json({ error: '無法降級目前登入中的自己的管理員權限' });
      return;
    }
    db.prepare('UPDATE admin_users SET role = ? WHERE id = ?').run(req.body.role, id);
  }

  if (typeof req.body?.display_name === 'string' && req.body.display_name.trim()) {
    db.prepare('UPDATE admin_users SET display_name = ? WHERE id = ?').run(req.body.display_name.trim(), id);
  }

  if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
    if (req.body.password.length < 6) {
      res.status(400).json({ error: '重設密碼長度至少需 6 個字元' });
      return;
    }
    const hash = bcrypt.hashSync(req.body.password, 10);
    db.prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?').run(hash, id);
  }

  const updated = db
    .prepare('SELECT id, display_name, username, role, status, created_at FROM admin_users WHERE id = ?')
    .get(id);
  res.json({ user: updated });
});

export default router;
