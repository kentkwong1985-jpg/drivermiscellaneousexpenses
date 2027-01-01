export type AccountStatus = 'ACTIVE' | 'DISABLED';
export type AdminRole = 'ADMIN' | 'REVIEWER';
export type ExpenseStatus =
  | 'PENDING_MATCH'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'WITHDRAWN';

export interface DriverUser {
  id: number;
  userType: 'DRIVER';
  driver_code: string;
  name: string;
  username: string;
  status: AccountStatus;
}

export interface AdminUser {
  id: number;
  userType: 'ADMIN_USER';
  display_name: string;
  username: string;
  role: AdminRole;
  status: AccountStatus;
}

export type CurrentUser = DriverUser | AdminUser;

export interface ExpenseRecord {
  id: number;
  driver_id: number;
  driver_code?: string;
  driver_name?: string;
  driver_username?: string;
  waybill_no: string;
  expense_type: string;
  expense_date: string;
  applied_amount: number;
  approved_amount: number | null;
  driver_remark: string;
  image_urls: string;
  image_purged: number;
  image_purged_at: string | null;
  status: ExpenseStatus;
  matched_at: string | null;
  reviewed_by: number | null;
  reviewer_name?: string | null;
  reviewed_at: string | null;
  review_remark: string | null;
  created_at: string;
  updated_at: string;
  waybill_active_count?: number;
  waiting_days?: number;
}

export interface ExportSummaryRow {
  driver_id: number;
  driver_code: string;
  driver_name: string;
  approved_count: number;
  total_applied_amount: number;
  total_approved_amount: number;
}

export interface ExportDetailRow {
  id: number;
  waybill_no: string;
  driver_code: string;
  driver_name: string;
  expense_date: string;
  created_at: string;
  expense_type: string;
  applied_amount: number;
  approved_amount: number | null;
  status: ExpenseStatus;
  driver_remark: string;
  reviewer_name: string | null;
  reviewed_at: string | null;
  review_remark: string | null;
  image_urls: string;
  image_purged: number;
}

export interface ExportPreviewResponse {
  warningCounts: {
    pendingApproval: number;
    pendingMatch: number;
  };
  summaryRows: ExportSummaryRow[];
  detailRows: ExportDetailRow[];
}

export interface RetentionConfigResponse {
  retentionDays: number;
  expiredPendingCount: number;
}

export interface RetentionCleanupResponse {
  retentionDays: number;
  matchedRecords: number;
  purgedRecords: number;
  deletedFiles: number;
}

export interface SystemConfigResponse {
  require_waybill_match: boolean;
  unlocked_count?: number;
}

export interface DriverAccountRow {
  id: number;
  driver_code: string;
  name: string;
  username: string;
  status: AccountStatus;
  created_at: string;
  expense_count?: number;
}

export interface AdminUserRow {
  id: number;
  display_name: string;
  username: string;
  role: AdminRole;
  status: AccountStatus;
  created_at: string;
}

export interface ImportBatch {
  id: number;
  filename: string;
  imported_by: number;
  imported_by_name?: string;
  total_rows: number;
  success_rows: number;
  matched_expense_count: number;
  created_at: string;
}

export interface ImportedWaybill {
  id: number;
  driver_code: string;
  waybill_no: string;
  import_batch_id: number;
  filename?: string;
  created_at: string;
}

export interface AdminStats {
  expenses: {
    total_count: number;
    pending_match_count: number;
    pending_approval_count: number;
    approved_count: number;
    rejected_count: number;
    total_approved_amount: number;
    pending_approval_amount: number;
  };
  drivers: {
    total_drivers: number;
    active_drivers: number;
  };
  waybills: {
    total_waybills: number;
  };
}

export const EXPENSE_TYPES = [
  '停車費',
  '過路費',
  '搬運費',
  '油費/充電費',
  '其他',
] as const;

export const STATUS_META: Record<
  ExpenseStatus,
  { label: string; textClass: string; bgClass: string }
> = {
  PENDING_MATCH: {
    label: '待匹配',
    textClass: 'text-amber-700',
    bgClass: 'bg-amber-50',
  },
  PENDING_APPROVAL: {
    label: '待審批',
    textClass: 'text-blue-700',
    bgClass: 'bg-blue-50',
  },
  APPROVED: {
    label: '已通過',
    textClass: 'text-emerald-700',
    bgClass: 'bg-emerald-50',
  },
  REJECTED: {
    label: '已拒絕',
    textClass: 'text-rose-700',
    bgClass: 'bg-rose-50',
  },
  WITHDRAWN: {
    label: '已撤回',
    textClass: 'text-slate-600',
    bgClass: 'bg-slate-100',
  },
};

export function parseImageUrls(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === 'string') : [];
  } catch {
    return [];
  }
}

export function formatCurrency(amount: number | null | undefined): string {
  const num = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('zh-HK', {
    style: 'currency',
    currency: 'HKD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(num);
}
