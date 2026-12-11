import { BENCHMARK_METRICS } from '../../constants';

export function BenchmarkTab() {
  const stats = [
    { label: 'Hit@1 Accuracy', value: `${BENCHMARK_METRICS.overall.hitAt1}%`, sub: 'Exact top page match' },
    { label: 'Hit@5 Retrieval', value: `${BENCHMARK_METRICS.overall.hitAt5}%`, sub: 'Target ≥ 85.0% passed' },
    { label: 'Mean Reciprocal Rank', value: BENCHMARK_METRICS.overall.mrr, sub: 'Hybrid + Rerank fusion' },
    { label: 'Number Grounding', value: `${BENCHMARK_METRICS.overall.groundingPass}%`, sub: '0 unverified figures' },
    { label: 'P95 End-to-End', value: BENCHMARK_METRICS.overall.p95Latency, sub: 'Streamed first token' },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {stats.map((stat, idx) => (
          <div key={idx} className="bg-white border border-slate-200 rounded-2xl p-5">
            <p className="text-xs text-slate-500 font-medium">{stat.label}</p>
            <p className="text-2xl font-bold text-slate-900 mt-1">{stat.value}</p>
            <p className="text-[11px] text-emerald-700 font-medium mt-1">{stat.sub}</p>
          </div>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Evaluation Breakdown Across 150 Questions (EN / हिंदी / Hinglish)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-3 px-5 font-semibold">Language Slice</th>
                <th className="py-3 px-5 font-semibold">Eval Questions</th>
                <th className="py-3 px-5 font-semibold">Hit@1</th>
                <th className="py-3 px-5 font-semibold">Hit@5</th>
                <th className="py-3 px-5 font-semibold">MRR</th>
                <th className="py-3 px-5 font-semibold">Human Thumbs-Down</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {BENCHMARK_METRICS.byLang.map((row) => (
                <tr key={row.lang} className="hover:bg-slate-50/70">
                  <td className="py-3.5 px-5 font-semibold text-slate-900">{row.lang}</td>
                  <td className="py-3.5 px-5 text-slate-600">{row.count}</td>
                  <td className="py-3.5 px-5 font-medium text-slate-800">{row.hitAt1}%</td>
                  <td className="py-3.5 px-5 font-semibold text-emerald-700">{row.hitAt5}%</td>
                  <td className="py-3.5 px-5 text-slate-800">{row.mrr}</td>
                  <td className="py-3.5 px-5 text-slate-600">{row.thumbsDown}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
