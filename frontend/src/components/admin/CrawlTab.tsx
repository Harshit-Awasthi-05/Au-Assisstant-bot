import { CheckCircle2, FileWarning, RefreshCw } from 'lucide-react';
import type { StalePageItem } from '../../types';

interface CrawlTabProps {
  brandAccent: string;
  isCrawling: boolean;
  lastCrawlTime: string;
  indexedPages: number;
  indexedChunks: number;
  crawlLogTail: string;
  stalePages: StalePageItem[];
  onTriggerCrawl: () => void;
  onDismissFailure: (id: string) => void;
}

export function CrawlTab({
  brandAccent,
  isCrawling,
  lastCrawlTime,
  indexedPages,
  indexedChunks,
  crawlLogTail,
  stalePages,
  onTriggerCrawl,
  onDismissFailure,
}: CrawlTabProps) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500">Last Successful Crawl</p>
          <p className="text-base font-bold text-slate-900 mt-1">{lastCrawlTime}</p>
          <p className="text-[11px] text-emerald-600 font-medium mt-1.5 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> Live status from /admin/status
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500">Indexed Canonical Pages</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">{indexedPages.toLocaleString()}</p>
          <p className="text-[11px] text-slate-500 mt-1.5">Deduplicated via SHA-256 content hash</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500">Multilingual Vector Chunks</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">{indexedChunks.toLocaleString()}</p>
          <p className="text-[11px] text-slate-500 mt-1.5">Live chunk count from /health</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">On-Demand Refresh</p>
            <p className="text-xs text-slate-600 mt-1">Triggers POST /admin/refresh</p>
          </div>
          <button
            type="button"
            onClick={onTriggerCrawl}
            disabled={isCrawling}
            style={{ backgroundColor: brandAccent }}
            className="mt-3 w-full py-2 px-3 rounded-xl text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2 min-h-[40px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isCrawling ? 'animate-spin' : ''}`} />
            <span>{isCrawling ? 'Crawl Running...' : 'Refresh Crawl Now'}</span>
          </button>
        </div>
      </div>

      {crawlLogTail && (
        <div className="bg-slate-900 text-slate-100 rounded-2xl p-4 overflow-x-auto">
          <p className="text-xs font-semibold text-slate-400 mb-2">Latest Crawl Log Output</p>
          <pre className="text-[11px] font-mono whitespace-pre-wrap">{crawlLogTail}</pre>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileWarning className="w-4 h-4 text-amber-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Crawl Failures & Review Queue ({stalePages.length})
            </h2>
          </div>
          <span className="text-xs text-slate-500">Reported from crawl_report.json</span>
        </div>

        {stalePages.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No crawl failures reported.</div>
        ) : (
          <div className="divide-y divide-slate-200">
            {stalePages.map((item) => (
              <div
                key={item.id}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 break-all">{item.title}</span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                      {item.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{item.issue}</p>
                  <p className="text-[11px] font-mono text-slate-400 mt-1">
                    {item.url} • Last checked: {item.lastCrawled}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onDismissFailure(item.id)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50 shrink-0 min-h-[40px]"
                >
                  Dismiss
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
