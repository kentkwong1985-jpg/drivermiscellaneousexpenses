import type {
  AdminRole,
  AdminStats,
  AdminUser,
  AdminUserRow,
  AccountStatus,
  CurrentUser,
  DriverAccountRow,
  DriverUser,
  ExpenseRecord,
  ExportPreviewResponse,
  ImportBatch,
  ImportedWaybill,
  RetentionCleanupResponse,
  RetentionConfigResponse,
  SystemConfigResponse,
} from '../types';

let memoryToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, { ...options, headers });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    if (response.status === 401 && memoryToken && onUnauthorizedHandler) {
      onUnauthorizedHandler();
    }
    throw new ApiError(data?.error || '請求失敗，請稍後再試', response.status);
  }

  return data as T;
}

export const api = {
  driverLogin: (username: string, password: string) =>
    request<{ token: string; user: DriverUser }>('/api/auth/driver/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  adminLogin: (username: string, password: string) =>
    request<{ token: string; user: AdminUser }>('/api/auth/admin/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  getMe: () => request<{ user: CurrentUser }>('/api/auth/me'),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ message: string }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  driverGetConfig: () => request<SystemConfigResponse>('/api/driver/config'),

  driverCheckWaybill: (waybillNo: string, excludeId?: number) => {
    const params = new URLSearchParams({ waybill_no: waybillNo });
    if (excludeId) params.set('exclude_id', String(excludeId));
    return request<{ waybill_no: string; exists: boolean; count: number }>(
      `/api/driver/expenses/check-waybill?${params.toString()}`
    );
  },

  driverGetExpenses: (status?: string) => {
    const params = status && status !== 'ALL' ? `?status=${encodeURIComponent(status)}` : '';
    return request<{ expenses: ExpenseRecord[] }>(`/api/driver/expenses${params}`);
  },

  driverCreateExpense: (formData: FormData) =>
    request<{ expense: ExpenseRecord }>('/api/driver/expenses', {
      method: 'POST',
      body: formData,
    }),

  driverUpdateExpense: (id: number, formData: FormData) =>
    request<{ expense: ExpenseRecord }>(`/api/driver/expenses/${id}`, {
      method: 'PATCH',
      body: formData,
    }),

  driverWithdrawExpense: (id: number) =>
    request<{ expense: ExpenseRecord }>(`/api/driver/expenses/${id}/withdraw`, {
      method: 'POST',
    }),

  adminGetStats: () => request<AdminStats>('/api/admin/stats'),

  adminGetExpenses: (filters?: {
    tab?: 'approval' | 'unmatched';
    status?: string;
    waybill_no?: string;
    driver_q?: string;
    q?: string;
    start_date?: string;
    end_date?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.tab) params.set('tab', filters.tab);
    if (filters?.status && filters.status !== 'ALL') params.set('status', filters.status);
    if (filters?.waybill_no) params.set('waybill_no', filters.waybill_no);
    if (filters?.driver_q) params.set('driver_q', filters.driver_q);
    if (filters?.q) params.set('q', filters.q);
    if (filters?.start_date) params.set('start_date', filters.start_date);
    if (filters?.end_date) params.set('end_date', filters.end_date);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<{ expenses: ExpenseRecord[]; require_waybill_match?: boolean }>(`/api/admin/expenses${qs}`);
  },

  adminGetExportPreview: (filters: {
    start_date: string;
    end_date: string;
    driver_id?: string;
    only_approved: boolean;
    status?: string;
  }) => {
    const params = new URLSearchParams({
      start_date: filters.start_date,
      end_date: filters.end_date,
      only_approved: String(filters.only_approved),
    });
    if (filters.driver_id) params.set('driver_id', filters.driver_id);
    if (filters.status && filters.status !== 'ALL') params.set('status', filters.status);
    return request<ExportPreviewResponse>(`/api/admin/expenses/export-preview?${params.toString()}`);
  },

  adminReviewExpense: (
    id: number,
    payload: {
      action: 'APPROVE_DIRECT' | 'APPROVE_MODIFIED' | 'REJECT';
      approved_amount?: number;
      review_remark: string;
    }
  ) =>
    request<{ expense: ExpenseRecord }>(`/api/admin/expenses/${id}/review`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminPurgeExpenseImages: (id: number) =>
    request<{ message: string }>(`/api/admin/expenses/${id}/purge-images`, {
      method: 'POST',
    }),

  adminGetSystemConfig: () =>
    request<SystemConfigResponse>('/api/admin/system/config'),

  adminUpdateSystemConfig: (payload: { require_waybill_match: boolean; unlock_pending_match?: boolean }) =>
    request<SystemConfigResponse>('/api/admin/system/config', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  adminGetRetentionConfig: () =>
    request<RetentionConfigResponse>('/api/admin/system/retention-config'),

  adminPurgeExpiredImages: (retentionDays?: number) =>
    request<RetentionCleanupResponse>('/api/admin/system/purge-expired-images', {
      method: 'POST',
      body: JSON.stringify(retentionDays !== undefined ? { retentionDays } : {}),
    }),

  adminGetWaybillBatches: () =>
    request<{ batches: ImportBatch[] }>('/api/admin/waybills/batches'),

  adminGetWaybills: (q?: string) => {
    const qs = q ? `?q=${encodeURIComponent(q)}` : '';
    return request<{ waybills: ImportedWaybill[] }>(`/api/admin/waybills${qs}`);
  },

  adminImportWaybillsFile: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{
      batch: ImportBatch;
      total_rows: number;
      success_rows: number;
      skipped_rows: number;
      matched_expense_count: number;
    }>('/api/admin/waybills/import', {
      method: 'POST',
      body: form,
    });
  },

  adminImportWaybillsText: (rawText: string) =>
    request<{
      batch: ImportBatch;
      total_rows: number;
      success_rows: number;
      skipped_rows: number;
      matched_expense_count: number;
    }>('/api/admin/waybills/import', {
      method: 'POST',
      body: JSON.stringify({ rawText }),
    }),

  adminGetDrivers: (q?: string) => {
    const qs = q ? `?q=${encodeURIComponent(q)}` : '';
    return request<{ drivers: DriverAccountRow[] }>(`/api/admin/drivers${qs}`);
  },

  adminCreateDriver: (payload: {
    driver_code: string;
    name: string;
    username: string;
    password: string;
  }) =>
    request<{ driver: DriverAccountRow }>('/api/admin/drivers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminUpdateDriver: (
    id: number,
    payload: { status?: AccountStatus; driver_code?: string; name?: string; password?: string }
  ) =>
    request<{ driver: DriverAccountRow }>(`/api/admin/drivers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  adminGetUsers: () => request<{ users: AdminUserRow[] }>('/api/admin/users'),

  adminCreateUser: (payload: {
    display_name: string;
    username: string;
    password: string;
    role: AdminRole;
  }) =>
    request<{ user: AdminUserRow }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminUpdateUser: (
    id: number,
    payload: { status?: AccountStatus; role?: AdminRole; display_name?: string; password?: string }
  ) =>
    request<{ user: AdminUserRow }>(`/api/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
};
