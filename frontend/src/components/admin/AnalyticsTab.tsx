import { BENCHMARK_METRICS } from '../../constants';
import type { ChatLogItem } from '../../types';

interface AnalyticsTabProps {
  brandPrimary: string;
  brandAccent: string;
  chatLogs: ChatLogItem[];
  logFilter: 'all' | 'flagged';
  setLogFilter: (filter: 'all' | 'flagged') => void;
}

export function AnalyticsTab({
  brandPrimary,
  brandAccent,
  chatLogs,
  logFilter,
  setLogFilter,
}: AnalyticsTabProps) {
  const visibleLogs = chatLogs.filter((l) => (logFilter === 'flagged' ? l.flagged : true));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Most-Asked Discovery Topics</h2>
          <div className="space-y-3.5">
            {BENCHMARK_METRICS.topQueries.map((item) => (
              <div key={item.topic}>
                <div className="flex justify-between text-xs font-medium mb-1">
                  <span className="text-slate-700">{item.topic}</span>
                  <span className="text-slate-900 font-semibold">{item.share}%</span>
                </div>
                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    style={{ width: `${item.share * 2.8}%`, backgroundColor: brandPrimary }}
                    className="h-full rounded-full"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Most-Used Guided Journeys</h2>
          <div className="space-y-3">
            {BENCHMARK_METRICS.journeyStats.map((j) => (
              <div
                key={j.name}
                className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900">{j.name}</p>
                  <p className="text-xs text-slate-500">{j.completions} guided sessions completed</p>
                </div>
                <span
                  style={{ backgroundColor: `${brandAccent}15`, color: brandAccent }}
                  className="px-2.5 py-1 rounded-lg text-xs font-bold"
                >
                  {j.rate} completion
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900">
            PII-Redacted Chat Logs & Flagged Low-Confidence Queries
          </h2>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setLogFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                logFilter === 'all'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200'
              }`}
            >
              All Logs ({chatLogs.length})
            </button>
            <button
              type="button"
              onClick={() => setLogFilter('flagged')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                logFilter === 'flagged'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-white text-slate-600 border-slate-200'
              }`}
            >
              Flagged Only ({chatLogs.filter((l) => l.flagged).length})
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-200">
          {visibleLogs.map((log) => (
            <div
              key={log.id}
              className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] text-slate-400">{log.id}</span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold">
                    {log.lang}
                  </span>
                  <span className="text-xs text-slate-400">{log.time}</span>
                  {log.flagged && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold">
                      Flagged
                    </span>
                  )}
                </div>
                <p className="text-sm font-medium text-slate-900 mt-1">{log.query}</p>
                {(log.flagReason || log.note) && (
                  <p className="text-xs text-slate-500 mt-0.5">{log.flagReason || log.note}</p>
                )}
              </div>

              <div className="flex items-center gap-3 text-xs shrink-0">
                <span className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 font-mono">
                  Rerank: {log.rerankScore !== null ? log.rerankScore : 'N/A'}
                </span>
                <span className="text-slate-500">{log.latency}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
