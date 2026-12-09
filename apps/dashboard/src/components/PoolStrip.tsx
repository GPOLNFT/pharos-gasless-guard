import { AlertTriangle, CheckCircle2, PauseCircle, RefreshCw, Vault } from 'lucide-react';
import { PHAROS_EXPLORER_URL, type PoolHealth } from '@pharos-gasless/guard';

interface PoolStripProps {
  pools: PoolHealth[];
  loading: boolean;
  rpcError?: string;
  onRefresh: () => void;
}

const STATUS_STYLE: Record<PoolHealth['status'], string> = {
  HEALTHY: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  LOW_RUNWAY: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  BELOW_WATER_LEVEL: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  WITHDRAWING: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  DEPLETED: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  PAUSED: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
};

export function PoolStrip({ pools, loading, rpcError, onRefresh }: PoolStripProps) {
  return (
    <section className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-5 backdrop-blur-md">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/30">
            <Vault className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold tracking-wide text-slate-100">
              Live SponsorRegistry Pool &amp; Water-Level Telemetry
            </h2>
            <p className="text-xs text-slate-400">
              On-chain locked PROS balances, maxGasPrice caps &amp; water-level status (Atlantic v0.19.0)
            </p>
          </div>
        </div>
        <button
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Syncing RPC...' : 'Refresh On-Chain'}
        </button>
      </div>

      {rpcError && (
        <div className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          RPC sync warning: {rpcError}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {pools.map((pool) => (
          <div
            key={pool.sponsor}
            className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 transition hover:border-slate-700"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-white">{pool.label}</div>
                <a
                  href={`${PHAROS_EXPLORER_URL}/address/${pool.sponsor}`}
                  target="_blank"
                  rel="noreferrer"
                  className="block truncate font-mono text-xs text-cyan-400/90 hover:underline"
                >
                  {pool.sponsor}
                </a>
              </div>
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${STATUS_STYLE[pool.status]}`}
              >
                {pool.status === 'HEALTHY' ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : pool.status === 'PAUSED' ? (
                  <PauseCircle className="h-3 w-3" />
                ) : (
                  <AlertTriangle className="h-3 w-3" />
                )}
                {pool.status}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-800/80 pt-3">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">
                  Locked Pool
                </div>
                <div className="mt-0.5 whitespace-nowrap font-mono text-xs font-semibold text-slate-100">
                  {Number(pool.lockedBalancePhrs).toFixed(2)} PROS
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">
                  Gas Cap
                </div>
                <div className="mt-0.5 whitespace-nowrap font-mono text-xs font-semibold text-cyan-300">
                  {pool.maxGasPriceGwei} gwei
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">
                  Est. Runway
                </div>
                <div className="mt-0.5 whitespace-nowrap font-mono text-xs text-slate-300">
                  ~{pool.estimatedTxsRemaining.toLocaleString()} txs
                </div>
              </div>
            </div>

            {pool.alerts.length > 0 && (
              <div className="mt-3 rounded-lg bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200">
                {pool.alerts.join(' ')}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
