import { useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck, ShieldX, Sparkles } from 'lucide-react';
import {
  PHAROS_ATLANTIC_CHAIN_ID,
  PHAROS_CONTRACTS,
  PharosRpcClient,
  PreflightGuard,
  REFERENCE_APP_ABI,
  formatPhrs,
  type PreflightReport,
} from '@pharos-gasless/guard';
import { encodeAbiParameters, encodeFunctionData, type Address, type Hex } from 'viem';

interface Preset {
  id: string;
  label: string;
  from: Address;
  inputInt: string;
  gasLimit: string;
  valueWei: string;
  payerData: Hex;
}

const ACCOUNT_A = '0x761902Ff435612955C3fE6e32539C286495f612b' as Address;
const ACCOUNT_B = '0xB16F792FAA12985f783d91964905D5670D9A891b' as Address;
const ACCOUNT_C = '0x5282B5938652cFdFBcD2fbfB16696e2055485CB9' as Address;

const SPOOF_PAYER_DATA = encodeAbiParameters(
  [{ type: 'address' }, { type: 'uint256' }],
  [ACCOUNT_A, 1n]
);

const PRESETS: Preset[] = [
  {
    id: 'clean-b',
    label: 'Account B Control (ReferenceApp.run(1))',
    from: ACCOUNT_B,
    inputInt: '1',
    gasLimit: '70000',
    valueWei: '0',
    payerData: '0x',
  },
  {
    id: 'revert-trap',
    label: 'App Revert Trap (ReferenceApp.run(0))',
    from: ACCOUNT_A,
    inputInt: '0',
    gasLimit: '100000',
    valueWei: '0',
    payerData: '0x',
  },
  {
    id: 'spoof-c',
    label: 'Account C payerData Spoof',
    from: ACCOUNT_C,
    inputInt: '1',
    gasLimit: '80000',
    valueWei: '0',
    payerData: SPOOF_PAYER_DATA,
  },
  {
    id: 'tamper-val',
    label: 'Account A Value Tamper (1 wei)',
    from: ACCOUNT_A,
    inputInt: '1',
    gasLimit: '80000',
    valueWei: '1',
    payerData: '0x',
  },
  {
    id: 'gas-cap',
    label: 'Gas Limit Cap Overflow (950k)',
    from: ACCOUNT_A,
    inputInt: '1',
    gasLimit: '950000',
    valueWei: '0',
    payerData: '0x',
  },
];

export function PreflightLab({ rpcUrl }: { rpcUrl: string }) {
  const [selected, setSelected] = useState<Preset>(PRESETS[1]);
  const [from, setFrom] = useState<string>(PRESETS[1].from);
  const [inputInt, setInputInt] = useState<string>(PRESETS[1].inputInt);
  const [gasLimit, setGasLimit] = useState<string>(PRESETS[1].gasLimit);
  const [valueWei, setValueWei] = useState<string>(PRESETS[1].valueWei);
  const [payerData, setPayerData] = useState<string>(PRESETS[1].payerData);
  const [liveSim, setLiveSim] = useState<boolean>(true);
  const [report, setReport] = useState<PreflightReport | null>(null);
  const [loading, setLoading] = useState(false);

  const applyPreset = (p: Preset) => {
    setSelected(p);
    setFrom(p.from);
    setInputInt(p.inputInt);
    setGasLimit(p.gasLimit);
    setValueWei(p.valueWei);
    setPayerData(p.payerData);
  };

  useEffect(() => {
    let cancelled = false;
    async function evaluate() {
      setLoading(true);
      try {
        const rpc = new PharosRpcClient(rpcUrl);
        const guard = new PreflightGuard(rpc, BigInt(PHAROS_ATLANTIC_CHAIN_ID));
        const parsedInput = BigInt(Math.max(0, Number(inputInt || '0')));
        const parsedGas = BigInt(Math.max(1, Number(gasLimit || '80000')));
        const parsedVal = BigInt(Math.max(0, Number(valueWei || '0')));

        const data = encodeFunctionData({
          abi: REFERENCE_APP_ABI,
          functionName: 'run',
          args: [parsedInput],
        });

        const res = await guard.check(
          {
            from: from as Address,
            to: PHAROS_CONTRACTS.referenceApp,
            data,
            value: parsedVal,
            gasLimit: parsedGas,
            maxFeePerGas: 10_000_000_000n,
            sponsor: PHAROS_CONTRACTS.challengeSponsor,
            payerData: (payerData.startsWith('0x') ? payerData : '0x') as Hex,
          },
          liveSim
            ? {
                maxGasLimit: 500_000n,
                maxGasPriceWei: 20_000_000_000n,
                allowedTargets: [PHAROS_CONTRACTS.referenceApp],
                allowedSelectors: [data.slice(0, 10) as Hex],
                allowNonZeroValue: false,
              }
            : {
                maxGasLimit: 500_000n,
                maxGasPriceWei: 20_000_000_000n,
                allowedTargets: [PHAROS_CONTRACTS.referenceApp],
                allowedSelectors: [data.slice(0, 10) as Hex],
                allowNonZeroValue: false,
                simulator: {
                  isActivated: () => true,
                  remainingQuota: (addr) =>
                    addr.toLowerCase() === ACCOUNT_C.toLowerCase() ? 0n : 10_000_000_000_000_000n,
                  simulateWillPay: async (ctx) => ({
                    approved: ctx.sender.toLowerCase() !== ACCOUNT_C.toLowerCase() && ctx.calls[0].value === 0n,
                    reason: ctx.sender.toLowerCase() === ACCOUNT_C.toLowerCase() ? 'InsufficientBudget' : 'NonZeroValue',
                  }),
                  simulateTargetCall: async () =>
                    parsedInput === 0n
                      ? { success: false, revertReason: 'ReferenceApp: ZeroInput() on run(0)' }
                      : { success: true, gasEstimate: 45_000n },
                },
              }
        );
        if (!cancelled) setReport(res);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void evaluate();
    return () => {
      cancelled = true;
    };
  }, [rpcUrl, from, inputInt, gasLimit, valueWei, payerData, liveSim]);

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="space-y-4 rounded-2xl border border-slate-800/80 bg-slate-900/50 p-5 lg:col-span-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-white">0x53 Preflight Scenario Builder</h3>
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-cyan-300">
            <input
              type="checkbox"
              checked={liveSim}
              onChange={(e) => setLiveSim(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950"
            />
            Live Atlantic eth_call
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => applyPreset(p)}
              className={`rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                selected.id === p.id
                  ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-100'
                  : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
              }`}
            >
              <span className="font-medium">{p.label}</span>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
          <label className="col-span-2 space-y-1">
            <span className="text-slate-400">Sender (tx.from)</span>
            <input
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">ReferenceApp.run(n)</span>
            <input
              type="number"
              min="0"
              value={inputInt}
              onChange={(e) => setInputInt(e.target.value)}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Gas Limit (cap 500k)</span>
            <input
              type="number"
              value={gasLimit}
              onChange={(e) => setGasLimit(e.target.value)}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </label>
          <label className="col-span-2 space-y-1">
            <span className="text-slate-400">Value (wei)</span>
            <input
              type="number"
              min="0"
              value={valueWei}
              onChange={(e) => setValueWei(e.target.value)}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </label>
          <label className="col-span-2 space-y-1">
            <span className="text-slate-400">payerData (hex)</span>
            <input
              value={payerData}
              onChange={(e) => setPayerData(e.target.value)}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </label>
        </div>
      </div>

      <div className="space-y-4 rounded-2xl border border-slate-800/80 bg-slate-900/50 p-5 lg:col-span-7">
        {report && (
          <>
            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
                report.status === 'ALLOW'
                  ? 'border-emerald-500/40 bg-emerald-500/10'
                  : report.status === 'WARN'
                    ? 'border-amber-500/40 bg-amber-500/10'
                    : 'border-rose-500/40 bg-rose-500/10'
              }`}
            >
              <div className="flex items-center gap-3">
                {report.status === 'ALLOW' ? (
                  <ShieldCheck className="h-7 w-7 text-emerald-400" />
                ) : report.status === 'WARN' ? (
                  <ShieldAlert className="h-7 w-7 text-amber-400" />
                ) : (
                  <ShieldX className="h-7 w-7 text-rose-400" />
                )}
                <div>
                  <div className="text-sm font-bold tracking-wide text-white">
                    {loading
                      ? 'Checking transaction safety...'
                      : report.status === 'ALLOW'
                        ? 'SAFE TO SEND — Sponsor Covers Gas'
                        : report.status === 'WARN'
                          ? 'CAUTION — Review Warning Before Sending'
                          : 'BLOCKED — Would Waste Gas or Sponsor Quota'}
                  </div>
                  <div className="text-xs text-slate-300">
                    {report.canBroadcast
                      ? `Preflight passed (${report.willPayDecision ?? 'Approved'}). Ready for 0x53 gasless execution.`
                      : `Stopped before broadcast so ${report.payerAtRisk === 'SPONSOR' ? 'the sponsor does not lose quota' : 'the sender does not pay failed gas'}.`}
                  </div>
                </div>
              </div>
              <div className="text-right font-mono text-xs text-slate-300">
                <div>Upfront Reserve</div>
                <div className="text-sm font-semibold text-white">
                  {formatPhrs(report.estimatedMaxFeeWei, 6)} PROS
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              {report.findings.map((f, idx) => (
                <div
                  key={`${f.code}-${idx}`}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                          f.status === 'ALLOW'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : f.status === 'WARN'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {f.code}
                      </span>
                      <span className="text-xs font-semibold text-slate-100">{f.title}</span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400">
                      Stage: {f.stage}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-300">{f.message}</p>
                  <p className="mt-1 text-xs text-cyan-300/90">Fix: {f.remediation}</p>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
