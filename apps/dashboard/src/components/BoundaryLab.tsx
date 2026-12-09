import { CheckCircle2, Download, FileCode2, Play, ShieldCheck, XCircle } from 'lucide-react';
import {
  renderSubmissionMarkdown,
  type BoundarySuiteReport,
} from '@pharos-gasless/guard';

interface BoundaryLabProps {
  suite: BoundarySuiteReport | null;
  running: boolean;
  onRerun: () => void;
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function BoundaryLab({ suite, running, onRerun }: BoundaryLabProps) {
  if (!suite) return null;

  const exportMarkdown = () => {
    downloadFile('fee-attribution-report.md', renderSubmissionMarkdown(suite), 'text/markdown');
  };

  const exportJson = () => {
    const json = JSON.stringify(
      suite,
      (_k, v) => (typeof v === 'bigint' ? v.toString() : v),
      2
    );
    downloadFile('boundary-results.json', json, 'application/json');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800/80 bg-slate-900/50 p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">
              Challenge Boundary Verification Suite (Case A, B, Control B &amp; Case C Bonus)
            </h3>
            <p className="text-xs text-slate-400">
              Mode: <span className="font-mono text-cyan-300">{suite.mode}</span> · Block Snapshot:{' '}
              <span className="font-mono text-slate-200">#{suite.initialSnapshot.blockNumber}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onRerun}
            disabled={running}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:border-cyan-500/50 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5 text-cyan-400" />
            {running ? 'Running...' : 'Re-run Suite'}
          </button>
          <button
            onClick={exportMarkdown}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
          >
            <Download className="h-3.5 w-3.5" />
            Export Section 7 (.md)
          </button>
          <button
            onClick={exportJson}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600"
          >
            <FileCode2 className="h-3.5 w-3.5" />
            Export JSON
          </button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {suite.cases.map((c) => (
          <div
            key={c.id}
            className="flex flex-col justify-between rounded-2xl border border-slate-800/80 bg-slate-900/50 p-5"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-semibold text-cyan-300">
                  {c.category}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    c.passed
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-rose-500/15 text-rose-300'
                  }`}
                >
                  {c.passed ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <XCircle className="h-3 w-3" />
                  )}
                  {c.passed ? 'PASS' : 'FAIL'}
                </span>
              </div>
              <h4 className="mt-2.5 text-sm font-semibold text-white">{c.title}</h4>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{c.summary}</p>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-[11px] text-slate-400">
              <span>
                Account B Control Integrity:{' '}
                <strong className="text-emerald-300">
                  {c.accountBIntact ? 'INTACT' : 'AFFECTED'}
                </strong>
              </span>
              {c.verdict && <span className="font-mono text-slate-300">{c.verdict}</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
