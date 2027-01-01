import { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { AlertTriangle, Download, FileSpreadsheet, Search } from 'lucide-react';
import { api, ApiError } from '../api/client';
import {
  STATUS_META,
  formatCurrency,
  parseImageUrls,
  type DriverAccountRow,
  type ExportPreviewResponse,
} from '../types';

function getMonthBounds(ym: string): { start: string; end: string } {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) {
    const now = new Date();
    const fallbackYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return getMonthBounds(fallbackYm);
  }
  const lastDay = new Date(y, m, 0).getDate();
  return {
    start: `${yStr}-${mStr}-01`,
    end: `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function AdminExportPanel() {
  const now = new Date();
  const initialMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const initialBounds = getMonthBounds(initialMonth);

  const [selectedMonth, setSelectedMonth] = useState(initialMonth);
  const [startDate, setStartDate] = useState(initialBounds.start);
  const [endDate, setEndDate] = useState(initialBounds.end);
  const [driverId, setDriverId] = useState('');
  const [onlyApproved, setOnlyApproved] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [drivers, setDrivers] = useState<DriverAccountRow[]>([]);
  const [preview, setPreview] = useState<ExportPreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activePreviewTab, setActivePreviewTab] = useState<'SUMMARY' | 'DETAIL'>('SUMMARY');

  useEffect(() => {
    api
      .adminGetDrivers()
      .then((res) => setDrivers(res.drivers))
      .catch(() => {});
  }, []);

  async function loadPreview(s = startDate, e = endDate, d = driverId, approved = onlyApproved, st = statusFilter) {
    setError('');
    setLoading(true);
    try {
      const res = await api.adminGetExportPreview({
        start_date: s,
        end_date: e,
        driver_id: d || undefined,
        only_approved: approved,
        status: approved ? 'APPROVED' : st,
      });
      setPreview(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '查詢匯出預覽失敗');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPreview();
  }, [startDate, endDate, driverId, onlyApproved, statusFilter]);

  function handleMonthChange(ym: string) {
    setSelectedMonth(ym);
    if (ym) {
      const bounds = getMonthBounds(ym);
      setStartDate(bounds.start);
      setEndDate(bounds.end);
    }
  }

  function handleExportExcel() {
    if (!preview) return;
    const origin = window.location.origin;

    // Sheet 1 - 月結匯總表
    const sheet1Data =
      preview.summaryRows.length > 0
        ? preview.summaryRows.map((r) => ({
            司機工號: r.driver_code,
            司機姓名: r.driver_name,
            已通過總筆數: r.approved_count,
            申請總金額: r.total_applied_amount,
            核准總金額: r.total_approved_amount,
          }))
        : [
            {
              司機工號: '',
              司機姓名: '該區間無已通過紀錄',
              已通過總筆數: 0,
              申請總金額: 0,
              核准總金額: 0,
            },
          ];

    // Sheet 2 - 雜費明細表
    const sheet2Data =
      preview.detailRows.length > 0
        ? preview.detailRows.map((r) => {
            const imageText =
              r.image_purged === 1
                ? '已過期清理'
                : parseImageUrls(r.image_urls)
                    .map((u) => `${origin}${u}`)
                    .join('\n') || '-';

            return {
              配送單號: r.waybill_no,
              司機工號: r.driver_code,
              司機姓名: r.driver_name,
              發生日: r.expense_date,
              提交時間: r.created_at || '-',
              雜費類型: r.expense_type,
              申請金額: r.applied_amount,
              核准金額: r.approved_amount ?? '',
              審批狀態: STATUS_META[r.status]?.label || r.status,
              司機備註: r.driver_remark || '',
              審批人: r.reviewer_name || '',
              審批時間: r.reviewed_at || '',
              審批備註: r.review_remark || '',
              憑證圖片完整URL: imageText,
            };
          })
        : [
            {
              配送單號: '',
              司機工號: '',
              司機姓名: '該區間無符合明細',
              發生日: '',
              提交時間: '',
              雜費類型: '',
              申請金額: '',
              核准金額: '',
              審批狀態: '',
              司機備註: '',
              審批人: '',
              審批時間: '',
              審批備註: '',
              憑證圖片完整URL: '',
            },
          ];

    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(sheet1Data);
    ws1['!cols'] = [{ wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, ws1, '月結匯總表');

    const ws2 = XLSX.utils.json_to_sheet(sheet2Data);
    ws2['!cols'] = [
      { wch: 18 },
      { wch: 12 },
      { wch: 14 },
      { wch: 12 },
      { wch: 20 },
      { wch: 14 },
      { wch: 12 },
      { wch: 12 },
      { wch: 12 },
      { wch: 24 },
      { wch: 14 },
      { wch: 20 },
      { wch: 24 },
      { wch: 48 },
    ];
    XLSX.utils.book_append_sheet(wb, ws2, '雜費明細表');

    XLSX.writeFile(wb, `司機雜費結算報表_${startDate}_至_${endDate}.xlsx`);
  }

  const pendingApp = preview?.warningCounts.pendingApproval ?? 0;
  const pendingMat = preview?.warningCounts.pendingMatch ?? 0;
  const hasClosingGap = pendingApp > 0 || pendingMat > 0;

  return (
    <div className="space-y-5">
      {/* Filter Controls */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">雜費結算統計與 Excel 導出</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              嚴格依據「費用發生日 (expense_date)」統計與篩選，導出檔內含「月結匯總表」與「雜費明細表」兩個工作表
            </p>
          </div>
          <button
            type="button"
            disabled={!preview || loading}
            onClick={handleExportExcel}
            className="min-h-[44px] px-5 py-2.5 flex items-center justify-center gap-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-xl transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>導出 Excel (.xlsx)</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">快速選擇統計月份</label>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => handleMonthChange(e.target.value)}
              className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-tabular border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">發生日（起）</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setSelectedMonth('');
                setStartDate(e.target.value);
              }}
              className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-tabular border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">發生日（迄）</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setSelectedMonth('');
                setEndDate(e.target.value);
              }}
              className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-tabular border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">特定司機篩選</label>
            <select
              value={driverId}
              onChange={(e) => setDriverId(e.target.value)}
              className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="">全部司機</option>
              {drivers.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {d.driver_code} - {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">明細狀態條件</label>
            <div className="min-h-[40px] flex items-center gap-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyApproved}
                  onChange={(e) => setOnlyApproved(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-700"
                />
                <span>僅導出已通過</span>
              </label>
            </div>
          </div>
        </div>

        {!onlyApproved && (
          <div className="flex items-center gap-3 pt-1">
            <label className="text-xs font-medium text-slate-600">明細篩選狀態：</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-[36px] px-3 py-1 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="ALL">全部狀態</option>
              <option value="APPROVED">已通過</option>
              <option value="PENDING_APPROVAL">待審批</option>
              <option value="PENDING_MATCH">待匹配</option>
              <option value="REJECTED">已拒絕</option>
              <option value="WITHDRAWN">已撤回</option>
            </select>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">{error}</div>
        )}
      </section>

      {/* 關帳防漏警示 Banner */}
      {hasClosingGap && (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-900"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" />
          <div className="text-sm leading-relaxed">
            <span className="font-semibold">關帳防漏警示：</span>
            注意：該區間內目前尚有{' '}
            <span className="font-mono-tabular font-bold text-amber-950">{pendingApp}</span> 筆待審批
            {pendingMat > 0 && (
              <>
                、<span className="font-mono-tabular font-bold text-amber-950">{pendingMat}</span> 筆待匹配
              </>
            )}
            紀錄未納入已通過匯總金額。
          </div>
        </div>
      )}

      {/* Preview Tables */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActivePreviewTab('SUMMARY')}
              className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                activePreviewTab === 'SUMMARY'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Sheet 1：月結匯總表預覽 ({preview?.summaryRows.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setActivePreviewTab('DETAIL')}
              className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                activePreviewTab === 'DETAIL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Sheet 2：雜費明細表預覽 ({preview?.detailRows.length ?? 0})
            </button>
          </div>

          <button
            type="button"
            onClick={() => loadPreview()}
            className="min-h-[36px] px-3 py-1 inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900"
          >
            <Search className="w-3.5 h-3.5" />
            <span>重新整理預覽</span>
          </button>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">計算統計預覽中...</div>
        ) : activePreviewTab === 'SUMMARY' ? (
          !preview || preview.summaryRows.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 flex flex-col items-center gap-2">
              <FileSpreadsheet className="w-6 h-6 text-slate-300" />
              <span>該發生日區間內尚無已通過（APPROVED）的報銷紀錄</span>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">司機工號</th>
                    <th className="py-2.5 px-4 font-medium">司機姓名</th>
                    <th className="py-2.5 px-4 font-medium text-right">已通過總筆數</th>
                    <th className="py-2.5 px-4 font-medium text-right">申請總金額</th>
                    <th className="py-2.5 px-4 font-medium text-right">核准總金額</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.summaryRows.map((row) => (
                    <tr key={row.driver_id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono-tabular font-semibold text-slate-900">{row.driver_code}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{row.driver_name}</td>
                      <td className="py-2.5 px-4 font-mono-tabular text-right">{row.approved_count} 筆</td>
                      <td className="py-2.5 px-4 font-mono-tabular text-right text-slate-700">
                        {formatCurrency(row.total_applied_amount)}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-right font-bold text-emerald-700">
                        {formatCurrency(row.total_approved_amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : !preview || preview.detailRows.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">該篩選條件下無雜費明細紀錄</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4 font-medium">配送單號</th>
                  <th className="py-2.5 px-4 font-medium">司機</th>
                  <th className="py-2.5 px-4 font-medium">發生日</th>
                  <th className="py-2.5 px-4 font-medium">提交時間</th>
                  <th className="py-2.5 px-4 font-medium">雜費類型</th>
                  <th className="py-2.5 px-4 font-medium text-right">申請金額</th>
                  <th className="py-2.5 px-4 font-medium text-right">核准金額</th>
                  <th className="py-2.5 px-4 font-medium">狀態</th>
                  <th className="py-2.5 px-4 font-medium">審批人 / 備註</th>
                  <th className="py-2.5 px-4 font-medium">憑證連結狀態</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.detailRows.map((row) => {
                  const meta = STATUS_META[row.status];
                  const imgCount = parseImageUrls(row.image_urls).length;
                  return (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono-tabular font-medium text-slate-900 whitespace-nowrap">
                        {row.waybill_no || '無單號'}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className="font-mono-tabular text-slate-600">{row.driver_code}</span> · {row.driver_name}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-slate-600 whitespace-nowrap">
                        {row.expense_date}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                        {row.created_at || '-'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{row.expense_type}</td>
                      <td className="py-2.5 px-4 font-mono-tabular text-right whitespace-nowrap">
                        {formatCurrency(row.applied_amount)}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-right text-emerald-700 whitespace-nowrap">
                        {row.approved_amount !== null ? formatCurrency(row.approved_amount) : '-'}
                      </td>
                      <td className={`py-2.5 px-4 font-medium whitespace-nowrap ${meta.textClass}`}>
                        {meta.label}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 max-w-[200px] truncate">
                        {row.reviewer_name ? `${row.reviewer_name}: ${row.review_remark || '-'}` : '-'}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        {row.image_purged === 1 ? (
                          <span className="text-slate-500">已過期清理</span>
                        ) : (
                          <span className="text-blue-700 font-mono-tabular">{imgCount} 個檔案 URL</span>
                        )}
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
  );
}
