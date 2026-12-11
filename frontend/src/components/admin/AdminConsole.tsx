import { Activity, AlertTriangle, BarChart3, Database, LogOut } from 'lucide-react';
import type { useAdmin } from '../../hooks/useAdmin';
import type { ChatLogItem } from '../../types';
import { AdminLogin } from './AdminLogin';
import { AnalyticsTab } from './AnalyticsTab';
import { BenchmarkTab } from './BenchmarkTab';
import { CrawlTab } from './CrawlTab';

type AdminController = ReturnType<typeof useAdmin>;

interface AdminConsoleProps {
  brandPrimary: string;
  brandAccent: string;
  admin: AdminController;
  chatLogs: ChatLogItem[];
}

export function AdminConsole({
  brandPrimary,
  brandAccent,
  admin,
  chatLogs,
}: AdminConsoleProps) {
  return (
    <main className="flex-1 max-w-[1550px] w-full mx-auto px-4 sm:px-6 py-8">
      {!admin.adminSession ? (
        <AdminLogin
          brandPrimary={brandPrimary}
          brandAccent={brandAccent}
          loginEmail={admin.loginEmail}
          setLoginEmail={admin.setLoginEmail}
          loginKey={admin.loginKey}
          setLoginKey={admin.setLoginKey}
          loginRole={admin.loginRole}
          setLoginRole={admin.setLoginRole}
          loginError={admin.loginError}
          onSubmit={admin.handleAdminSignIn}
          onDemoLogin={admin.handleOneClickDemoLogin}
        />
      ) : (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-lg sm:text-xl font-bold text-slate-900">
                  AU Sahayak Governance & Benchmark Console
                </h1>
                <span
                  style={{ backgroundColor: `${brandPrimary}15`, color: brandPrimary }}
                  className="px-2.5 py-0.5 rounded-full text-xs font-semibold"
                >
                  {admin.adminSession.role}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Signed in as <span className="font-medium text-slate-700">{admin.adminSession.email}</span> • Session
                active since {admin.adminSession.signedInAt}
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={admin.handleAdminSignOut}
                className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1.5 min-h-[40px]"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>

          {admin.adminActionError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{admin.adminActionError}</span>
              </div>
              <button
                type="button"
                onClick={() => admin.setAdminActionError('')}
                className="text-red-700 hover:text-red-900 font-semibold underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'crawl', label: 'Crawl & Index Health', icon: Database },
                { id: 'benchmark', label: '150-Q Multilingual Benchmark', icon: BarChart3 },
                { id: 'analytics', label: 'Behaviour Analytics & Audit Logs', icon: Activity },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = admin.adminSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => admin.setAdminSubTab(tab.id)}
                  style={
                    active ? { backgroundColor: brandPrimary, color: '#fff', borderColor: brandPrimary } : undefined
                  }
                  className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium border transition-colors flex items-center gap-2 min-h-[44px] ${
                    active ? '' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {admin.adminSubTab === 'crawl' && (
            <CrawlTab
              brandAccent={brandAccent}
              isCrawling={admin.isCrawling}
              lastCrawlTime={admin.lastCrawlTime}
              indexedPages={admin.indexedPages}
              indexedChunks={admin.indexedChunks}
              crawlLogTail={admin.crawlLogTail}
              stalePages={admin.stalePages}
              onTriggerCrawl={admin.triggerOnDemandCrawl}
              onDismissFailure={admin.resolveStalePage}
            />
          )}

          {admin.adminSubTab === 'benchmark' && <BenchmarkTab />}

          {admin.adminSubTab === 'analytics' && (
            <AnalyticsTab
              brandPrimary={brandPrimary}
              brandAccent={brandAccent}
              chatLogs={chatLogs}
              logFilter={admin.logFilter}
              setLogFilter={admin.setLogFilter}
            />
          )}
        </div>
      )}
    </main>
  );
}
