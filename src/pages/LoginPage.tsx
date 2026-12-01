import { useState, type FormEvent } from 'react';
import { Truck, ShieldCheck, AlertCircle, ArrowRight } from 'lucide-react';
import { api, ApiError, setAuthToken } from '../api/client';
import type { CurrentUser } from '../types';

interface LoginPageProps {
  onLoginSuccess: (user: CurrentUser) => void;
}

type LoginTab = 'DRIVER' | 'ADMIN';

export function LoginPage({ onLoginSuccess }: LoginPageProps) {
  const [activeTab, setActiveTab] = useState<LoginTab>('DRIVER');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  function switchTab(tab: LoginTab) {
    setActiveTab(tab);
    setError('');
    setUsername('');
    setPassword('');
  }

  function fillCredentials(user: string, pass: string, tab: LoginTab) {
    setActiveTab(tab);
    setError('');
    setUsername(user);
    setPassword(pass);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setError('請輸入登入帳號與密碼');
      return;
    }

    setSubmitting(true);
    try {
      if (activeTab === 'DRIVER') {
        const res = await api.driverLogin(trimmedUser, password);
        setAuthToken(res.token);
        onLoginSuccess(res.user);
      } else {
        const res = await api.adminLogin(trimmedUser, password);
        setAuthToken(res.token);
        onLoginSuccess(res.user);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '登入失敗，請稍後再試');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
        {/* Left column: System context */}
        <div className="lg:col-span-6 flex flex-col justify-between bg-slate-900 text-white rounded-2xl p-8 lg:p-10">
          <div>
            <div className="text-sm font-medium text-slate-300 tracking-wide">
              車隊營運與財務結算平台
            </div>
            <h1 className="mt-3 text-2xl sm:text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
              司機雜費報銷與審批管理系統
            </h1>
            <p className="mt-4 text-sm sm:text-base text-slate-300 leading-relaxed">
              整合司機行動端憑證提報、運單號自動比對與財務後台分級審批流程，確保每筆過路費、停車費與裝卸雜費帳實相符。
            </p>

            <div className="mt-8 pt-6 border-t border-slate-800 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-slate-800 text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Truck className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">司機行動提報端</div>
                  <div className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                    輸入運單號與上傳現場單據照片，隨時追蹤匹配與核准進度。
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-slate-800 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">運單比對與分級審批</div>
                  <div className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                    批次導入運單自動將待匹配紀錄轉入審批佇列，支援管理員與審核員權限隔離。
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-800 text-xs text-slate-400">
            <div className="font-medium text-slate-300 mb-2">測試帳號快速填入</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => fillCredentials('driver1', 'driver123', 'DRIVER')}
                className="text-left px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700 transition-colors"
              >
                <div className="text-slate-200 font-medium">司機 陳大文</div>
                <div className="font-mono-tabular text-[11px] text-slate-400 mt-0.5">driver1 / driver123</div>
              </button>
              <button
                type="button"
                onClick={() => fillCredentials('admin', 'admin123', 'ADMIN')}
                className="text-left px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700 transition-colors"
              >
                <div className="text-slate-200 font-medium">超級管理員</div>
                <div className="font-mono-tabular text-[11px] text-slate-400 mt-0.5">admin / admin123</div>
              </button>
              <button
                type="button"
                onClick={() => fillCredentials('reviewer', 'reviewer123', 'ADMIN')}
                className="text-left px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700 transition-colors"
              >
                <div className="text-slate-200 font-medium">一般審核員</div>
                <div className="font-mono-tabular text-[11px] text-slate-400 mt-0.5">reviewer / reviewer123</div>
              </button>
            </div>
          </div>
        </div>

        {/* Right column: Login form */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 lg:p-10 flex flex-col justify-center">
          <div>
            <h2 className="text-xl font-bold text-slate-900">系統帳號登入</h2>
            <p className="text-sm text-slate-500 mt-1">請選擇您的身分入口並輸入帳號密碼</p>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'DRIVER'}
              onClick={() => switchTab('DRIVER')}
              className={`min-h-[44px] flex items-center justify-center gap-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'DRIVER'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Truck className="w-4 h-4" />
              <span>司機登入</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'ADMIN'}
              onClick={() => switchTab('ADMIN')}
              className={`min-h-[44px] flex items-center justify-center gap-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'ADMIN'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>管理後台登入</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label htmlFor="login-username" className="block text-sm font-medium text-slate-700 mb-1.5">
                {activeTab === 'DRIVER' ? '司機登入帳號' : '後台管理帳號'}
              </label>
              <input
                id="login-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={activeTab === 'DRIVER' ? '例如：driver1' : '例如：admin 或 reviewer'}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-sm font-medium text-slate-700 mb-1.5">
                登入密碼
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="請輸入密碼"
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] px-6 py-3 flex items-center justify-center gap-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-xl transition-colors"
              >
                <span>{submitting ? '驗證登入中...' : activeTab === 'DRIVER' ? '進入司機報銷系統' : '進入管理審批後台'}</span>
                {!submitting && <ArrowRight className="w-4 h-4" />}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
