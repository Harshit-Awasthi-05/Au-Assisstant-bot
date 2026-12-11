import type { FormEvent } from 'react';
import { AlertTriangle, KeyRound, UserCheck } from 'lucide-react';
import { DEMO_ADMIN_KEY } from '../../constants';

interface AdminLoginProps {
  brandPrimary: string;
  brandAccent: string;
  loginEmail: string;
  setLoginEmail: (value: string) => void;
  loginKey: string;
  setLoginKey: (value: string) => void;
  loginRole: string;
  setLoginRole: (value: string) => void;
  loginError: string;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onDemoLogin: () => void;
}

export function AdminLogin({
  brandPrimary,
  brandAccent,
  loginEmail,
  setLoginEmail,
  loginKey,
  setLoginKey,
  loginRole,
  setLoginRole,
  loginError,
  onSubmit,
  onDemoLogin,
}: AdminLoginProps) {
  return (
    <div className="max-w-md mx-auto mt-6 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
      <div className="flex items-center gap-3 mb-5">
        <div
          style={{ backgroundColor: brandPrimary }}
          className="w-11 h-11 rounded-xl flex items-center justify-center text-white"
        >
          <KeyRound className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-lg font-bold text-slate-900">AU Sahayak Admin Sign In</h1>
          <p className="text-xs text-slate-500">Crawl Governance, Benchmarks & Audit Logs</p>
        </div>
      </div>

      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label htmlFor="admin-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Staff Email Address
          </label>
          <input
            id="admin-email"
            type="email"
            required
            value={loginEmail}
            onChange={(e) => setLoginEmail(e.target.value)}
            placeholder="admin@aubank.in"
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-purple-600/30 focus:border-purple-700 min-h-[44px]"
          />
        </div>

        <div>
          <label htmlFor="admin-key" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Admin API Key (X-Admin-Key)
          </label>
          <input
            id="admin-key"
            type="password"
            required
            value={loginKey}
            onChange={(e) => setLoginKey(e.target.value)}
            placeholder="Enter ADMIN_API_KEY"
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-purple-600/30 focus:border-purple-700 min-h-[44px]"
          />
        </div>

        <div>
          <label htmlFor="admin-role" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Governance Role
          </label>
          <select
            id="admin-role"
            value={loginRole}
            onChange={(e) => setLoginRole(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-600/30 focus:border-purple-700 min-h-[44px]"
          >
            <option value="RAG Ops Engineer">RAG Ops Engineer</option>
            <option value="Compliance Auditor">Compliance Auditor</option>
            <option value="Hackathon Judge">Hackathon Judge</option>
          </select>
        </div>

        {loginError && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{loginError}</span>
          </div>
        )}

        <button
          type="submit"
          style={{ backgroundColor: brandPrimary }}
          className="w-full py-2.5 px-4 rounded-xl text-white text-sm font-semibold hover:opacity-95 transition-opacity min-h-[44px]"
        >
          Sign In to Governance Console
        </button>
      </form>

      {DEMO_ADMIN_KEY && (
        <div className="mt-5 pt-5 border-t border-slate-200">
          <button
            type="button"
            onClick={onDemoLogin}
            style={{ borderColor: brandAccent, color: brandAccent }}
            className="w-full py-2.5 px-4 rounded-xl border-2 text-sm font-semibold hover:bg-orange-50/50 transition-colors flex items-center justify-center gap-2 min-h-[44px]"
          >
            <UserCheck className="w-4 h-4" />
            <span>One-Click Demo Judge Login</span>
          </button>
        </div>
      )}
    </div>
  );
}
