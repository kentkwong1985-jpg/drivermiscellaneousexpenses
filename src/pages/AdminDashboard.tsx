import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import * as XLSX from 'xlsx';
import {
  LayoutDashboard,
  FileCheck2,
  FileSpreadsheet,
  FileDown,
  Truck,
  Users,
  KeyRound,
  LogOut,
  Menu,
  X,
  Search,
  Upload,
  Download,
  CheckCircle2,
  AlertCircle,
  Clock,
  SlidersHorizontal,
} from 'lucide-react';
import { api, ApiError } from '../api/client';
import { AdminExpensesPanel } from '../components/AdminExpensesPanel';
import { AdminExportPanel } from '../components/AdminExportPanel';
import { ChangePasswordPanel } from '../components/ChangePasswordPanel';
import {
  STATUS_META,
  formatCurrency,
  type AdminRole,
  type AdminStats,
  type AdminUser,
  type AdminUserRow,
  type DriverAccountRow,
  type ExpenseRecord,
  type ImportBatch,
  type ImportedWaybill,
  type RetentionCleanupResponse,
  type RetentionConfigResponse,
} from '../types';

interface AdminDashboardProps {
  user: AdminUser;
  onLogout: () => void;
}

type AdminSection = 'OVERVIEW' | 'EXPENSES' | 'EXPORT' | 'WAYBILLS' | 'DRIVERS' | 'USERS' | 'PASSWORD';

interface ImportResultSummary {
  filename: string;
  total_rows: number;
  success_rows: number;
  skipped_rows: number;
  matched_expense_count: number;
}

const SECTION_TITLES: Record<AdminSection, string> = {
  OVERVIEW: '總覽儀表板',
  EXPENSES: '報銷審批管理',
  EXPORT: '雜費紀錄導出',
  WAYBILLS: '司機及配送單號導入',
  DRIVERS: '司機用戶資料管理',
  USERS: '後台用戶帳戶資料管理',
  PASSWORD: '修改個人密碼',
};

export function AdminDashboard({ user, onLogout }: AdminDashboardProps) {
  const [section, setSection] = useState<AdminSection>('OVERVIEW');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Overview state
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [recentExpenses, setRecentExpenses] = useState<ExpenseRecord[]>([]);
  const [retentionConfig, setRetentionConfig] = useState<RetentionConfigResponse | null>(null);
  const [retentionRunning, setRetentionRunning] = useState(false);
  const [retentionResult, setRetentionResult] = useState<RetentionCleanupResponse | null>(null);
  const [requireWaybillMatch, setRequireWaybillMatch] = useState(false);
  const [savingMatchConfig, setSavingMatchConfig] = useState(false);
  const [matchConfigNotice, setMatchConfigNotice] = useState('');

  // 1.3 Waybills state
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [waybills, setWaybills] = useState<ImportedWaybill[]>([]);
  const [waybillSearch, setWaybillSearch] = useState('');
  const [rawWaybillText, setRawWaybillText] = useState('');
  const [importingWaybills, setImportingWaybills] = useState(false);
  const [importError, setImportError] = useState('');
  const [importSummaryModal, setImportSummaryModal] = useState<ImportResultSummary | null>(null);

  // 1.1 Drivers state
  const [drivers, setDrivers] = useState<DriverAccountRow[]>([]);
  const [driverSearch, setDriverSearch] = useState('');
  const [newDriver, setNewDriver] = useState({ driver_code: '', name: '', username: '', password: '' });
  const [driverFormError, setDriverFormError] = useState('');
  const [driverFormSuccess, setDriverFormSuccess] = useState('');
  const [editDriverTarget, setEditDriverTarget] = useState<DriverAccountRow | null>(null);
  const [editDriverForm, setEditDriverForm] = useState({ driver_code: '', name: '' });
  const [editDriverError, setEditDriverError] = useState('');
  const [resetDriverTarget, setResetDriverTarget] = useState<DriverAccountRow | null>(null);
  const [resetDriverPassword, setResetDriverPassword] = useState('');

  // 1.2 Admin Users state (ADMIN role only)
  const [adminUsers, setAdminUsers] = useState<AdminUserRow[]>([]);
  const [newAdminUser, setNewAdminUser] = useState({
    display_name: '',
    username: '',
    password: '',
    role: 'REVIEWER' as AdminRole,
  });
  const [adminUserError, setAdminUserError] = useState('');
  const [adminUserSuccess, setAdminUserSuccess] = useState('');
  const [editAdminTarget, setEditAdminTarget] = useState<AdminUserRow | null>(null);
  const [editAdminForm, setEditAdminForm] = useState<{ display_name: string; role: AdminRole }>({
    display_name: '',
    role: 'REVIEWER',
  });
  const [editAdminError, setEditAdminError] = useState('');
  const [resetAdminTarget, setResetAdminTarget] = useState<AdminUserRow | null>(null);
  const [resetAdminPassword, setResetAdminPassword] = useState('');

  const menuItems: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'OVERVIEW', label: '總覽儀表板', icon: LayoutDashboard },
    { id: 'EXPENSES', label: '報銷審批管理', icon: FileCheck2 },
    { id: 'EXPORT', label: '雜費紀錄導出', icon: FileDown },
    { id: 'WAYBILLS', label: '配送單號導入', icon: FileSpreadsheet },
    { id: 'DRIVERS', label: '司機用戶管理', icon: Truck },
    ...(user.role === 'ADMIN'
      ? [{ id: 'USERS' as const, label: '後台用戶管理', icon: Users }]
      : []),
    { id: 'PASSWORD', label: '修改個人密碼', icon: KeyRound },
  ];

  async function refreshOverview() {
    try {
      const [statsRes, expensesRes, sysCfg] = await Promise.all([
        api.adminGetStats(),
        api.adminGetExpenses(),
        api.adminGetSystemConfig(),
      ]);
      setStats(statsRes);
      setRecentExpenses(expensesRes.expenses);
      setRequireWaybillMatch(sysCfg.require_waybill_match);
      if (user.role === 'ADMIN') {
        const retRes = await api.adminGetRetentionConfig();
        setRetentionConfig(retRes);
      }
    } catch {
      // handled silently
    }
  }

  async function refreshWaybills() {
    const [batchesRes, waybillsRes, sysCfg] = await Promise.all([
      api.adminGetWaybillBatches(),
      api.adminGetWaybills(waybillSearch.trim()),
      api.adminGetSystemConfig(),
    ]);
    setBatches(batchesRes.batches);
    setWaybills(waybillsRes.waybills);
    setRequireWaybillMatch(sysCfg.require_waybill_match);
  }

  async function refreshDrivers(q = driverSearch) {
    const res = await api.adminGetDrivers(q.trim());
    setDrivers(res.drivers);
  }

  async function refreshAdminUsers() {
    if (user.role !== 'ADMIN') return;
    const res = await api.adminGetUsers();
    setAdminUsers(res.users);
  }

  useEffect(() => {
    if (section === 'OVERVIEW') {
      refreshOverview();
    } else if (section === 'WAYBILLS') {
      refreshWaybills();
    } else if (section === 'DRIVERS') {
      refreshDrivers(driverSearch);
    } else if (section === 'USERS' && user.role === 'ADMIN') {
      refreshAdminUsers();
    }
  }, [section]);

  async function handleRunRetentionCleanup() {
    if (user.role !== 'ADMIN') return;
    setRetentionRunning(true);
    try {
      const res = await api.adminPurgeExpiredImages();
      setRetentionResult(res);
      await refreshOverview();
    } finally {
      setRetentionRunning(false);
    }
  }

  async function handleToggleWaybillMatch() {
    if (user.role !== 'ADMIN') return;
    setSavingMatchConfig(true);
    setMatchConfigNotice('');
    try {
      const nextRequired = !requireWaybillMatch;
      const res = await api.adminUpdateSystemConfig({
        require_waybill_match: nextRequired,
        unlock_pending_match: !nextRequired,
      });
      setRequireWaybillMatch(res.require_waybill_match);
      if (!res.require_waybill_match) {
        const unlocked = res.unlocked_count ?? 0;
        setMatchConfigNotice(
          unlocked > 0
            ? `已切換為「選用配對模式」，並將原有 ${unlocked} 筆待匹配紀錄釋放為待審批。`
            : '已切換為「選用配對模式」：司機提交報銷將直接進入待審批，不強制先導入運單。'
        );
      } else {
        setMatchConfigNotice('已切換為「強制配對模式」：司機須填寫配送單號，且須配對已導入運單後方可審批。');
      }
      await refreshOverview();
    } catch (err) {
      setMatchConfigNotice(err instanceof ApiError ? err.message : '更新配對設定失敗');
    } finally {
      setSavingMatchConfig(false);
    }
  }

  function handleDownloadTemplate() {
    const templateRows = [
      { 司機工號: 'D001', 司機姓名: '陳大文', 配送單號: 'WB2026112801' },
      { 司機工號: 'D001', 司機姓名: '陳大文', 配送單號: 'WB2026112802' },
    ];
    const worksheet = XLSX.utils.json_to_sheet(templateRows);
    worksheet['!cols'] = [{ wch: 16 }, { wch: 16 }, { wch: 24 }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, '運單導入範本');
    XLSX.writeFile(workbook, '司機配送單號導入範本.xlsx');
  }

  async function handleSpreadsheetUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError('');
    setImportingWaybills(true);
    try {
      const res = await api.adminImportWaybillsFile(file);
      setImportSummaryModal({
        filename: res.batch.filename,
        total_rows: res.total_rows,
        success_rows: res.success_rows,
        skipped_rows: res.skipped_rows,
        matched_expense_count: res.matched_expense_count,
      });
      await Promise.all([refreshWaybills(), refreshOverview()]);
    } catch (err) {
      setImportError(err instanceof ApiError ? err.message : '檔案導入失敗');
    } finally {
      setImportingWaybills(false);
    }
  }

  async function handlePasteImport(e: FormEvent) {
    e.preventDefault();
    setImportError('');
    if (!rawWaybillText.trim()) {
      setImportError('請輸入或貼上運單資料');
      return;
    }
    setImportingWaybills(true);
    try {
      const res = await api.adminImportWaybillsText(rawWaybillText);
      setImportSummaryModal({
        filename: res.batch.filename,
        total_rows: res.total_rows,
        success_rows: res.success_rows,
        skipped_rows: res.skipped_rows,
        matched_expense_count: res.matched_expense_count,
      });
      setRawWaybillText('');
      await Promise.all([refreshWaybills(), refreshOverview()]);
    } catch (err) {
      setImportError(err instanceof ApiError ? err.message : '批次導入失敗');
    } finally {
      setImportingWaybills(false);
    }
  }

  async function handleCreateDriver(e: FormEvent) {
    e.preventDefault();
    setDriverFormError('');
    setDriverFormSuccess('');
    try {
      await api.adminCreateDriver(newDriver);
      setDriverFormSuccess(`已建立司機帳號「${newDriver.name}」`);
      setNewDriver({ driver_code: '', name: '', username: '', password: '' });
      await refreshDrivers(driverSearch);
    } catch (err) {
      setDriverFormError(err instanceof ApiError ? err.message : '新增司機失敗');
    }
  }

  async function handleSaveDriverEdit(e: FormEvent) {
    e.preventDefault();
    if (!editDriverTarget) return;
    setEditDriverError('');
    try {
      await api.adminUpdateDriver(editDriverTarget.id, {
        driver_code: editDriverForm.driver_code,
        name: editDriverForm.name,
      });
      setEditDriverTarget(null);
      setDriverFormSuccess(`已更新司機「${editDriverForm.name}」資料`);
      await refreshDrivers(driverSearch);
    } catch (err) {
      setEditDriverError(err instanceof ApiError ? err.message : '更新司機資料失敗');
    }
  }

  async function handleToggleDriverStatus(driver: DriverAccountRow) {
    setDriverFormError('');
    const nextStatus = driver.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    await api.adminUpdateDriver(driver.id, { status: nextStatus });
    await refreshDrivers(driverSearch);
  }

  async function handleResetDriverPassword(e: FormEvent) {
    e.preventDefault();
    if (!resetDriverTarget) return;
    setDriverFormError('');
    try {
      await api.adminUpdateDriver(resetDriverTarget.id, { password: resetDriverPassword });
      setResetDriverTarget(null);
      setResetDriverPassword('');
      setDriverFormSuccess(`已重設司機「${resetDriverTarget.name}」的密碼`);
    } catch (err) {
      setDriverFormError(err instanceof ApiError ? err.message : '重設密碼失敗');
    }
  }

  async function handleCreateAdminUser(e: FormEvent) {
    e.preventDefault();
    setAdminUserError('');
    setAdminUserSuccess('');
    try {
      await api.adminCreateUser(newAdminUser);
      setAdminUserSuccess(`已建立後台用戶「${newAdminUser.display_name}」`);
      setNewAdminUser({ display_name: '', username: '', password: '', role: 'REVIEWER' });
      await refreshAdminUsers();
    } catch (err) {
      setAdminUserError(err instanceof ApiError ? err.message : '建立後台用戶失敗');
    }
  }

  async function handleSaveAdminEdit(e: FormEvent) {
    e.preventDefault();
    if (!editAdminTarget) return;
    setEditAdminError('');
    try {
      await api.adminUpdateUser(editAdminTarget.id, {
        display_name: editAdminForm.display_name,
        role: editAdminForm.role,
      });
      setEditAdminTarget(null);
      setAdminUserSuccess(`已更新「${editAdminForm.display_name}」的帳戶資料`);
      await refreshAdminUsers();
    } catch (err) {
      setEditAdminError(err instanceof ApiError ? err.message : '更新後台用戶失敗');
    }
  }

  async function handleToggleAdminStatus(target: AdminUserRow) {
    setAdminUserError('');
    try {
      const nextStatus = target.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
      await api.adminUpdateUser(target.id, { status: nextStatus });
      await refreshAdminUsers();
    } catch (err) {
      setAdminUserError(err instanceof ApiError ? err.message : '更新狀態失敗');
    }
  }

  async function handleResetAdminPassword(e: FormEvent) {
    e.preventDefault();
    if (!resetAdminTarget) return;
    setAdminUserError('');
    try {
      await api.adminUpdateUser(resetAdminTarget.id, { password: resetAdminPassword });
      setResetAdminTarget(null);
      setResetAdminPassword('');
      setAdminUserSuccess(`已重設「${resetAdminTarget.display_name}」的密碼`);
    } catch (err) {
      setAdminUserError(err instanceof ApiError ? err.message : '重設密碼失敗');
    }
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-slate-900 text-slate-200">
      <div className="px-4 h-16 flex items-center justify-between gap-2 border-b border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-white p-0.5 shrink-0 flex items-center justify-center">
            <img
              src="/assets/aistudio/JS_Logistics_Logo_52417113.jpeg"
              alt="忠迅物流有限公司 Logo"
              className="w-full h-full object-contain rounded-md"
            />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">忠迅物流有限公司</div>
            <div className="text-[11px] text-slate-400 truncate">雜費報銷審批後台</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-white shrink-0"
          aria-label="關閉選單"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="後台導航選單">
        {menuItems.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full min-h-[44px] px-3.5 py-2.5 flex items-center gap-3 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-800">
        <div className="text-sm font-medium text-white truncate">{user.display_name}</div>
        <div className="text-xs text-slate-400 mt-0.5 flex items-center gap-1.5">
          <span className="font-mono-tabular">{user.username}</span>
          <span aria-hidden="true">·</span>
          <span>{user.role === 'ADMIN' ? '超級管理員' : '審核員'}</span>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="mt-3 w-full min-h-[40px] px-3 py-2 flex items-center justify-center gap-2 text-xs font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>登出系統</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 border-r border-slate-200">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <div className="flex-1 bg-slate-900/50" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="開啟選單"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 truncate">
              <span>管理後台</span>
              <span className="mx-2 text-slate-300">/</span>
              <span className="font-semibold text-slate-900">{SECTION_TITLES[section]}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-500">
              {user.display_name} · {user.role === 'ADMIN' ? 'ADMIN' : 'REVIEWER'}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {section === 'OVERVIEW' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">待審批報銷單</div>
                  <div className="mt-2 text-2xl font-bold text-slate-900 font-mono-tabular">
                    {stats?.expenses.pending_approval_count ?? 0} 筆
                  </div>
                  <div className="mt-1 text-xs text-blue-700 font-mono-tabular">
                    待審金額 {formatCurrency(stats?.expenses.pending_approval_amount)}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">待匹配運單紀錄</div>
                  <div className="mt-2 text-2xl font-bold text-slate-900 font-mono-tabular">
                    {stats?.expenses.pending_match_count ?? 0} 筆
                  </div>
                  <div className="mt-1 text-xs text-amber-700">等待導入運單自動比對</div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">累計核准報銷金額</div>
                  <div className="mt-2 text-2xl font-bold text-slate-900 font-mono-tabular">
                    {formatCurrency(stats?.expenses.total_approved_amount)}
                  </div>
                  <div className="mt-1 text-xs text-emerald-700 font-mono-tabular">
                    已通過 {stats?.expenses.approved_count ?? 0} 筆
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">車隊與運單規模</div>
                  <div className="mt-2 text-2xl font-bold text-slate-900 font-mono-tabular">
                    {stats?.drivers.active_drivers ?? 0} / {stats?.drivers.total_drivers ?? 0} 位司機
                  </div>
                  <div className="mt-1 text-xs text-slate-500 font-mono-tabular">
                    已導入運單 {stats?.waybills.total_waybills ?? 0} 筆
                  </div>
                </div>
              </div>

              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">最新待處理與報銷佇列</h2>
                    <p className="text-xs text-slate-500 mt-0.5">優先顯示已匹配運單、等待審批的報銷紀錄</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('EXPENSES')}
                    className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    前往審批作業區
                  </button>
                </div>

                {recentExpenses.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">目前尚無任何報銷申請紀錄</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">單號 / 司機</th>
                          <th className="py-2.5 px-4 font-medium">配送單號</th>
                          <th className="py-2.5 px-4 font-medium">雜費類型</th>
                          <th className="py-2.5 px-4 font-medium">發生日期</th>
                          <th className="py-2.5 px-4 font-medium text-right">申請金額</th>
                          <th className="py-2.5 px-4 font-medium">狀態</th>
                          <th className="py-2.5 px-4 font-medium text-right">前往處理</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {recentExpenses.slice(0, 8).map((row) => {
                          const meta = STATUS_META[row.status];
                          return (
                            <tr key={row.id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-4 whitespace-nowrap">
                                <span className="font-mono-tabular text-slate-500">#{row.id}</span> ·{' '}
                                <span className="font-medium text-slate-900">{row.driver_name}</span>{' '}
                                <span className="text-xs text-slate-500 font-mono-tabular">({row.driver_code})</span>
                              </td>
                              <td className="py-2.5 px-4 font-mono-tabular text-slate-900 whitespace-nowrap">
                                {row.waybill_no || '無單號'}
                              </td>
                              <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{row.expense_type}</td>
                              <td className="py-2.5 px-4 font-mono-tabular text-slate-600 whitespace-nowrap">
                                {row.expense_date}
                              </td>
                              <td className="py-2.5 px-4 font-mono-tabular text-right font-medium text-slate-900 whitespace-nowrap">
                                {formatCurrency(row.applied_amount)}
                              </td>
                              <td className={`py-2.5 px-4 font-medium whitespace-nowrap ${meta.textClass}`}>
                                {meta.label}
                              </td>
                              <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setSection('EXPENSES')}
                                  className="text-xs font-medium text-blue-700 hover:underline"
                                >
                                  審批管理
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Waybill Matching Mode Card */}
              <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                    <SlidersHorizontal className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-slate-900">司機與運單號配對規則</h2>
                      <span
                        className={`text-xs font-semibold ${
                          requireWaybillMatch ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        · {requireWaybillMatch ? '目前：強制配對（必須先導入運單）' : '目前：選用模式（非必要，直接進入待審批）'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {requireWaybillMatch
                        ? '司機提交時必須填寫配送單號，未配對到導入運單的申請將停留在「待匹配」不可審批。'
                        : '司機提交時配送單號為選填，所有申請直接進入「待審批」；若有導入運單仍會自動標記「已配對」供核對參考。'}
                    </p>
                    {matchConfigNotice && (
                      <p className="mt-1.5 text-xs text-blue-700 font-medium">{matchConfigNotice}</p>
                    )}
                  </div>
                </div>
                {user.role === 'ADMIN' && (
                  <button
                    type="button"
                    disabled={savingMatchConfig}
                    onClick={handleToggleWaybillMatch}
                    className={`min-h-[42px] px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                      requireWaybillMatch
                        ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                    }`}
                  >
                    {savingMatchConfig
                      ? '更新設定中...'
                      : requireWaybillMatch
                      ? '切換為選用（非必要）'
                      : '開啟強制運單配對'}
                  </button>
                )}
              </section>

              {/* ADMIN-only Image Retention Schedule Card */}
              {user.role === 'ADMIN' && (
                <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                      <Clock className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        憑證圖片自動清理排程（每日凌晨 03:00 自動執行）
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        目前保存天數設定（<span className="font-mono-tabular">IMAGE_RETENTION_DAYS</span>）：
                        <span className="font-mono-tabular font-semibold text-slate-800">
                          {' '}
                          {retentionConfig?.retentionDays ?? 365} 天
                        </span>
                        ，目前符合過期清理條件的紀錄：
                        <span className="font-mono-tabular font-semibold text-slate-800">
                          {' '}
                          {retentionConfig?.expiredPendingCount ?? 0} 筆
                        </span>
                        （清理後將保留所有金額與文字帳務紀錄）。
                      </p>
                      {retentionResult && (
                        <p className="mt-1.5 text-xs text-emerald-700 font-medium">
                          手動執行結果：清理了 {retentionResult.purgedRecords} 筆紀錄、共刪除{' '}
                          {retentionResult.deletedFiles} 個本地圖片檔案。
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={retentionRunning}
                    onClick={handleRunRetentionCleanup}
                    className="min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {retentionRunning ? '執行清理中...' : '手動觸發過期圖片清理'}
                  </button>
                </section>
              )}
            </div>
          )}

          {/* 1.4 雜費審批介面 */}
          {section === 'EXPENSES' && <AdminExpensesPanel onDataChanged={refreshOverview} />}

          {/* 1.5 雜費紀錄導出介面 */}
          {section === 'EXPORT' && <AdminExportPanel />}

          {/* 1.3 司機及配送單號導入介面 */}
          {section === 'WAYBILLS' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-slate-600 leading-relaxed">
                  <span className="font-semibold text-slate-900">運單配對狀態：</span>
                  {requireWaybillMatch ? (
                    <span className="text-amber-700 font-medium">
                      強制配對模式（司機報銷須配對已導入運單方可進入審批）
                    </span>
                  ) : (
                    <span className="text-emerald-700 font-medium">
                      選用模式（非必要 — 不導入運單也可直接審批，導入後將自動標記「已配對」供核對）
                    </span>
                  )}
                </div>
                {user.role === 'ADMIN' && (
                  <button
                    type="button"
                    disabled={savingMatchConfig}
                    onClick={handleToggleWaybillMatch}
                    className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {savingMatchConfig
                      ? '更新中...'
                      : requireWaybillMatch
                      ? '改為選用（非必要）'
                      : '改為強制配對'}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">導入司機配送單號（可選輔助核對）</h2>
                    <p className="text-xs text-slate-500 mt-1">
                      支援 .xlsx / .csv 檔案。導入後將自動比對司機報銷紀錄並標記配對狀態（若有待匹配紀錄亦會自動喚醒）。
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="w-full min-h-[42px] px-4 py-2 flex items-center justify-center gap-2 text-sm font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>下載標準導入範本 (.xlsx)</span>
                  </button>

                  {importError && (
                    <div className="flex items-start gap-2 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{importError}</span>
                    </div>
                  )}

                  <div>
                    <label className="w-full min-h-[72px] px-4 py-4 border border-dashed border-slate-300 rounded-xl bg-slate-50 hover:bg-slate-100 flex flex-col items-center justify-center gap-1.5 text-sm font-medium text-slate-700 cursor-pointer transition-colors">
                      <Upload className="w-5 h-5 text-blue-700" />
                      <span>{importingWaybills ? '解析與自動匹配中...' : '點擊選擇 .xlsx 或 .csv 檔案上傳'}</span>
                      <span className="text-[11px] font-normal text-slate-500">
                        欄位：司機工號 (driver_code)、司機姓名 (參考用)、配送單號 (waybill_no)
                      </span>
                      <input
                        type="file"
                        accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                        onChange={handleSpreadsheetUpload}
                        disabled={importingWaybills}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  <form onSubmit={handlePasteImport} className="space-y-3 pt-3 border-t border-slate-100">
                    <div className="flex items-center justify-between">
                      <label htmlFor="raw-waybills" className="text-xs font-medium text-slate-700">
                        或直接貼上資料列（司機工號,司機姓名,配送單號）
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setRawWaybillText('司機工號,司機姓名,配送單號\nD001,陳大文,WB2026112801\nD001,陳大文,WB2026112802')
                        }
                        className="text-xs text-blue-700 hover:underline"
                      >
                        填入範例
                      </button>
                    </div>
                    <textarea
                      id="raw-waybills"
                      rows={4}
                      value={rawWaybillText}
                      onChange={(e) => setRawWaybillText(e.target.value)}
                      placeholder={'D001,陳大文,WB2026112801\nD001,陳大文,WB2026112802'}
                      className="w-full px-3 py-2 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <button
                      type="submit"
                      disabled={importingWaybills}
                      className="w-full min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors"
                    >
                      {importingWaybills ? '導入與匹配中...' : '執行貼上導入並自動匹配'}
                    </button>
                  </form>
                </section>

                <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200">
                    <h2 className="text-base font-semibold text-slate-900">過往導入批次紀錄</h2>
                  </div>
                  {batches.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">尚無運單導入紀錄</div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="py-2.5 px-4 font-medium">批次</th>
                            <th className="py-2.5 px-4 font-medium">檔名</th>
                            <th className="py-2.5 px-4 font-medium">操作人</th>
                            <th className="py-2.5 px-4 font-medium text-right">總筆數 / 成功 / 略過</th>
                            <th className="py-2.5 px-4 font-medium text-right">自動喚醒</th>
                            <th className="py-2.5 px-4 font-medium">導入時間</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {batches.map((b) => {
                            const skipped = Math.max(0, b.total_rows - b.success_rows);
                            return (
                              <tr key={b.id} className="hover:bg-slate-50">
                                <td className="py-2.5 px-4 font-mono-tabular text-slate-500">#{b.id}</td>
                                <td className="py-2.5 px-4 font-medium text-slate-900 max-w-[180px] truncate">
                                  {b.filename}
                                </td>
                                <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                                  {b.imported_by_name || '-'}
                                </td>
                                <td className="py-2.5 px-4 font-mono-tabular text-right whitespace-nowrap">
                                  {b.total_rows} / <span className="text-emerald-700">{b.success_rows}</span> /{' '}
                                  <span className="text-slate-500">{skipped}</span>
                                </td>
                                <td className="py-2.5 px-4 font-mono-tabular text-right text-blue-700 font-semibold whitespace-nowrap">
                                  {b.matched_expense_count} 筆
                                </td>
                                <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-500 whitespace-nowrap">
                                  {b.created_at}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>

              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-slate-900">已導入運單明細（最新 200 筆）</h2>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      refreshWaybills();
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={waybillSearch}
                      onChange={(e) => setWaybillSearch(e.target.value)}
                      placeholder="篩選工號或配送單號"
                      className="min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <button
                      type="submit"
                      className="min-h-[38px] px-4 py-1.5 text-sm font-medium bg-slate-900 text-white rounded-lg"
                    >
                      查詢
                    </button>
                  </form>
                </div>

                {waybills.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">尚無符合的運單資料</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">司機工號</th>
                          <th className="py-2.5 px-4 font-medium">標準配送單號</th>
                          <th className="py-2.5 px-4 font-medium">導入批次</th>
                          <th className="py-2.5 px-4 font-medium">建立時間</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {waybills.map((w) => (
                          <tr key={w.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-mono-tabular font-medium text-slate-900">{w.driver_code}</td>
                            <td className="py-2.5 px-4 font-mono-tabular text-slate-900">{w.waybill_no}</td>
                            <td className="py-2.5 px-4 text-xs text-slate-500">
                              #{w.import_batch_id} · {w.filename}
                            </td>
                            <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-500">{w.created_at}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* 1.1 司機用戶資料管理 */}
          {section === 'DRIVERS' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5">
                <h2 className="text-base font-semibold text-slate-900">新增司機帳號</h2>
                <form onSubmit={handleCreateDriver} className="mt-4 space-y-3">
                  {driverFormError && (
                    <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                      {driverFormError}
                    </div>
                  )}
                  {driverFormSuccess && (
                    <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                      {driverFormSuccess}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">司機工號 (driver_code)</label>
                    <input
                      type="text"
                      value={newDriver.driver_code}
                      onChange={(e) => setNewDriver({ ...newDriver, driver_code: e.target.value })}
                      placeholder="例如：D002"
                      className="w-full min-h-[40px] px-3 py-2 text-sm font-mono-tabular uppercase border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">司機姓名</label>
                    <input
                      type="text"
                      value={newDriver.name}
                      onChange={(e) => setNewDriver({ ...newDriver, name: e.target.value })}
                      placeholder="例如：王小明"
                      className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">登入用戶名</label>
                    <input
                      type="text"
                      value={newDriver.username}
                      onChange={(e) => setNewDriver({ ...newDriver, username: e.target.value })}
                      placeholder="例如：driver2"
                      className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">初始密碼（至少 6 碼）</label>
                    <input
                      type="password"
                      value={newDriver.password}
                      onChange={(e) => setNewDriver({ ...newDriver, password: e.target.value })}
                      placeholder="輸入初始密碼"
                      className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full min-h-[44px] bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-lg transition-colors"
                  >
                    新增司機帳號
                  </button>
                </form>
              </section>

              <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-slate-900">司機用戶資料列表</h2>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      refreshDrivers(driverSearch);
                    }}
                    className="flex items-center gap-2"
                  >
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={driverSearch}
                        onChange={(e) => setDriverSearch(e.target.value)}
                        placeholder="搜尋工號、姓名或用戶名"
                        className="min-h-[38px] pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[38px] px-3.5 py-1.5 text-sm font-medium bg-slate-900 text-white rounded-lg"
                    >
                      搜尋
                    </button>
                    {driverSearch && (
                      <button
                        type="button"
                        onClick={() => {
                          setDriverSearch('');
                          refreshDrivers('');
                        }}
                        className="min-h-[38px] px-3 py-1.5 text-xs text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                      >
                        清除
                      </button>
                    )}
                  </form>
                </div>

                {drivers.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">查無符合條件的司機資料</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">司機工號</th>
                          <th className="py-2.5 px-4 font-medium">司機姓名</th>
                          <th className="py-2.5 px-4 font-medium">登入用戶名</th>
                          <th className="py-2.5 px-4 font-medium">帳號狀態</th>
                          <th className="py-2.5 px-4 font-medium">建立時間</th>
                          <th className="py-2.5 px-4 font-medium text-right">管理操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {drivers.map((d) => (
                          <tr key={d.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-mono-tabular font-semibold text-slate-900">
                              {d.driver_code}
                            </td>
                            <td className="py-2.5 px-4 font-medium text-slate-900">{d.name}</td>
                            <td className="py-2.5 px-4 font-mono-tabular text-slate-600">{d.username}</td>
                            <td
                              className={`py-2.5 px-4 font-medium whitespace-nowrap ${
                                d.status === 'ACTIVE' ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {d.status === 'ACTIVE' ? '啟用' : '停用'}
                            </td>
                            <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-500 whitespace-nowrap">
                              {d.created_at}
                            </td>
                            <td className="py-2.5 px-4 text-right space-x-3 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditDriverTarget(d);
                                  setEditDriverForm({ driver_code: d.driver_code, name: d.name });
                                  setEditDriverError('');
                                }}
                                className="text-xs font-medium text-slate-700 hover:text-slate-900 underline"
                              >
                                編輯
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleDriverStatus(d)}
                                className="text-xs font-medium text-slate-700 hover:text-slate-900 underline"
                              >
                                {d.status === 'ACTIVE' ? '停用' : '啟用'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setResetDriverTarget(d);
                                  setResetDriverPassword('');
                                }}
                                className="text-xs font-medium text-blue-700 hover:underline"
                              >
                                重置密碼
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* 1.2 後台用戶帳戶資料管理 (僅限 ADMIN 可見) */}
          {section === 'USERS' && user.role === 'ADMIN' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5">
                <h2 className="text-base font-semibold text-slate-900">新增後台帳號</h2>
                <form onSubmit={handleCreateAdminUser} className="mt-4 space-y-3">
                  {adminUserError && (
                    <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                      {adminUserError}
                    </div>
                  )}
                  {adminUserSuccess && (
                    <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                      {adminUserSuccess}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">使用者姓名</label>
                    <input
                      type="text"
                      value={newAdminUser.display_name}
                      onChange={(e) => setNewAdminUser({ ...newAdminUser, display_name: e.target.value })}
                      placeholder="例如：陳財務"
                      className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">登入用戶名</label>
                    <input
                      type="text"
                      value={newAdminUser.username}
                      onChange={(e) => setNewAdminUser({ ...newAdminUser, username: e.target.value })}
                      placeholder="例如：finance1"
                      className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">權限角色</label>
                    <select
                      value={newAdminUser.role}
                      onChange={(e) => setNewAdminUser({ ...newAdminUser, role: e.target.value as AdminRole })}
                      className="w-full min-h-[40px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="REVIEWER">REVIEWER（審核員）</option>
                      <option value="ADMIN">ADMIN（超級管理員）</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">初始密碼（至少 6 碼）</label>
                    <input
                      type="password"
                      value={newAdminUser.password}
                      onChange={(e) => setNewAdminUser({ ...newAdminUser, password: e.target.value })}
                      placeholder="輸入初始密碼"
                      className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full min-h-[44px] bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-lg transition-colors"
                  >
                    新增後台帳號
                  </button>
                </form>
              </section>

              <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h2 className="text-base font-semibold text-slate-900">後台用戶帳戶列表</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">使用者姓名</th>
                        <th className="py-2.5 px-4 font-medium">登入用戶名</th>
                        <th className="py-2.5 px-4 font-medium">角色</th>
                        <th className="py-2.5 px-4 font-medium">帳號狀態</th>
                        <th className="py-2.5 px-4 font-medium text-right">管理操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {adminUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-medium text-slate-900">
                            {u.display_name}
                            {u.id === user.id && <span className="ml-1.5 text-xs text-slate-400">(目前登入)</span>}
                          </td>
                          <td className="py-2.5 px-4 font-mono-tabular text-slate-600">{u.username}</td>
                          <td className="py-2.5 px-4 font-mono-tabular text-slate-700">{u.role}</td>
                          <td
                            className={`py-2.5 px-4 font-medium whitespace-nowrap ${
                              u.status === 'ACTIVE' ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {u.status === 'ACTIVE' ? '啟用' : '停用'}
                          </td>
                          <td className="py-2.5 px-4 text-right space-x-3 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setEditAdminTarget(u);
                                setEditAdminForm({ display_name: u.display_name, role: u.role });
                                setEditAdminError('');
                              }}
                              className="text-xs font-medium text-slate-700 hover:text-slate-900 underline"
                            >
                              編輯
                            </button>
                            {u.id !== user.id && (
                              <button
                                type="button"
                                onClick={() => handleToggleAdminStatus(u)}
                                className="text-xs font-medium text-slate-700 hover:text-slate-900 underline"
                              >
                                {u.status === 'ACTIVE' ? '停用' : '啟用'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setResetAdminTarget(u);
                                setResetAdminPassword('');
                              }}
                              className="text-xs font-medium text-blue-700 hover:underline"
                            >
                              重置密碼
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {section === 'PASSWORD' && <ChangePasswordPanel />}

          <footer className="mt-10 pt-4 border-t border-slate-200 text-center text-xs text-slate-400">
            此系統由 忠迅物流有限公司 擁有
          </footer>
        </main>
      </div>

      {/* Import Summary Modal (1.3) */}
      {importSummaryModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setImportSummaryModal(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">運單導入與自動匹配完成</h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">{importSummaryModal.filename}</p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-800 leading-relaxed">
              總筆數 <span className="font-mono-tabular font-bold">{importSummaryModal.total_rows}</span> 筆、成功導入{' '}
              <span className="font-mono-tabular font-bold text-emerald-700">{importSummaryModal.success_rows}</span>{' '}
              筆、重複或無效略過{' '}
              <span className="font-mono-tabular font-bold text-slate-600">{importSummaryModal.skipped_rows}</span>{' '}
              筆、自動匹配喚醒{' '}
              <span className="font-mono-tabular font-bold text-blue-700">
                {importSummaryModal.matched_expense_count}
              </span>{' '}
              筆司機待審批雜費。
            </div>

            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="p-3 rounded-xl border border-slate-200">
                <div className="text-xs text-slate-500">成功寫入運單</div>
                <div className="text-xl font-bold text-emerald-700 font-mono-tabular mt-1">
                  {importSummaryModal.success_rows} 筆
                </div>
              </div>
              <div className="p-3 rounded-xl border border-slate-200">
                <div className="text-xs text-slate-500">喚醒待審批雜費</div>
                <div className="text-xl font-bold text-blue-700 font-mono-tabular mt-1">
                  {importSummaryModal.matched_expense_count} 筆
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setImportSummaryModal(null)}
              className="w-full min-h-[44px] bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl transition-colors"
            >
              確定關閉
            </button>
          </div>
        </div>
      )}

      {/* Edit Driver Modal (1.1) */}
      {editDriverTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setEditDriverTarget(null)}
        >
          <form
            onSubmit={handleSaveDriverEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-xl border border-slate-200 p-5 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900">
              編輯司機資料 ({editDriverTarget.username})
            </h3>
            {editDriverError && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                {editDriverError}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">司機工號</label>
              <input
                type="text"
                value={editDriverForm.driver_code}
                onChange={(e) => setEditDriverForm({ ...editDriverForm, driver_code: e.target.value })}
                className="w-full min-h-[40px] px-3 py-2 text-sm font-mono-tabular uppercase border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">司機姓名</label>
              <input
                type="text"
                value={editDriverForm.name}
                onChange={(e) => setEditDriverForm({ ...editDriverForm, name: e.target.value })}
                className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 min-h-[42px] bg-slate-900 text-white text-sm font-medium rounded-lg"
              >
                儲存修改
              </button>
              <button
                type="button"
                onClick={() => setEditDriverTarget(null)}
                className="flex-1 min-h-[42px] bg-slate-100 text-slate-700 text-sm font-medium rounded-lg"
              >
                取消
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Admin User Modal (1.2) */}
      {editAdminTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setEditAdminTarget(null)}
        >
          <form
            onSubmit={handleSaveAdminEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-xl border border-slate-200 p-5 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900">
              編輯後台用戶 ({editAdminTarget.username})
            </h3>
            {editAdminError && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                {editAdminError}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">使用者姓名</label>
              <input
                type="text"
                value={editAdminForm.display_name}
                onChange={(e) => setEditAdminForm({ ...editAdminForm, display_name: e.target.value })}
                className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">權限角色</label>
              <select
                value={editAdminForm.role}
                disabled={editAdminTarget.id === user.id}
                onChange={(e) => setEditAdminForm({ ...editAdminForm, role: e.target.value as AdminRole })}
                className="w-full min-h-[40px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-100"
              >
                <option value="REVIEWER">REVIEWER（審核員）</option>
                <option value="ADMIN">ADMIN（超級管理員）</option>
              </select>
              {editAdminTarget.id === user.id && (
                <p className="mt-1 text-[11px] text-slate-500">無法變更目前登入中帳號的角色</p>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 min-h-[42px] bg-slate-900 text-white text-sm font-medium rounded-lg"
              >
                儲存修改
              </button>
              <button
                type="button"
                onClick={() => setEditAdminTarget(null)}
                className="flex-1 min-h-[42px] bg-slate-100 text-slate-700 text-sm font-medium rounded-lg"
              >
                取消
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Driver Password Modal */}
      {resetDriverTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setResetDriverTarget(null)}
        >
          <form
            onSubmit={handleResetDriverPassword}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-xl border border-slate-200 p-5 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900">
              重置司機密碼：{resetDriverTarget.name}
            </h3>
            <input
              type="password"
              value={resetDriverPassword}
              onChange={(e) => setResetDriverPassword(e.target.value)}
              placeholder="輸入新密碼（至少 6 碼）"
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 min-h-[42px] bg-slate-900 text-white text-sm font-medium rounded-lg"
              >
                確認重置
              </button>
              <button
                type="button"
                onClick={() => setResetDriverTarget(null)}
                className="flex-1 min-h-[42px] bg-slate-100 text-slate-700 text-sm font-medium rounded-lg"
              >
                取消
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Admin User Password Modal */}
      {resetAdminTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setResetAdminTarget(null)}
        >
          <form
            onSubmit={handleResetAdminPassword}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-xl border border-slate-200 p-5 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900">
              重置後台用戶密碼：{resetAdminTarget.display_name}
            </h3>
            <input
              type="password"
              value={resetAdminPassword}
              onChange={(e) => setResetAdminPassword(e.target.value)}
              placeholder="輸入新密碼（至少 6 碼）"
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 min-h-[42px] bg-slate-900 text-white text-sm font-medium rounded-lg"
              >
                確認重置
              </button>
              <button
                type="button"
                onClick={() => setResetAdminTarget(null)}
                className="flex-1 min-h-[42px] bg-slate-100 text-slate-700 text-sm font-medium rounded-lg"
              >
                取消
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
