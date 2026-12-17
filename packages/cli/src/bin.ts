#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { Address, Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  PHAROS_ATLANTIC_CHAIN_ID,
  PHAROS_CONTRACTS,
  PHAROS_DEFAULT_RPC_URL,
  PharosRpcClient,
  formatPhrs,
  inspectChallengePools,
  inspectSponsorPool,
  parseFeeAttribution,
  readChallengeQuota,
  renderSubmissionMarkdown,
  runBoundarySuite,
} from '@pharos-gasless/guard';

function loadDotEnv(cwd: string): void {
  const envPath = resolve(cwd, '.env');
  if (!existsSync(envPath)) return;
  const lines = readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function stringifyJson(value: unknown): string {
  return JSON.stringify(
    value,
    (_k, v) => (typeof v === 'bigint' ? v.toString() : v),
    2
  );
}

function scanForSecrets(rootDir: string): string[] {
  const skipDirs = new Set(['node_modules', '.git', 'dist']);
  const skipFiles = new Set(['.env', 'package-lock.json']);
  const activeKeys = ['ACCOUNT_A_PRIVATE_KEY', 'ACCOUNT_B_PRIVATE_KEY', 'ACCOUNT_C_PRIVATE_KEY', 'PRIVATE_KEY_A', 'PRIVATE_KEY_B', 'PRIVATE_KEY_C']
    .map((k) => (process.env[k] || '').trim().replace(/^0x/i, '').toLowerCase())
    .filter((v) => v.length === 64);

  const leaks: string[] = [];
  function walk(dir: string) {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if (ent.isDirectory()) {
        if (!skipDirs.has(ent.name)) walk(join(dir, ent.name));
        continue;
      }
      if (!ent.isFile() || skipFiles.has(ent.name)) continue;
      const full = join(dir, ent.name);
      if (statSync(full).size > 512_000) continue;
      const content = readFileSync(full, 'utf8');
      const lower = content.toLowerCase();
      for (const secret of activeKeys) {
        if (lower.includes(secret)) {
          leaks.push(`Leaked env private key in ${relative(rootDir, full)}`);
        }
      }
      if (/(?:ACCOUNT_[ABC]_)?PRIVATE_KEY(?:_[ABC])?\s*=\s*(?:0x)?[0-9a-fA-F]{64}/.test(content)) {
        leaks.push(`Hardcoded private key assignment in ${relative(rootDir, full)}`);
      }
    }
  }
  walk(rootDir);
  return leaks;
}

async function cmdDoctor(rpc: PharosRpcClient): Promise<void> {
  console.log(`\nPharos Gasless Guard — Network Doctor`);
  console.log(`RPC: ${rpc.rpcUrl}`);
  const [chainId, blockNumber, gasPrice, pools] = await Promise.all([
    rpc.getChainId(),
    rpc.getBlockNumber(),
    rpc.getGasPrice(),
    inspectChallengePools(rpc),
  ]);

  console.log(
    `Chain ID: ${chainId} ${chainId === PHAROS_ATLANTIC_CHAIN_ID ? '(Atlantic Testnet OK)' : '(MISMATCH)'}`
  );
  console.log(`Latest Block: ${blockNumber}`);
  console.log(`Gas Price: ${gasPrice} wei (${formatPhrs(gasPrice, 9)} PROS)`);
  console.log(`\nLive SponsorRegistry Pools (${PHAROS_CONTRACTS.sponsorRegistry}):`);
  for (const p of pools) {
    console.log(
      `  • ${p.label} [${p.sponsor}]: ${p.lockedBalancePhrs} PROS | cap=${p.maxGasPriceGwei} gwei | water=${p.aboveWaterLevel ? 'ABOVE' : 'BELOW'} | status=${p.status}`
    );
    if (p.alerts.length) {
      console.log(`    Alerts: ${p.alerts.join(' ')}`);
    }
  }

  for (const slot of ['A', 'B', 'C'] as const) {
    const key = (process.env[`ACCOUNT_${slot}_PRIVATE_KEY`] || process.env[`PRIVATE_KEY_${slot}`]) as Hex | undefined;
    const addr = (key ? privateKeyToAccount(key).address : process.env[`ACCOUNT_${slot}_ADDRESS`]) as Address | undefined;
    if (!addr) continue;
    const [bal, nonce, quota] = await Promise.all([
      rpc.getBalance(addr),
      rpc.getTransactionCount(addr),
      readChallengeQuota(rpc, addr, PHAROS_CONTRACTS.challengeSponsor).catch(() => null),
    ]);
    console.log(
      `\n  Account ${slot} [${addr}]: bal=${formatPhrs(bal, 6)} PROS | nonce=${nonce} | ChallengeSponsor=${quota ? `${formatPhrs(quota.remainingWei, 6)} PROS (granted=${quota.granted})` : 'n/a'}`
    );
  }
}

async function cmdMonitor(rpc: PharosRpcClient, args: string[]): Promise<void> {
  const sponsor = getArg(args, '--sponsor') as Address | undefined;
  const pools = sponsor
    ? [await inspectSponsorPool(rpc, sponsor, 'CustomSponsor')]
    : await inspectChallengePools(rpc);
  console.log(stringifyJson(pools));
}

async function cmdInspect(rpc: PharosRpcClient, args: string[]): Promise<void> {
  const txHash = getArg(args, '--tx') as Hex | undefined;
  if (!txHash) throw new Error('Missing required --tx <0x...> hash');
  const sponsor = getArg(args, '--sponsor') as Address | undefined;
  const report = await parseFeeAttribution(rpc, txHash, { sponsor });
  console.log(stringifyJson(report));
}

async function cmdVerify(rpc: PharosRpcClient, args: string[]): Promise<void> {
  const baseCwd = process.env.INIT_CWD || process.cwd();
  const modeArg = getArg(args, '--mode');
  const broadcast = args.includes('--broadcast') || modeArg === 'live';
  const freshControl = args.includes('--fresh-control');
  const reuseExisting = args.includes('--reuse-existing');
  const mode = broadcast ? 'live' : 'dry-run';

  const outDir = resolve(baseCwd, getArg(args, '--out') ?? 'reports');
  mkdirSync(outDir, { recursive: true });

  const bControlFile = resolve(outDir, 'b-control.json');
  let cachedControlB: { txHash: Hex; attribution: any } | undefined;
  if (!freshControl && existsSync(bControlFile)) {
    try {
      const saved = JSON.parse(readFileSync(bControlFile, 'utf8'));
      if (saved?.txHash && saved?.attribution?.verdict === 'SPONSOR_PAID_SUCCESS') {
        cachedControlB = saved;
      }
    } catch {
      // Ignore invalid cache
    }
  }

  let existingLiveTxs:
    | {
        spoofC?: Hex;
        tamperA?: Hex;
        revertA?: Hex;
        directA?: Hex;
        bloatA?: Hex;
        tightA?: Hex;
        faucetA?: Hex;
        targetedA?: Hex;
      }
    | undefined;
  const resultsFile = resolve(outDir, 'boundary-results.json');
  if (reuseExisting && existsSync(resultsFile)) {
    try {
      const prev = JSON.parse(readFileSync(resultsFile, 'utf8'));
      const c1 = prev.cases?.find((c: any) => c.id === 'case-a-spoof')?.txHash;
      const c2 = prev.cases?.find((c: any) => c.id === 'case-a-value-tamper')?.txHash;
      const c3Rev = prev.cases?.find((c: any) => c.id === 'case-b-fee-attribution')?.evidence?.revertTxHash;
      const c3Dir = prev.cases?.find((c: any) => c.id === 'case-b-fee-attribution')?.evidence?.directTxHash;
      const c4Bloat = prev.cases?.find((c: any) => c.id === 'case-d-gas-bloat')?.evidence?.bloatedTxHash;
      const c4Tight = prev.cases?.find((c: any) => c.id === 'case-d-gas-bloat')?.evidence?.tightTxHash;
      const c5Faucet = prev.cases?.find((c: any) => c.id === 'case-e-multi-sponsor')?.evidence?.faucetTxHash;
      const c5Targeted = prev.cases?.find((c: any) => c.id === 'case-e-multi-sponsor')?.evidence?.targetedTxHash;
      existingLiveTxs = {
        spoofC: c1,
        tamperA: c2,
        revertA: c3Rev,
        directA: c3Dir,
        bloatA: c4Bloat,
        tightA: c4Tight,
        faucetA: c5Faucet,
        targetedA: c5Targeted,
      };
    } catch {
      // Ignore invalid previous file
    }
  }

  const keyA = (process.env.ACCOUNT_A_PRIVATE_KEY || process.env.PRIVATE_KEY_A || undefined) as Hex | undefined;
  const keyB = (process.env.ACCOUNT_B_PRIVATE_KEY || process.env.PRIVATE_KEY_B || undefined) as Hex | undefined;
  const keyC = (process.env.ACCOUNT_C_PRIVATE_KEY || process.env.PRIVATE_KEY_C || undefined) as Hex | undefined;

  if (mode === 'live' && (!keyA || !keyB || !keyC)) {
    throw new Error('Live mode requires ACCOUNT_A_PRIVATE_KEY, ACCOUNT_B_PRIVATE_KEY, and ACCOUNT_C_PRIVATE_KEY in .env');
  }

  const suite = await runBoundarySuite(rpc, {
    mode,
    broadcast,
    freshControl,
    privateKeyA: keyA,
    privateKeyB: keyB,
    privateKeyC: keyC,
    accountA: (process.env.ACCOUNT_A_ADDRESS || undefined) as Address | undefined,
    accountB: (process.env.ACCOUNT_B_ADDRESS || undefined) as Address | undefined,
    accountC: (process.env.ACCOUNT_C_ADDRESS || undefined) as Address | undefined,
    targetApp: (process.env.TARGET_APP_ADDRESS || undefined) as Address | undefined,
    sponsor: (process.env.CHALLENGE_SPONSOR_ADDRESS || undefined) as Address | undefined,
    cachedControlB,
    existingLiveTxs,
  });

  // Cache Account B control transaction so it isn't re-spent on subsequent runs
  const ctrlAttr = suite.attributions.find((a) => a.senderBalance?.label?.includes('Account B'));
  if (mode === 'live' && ctrlAttr && ctrlAttr.verdict === 'SPONSOR_PAID_SUCCESS') {
    writeFileSync(bControlFile, stringifyJson({ txHash: ctrlAttr.txHash, attribution: ctrlAttr }));
  }

  const proofMd = renderSubmissionMarkdown(suite);
  writeFileSync(resolve(outDir, 'initial-snapshot.json'), stringifyJson(suite.initialSnapshot));
  writeFileSync(resolve(outDir, 'boundary-results.json'), stringifyJson(suite));
  writeFileSync(resolve(outDir, 'fee-attribution-report.md'), proofMd);
  writeFileSync(resolve(baseCwd, 'SUBMISSION_PROOF.md'), proofMd);

  const leaks = scanForSecrets(baseCwd);
  if (leaks.length > 0) {
    throw new Error(`SECURITY BLOCK: ${leaks.join('; ')}`);
  }

  console.log(`\nBoundary Verification Complete (mode=${suite.mode}, allPassed=${suite.allPassed}, secretScan=PASSED)`);
  for (const c of suite.cases) {
    console.log(`  [${c.passed ? 'PASS' : 'FAIL'}] ${c.id}: ${c.summary}`);
  }
  console.log(`\nArtifacts written:`);
  console.log(`  - SUBMISSION_PROOF.md`);
  console.log(`  - ${outDir}/initial-snapshot.json`);
  console.log(`  - ${outDir}/boundary-results.json`);
  console.log(`  - ${outDir}/fee-attribution-report.md`);

  if (!suite.allPassed) process.exitCode = 1;
}

function cmdSecretScan(): void {
  const baseCwd = process.env.INIT_CWD || process.cwd();
  const leaks = scanForSecrets(baseCwd);
  if (leaks.length > 0) {
    console.error(`SECRET SCAN FAILED: ${leaks.join('; ')}`);
    process.exitCode = 1;
    return;
  }
  console.log(`secretScan=PASSED (scanned ${baseCwd}; zero private keys or .env credentials exposed)`);
}

function printHelp(): void {
  console.log(`
pharos-guard — Pharos v0.19.0 0x53 Preflight Guard, Receipt Parser & Pool Monitor

Commands:
  doctor                                   Check Atlantic RPC, ChallengeSponsor, pools & A/B/C quotas
  monitor [--sponsor 0x..]                 Inspect SponsorRegistry locked balances & water levels
  inspect --tx 0x.. [--sponsor 0x..]       Reconcile fee attribution, balance deltas & willPay logs
  verify [--mode dry-run|live] [--fresh-control] [--reuse-existing]
                                           Run Boundary Verification Suite & generate SUBMISSION_PROOF.md
  secret-scan                              Scan tracked workspace files for private key leaks
`);
}

async function main(): Promise<void> {
  loadDotEnv(process.env.INIT_CWD || process.cwd());
  const [, , cmd, ...rest] = process.argv;
  const rpcUrl = process.env.PHAROS_RPC_URL || PHAROS_DEFAULT_RPC_URL;
  const rpc = new PharosRpcClient(rpcUrl);

  switch (cmd) {
    case 'doctor':
      await cmdDoctor(rpc);
      break;
    case 'monitor':
      await cmdMonitor(rpc, rest);
      break;
    case 'inspect':
      await cmdInspect(rpc, rest);
      break;
    case 'verify':
      await cmdVerify(rpc, rest);
      break;
    case 'secret-scan':
      cmdSecretScan();
      break;
    default:
      printHelp();
      if (cmd && cmd !== '--help' && cmd !== '-h') {
        process.exitCode = 1;
      }
  }
}

main().catch((err) => {
  console.error('Error:', (err as Error).message);
  process.exitCode = 1;
});
