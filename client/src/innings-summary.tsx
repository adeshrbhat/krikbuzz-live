import { useEffect, useState } from 'react';
import type { InningsSummary, InningsSummaryResponse } from '../../shared/innings-summary.ts';

export function InningsHighlights({ refreshKey }: { refreshKey: string | undefined }) {
  const [summary, setSummary] = useState<InningsSummary | null>();
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!refreshKey) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);

    async function refresh() {
      try {
        const response = await fetch('/api/matches/demo/innings-summary', { signal, cache: 'no-store' });
        if (!response.ok) throw new Error('Summary unavailable');
        const data: InningsSummaryResponse = await response.json();
        if (controller.signal.aborted) return;
        setSummary(data.summary);
        setError(false);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }

    void refresh();
    return () => controller.abort();
  }, [refreshKey]);

  return (
    <section aria-labelledby="innings-highlights" className="match-panel">
      <h2 id="innings-highlights" className="text-lg font-semibold">Innings highlights</h2>
      <div aria-live="polite" className="mt-2 text-sm">
        {error && <p className="text-amber-200">Could not refresh the innings highlights.</p>}
        {!error && summary === undefined && <p className="text-emerald-100">Loading innings highlights…</p>}
        {!error && summary === null && <p className="text-emerald-100">Highlights appear when an innings finishes.</p>}
        {summary && (
          <>
            <p className="text-emerald-100">{summary.team} · Cycle {summary.cycle} · Innings {summary.innings}</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {summary.highlights.map((line) => <li key={line}>{line}</li>)}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
