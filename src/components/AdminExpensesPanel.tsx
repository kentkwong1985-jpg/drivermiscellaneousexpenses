import { useEffect, useState, type FormEvent } from 'react';
import {
  Search,
  X,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Edit3,
  Eye,
  Trash2,
} from 'lucide-react';
import { api, ApiError } from '../api/client';
import { AuthImage } from './AuthImage';
import { ImageLightbox } from './ImageLightbox';
import {
  STATUS_META,
  formatCurrency,
  parseImageUrls,
  type ExpenseRecord,
} from '../types';

interface AdminExpensesPanelProps {
  onDataChanged?: () => void;
}

type ApprovalTab = 'approval' | 'unmatched';
type ReviewMode = 'DIRECT' | 'MODIFIED' | 'REJECT';

export function AdminExpensesPanel({ onDataChanged }: AdminExpensesPanelProps) {
  const [activeTab, setActiveTab] = useState<ApprovalTab>('approval');

  // Filter states
  const [statusFilter, setStatusFilter] = useState<string>('PENDING_APPROVAL');
  const [waybillFilter, setWaybillFilter] = useState('');
  const [driverFilter, setDriverFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [requireWaybillMatch, setRequireWaybillMatch] = useState(false);
  const [loading, setLoading] = useState(false);

  // Review / detail modal
  const [selected, setSelected] = useState<ExpenseRecord | null>(null);
  const [reviewMode, setReviewMode] = useState<ReviewMode>('DIRECT');
  const [modifiedAmount, setModifiedAmount] = useState('');
  const [reviewRemark, setReviewRemark] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  async function loadList(tab = activeTab) {
    setLoading(true);
    try {
      const res = await api.adminGetExpenses({
        tab,
        status: tab === 'approval' ? statusFilter : undefined,
        waybill_no: waybillFilter.trim() || undefined,
        driver_q: driverFilter.trim() || undefined,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
      });
      setExpenses(res.expenses);
      if (typeof res.require_waybill_match === 'boolean') {
        setRequireWaybillMatch(res.require_waybill_match);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadList(activeTab);
  }, [activeTab, statusFilter]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    loadList(activeTab);
  }

  function handleResetFilters() {
    setWaybillFilter('');
    setDriverFilter('');
    setStartDate('');
    setEndDate('');
    if (activeTab === 'approval') {
      setStatusFilter('PENDING_APPROVAL');
    }
    setTimeout(() => {
      api
        .adminGetExpenses({
          tab: activeTab,
          status: activeTab === 'approval' ? 'PENDING_APPROVAL' : undefined,
        })
        .then((res) => setExpenses(res.expenses))
        .catch(() => {});
    }, 0);
  }

  function openDetail(record: ExpenseRecord) {
    setSelected(record);
    setReviewMode('DIRECT');
    setModifiedAmount(String(record.applied_amount));
    setReviewRemark('');
    setReviewError('');
  }

  function canReviewRecord(record: ExpenseRecord): boolean {
    return record.status === 'PENDING_APPROVAL' || (!requireWaybillMatch && record.status === 'PENDING_MATCH');
  }

  async function handleReviewSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selected || !canReviewRecord(selected)) return;
    setReviewError('');

    if (reviewMode === 'MODIFIED') {
      const num = Number(modifiedAmount);
      if (!/^\d+(\.\d{1,2})?$/.test(modifiedAmount.trim()) || !Number.isFinite(num) || num <= 0) {
        setReviewError('修改後的核准金額必須大於 0，且最多小數點後兩位');
        return;
      }
      if (!reviewRemark.trim()) {
        setReviewError('修改金額並通過時，必須填寫修改原因');
        return;
      }
    }

    if (reviewMode === 'REJECT' && !reviewRemark.trim()) {
      setReviewError('拒絕報銷單時，必須填寫拒絕原因');
      return;
    }

    setSubmitting(true);
    try {
      const action =
        reviewMode === 'DIRECT'
          ? 'APPROVE_DIRECT'
          : reviewMode === 'MODIFIED'
          ? 'APPROVE_MODIFIED'
          : 'REJECT';

      await api.adminReviewExpense(selected.id, {
        action,
        approved_amount:
          reviewMode === 'DIRECT'
            ? selected.applied_amount
            : reviewMode === 'MODIFIED'
            ? Number(modifiedAmount.trim())
            : 0,
        review_remark: reviewRemark.trim(),
      });

      setSelected(null);
      await loadList(activeTab);
      onDataChanged?.();
    } catch (err) {
      setReviewError(err instanceof ApiError ? err.message : '審批送出失敗');
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePurgeImages(id: number) {
    await api.adminPurgeExpenseImages(id);
    if (selected?.id === id) {
      setSelected({ ...selected, image_urls: '[]', image_purged: 1 });
    }
    await loadList(activeTab);
  }

  return (
    <div className="space-y-4">
      {/* Top 2 Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap gap-1.5" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'approval'}
          onClick={() => setActiveTab('approval')}
          className={`min-h-[42px] px-4 py-2 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
            activeTab === 'approval'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          {requireWaybillMatch ? '審批作業區（已匹配運單）' : '審批作業區'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'unmatched'}
          onClick={() => setActiveTab('unmatched')}
          className={`min-h-[42px] px-4 py-2 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
            activeTab === 'unmatched'
              ? 'bg-amber-600 text-white'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          {requireWaybillMatch ? '未匹配異常監控（唯讀）' : '未配對運單紀錄'}
        </button>
      </div>

      {/* Filter Bar */}
      <form
        onSubmit={handleSearchSubmit}
        className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
      >
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">配送單號</label>
          <input
            type="text"
            value={waybillFilter}
            onChange={(e) => setWaybillFilter(e.target.value)}
            placeholder="輸入配送單號"
            className="w-full min-h-[38px] px-3 py-1.5 text-sm font-mono-tabular border border-slate-300 rounded-lg"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">司機工號 / 姓名</label>
          <input
            type="text"
            value={driverFilter}
            onChange={(e) => setDriverFilter(e.target.value)}
            placeholder="例如：D001 或陳大文"
            className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
          />
        </div>

        {activeTab === 'approval' && (
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">審批狀態</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full min-h-[38px] px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="PENDING_APPROVAL">待審批</option>
              <option value="APPROVED">已通過</option>
              <option value="REJECTED">已拒絕</option>
              <option value="ALL">{requireWaybillMatch ? '全部已匹配紀錄' : '全部審批紀錄'}</option>
            </select>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">發生日（起）</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full min-h-[38px] px-3 py-1.5 text-sm font-mono-tabular border border-slate-300 rounded-lg"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">發生日（迄）</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full min-h-[38px] px-3 py-1.5 text-sm font-mono-tabular border border-slate-300 rounded-lg"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="submit"
            className="flex-1 min-h-[38px] px-3 py-1.5 flex items-center justify-center gap-1.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <Search className="w-4 h-4" />
            <span>查詢</span>
          </button>
          <button
            type="button"
            onClick={handleResetFilters}
            className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
          >
            重設
          </button>
        </div>
      </form>

      {/* Info Banner for Unmatched Monitoring */}
      {activeTab === 'unmatched' && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <span>
            {requireWaybillMatch ? (
              <>
                此分頁為唯讀異常監控，僅列出尚未匹配到配送單號（<span className="font-mono-tabular">PENDING_MATCH</span>）的報銷申請。請核對司機是否誤植單號，或前往「配送單號導入」補齊運單以自動喚醒。
              </>
            ) : (
              <>
                目前系統為「運單配對選用」模式：以下列出尚未配對到已導入運單的待審紀錄，您可直接點擊「進入審批」審核，或選擇於「配送單號導入」補齊運單資料作為核對參考。
              </>
            )}
          </span>
        </div>
      )}

      {/* Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">載入報銷資料中...</div>
        ) : expenses.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            {activeTab === 'unmatched' ? '目前沒有未匹配的異常紀錄' : '查無符合條件的報銷紀錄'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4 font-medium">單號 / 司機</th>
                  <th className="py-2.5 px-4 font-medium">配送單號</th>
                  <th className="py-2.5 px-4 font-medium">類型</th>
                  <th className="py-2.5 px-4 font-medium">發生日</th>
                  <th className="py-2.5 px-4 font-medium">提交時間</th>
                  <th className="py-2.5 px-4 font-medium text-right">申請金額</th>
                  {activeTab === 'approval' ? (
                    <th className="py-2.5 px-4 font-medium text-right">核准金額</th>
                  ) : (
                    <th className="py-2.5 px-4 font-medium text-right">已等待天數</th>
                  )}
                  <th className="py-2.5 px-4 font-medium">狀態</th>
                  <th className="py-2.5 px-4 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.map((row) => {
                  const meta = STATUS_META[row.status];
                  const isMultiClaim = (row.waybill_active_count || 0) > 1;
                  const waitDays = row.waiting_days ?? 0;

                  return (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className="font-mono-tabular text-slate-400">#{row.id}</span> ·{' '}
                        <span className="font-medium text-slate-900">{row.driver_name}</span>{' '}
                        <span className="text-xs text-slate-500 font-mono-tabular">({row.driver_code})</span>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular font-medium text-slate-900">
                            {row.waybill_no || '無配送單號'}
                          </span>
                          {row.waybill_no && (
                            <span
                              className={`text-[11px] font-medium ${
                                row.matched_at ? 'text-emerald-700' : 'text-slate-400'
                              }`}
                            >
                              · {row.matched_at ? '已配對' : '未配對'}
                            </span>
                          )}
                          {isMultiClaim && (
                            <span className="px-1.5 py-0.5 text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-300 rounded">
                              同單多筆
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{row.expense_type}</td>
                      <td className="py-2.5 px-4 font-mono-tabular text-slate-600 whitespace-nowrap">
                        {row.expense_date}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                        {row.created_at || '-'}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-right font-medium text-slate-900 whitespace-nowrap">
                        {formatCurrency(row.applied_amount)}
                      </td>
                      {activeTab === 'approval' ? (
                        <td className="py-2.5 px-4 font-mono-tabular text-right text-emerald-700 whitespace-nowrap">
                          {row.approved_amount !== null ? formatCurrency(row.approved_amount) : '-'}
                        </td>
                      ) : (
                        <td
                          className={`py-2.5 px-4 font-mono-tabular text-right font-semibold whitespace-nowrap ${
                            waitDays > 3 ? 'text-amber-700' : 'text-slate-700'
                          }`}
                        >
                          {waitDays} 天
                        </td>
                      )}
                      <td className={`py-2.5 px-4 font-medium whitespace-nowrap ${meta.textClass}`}>
                        {meta.label}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openDetail(row)}
                          className="min-h-[36px] px-3 py-1 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-lg transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{canReviewRecord(row) ? '進入審批' : '檢視'}</span>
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

      {/* Review / Detail Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelected(null)}
        >
          <div
            className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 max-h-[92vh] overflow-y-auto p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <div className="text-xs text-slate-500 font-mono-tabular">
                  報銷單 #{selected.id} · {selected.driver_name} ({selected.driver_code})
                </div>
                <div className="flex items-center gap-2 mt-1">
                  <h3 className="text-lg font-bold text-slate-900 font-mono-tabular">
                    {selected.waybill_no || '無配送單號'}
                  </h3>
                  {selected.waybill_no && (
                    <span
                      className={`text-xs font-medium ${
                        selected.matched_at ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      · {selected.matched_at ? '已配對導入運單' : '未配對導入運單'}
                    </span>
                  )}
                  {(selected.waybill_active_count || 0) > 1 && (
                    <span className="px-2 py-0.5 text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300 rounded">
                      同單多筆 ({selected.waybill_active_count} 筆)
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900"
                aria-label="關閉"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-4 grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm border-b border-slate-100">
              <div>
                <div className="text-xs text-slate-500">雜費類型</div>
                <div className="font-medium text-slate-900 mt-0.5">{selected.expense_type}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">發生日期</div>
                <div className="font-mono-tabular text-slate-900 mt-0.5">{selected.expense_date}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">申請金額</div>
                <div className="font-mono-tabular font-semibold text-slate-900 mt-0.5">
                  {formatCurrency(selected.applied_amount)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">目前狀態</div>
                <div className={`font-semibold mt-0.5 ${STATUS_META[selected.status].textClass}`}>
                  {STATUS_META[selected.status].label}
                </div>
              </div>
              <div className="col-span-2 sm:col-span-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500">提交時間</span>
                <span className="font-mono-tabular text-slate-700">{selected.created_at || '-'}</span>
              </div>
            </div>

            {selected.driver_remark && (
              <div className="py-3 border-b border-slate-100 text-sm">
                <span className="text-xs text-slate-500 block mb-1">司機備註</span>
                <span className="text-slate-800">{selected.driver_remark}</span>
              </div>
            )}

            {/* Receipt Images with Lightbox trigger */}
            <div className="py-4 border-b border-slate-100">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-medium text-slate-500">
                  憑證縮圖（點擊可開啟大圖燈箱放大與旋轉 90°）
                </span>
                {parseImageUrls(selected.image_urls).length > 0 && selected.image_purged === 0 && (
                  <button
                    type="button"
                    onClick={() => handlePurgeImages(selected.id)}
                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-rose-700"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>手動清理圖片</span>
                  </button>
                )}
              </div>

              {selected.image_purged === 1 ? (
                <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
                  憑證圖片已過期清理（清理時間：{selected.image_purged_at}）
                </p>
              ) : parseImageUrls(selected.image_urls).length === 0 ? (
                <p className="text-xs text-slate-400">未附帶憑證圖片</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {parseImageUrls(selected.image_urls).map((url, idx) => (
                    <AuthImage
                      key={url}
                      src={url}
                      alt={`憑證縮圖 ${idx + 1}`}
                      onClick={() => setLightboxUrl(url)}
                      className="w-full h-32 object-cover rounded-xl border border-slate-200 cursor-zoom-in hover:opacity-90 transition-opacity"
                    />
                  ))}
                </div>
              )}
            </div>

            {/* 3 Approval Operations */}
            {canReviewRecord(selected) ? (
              <form onSubmit={handleReviewSubmit} className="pt-4 space-y-4">
                {reviewError && (
                  <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                    {reviewError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setReviewMode('DIRECT');
                      setReviewError('');
                    }}
                    className={`min-h-[44px] px-3 py-2 flex items-center justify-center gap-1.5 text-xs font-semibold rounded-xl border transition-colors ${
                      reviewMode === 'DIRECT'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>直接通過</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setReviewMode('MODIFIED');
                      setReviewError('');
                    }}
                    className={`min-h-[44px] px-3 py-2 flex items-center justify-center gap-1.5 text-xs font-semibold rounded-xl border transition-colors ${
                      reviewMode === 'MODIFIED'
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <Edit3 className="w-4 h-4" />
                    <span>修改金額並通過</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setReviewMode('REJECT');
                      setReviewError('');
                    }}
                    className={`min-h-[44px] px-3 py-2 flex items-center justify-center gap-1.5 text-xs font-semibold rounded-xl border transition-colors ${
                      reviewMode === 'REJECT'
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <XCircle className="w-4 h-4" />
                    <span>拒絕</span>
                  </button>
                </div>

                {reviewMode === 'DIRECT' && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                    將依司機申請金額{' '}
                    <span className="font-mono-tabular font-bold">{formatCurrency(selected.applied_amount)}</span>{' '}
                    直接核准通過。
                  </div>
                )}

                {reviewMode === 'MODIFIED' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-blue-50/70 border border-blue-200">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        新核准金額 (HKD) <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={modifiedAmount}
                        onChange={(e) => setModifiedAmount(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        修改原因（必填） <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="text"
                        value={reviewRemark}
                        onChange={(e) => setReviewRemark(e.target.value)}
                        placeholder="請說明調整核准金額的原因"
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                )}

                {reviewMode === 'REJECT' && (
                  <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200">
                    <label className="block text-xs font-medium text-rose-900 mb-1">
                      拒絕原因（必填） <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      value={reviewRemark}
                      onChange={(e) => setReviewRemark(e.target.value)}
                      placeholder="請輸入明確的拒絕原因供司機檢視"
                      className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-rose-300 rounded-lg"
                    />
                  </div>
                )}

                {reviewMode === 'DIRECT' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      審批備註（選填）
                    </label>
                    <input
                      type="text"
                      value={reviewRemark}
                      onChange={(e) => setReviewRemark(e.target.value)}
                      placeholder="補充審批說明（選填）"
                      className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[46px] px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-xl transition-colors"
                >
                  {submitting
                    ? '送出審批中...'
                    : reviewMode === 'DIRECT'
                    ? '確認直接通過'
                    : reviewMode === 'MODIFIED'
                    ? '確認修改金額並通過'
                    : '確認拒絕申請'}
                </button>
              </form>
            ) : (
              <div className="pt-4 text-xs text-slate-500 space-y-1.5">
                {selected.status === 'PENDING_MATCH' ? (
                  <div className="text-amber-700 font-medium">
                    此紀錄尚未匹配配送單，目前為唯讀檢視（已等待 {selected.waiting_days ?? 0} 天）。
                  </div>
                ) : (
                  <>
                    <div className="text-slate-700 font-medium">
                      已結案審批紀錄不可修改
                      {selected.approved_amount !== null && ` · 核准金額：${formatCurrency(selected.approved_amount)}`}
                    </div>
                    {selected.reviewed_at && (
                      <div>
                        審批人員：{selected.reviewer_name || '-'} · 審批時間：
                        <span className="font-mono-tabular">{selected.reviewed_at}</span>
                      </div>
                    )}
                    {selected.review_remark && (
                      <div className="text-slate-800">審批備註 / 原因：{selected.review_remark}</div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <ImageLightbox url={lightboxUrl} onClose={() => setLightboxUrl(null)} />
    </div>
  );
}
