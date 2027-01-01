import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  PlusCircle,
  ClipboardList,
  KeyRound,
  LogOut,
  Camera,
  ImagePlus,
  X,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ChevronRight,
  ScanBarcode,
  Pencil,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { api, ApiError } from '../api/client';
import { AuthImage } from '../components/AuthImage';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { ChangePasswordPanel } from '../components/ChangePasswordPanel';
import { compressImageToJpeg, formatFileSize } from '../utils/imageCompress';
import {
  EXPENSE_TYPES,
  STATUS_META,
  formatCurrency,
  parseImageUrls,
  type DriverUser,
  type ExpenseRecord,
  type ExpenseStatus,
} from '../types';

interface DriverPortalProps {
  user: DriverUser;
  onLogout: () => void;
}

type DriverTab = 'NEW' | 'HISTORY' | 'PASSWORD';

interface CompressedItem {
  id: string;
  file: File;
  previewUrl: string;
  sizeBytes: number;
}

const FILTER_OPTIONS: Array<{ value: 'ALL' | ExpenseStatus; label: string }> = [
  { value: 'ALL', label: '全部' },
  { value: 'PENDING_MATCH', label: '待匹配' },
  { value: 'PENDING_APPROVAL', label: '待審批' },
  { value: 'APPROVED', label: '已通過' },
  { value: 'REJECTED', label: '已拒絕' },
];

function formatYmdLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isPendingMatchOver3Days(record: ExpenseRecord): boolean {
  if (record.status !== 'PENDING_MATCH') return false;
  const iso = record.created_at.includes('T') ? record.created_at : record.created_at.replace(' ', 'T');
  const createdMs = new Date(iso).getTime();
  if (!Number.isFinite(createdMs)) return false;
  return Date.now() - createdMs > 3 * 24 * 60 * 60 * 1000;
}

export function DriverPortal({ user, onLogout }: DriverPortalProps) {
  const [activeTab, setActiveTab] = useState<DriverTab>('NEW');
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | ExpenseStatus>('ALL');
  const [selectedRecord, setSelectedRecord] = useState<ExpenseRecord | null>(null);
  const [confirmWithdrawId, setConfirmWithdrawId] = useState<number | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Date bounds: today and 35 days ago
  const now = new Date();
  const todayStr = formatYmdLocal(now);
  const minDateStr = formatYmdLocal(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 35));

  // Form mode: null = create new; number = editing existing PENDING_MATCH record
  const [editingId, setEditingId] = useState<number | null>(null);
  const [resubmitSourceId, setResubmitSourceId] = useState<number | null>(null);
  const [existingUrls, setExistingUrls] = useState<string[]>([]);

  // System config & form fields
  const [requireWaybillMatch, setRequireWaybillMatch] = useState(false);
  const [waybillNo, setWaybillNo] = useState('');
  const [expenseType, setExpenseType] = useState<string>(EXPENSE_TYPES[0]);
  const [expenseDate, setExpenseDate] = useState(todayStr);
  const [appliedAmount, setAppliedAmount] = useState('');
  const [driverRemark, setDriverRemark] = useState('');
  const [compressedImages, setCompressedImages] = useState<CompressedItem[]>([]);
  const [compressing, setCompressing] = useState(false);

  // Barcode scanner & duplicate confirmation modal
  const [scannerOpen, setScannerOpen] = useState(false);
  const [duplicateConfirmOpen, setDuplicateConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');

  async function loadExpenses(filter = statusFilter) {
    setLoadingList(true);
    try {
      const res = await api.driverGetExpenses(filter);
      setExpenses(res.expenses);
    } catch {
      // Errors handled gracefully
    } finally {
      setLoadingList(false);
    }
  }

  useEffect(() => {
    api
      .driverGetConfig()
      .then((cfg) => setRequireWaybillMatch(cfg.require_waybill_match))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadExpenses(statusFilter);
  }, [statusFilter]);

  useEffect(() => {
    return () => {
      compressedImages.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  function resetFormToCreate() {
    compressedImages.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setEditingId(null);
    setResubmitSourceId(null);
    setExistingUrls([]);
    setWaybillNo('');
    setExpenseType(EXPENSE_TYPES[0]);
    setExpenseDate(todayStr);
    setAppliedAmount('');
    setDriverRemark('');
    setCompressedImages([]);
    setFormError('');
  }

  function startEditPendingMatch(record: ExpenseRecord) {
    compressedImages.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setEditingId(record.id);
    setResubmitSourceId(null);
    setExistingUrls(record.image_purged === 1 ? [] : parseImageUrls(record.image_urls));
    setWaybillNo(record.waybill_no);
    setExpenseType(EXPENSE_TYPES.includes(record.expense_type as (typeof EXPENSE_TYPES)[number]) ? record.expense_type : EXPENSE_TYPES[0]);
    setExpenseDate(record.expense_date >= minDateStr && record.expense_date <= todayStr ? record.expense_date : todayStr);
    setAppliedAmount(String(record.applied_amount));
    setDriverRemark(record.driver_remark || '');
    setCompressedImages([]);
    setFormError('');
    setFormSuccess('');
    setSelectedRecord(null);
    setActiveTab('NEW');
  }

  function startResubmitRejected(record: ExpenseRecord) {
    compressedImages.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setEditingId(null);
    setResubmitSourceId(record.id);
    setExistingUrls(record.image_purged === 1 ? [] : parseImageUrls(record.image_urls));
    setWaybillNo(record.waybill_no);
    setExpenseType(EXPENSE_TYPES.includes(record.expense_type as (typeof EXPENSE_TYPES)[number]) ? record.expense_type : EXPENSE_TYPES[0]);
    setExpenseDate(record.expense_date >= minDateStr && record.expense_date <= todayStr ? record.expense_date : todayStr);
    setAppliedAmount(String(record.applied_amount));
    setDriverRemark(record.driver_remark || '');
    setCompressedImages([]);
    setFormError('');
    setFormSuccess('');
    setSelectedRecord(null);
    setActiveTab('NEW');
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    if (picked.length === 0) return;

    const totalCurrent = existingUrls.length + compressedImages.length;
    const remainingSlots = Math.max(0, 3 - totalCurrent);
    if (remainingSlots === 0) {
      setFormError('最多僅可上傳 3 張憑證圖片');
      return;
    }

    const toProcess = picked.slice(0, remainingSlots);
    setFormError('');
    setCompressing(true);

    try {
      const processed: CompressedItem[] = [];
      for (const rawFile of toProcess) {
        const res = await compressImageToJpeg(rawFile);
        processed.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
          file: res.file,
          previewUrl: res.previewUrl,
          sizeBytes: res.sizeBytes,
        });
      }
      setCompressedImages((prev) => [...prev, ...processed]);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '圖片壓縮失敗，請重新選擇圖片');
    } finally {
      setCompressing(false);
    }
  }

  function removeCompressedImage(id: string) {
    setCompressedImages((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  }

  function removeExistingUrl(url: string) {
    setExistingUrls((prev) => prev.filter((u) => u !== url));
  }

  const normalizedWaybill = waybillNo.trim().replace(/\s+/g, '').toUpperCase();
  const totalImageCount = existingUrls.length + compressedImages.length;

  function validateClientForm(): string | null {
    if (requireWaybillMatch && !normalizedWaybill) return '請輸入或掃描配送單號';
    if (!EXPENSE_TYPES.includes(expenseType as (typeof EXPENSE_TYPES)[number])) return '請選擇雜費類型';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) return '請選擇發生日期';
    if (expenseDate > todayStr) return '發生日期不可選擇未來日期';
    if (expenseDate < minDateStr) return '發生日期最早僅能選擇 35 天內的日期';

    const trimmedAmt = appliedAmount.trim();
    const numAmt = Number(trimmedAmt);
    if (!/^\d+(\.\d{1,2})?$/.test(trimmedAmt) || !Number.isFinite(numAmt) || numAmt <= 0) {
      return '金額必須大於 0，且最多小數點後兩位';
    }
    if (driverRemark.trim().length > 100) {
      return '備註最多不可超過 100 字';
    }
    if (totalImageCount < 1 || totalImageCount > 3) {
      return '請上傳 1 至 3 張憑證圖片';
    }
    return null;
  }

  async function executeSubmit() {
    setDuplicateConfirmOpen(false);
    setSubmitting(true);
    setFormError('');
    setFormSuccess('');

    const formData = new FormData();
    formData.append('waybill_no', normalizedWaybill);
    formData.append('expense_type', expenseType);
    formData.append('expense_date', expenseDate);
    formData.append('applied_amount', String(Number(appliedAmount.trim())));
    formData.append('driver_remark', driverRemark.trim());

    for (const item of compressedImages) {
      formData.append('images', item.file);
    }

    try {
      let saved: ExpenseRecord;
      if (editingId !== null) {
        formData.append('kept_image_urls', JSON.stringify(existingUrls));
        const res = await api.driverUpdateExpense(editingId, formData);
        saved = res.expense;
        setFormSuccess(
          saved.status === 'PENDING_APPROVAL'
            ? saved.matched_at
              ? '修改已儲存，並成功配對配送單，轉為「待審批」狀態！'
              : '修改已儲存，已轉為「待審批」狀態！'
            : '修改已儲存，目前仍為「待匹配」狀態，待後台導入配送單後將自動比對。'
        );
      } else {
        if (existingUrls.length > 0) {
          formData.append('reused_image_urls', JSON.stringify(existingUrls));
        }
        const res = await api.driverCreateExpense(formData);
        saved = res.expense;
        setFormSuccess(
          saved.status === 'PENDING_APPROVAL'
            ? saved.matched_at
              ? '已送出並自動配對到配送單，進入「待審批」狀態！'
              : '報銷申請已送出，直接進入「待審批」狀態！'
            : '已送出申請！系統尚未導入該配送單，已存為「待匹配」狀態。'
        );
      }

      resetFormToCreate();
      await loadExpenses(statusFilter);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : '提交失敗，請檢查欄位後再試');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setFormSuccess('');

    const validationErr = validateClientForm();
    if (validationErr) {
      setFormError(validationErr);
      return;
    }

    if (normalizedWaybill) {
      setSubmitting(true);
      try {
        const check = await api.driverCheckWaybill(normalizedWaybill, editingId ?? undefined);
        if (check.exists) {
          setSubmitting(false);
          setDuplicateConfirmOpen(true);
          return;
        }
      } catch {
        // If check fails transiently, allow server-side submit to handle
      }
    }

    await executeSubmit();
  }

  async function handleWithdraw(id: number) {
    setWithdrawing(true);
    try {
      const res = await api.driverWithdrawExpense(id);
      setExpenses((prev) =>
        statusFilter === 'ALL'
          ? prev.map((item) => (item.id === id ? res.expense : item))
          : prev.filter((item) => item.id !== id)
      );
      if (selectedRecord?.id === id) {
        setSelectedRecord(res.expense);
      }
      setConfirmWithdrawId(null);
    } catch {
      setConfirmWithdrawId(null);
    } finally {
      setWithdrawing(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-20 md:pb-10">
      {/* Compact Sticky Top Bar (52px) */}
      <header className="sticky top-0 z-30 h-13 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-5xl mx-auto h-full px-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/aistudio/JS_Logistics_Logo_52417113.jpeg"
              alt="忠迅物流有限公司 Logo"
              className="w-8 h-8 rounded-lg object-contain bg-white border border-slate-200 p-0.5 shrink-0"
            />
            <span className="text-base font-bold text-slate-900 whitespace-nowrap shrink-0">
              司機報銷系統
            </span>
            <span className="text-xs text-slate-500 truncate">
              {user.name} · <span className="font-mono-tabular">{user.driver_code}</span>
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('NEW')}
              className={`py-3 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'NEW'
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {editingId ? '編輯報銷' : '新增報銷'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('HISTORY')}
              className={`py-3 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'HISTORY'
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              過往紀錄
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('PASSWORD')}
              className={`py-3 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'PASSWORD'
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              修改密碼
            </button>
          </nav>

          <button
            type="button"
            onClick={onLogout}
            className="min-h-[40px] px-3 py-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-4 h-4" />
            <span>登出</span>
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-5">
        {activeTab === 'NEW' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h1 className="text-lg font-bold text-slate-900">
                    {editingId !== null
                      ? `編輯待匹配報銷單 #${editingId}`
                      : resubmitSourceId !== null
                      ? '修改並重新提交報銷'
                      : '新增雜費報銷申請'}
                  </h1>
                  <p className="text-xs text-slate-500 mt-1">
                    {editingId !== null
                      ? '修改後將立即更新報銷單並同步檢查配對狀態'
                      : requireWaybillMatch
                      ? '配送單號送出前將自動去除前後空白並轉為大寫'
                      : '配送單號為選填項目，送出後將直接進入待審批流程'}
                  </p>
                </div>

                {(editingId !== null || resubmitSourceId !== null) && (
                  <button
                    type="button"
                    onClick={resetFormToCreate}
                    className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
                  >
                    取消{editingId !== null ? '編輯' : '重提'}
                  </button>
                )}
              </div>

              <form onSubmit={handleFormSubmit} className="mt-5 space-y-5">
                {formError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm"
                  >
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                {formSuccess && (
                  <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
                    <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                    <span>{formSuccess}</span>
                  </div>
                )}

                {/* 配送單號 + 掃描條碼按鈕 */}
                <div>
                  <label htmlFor="waybill-no" className="block text-sm font-medium text-slate-700 mb-1.5">
                    配送單號{' '}
                    {requireWaybillMatch ? (
                      <span className="text-rose-600">*</span>
                    ) : (
                      <span className="text-xs font-normal text-slate-500">（選填）</span>
                    )}
                  </label>
                  <div className="flex items-stretch gap-2">
                    <input
                      id="waybill-no"
                      type="text"
                      value={waybillNo}
                      onChange={(e) => setWaybillNo(e.target.value)}
                      placeholder={
                        requireWaybillMatch ? '輸入或掃描配送單號' : '選填：輸入或掃描配送單號（無單號可留空）'
                      }
                      className="flex-1 min-w-0 min-h-[48px] px-3.5 py-2.5 text-base font-mono-tabular uppercase bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() => setScannerOpen(true)}
                      className="min-h-[48px] px-4 py-2.5 flex items-center justify-center gap-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 active:scale-[0.98] rounded-xl transition-all whitespace-nowrap shrink-0"
                    >
                      <ScanBarcode className="w-5 h-5" />
                      <span>掃描條碼</span>
                    </button>
                  </div>
                  {normalizedWaybill && (
                    <p className="mt-1.5 text-xs text-slate-500">
                      將送出單號：<span className="font-mono-tabular font-semibold text-slate-900">{normalizedWaybill}</span>
                    </p>
                  )}
                </div>

                {/* 雜費類型 (必填下拉) */}
                <div>
                  <label htmlFor="expense-type" className="block text-sm font-medium text-slate-700 mb-1.5">
                    雜費類型 <span className="text-rose-600">*</span>
                  </label>
                  <select
                    id="expense-type"
                    value={expenseType}
                    onChange={(e) => setExpenseType(e.target.value)}
                    className="w-full min-h-[48px] px-3.5 py-2.5 text-base bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  >
                    {EXPENSE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 發生日期 & 金額 */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="expense-date" className="block text-sm font-medium text-slate-700 mb-1.5">
                      發生日期 <span className="text-rose-600">*</span>
                    </label>
                    <input
                      id="expense-date"
                      type="date"
                      min={minDateStr}
                      max={todayStr}
                      value={expenseDate}
                      onChange={(e) => setExpenseDate(e.target.value)}
                      className="w-full min-h-[48px] px-3.5 py-2.5 text-base font-mono-tabular bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                    <p className="mt-1 text-[11px] text-slate-500 font-mono-tabular">
                      限 {minDateStr} 至 {todayStr} (35天內)
                    </p>
                  </div>

                  <div>
                    <label htmlFor="applied-amount" className="block text-sm font-medium text-slate-700 mb-1.5">
                      金額 (HKD) <span className="text-rose-600">*</span>
                    </label>
                    <input
                      id="applied-amount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      inputMode="decimal"
                      value={appliedAmount}
                      onChange={(e) => setAppliedAmount(e.target.value)}
                      placeholder="例如：150.50"
                      className="w-full min-h-[48px] px-3.5 py-2.5 text-base font-mono-tabular bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">須大於 0，最多小數點後兩位</p>
                  </div>
                </div>

                {/* 憑證圖片 (必填 1~3 張 + 前端自動壓縮 < 1MB) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-sm font-medium text-slate-700">
                      憑證圖片 <span className="text-rose-600">*</span>{' '}
                      <span className="text-xs font-normal text-slate-500">(必填 1~3 張，自動壓縮至 &lt;1MB)</span>
                    </span>
                    <span className="text-xs font-mono-tabular text-slate-500">{totalImageCount} / 3</span>
                  </div>

                  {/* Previews */}
                  {(existingUrls.length > 0 || compressedImages.length > 0) && (
                    <div className="grid grid-cols-3 gap-2.5 mb-3">
                      {existingUrls.map((url, idx) => (
                        <div key={url} className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                          <AuthImage
                            src={url}
                            alt={`已附憑證 ${idx + 1}`}
                            className="w-full h-24 object-cover"
                          />
                          <div className="px-2 py-1 text-[11px] text-slate-600 bg-white border-t border-slate-100 truncate">
                            已存憑證
                          </div>
                          <button
                            type="button"
                            onClick={() => removeExistingUrl(url)}
                            aria-label="移除圖片"
                            className="absolute top-1 right-1 w-7 h-7 rounded-full bg-slate-900/80 text-white flex items-center justify-center"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ))}

                      {compressedImages.map((item, idx) => (
                        <div key={item.id} className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                          <img
                            src={item.previewUrl}
                            alt={`壓縮預覽 ${idx + 1}`}
                            className="w-full h-24 object-cover"
                          />
                          <div className="px-2 py-1 text-[11px] font-mono-tabular text-emerald-700 font-medium bg-white border-t border-slate-100 truncate">
                            {formatFileSize(item.sizeBytes)}
                          </div>
                          <button
                            type="button"
                            onClick={() => removeCompressedImage(item.id)}
                            aria-label="移除圖片"
                            className="absolute top-1 right-1 w-7 h-7 rounded-full bg-slate-900/80 text-white flex items-center justify-center"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {totalImageCount < 3 && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="min-h-[52px] px-3 py-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 flex items-center justify-center gap-2 text-sm font-medium text-slate-700 cursor-pointer transition-colors">
                        <Camera className="w-5 h-5 text-blue-700" />
                        <span>{compressing ? '壓縮處理中...' : '拍攝憑證'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          disabled={compressing}
                          onChange={handleFileChange}
                          className="sr-only"
                        />
                      </label>

                      <label className="min-h-[52px] px-3 py-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 flex items-center justify-center gap-2 text-sm font-medium text-slate-700 cursor-pointer transition-colors">
                        <ImagePlus className="w-5 h-5 text-slate-700" />
                        <span>{compressing ? '壓縮處理中...' : '從相簿選擇'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          disabled={compressing}
                          onChange={handleFileChange}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* 備註 (選填，最多 100 字) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="driver-remark" className="text-sm font-medium text-slate-700">
                      備註（選填）
                    </label>
                    <span className="text-xs font-mono-tabular text-slate-400">
                      {driverRemark.length} / 100
                    </span>
                  </div>
                  <textarea
                    id="driver-remark"
                    rows={2}
                    maxLength={100}
                    value={driverRemark}
                    onChange={(e) => setDriverRemark(e.target.value)}
                    placeholder="說明事由、地點或補充資訊（最多 100 字）"
                    className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  />
                </div>

                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={submitting || compressing}
                    className="w-full min-h-[52px] px-6 py-3 text-base font-semibold text-white bg-blue-700 hover:bg-blue-800 active:scale-[0.99] disabled:opacity-50 rounded-xl transition-all"
                  >
                    {submitting
                      ? '處理與上傳中...'
                      : editingId !== null
                      ? '儲存修改並重新匹配'
                      : '送出報銷申請'}
                  </button>
                </div>
              </form>
            </section>

            {/* Right desktop summary */}
            <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h2 className="text-base font-semibold text-slate-900">近期提報紀錄</h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('HISTORY')}
                  className="text-xs font-medium text-blue-700 hover:underline min-h-[40px] px-2"
                >
                  查看全部
                </button>
              </div>
              {expenses.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">尚無報銷提報紀錄</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {expenses.slice(0, 5).map((item) => {
                    const meta = STATUS_META[item.status];
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setConfirmWithdrawId(null);
                          setSelectedRecord(item);
                        }}
                        className="w-full min-h-[60px] py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 px-1 rounded-lg transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 truncate">
                            <span className="font-mono-tabular">{item.waybill_no || '無配送單號'}</span> · {item.expense_type}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 font-mono-tabular truncate">
                            {item.expense_date} · 提交 {item.created_at || '-'}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-semibold text-slate-900 font-mono-tabular">
                            {formatCurrency(item.applied_amount)}
                          </div>
                          <div className={`text-xs font-medium ${meta.textClass}`}>{meta.label}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </aside>
          </div>
        )}

        {activeTab === 'HISTORY' && (
          <section className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
              <h1 className="text-lg font-bold text-slate-900">過往報銷紀錄</h1>
              <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
                {FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setStatusFilter(opt.value)}
                    className={`min-h-[44px] px-4 py-2 text-sm font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 ${
                      statusFilter === opt.value
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {loadingList ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
                載入報銷紀錄中...
              </div>
            ) : expenses.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
                <p className="text-sm text-slate-500">此篩選條件下尚無任何報銷紀錄</p>
                <button
                  type="button"
                  onClick={() => setActiveTab('NEW')}
                  className="mt-4 min-h-[48px] px-6 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors"
                >
                  新增一筆報銷
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {expenses.map((item) => {
                  const meta = STATUS_META[item.status];
                  const over3Days = isPendingMatchOver3Days(item);
                  const hasAdjustedAmount =
                    item.status === 'APPROVED' &&
                    item.approved_amount !== null &&
                    Math.abs(item.approved_amount - item.applied_amount) > 0.001;

                  return (
                    <article
                      key={item.id}
                      className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmWithdrawId(null);
                          setSelectedRecord(item);
                        }}
                        className="w-full text-left space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-xs text-slate-500 font-mono-tabular">
                              {item.expense_date} · #{item.id}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono-tabular mt-0.5">
                              提交：{item.created_at || '-'}
                            </div>
                            <h2 className="text-base font-bold text-slate-900 font-mono-tabular mt-0.5 truncate">
                              {item.waybill_no || '無配送單號'}
                            </h2>
                            <div className="text-sm text-slate-700 mt-0.5">{item.expense_type}</div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className={`text-sm font-semibold ${meta.textClass}`}>{meta.label}</div>
                            <div className="text-lg font-bold text-slate-900 font-mono-tabular mt-0.5">
                              {formatCurrency(item.applied_amount)}
                            </div>
                          </div>
                        </div>

                        {hasAdjustedAmount && (
                          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs space-y-1">
                            <div className="flex justify-between font-semibold text-emerald-800">
                              <span>核准金額</span>
                              <span className="font-mono-tabular">{formatCurrency(item.approved_amount)}</span>
                            </div>
                            {item.review_remark && (
                              <div className="text-emerald-700">金額調整原因：{item.review_remark}</div>
                            )}
                          </div>
                        )}

                        {item.status === 'REJECTED' && (
                          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                            拒絕原因：{item.review_remark || '審核未通過'}
                          </div>
                        )}

                        {over3Days && (
                          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-medium text-amber-800">
                            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                            <span>尚未匹配到配送單，請核對單號</span>
                          </div>
                        )}
                      </button>

                      {/* Bottom action bar per status */}
                      <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmWithdrawId(null);
                            setSelectedRecord(item);
                          }}
                          className="min-h-[44px] px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 flex items-center gap-1"
                        >
                          <span>查看憑證與詳情</span>
                          <ChevronRight className="w-4 h-4" />
                        </button>

                        <div className="flex items-center gap-2">
                          {item.status === 'PENDING_MATCH' && (
                            <>
                              <button
                                type="button"
                                onClick={() => startEditPendingMatch(item)}
                                className="min-h-[44px] px-3.5 py-2 flex items-center gap-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-xl transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>編輯修改</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedRecord(item);
                                  setConfirmWithdrawId(item.id);
                                }}
                                className="min-h-[44px] px-3.5 py-2 flex items-center gap-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>撤回刪除</span>
                              </button>
                            </>
                          )}

                          {item.status === 'PENDING_APPROVAL' && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedRecord(item);
                                setConfirmWithdrawId(item.id);
                              }}
                              className="min-h-[44px] px-3.5 py-2 flex items-center gap-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>撤回刪除</span>
                            </button>
                          )}

                          {item.status === 'REJECTED' && (
                            <button
                              type="button"
                              onClick={() => startResubmitRejected(item)}
                              className="min-h-[44px] px-3.5 py-2 flex items-center gap-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>修改並重新提交</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {activeTab === 'PASSWORD' && (
          <div className="max-w-lg mx-auto">
            <ChangePasswordPanel compact />
          </div>
        )}

        <footer className="mt-8 pb-4 text-center text-xs text-slate-400">
          此系統由 忠迅物流有限公司 擁有
        </footer>
      </main>

      {/* Mobile Fixed Bottom Navigation Bar (60px) */}
      <nav
        aria-label="司機主選單"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-15 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-3 h-full">
          <button
            type="button"
            onClick={() => setActiveTab('NEW')}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] ${
              activeTab === 'NEW' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <PlusCircle className="w-5 h-5" />
            <span className="text-[11px] font-medium">{editingId ? '編輯報銷' : '新增報銷'}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('HISTORY')}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] ${
              activeTab === 'HISTORY' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <ClipboardList className="w-5 h-5" />
            <span className="text-[11px] font-medium">過往紀錄</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('PASSWORD')}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] ${
              activeTab === 'PASSWORD' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <KeyRound className="w-5 h-5" />
            <span className="text-[11px] font-medium">修改密碼</span>
          </button>
        </div>
      </nav>

      {/* Barcode Scanner Modal */}
      <BarcodeScannerModal
        open={scannerOpen}
        onDetected={(code) => {
          setWaybillNo(code);
          setScannerOpen(false);
        }}
        onClose={() => setScannerOpen(false)}
      />

      {/* Duplicate Waybill Confirmation Modal */}
      {duplicateConfirmOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">重複配送單號提醒</h3>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                  此單號（<span className="font-mono-tabular font-semibold text-slate-900">{normalizedWaybill}</span>）已有報銷紀錄，確定要再次提交嗎？
                </p>
              </div>
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setDuplicateConfirmOpen(false)}
                className="flex-1 min-h-[48px] bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold rounded-xl transition-colors"
              >
                取消檢查
              </button>
              <button
                type="button"
                onClick={executeSubmit}
                className="flex-1 min-h-[48px] bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl transition-colors"
              >
                確定再次提交
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detail Bottom Sheet / Modal */}
      {selectedRecord && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={() => setSelectedRecord(null)}
        >
          <div
            className="w-full md:max-w-lg bg-white rounded-t-3xl md:rounded-2xl max-h-[88vh] overflow-y-auto p-5 sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-4 md:hidden" />
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <div className="text-xs text-slate-500 font-mono-tabular">
                  單號 #{selectedRecord.id} · {selectedRecord.expense_date}
                </div>
                <h3 className="text-lg font-bold text-slate-900 mt-0.5 font-mono-tabular">
                  {selectedRecord.waybill_no || '無配送單號'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                aria-label="關閉詳情"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-4 space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">狀態</span>
                <span className={`font-semibold ${STATUS_META[selectedRecord.status].textClass}`}>
                  {STATUS_META[selectedRecord.status].label}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">發生日期</span>
                <span className="font-mono-tabular text-slate-900">{selectedRecord.expense_date}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">提交時間</span>
                <span className="font-mono-tabular text-slate-900">{selectedRecord.created_at || '-'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">雜費類型</span>
                <span className="font-medium text-slate-900">{selectedRecord.expense_type}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">申請金額</span>
                <span className="font-semibold text-slate-900 font-mono-tabular">
                  {formatCurrency(selectedRecord.applied_amount)}
                </span>
              </div>
              {selectedRecord.status === 'APPROVED' &&
                selectedRecord.approved_amount !== null &&
                Math.abs(selectedRecord.approved_amount - selectedRecord.applied_amount) > 0.001 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">核准金額</span>
                    <span className="font-semibold text-emerald-700 font-mono-tabular">
                      {formatCurrency(selectedRecord.approved_amount)}
                    </span>
                  </div>
                )}

              {selectedRecord.driver_remark && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-slate-500 mb-1">司機備註</div>
                  <div className="text-slate-800">{selectedRecord.driver_remark}</div>
                </div>
              )}

              {selectedRecord.review_remark && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-slate-500 mb-1">
                    {selectedRecord.status === 'REJECTED' ? '拒絕原因' : '修改 / 審批備註'}
                    {selectedRecord.reviewer_name ? ` (${selectedRecord.reviewer_name})` : ''}
                  </div>
                  <div className={selectedRecord.status === 'REJECTED' ? 'text-rose-700 font-medium' : 'text-slate-800'}>
                    {selectedRecord.review_remark}
                  </div>
                </div>
              )}

              {isPendingMatchOver3Days(selectedRecord) && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-medium text-amber-800">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>尚未匹配到配送單，請核對單號</span>
                </div>
              )}

              <div className="pt-2 border-t border-slate-100">
                <div className="text-slate-500 mb-2">憑證照片</div>
                {selectedRecord.image_purged === 1 ? (
                  <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-3">
                    憑證圖片已超過 1 年保存期限，系統已自動清理
                  </p>
                ) : parseImageUrls(selectedRecord.image_urls).length === 0 ? (
                  <p className="text-xs text-slate-400">未上傳憑證圖片</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    {parseImageUrls(selectedRecord.image_urls).map((url, idx) => (
                      <AuthImage
                        key={url}
                        src={url}
                        alt={`憑證照片 ${idx + 1}`}
                        onClick={() => setLightboxUrl(url)}
                        className="w-full h-36 object-cover rounded-xl border border-slate-200 cursor-zoom-in"
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Actions */}
            {(selectedRecord.status === 'PENDING_MATCH' ||
              selectedRecord.status === 'PENDING_APPROVAL' ||
              selectedRecord.status === 'REJECTED') && (
              <div className="pt-4 border-t border-slate-100 space-y-2.5">
                {confirmWithdrawId === selectedRecord.id ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-rose-700 font-medium">
                      確定要撤回並刪除此筆報銷申請嗎？撤回後將無法恢復。
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={withdrawing}
                        onClick={() => handleWithdraw(selectedRecord.id)}
                        className="flex-1 min-h-[48px] bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold rounded-xl transition-colors"
                      >
                        {withdrawing ? '處理中...' : '確認撤回'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmWithdrawId(null)}
                        className="flex-1 min-h-[48px] bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold rounded-xl transition-colors"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    {selectedRecord.status === 'PENDING_MATCH' && (
                      <button
                        type="button"
                        onClick={() => startEditPendingMatch(selectedRecord)}
                        className="flex-1 min-h-[48px] bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl transition-colors"
                      >
                        編輯修改
                      </button>
                    )}

                    {(selectedRecord.status === 'PENDING_MATCH' ||
                      selectedRecord.status === 'PENDING_APPROVAL') && (
                      <button
                        type="button"
                        onClick={() => setConfirmWithdrawId(selectedRecord.id)}
                        className="flex-1 min-h-[48px] border border-rose-300 text-rose-700 hover:bg-rose-50 text-sm font-semibold rounded-xl transition-colors"
                      >
                        撤回刪除
                      </button>
                    )}

                    {selectedRecord.status === 'REJECTED' && (
                      <button
                        type="button"
                        onClick={() => startResubmitRejected(selectedRecord)}
                        className="w-full min-h-[48px] bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl transition-colors"
                      >
                        修改並重新提交
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Image Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/85 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <AuthImage
            src={lightboxUrl}
            alt="憑證原圖預覽"
            className="max-w-full max-h-[88vh] object-contain rounded-lg"
          />
        </div>
      )}
    </div>
  );
}
