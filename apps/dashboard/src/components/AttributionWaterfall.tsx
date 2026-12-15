import { useState } from 'react';
import { ArrowRight, ExternalLink, FileSearch, Fuel, Receipt } from 'lucide-react';
import {
  PHAROS_CONTRACTS,
  PharosRpcClient,
  formatPhrs,
  parseFeeAttribution,
  type FeeAttributionReport,
  type FeeAttributionVerdict,
} from '@pharos-gasless/guard';
import type { Address, Hex } from 'viem';

interface AttributionWaterfallProps {
  rpcUrl: string;
  sampleReports: FeeAttributionReport[];
}

const VERDICT_BADGE: Record<FeeAttributionVerdict, string> = {
  SPONSOR_PAID_SUCCESS: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  SPONSOR_DRAINED_BY_APP_REVERT: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  SPONSOR_DECLINED_AT_EXECUTION: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  SENDER_SELF_PAID: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  REJECTED_NO_SETTLEMENT: 'border-slate-600/40 bg-slate-700/30 text-slate-300',
};

export function AttributionWaterfall({ rpcUrl, sampleReports }: AttributionWaterfallProps) {
  const [txInput, setTxInput] = useState('');
  const [sponsorInput, setSponsorInput] = useState<string>(PHAROS_CONTRACTS.challengeSponsor);
  const [active, setActive] = useState<FeeAttributionReport | null>(sampleReports[0] ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  const current = active ?? sampleReports[0] ?? null;

  async function inspectLiveTx(e: React.FormEvent) {
    e.preventDefault();
    if (!txInput.startsWith('0x') || txInput.length !== 66) {
      setError('Enter a valid 66-character 0x transaction hash.');
      return;
    }
    setLoading(true);
    setError(undefined);
    try {
      const rpc = new PharosRpcClient(rpcUrl);
      const res = await parseFeeAttribution(rpc, txInput as Hex, {
        sponsor: (sponsorInput.trim() || undefined) as Address | undefined,
      });
      setActive(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={inspectLiveTx}
        className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/50 p-4"
      >
        <label className="min-w-[260px] flex-1 space-y-1 text-xs">
          <span className="text-slate-400">Live Atlantic Testnet Tx Hash</span>
          <input
            value={txInput}
            onChange={(e) => setTxInput(e.target.value)}
            placeholder="0x... (paste any confirmed 0x53 or 0x2 transaction hash)"
            className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
          />
        </label>
        <label className="w-full space-y-1 text-xs sm:w-80">
          <span className="text-slate-400">Sponsor Contract (optional)</span>
          <input
            value={sponsorInput}
            onChange={(e) => setSponsorInput(e.target.value)}
            className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
          />
        </label>
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
        >
          <FileSearch className="h-3.5 w-3.5" />
          {loading ? 'Tracing...' : 'Parse Attribution'}
        </button>
      </form>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-2 rounded-2xl border border-slate-800/80 bg-slate-900/50 p-4 lg:col-span-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            <Receipt className="h-3.5 w-3.5 text-cyan-400" />
            Boundary Attribution Records
          </div>
          {sampleReports.map((r) => (
            <button
              key={r.txHash}
              onClick={() => setActive(r)}
              className={`w-full rounded-xl border p-3 text-left transition ${
                current?.txHash === r.txHash
                  ? 'border-cyan-500/60 bg-cyan-500/10'
                  : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-slate-200">
                  {r.senderBalance?.label ?? r.from.slice(0, 10)}
                </span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                  type {r.txType}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Payer: {r.actualPayer}</span>
                <span className="font-mono text-slate-300">{r.totalFeePhrs} PROS</span>
              </div>
            </button>
          ))}
        </div>

        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-5 lg:col-span-8">
          {current ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                  <div className="mb-1.5 text-sm font-bold text-white">
                    {current.actualPayer === 'SPONSOR_POOL'
                      ? current.executionStatus === 'SUCCESS'
                        ? 'Who Paid? Sponsor Pool (Gasless Success)'
                        : 'Who Paid? Sponsor Pool (App Reverted — Quota Still Spent)'
                      : current.actualPayer === 'SENDER'
                        ? 'Who Paid? Sender Directly (Not Sponsored)'
                        : 'No Fee Settled On-Chain'}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${VERDICT_BADGE[current.verdict]}`}
                    >
                      {current.verdict}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                      Exec: {current.executionStatus}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                      Quota Consumed: {current.quotaConsumed ? 'YES' : 'NO'}
                    </span>
                  </div>
                  <div className="mt-2 font-mono text-xs text-slate-400">
                    Tx: {current.txHash}
                  </div>
                </div>
                <a
                  href={current.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-cyan-300 hover:border-cyan-500/50"
                >
                  Explorer <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <p className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs leading-relaxed text-slate-200">
                {current.explanation}
              </p>

              <div className="grid gap-4 md:grid-cols-2">
                {current.senderBalance && (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                    <div className="text-xs font-semibold text-slate-300">
                      Sender Balance ({current.senderBalance.label ?? 'tx.from'})
                    </div>
                    <div className="mt-2 flex items-center gap-2 font-mono text-xs text-slate-400">
                      <span>{formatPhrs(current.senderBalance.beforeWei, 6)}</span>
                      <ArrowRight className="h-3 w-3 text-slate-500" />
                      <span className="text-white">
                        {formatPhrs(current.senderBalance.afterWei, 6)} PROS
                      </span>
                    </div>
                    <div
                      className={`mt-2 font-mono text-sm font-bold ${
                        current.senderBalance.deltaWei < 0n
                          ? 'text-rose-300'
                          : 'text-emerald-300'
                      }`}
                    >
                      Delta: {formatPhrs(current.senderBalance.deltaWei, 8)} PROS
                    </div>
                  </div>
                )}

                {current.sponsorPool && (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                    <div className="text-xs font-semibold text-slate-300">
                      SponsorRegistry Pool ({current.sponsorPool.label ?? 'Sponsor'})
                    </div>
                    <div className="mt-2 flex items-center gap-2 font-mono text-xs text-slate-400">
                      <span>{formatPhrs(current.sponsorPool.beforeWei, 4)}</span>
                      <ArrowRight className="h-3 w-3 text-slate-500" />
                      <span className="text-white">
                        {formatPhrs(current.sponsorPool.afterWei, 4)} PROS
                      </span>
                    </div>
                    <div
                      className={`mt-2 font-mono text-sm font-bold ${
                        current.sponsorPool.deltaWei < 0n
                          ? 'text-amber-300'
                          : 'text-slate-300'
                      }`}
                    >
                      Delta: {formatPhrs(current.sponsorPool.deltaWei, 8)} PROS
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-slate-950/40 px-4 py-3 text-xs text-slate-400">
                <div className="flex items-center gap-2">
                  <Fuel className="h-4 w-4 text-cyan-400" />
                  <span>
                    Gas Used: <strong className="font-mono text-slate-200">{current.gasUsed.toString()}</strong>
                  </span>
                </div>
                <div>
                  Effective Gas Price:{' '}
                  <strong className="font-mono text-slate-200">
                    {formatPhrs(current.effectiveGasPriceWei, 9)} PROS
                  </strong>
                </div>
                <div>
                  Block / Index:{' '}
                  <strong className="font-mono text-slate-200">
                    #{current.blockNumber.toString()} [{current.transactionIndex}]
                  </strong>
                </div>
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-400">
              Select a record or paste an Atlantic Testnet tx hash above.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
