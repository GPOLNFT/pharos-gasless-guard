import { useCallback, useEffect, useState } from 'react';
import { Activity, Layers, Radar, Shield, Terminal } from 'lucide-react';
import {
  PHAROS_ATLANTIC_CHAIN_ID,
  PHAROS_CONTRACTS,
  PHAROS_DEFAULT_RPC_URL,
  PharosRpcClient,
  inspectChallengePools,
  runBoundarySuite,
  type BoundarySuiteReport,
  type PoolHealth,
} from '@pharos-gasless/guard';
import liveEvidenceJson from '../../../reports/boundary-results.json';
import { PoolStrip } from './components/PoolStrip.tsx';
import { PreflightLab } from './components/PreflightLab.tsx';
import { AttributionWaterfall } from './components/AttributionWaterfall.tsx';
import { BoundaryLab } from './components/BoundaryLab.tsx';

type TabId = 'preflight' | 'attribution' | 'boundaries';

function hydrateSuiteReport(raw: typeof liveEvidenceJson): BoundarySuiteReport {
  const toSnapshot = (s: { address: string; label?: string; beforeWei: string; afterWei: string; deltaWei: string }) => ({
    ...s,
    address: s.address as `0x${string}`,
    beforeWei: BigInt(s.beforeWei),
    afterWei: BigInt(s.afterWei),
    deltaWei: BigInt(s.deltaWei),
  });

  return {
    ...raw,
    mode: raw.mode as 'dry-run' | 'live',
    initialSnapshot: {
      ...raw.initialSnapshot,
      pools: raw.initialSnapshot.pools.map((p) => ({ ...p, address: p.address as `0x${string}` })),
      accounts: raw.initialSnapshot.accounts.map((a) => ({ ...a, address: a.address as `0x${string}` })),
    },
    cases: raw.cases.map((c) => ({
      ...c,
      outcome: ('outcome' in c && c.outcome ? c.outcome : 'INCLUDED') as BoundarySuiteReport['cases'][number]['outcome'],
      policyPreview:
        'policyPreview' in c && c.policyPreview
          ? {
              ...c.policyPreview,
              payer: c.policyPreview.payer as `0x${string}`,
            }
          : undefined,
      category: c.category as BoundarySuiteReport['cases'][number]['category'],
      mode: c.mode as 'dry-run' | 'live',
      txHash: c.txHash as `0x${string}` | undefined,
      preflightStatus: c.preflightStatus as BoundarySuiteReport['cases'][number]['preflightStatus'],
      verdict: c.verdict as BoundarySuiteReport['cases'][number]['verdict'],
    })),
    attributions: raw.attributions.map((a) => ({
      ...a,
      outcome: ('outcome' in a && a.outcome ? a.outcome : 'INCLUDED') as BoundarySuiteReport['attributions'][number]['outcome'],
      txHash: a.txHash as `0x${string}`,
      blockNumber: BigInt(a.blockNumber),
      preBlockNumber:
        'preBlockNumber' in a && a.preBlockNumber
          ? BigInt(a.preBlockNumber as string)
          : BigInt(a.blockNumber) - 1n,
      attributionProvenance:
        'attributionProvenance' in a && a.attributionProvenance
          ? String(a.attributionProvenance)
          : a.sponsorDecisionSource,
      from: a.from as `0x${string}`,
      to: a.to as `0x${string}` | null,
      sponsor: a.sponsor as `0x${string}` | undefined,
      executionStatus: a.executionStatus as 'SUCCESS' | 'REVERTED',
      gasLimit: a.gasLimit ? BigInt(a.gasLimit) : undefined,
      gasUsed: BigInt(a.gasUsed),
      effectiveGasPriceWei: BigInt(a.effectiveGasPriceWei),
      totalFeeWei: BigInt(a.totalFeeWei),
      upfrontReservedWei: 'upfrontReservedWei' in a && a.upfrontReservedWei ? BigInt(a.upfrontReservedWei) : undefined,
      verdict: a.verdict as BoundarySuiteReport['attributions'][number]['verdict'],
      actualPayer: a.actualPayer as 'SPONSOR_POOL' | 'SENDER' | 'NONE',
      senderBalance: a.senderBalance ? toSnapshot(a.senderBalance) : undefined,
      sponsorPool: a.sponsorPool ? toSnapshot(a.sponsorPool) : undefined,
      senderBudget: a.senderBudget ? toSnapshot(a.senderBudget) : undefined,
      sponsorLogs: (a.sponsorLogs ?? []).map((l) => ({
        kind: l.kind as BoundarySuiteReport['attributions'][number]['sponsorLogs'][number]['kind'],
        payer: l.payer as `0x${string}`,
        sender: l.sender as `0x${string}` | null,
        nonce: 'nonce' in l && l.nonce ? BigInt(l.nonce) : undefined,
        reservedWei: 'reservedWei' in l && l.reservedWei ? BigInt(l.reservedWei) : undefined,
        remainingWei: 'remainingWei' in l && l.remainingWei ? BigInt(l.remainingWei) : undefined,
        target: 'target' in l && l.target ? (l.target as `0x${string}`) : undefined,
      })),
    })),
  };
}

const FALLBACK_POOLS: PoolHealth[] = [
  {
    sponsor: PHAROS_CONTRACTS.challengeSponsor,
    label: 'ChallengeSponsor (Step 2 A/B/C)',
    registry: PHAROS_CONTRACTS.sponsorRegistry,
    paused: false,
    lockedBalanceWei: 0n,
    lockedBalancePhrs: '0',
    maxGasPriceWei: 0n,
    maxGasPriceGwei: '0',
    estimatedWaterLevelWei: 0n,
    aboveWaterLevel: true,
    pendingWithdrawalWei: 0n,
    exitReadyBlock: 0n,
    estimatedTxsRemaining: 0,
    status: 'LOW_RUNWAY',
    alerts: ['Syncing live Atlantic Testnet SponsorRegistry balance...'],
    checkedAt: new Date().toISOString(),
    blockNumber: 0n,
  },
  {
    sponsor: PHAROS_CONTRACTS.faucetSponsor,
    label: 'FaucetSponsor (Warmup)',
    registry: PHAROS_CONTRACTS.sponsorRegistry,
    paused: false,
    lockedBalanceWei: 0n,
    lockedBalancePhrs: '0',
    maxGasPriceWei: 0n,
    maxGasPriceGwei: '0',
    estimatedWaterLevelWei: 0n,
    aboveWaterLevel: true,
    pendingWithdrawalWei: 0n,
    exitReadyBlock: 0n,
    estimatedTxsRemaining: 0,
    status: 'LOW_RUNWAY',
    alerts: ['Syncing live Atlantic Testnet SponsorRegistry balance...'],
    checkedAt: new Date().toISOString(),
    blockNumber: 0n,
  },
  {
    sponsor: PHAROS_CONTRACTS.targetedSponsor,
    label: 'TargetedSponsor (Allowlisted Apps)',
    registry: PHAROS_CONTRACTS.sponsorRegistry,
    paused: false,
    lockedBalanceWei: 0n,
    lockedBalancePhrs: '0',
    maxGasPriceWei: 0n,
    maxGasPriceGwei: '0',
    estimatedWaterLevelWei: 0n,
    aboveWaterLevel: true,
    pendingWithdrawalWei: 0n,
    exitReadyBlock: 0n,
    estimatedTxsRemaining: 0,
    status: 'LOW_RUNWAY',
    alerts: ['Syncing live Atlantic Testnet SponsorRegistry balance...'],
    checkedAt: new Date().toISOString(),
    blockNumber: 0n,
  },
];

export default function App() {
  const [rpcUrl, setRpcUrl] = useState(PHAROS_DEFAULT_RPC_URL);
  const [tab, setTab] = useState<TabId>('preflight');
  const [pools, setPools] = useState<PoolHealth[]>(FALLBACK_POOLS);
  const [poolsLoading, setPoolsLoading] = useState(false);
  const [rpcError, setRpcError] = useState<string>();
  const [suite, setSuite] = useState<BoundarySuiteReport | null>(() => hydrateSuiteReport(liveEvidenceJson));
  const [suiteRunning, setSuiteRunning] = useState(false);

  const syncPools = useCallback(async () => {
    setPoolsLoading(true);
    setRpcError(undefined);
    try {
      const rpc = new PharosRpcClient(rpcUrl);
      const live = await inspectChallengePools(rpc);
      setPools(live);
    } catch (err) {
      setRpcError((err as Error).message);
    } finally {
      setPoolsLoading(false);
    }
  }, [rpcUrl]);

  const executeSuite = useCallback(async () => {
    setSuiteRunning(true);
    try {
      const rpc = new PharosRpcClient(rpcUrl);
      const result = await runBoundarySuite(rpc, { mode: 'dry-run' });
      setSuite(result);
    } finally {
      setSuiteRunning(false);
    }
  }, [rpcUrl]);

  useEffect(() => {
    void syncPools();
  }, [syncPools]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-5">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-400 to-emerald-400 text-slate-950 shadow-lg shadow-cyan-500/20">
            <Radar className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight text-white">
                Pharos Gasless Flight Recorder
              </h1>
              <span className="rounded-full border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-cyan-300">
                Track 2 · 0x53 Guard
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-200">
              Catch sponsor-draining transactions before sending — and see in plain English who paid the gas after they land.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 font-mono text-slate-300">
            Chain ID <span className="font-semibold text-emerald-300">{PHAROS_ATLANTIC_CHAIN_ID}</span>
          </div>
          <input
            value={rpcUrl}
            onChange={(e) => setRpcUrl(e.target.value)}
            aria-label="Pharos RPC URL"
            className="w-72 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 font-mono text-xs text-slate-200 focus:border-cyan-500 focus:outline-none sm:w-80"
          />
        </div>
      </header>

      {/* 3-Second Plain-English Guide */}
      <div className="mb-8 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-800/80 bg-slate-900/40 px-4 py-3">
          <div className="text-xs font-semibold text-cyan-300">1. Stop Quota-Burning Reverts</div>
          <p className="mt-1 text-xs text-slate-400">
            On Pharos, app reverts still charge the sponsor. We simulate first and block doomed calls before broadcast.
          </p>
        </div>
        <div className="rounded-xl border border-slate-800/80 bg-slate-900/40 px-4 py-3">
          <div className="text-xs font-semibold text-emerald-300">2. Cut Excess Gas Reservations</div>
          <p className="mt-1 text-xs text-slate-400">
            Bloated gas limits lock up 5× more sponsor budget upfront. Our +20% gas sizer keeps reservations tight.
          </p>
        </div>
        <div className="rounded-xl border border-slate-800/80 bg-slate-900/40 px-4 py-3">
          <div className="text-xs font-semibold text-amber-300">3. Instant Fee Proof</div>
          <p className="mt-1 text-xs text-slate-400">
            Verify at a glance whether the Sponsor or Sender actually paid — backed by receipts, logs, and balance deltas.
          </p>
        </div>
      </div>

      <div className="space-y-8">
        <PoolStrip
          pools={pools}
          loading={poolsLoading}
          rpcError={rpcError}
          onRefresh={() => void syncPools()}
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav className="inline-flex rounded-xl border border-slate-800 bg-slate-900/60 p-1">
            <button
              onClick={() => setTab('preflight')}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
                tab === 'preflight'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              Preflight Guard Lab
            </button>
            <button
              onClick={() => setTab('attribution')}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
                tab === 'attribution'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Fee Attribution Waterfall
            </button>
            <button
              onClick={() => setTab('boundaries')}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
                tab === 'boundaries'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Boundary Suite &amp; Report
            </button>
          </nav>

          <div className="hidden items-center gap-2 rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-1.5 font-mono text-[11px] text-slate-400 md:inline-flex">
            <Terminal className="h-3.5 w-3.5 text-emerald-400" />
            npm run verify:live
          </div>
        </div>

        {tab === 'preflight' && <PreflightLab rpcUrl={rpcUrl} />}
        {tab === 'attribution' && (
          <AttributionWaterfall
            rpcUrl={rpcUrl}
            sampleReports={suite?.attributions ?? []}
          />
        )}
        {tab === 'boundaries' && (
          <BoundaryLab
            suite={suite}
            running={suiteRunning}
            onRerun={() => void executeSuite()}
          />
        )}
      </div>
    </div>
  );
}
