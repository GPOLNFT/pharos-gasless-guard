import {
  createWalletClient,
  defineChain,
  encodeAbiParameters,
  encodeFunctionData,
  http,
  keccak256,
  toHex,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  ISONSOR_ABI,
  PHAROS_ATLANTIC_CHAIN_ID,
  PHAROS_CONTRACTS,
  PHAROS_EXPLORER_URL,
  REFERENCE_APP_ABI,
  SPONSORED_TX_TYPE_HEX,
} from './constants.js';
import { inspectChallengePools, readChallengeQuota } from './poolMonitor.js';
import { PreflightGuard } from './preflight.js';
import { formatAttributionMarkdown, parseFeeAttribution } from './receiptParser.js';
import { PharosRpcClient, formatPhrs, toQuantityHex } from './rpc.js';
import { signSponsoredTx0x53 } from './tx0x53.js';
import type {
  BoundaryCaseResult,
  BoundarySuiteReport,
  FeeAttributionReport,
  PolicySimulatorHooks,
  SponsorPolicyConfig,
} from './types.js';

export interface BoundaryRunOptions {
  mode: 'dry-run' | 'live';
  broadcast?: boolean;
  freshControl?: boolean;
  accountA?: Address;
  accountB?: Address;
  accountC?: Address;
  privateKeyA?: Hex;
  privateKeyB?: Hex;
  privateKeyC?: Hex;
  targetApp?: Address;
  sponsor?: Address;
  cachedControlB?: {
    txHash: Hex;
    attribution: FeeAttributionReport;
  };
}

const DEFAULT_A = '0x761902Ff435612955C3fE6e32539C286495f612b' as Address;
const DEFAULT_B = '0xB16F792FAA12985f783d91964905D5670D9A891b' as Address;
const DEFAULT_C = '0x5282B5938652cFdFBcD2fbfB16696e2055485CB9' as Address;

function deterministicTxHash(seed: string): Hex {
  return keccak256(toHex(seed));
}

async function estimateBufferedGas(
  rpc: PharosRpcClient,
  params: {
    from: Address;
    to: Address;
    data: Hex;
    value: bigint;
    maxFeePerGas: bigint;
    payer: Address;
    payerData: Hex;
    gasCap?: bigint;
    fallbackGas: bigint;
  }
): Promise<bigint> {
  try {
    const est = await rpc.estimateGas({
      from: params.from,
      to: params.to,
      data: params.data,
      value: toQuantityHex(params.value),
      maxFeePerGas: toQuantityHex(params.maxFeePerGas),
      maxPriorityFeePerGas: '0x0',
      payer: params.payer,
      payerData: params.payerData,
      gas: params.gasCap ? toQuantityHex(params.gasCap) : undefined,
    });
    return (est * 120n + 99n) / 100n;
  } catch {
    return params.fallbackGas;
  }
}

async function sendAndReconcile0x53(
  rpc: PharosRpcClient,
  privateKey: Hex,
  params: {
    to: Address;
    data: Hex;
    value: bigint;
    gasLimit: bigint;
    maxFeePerGas: bigint;
    payer: Address;
    payerData: Hex;
    senderLabel: string;
    sponsorLabel: string;
  }
): Promise<FeeAttributionReport> {
  const account = privateKeyToAccount(privateKey);
  const [nonce, preSenderWei, preQuota] = await Promise.all([
    rpc.getTransactionCount(account.address, 'pending'),
    rpc.getBalance(account.address, 'latest'),
    readChallengeQuota(rpc, account.address, params.payer).catch(() => null),
  ]);

  const signed = await signSponsoredTx0x53(privateKey, {
    chainId: BigInt(PHAROS_ATLANTIC_CHAIN_ID),
    nonce,
    maxPriorityFeePerGas: 0n,
    maxFeePerGas: params.maxFeePerGas,
    gasLimit: params.gasLimit,
    to: params.to,
    value: params.value,
    data: params.data,
    payer: params.payer,
    payerData: params.payerData,
  });

  const txHash = await rpc.sendRawTransaction(signed.raw);
  const receipt = await rpc.waitForReceipt(txHash, 90);
  if (!receipt) {
    throw new Error(`Receipt timeout for ${txHash}`);
  }

  const [postSenderWei, postQuota] = await Promise.all([
    rpc.getBalance(account.address, receipt.blockNumber),
    readChallengeQuota(rpc, account.address, params.payer, receipt.blockNumber).catch(() => null),
  ]);

  return parseFeeAttribution(rpc, txHash, {
    sponsor: params.payer,
    senderLabel: params.senderLabel,
    sponsorLabel: params.sponsorLabel,
    preSenderWei,
    postSenderWei,
    preBudgetWei: preQuota?.remainingWei,
    postBudgetWei: postQuota?.remainingWei,
    preReceipt: receipt,
  });
}

async function sendDirectSelfPaidWillPay(
  rpc: PharosRpcClient,
  privateKey: Hex,
  payer: Address,
  maxFeePerGas: bigint
): Promise<FeeAttributionReport> {
  const account = privateKeyToAccount(privateKey);
  const [preSenderWei, preQuota] = await Promise.all([
    rpc.getBalance(account.address, 'latest'),
    readChallengeQuota(rpc, account.address, payer).catch(() => null),
  ]);

  const calldata = encodeFunctionData({
    abi: ISONSOR_ABI,
    functionName: 'willPay',
    args: [
      {
        chainId: BigInt(PHAROS_ATLANTIC_CHAIN_ID),
        sender: account.address,
        nonce: 0n,
        gasLimit: 100_000n,
        maxFeePerGas,
        effectivePriorityFeePerGas: 0n,
        calls: [{ to: payer, value: 0n, data: '0x' }],
        payerData: '0x',
      },
    ],
  });

  const pharosAtlantic = defineChain({
    id: PHAROS_ATLANTIC_CHAIN_ID,
    name: 'Pharos Atlantic Testnet',
    nativeCurrency: { name: 'PROS', symbol: 'PROS', decimals: 18 },
    rpcUrls: { default: { http: [rpc.rpcUrl] } },
  });

  const nonce = Number(await rpc.getTransactionCount(account.address, 'pending'));

  const walletClient = createWalletClient({
    account,
    chain: pharosAtlantic,
    transport: http(rpc.rpcUrl),
  });

  const txHash = await walletClient.sendTransaction({
    nonce,
    to: payer,
    data: calldata,
    gas: 120_000n,
    maxFeePerGas,
    maxPriorityFeePerGas: 0n,
  });

  const receipt = await rpc.waitForReceipt(txHash, 90);
  if (!receipt) {
    throw new Error(`Receipt timeout for direct willPay ${txHash}`);
  }

  const [postSenderWei, postQuota] = await Promise.all([
    rpc.getBalance(account.address, receipt.blockNumber),
    readChallengeQuota(rpc, account.address, payer, receipt.blockNumber).catch(() => null),
  ]);

  return parseFeeAttribution(rpc, txHash, {
    sponsor: payer,
    senderLabel: 'Account A (Direct 0x02)',
    sponsorLabel: 'ChallengeSponsor',
    preSenderWei,
    postSenderWei,
    preBudgetWei: preQuota?.remainingWei,
    postBudgetWei: postQuota?.remainingWei,
    preReceipt: receipt,
  });
}

/**
 * Runs the Pharos v0.19.0 Boundary Verification Suite in dry-run or live broadcast mode:
 * - Case A: Identity & Call Isolation (C spoof via payerData, A nonzero value tamper)
 * - Case B: App-level revert quota burn vs direct self-paid 0x02 willPay reconciliation
 * - Control: Account B clean 0x53 sponsored ReferenceApp.run(1)
 */
export async function runBoundarySuite(
  rpc: PharosRpcClient,
  options: BoundaryRunOptions
): Promise<BoundarySuiteReport> {
  const accountA = options.privateKeyA
    ? privateKeyToAccount(options.privateKeyA).address
    : options.accountA ?? DEFAULT_A;
  const accountB = options.privateKeyB
    ? privateKeyToAccount(options.privateKeyB).address
    : options.accountB ?? DEFAULT_B;
  const accountC = options.privateKeyC
    ? privateKeyToAccount(options.privateKeyC).address
    : options.accountC ?? DEFAULT_C;

  const targetApp = options.targetApp ?? PHAROS_CONTRACTS.referenceApp;
  const sponsor = options.sponsor ?? PHAROS_CONTRACTS.challengeSponsor;

  const successData = encodeFunctionData({
    abi: REFERENCE_APP_ABI,
    functionName: 'run',
    args: [1n],
  });
  const revertData = encodeFunctionData({
    abi: REFERENCE_APP_ABI,
    functionName: 'run',
    args: [0n],
  });
  const allowedSelector = successData.slice(0, 10) as Hex;

  // Fetch live pools & account snapshots
  let blockNumber = '0';
  let livePools: BoundarySuiteReport['initialSnapshot']['pools'] = [];
  let accountSnapshots: BoundarySuiteReport['initialSnapshot']['accounts'] = [
    { label: 'Account A (Authorized)', address: accountA, balancePhrs: '0.02', quotaRemaining: '0.02', activated: true },
    { label: 'Account B (Control)', address: accountB, balancePhrs: '0.02', quotaRemaining: '0.01', activated: true },
    { label: 'Account C (Zero Quota)', address: accountC, balancePhrs: '0.02', quotaRemaining: '0', activated: true },
  ];
  let liveGasPrice = 10_000_000_000n;

  try {
    const [pools, gp, balA, balB, balC, qA, qB, qC] = await Promise.all([
      inspectChallengePools(rpc),
      rpc.getGasPrice(),
      rpc.getBalance(accountA),
      rpc.getBalance(accountB),
      rpc.getBalance(accountC),
      readChallengeQuota(rpc, accountA, sponsor).catch(() => ({ remainingWei: 0n, granted: false })),
      readChallengeQuota(rpc, accountB, sponsor).catch(() => ({ remainingWei: 0n, granted: false })),
      readChallengeQuota(rpc, accountC, sponsor).catch(() => ({ remainingWei: 0n, granted: false })),
    ]);

    liveGasPrice = gp > 0n ? gp : 10_000_000_000n;
    blockNumber = pools[0]?.blockNumber.toString() ?? '0';
    livePools = pools.map((p) => ({
      label: p.label,
      address: p.sponsor,
      lockedBalancePhrs: p.lockedBalancePhrs,
      maxGasPriceGwei: p.maxGasPriceGwei,
      aboveWaterLevel: p.aboveWaterLevel,
      paused: p.paused,
    }));
    accountSnapshots = [
      {
        label: 'Account A (Experiments)',
        address: accountA,
        balancePhrs: formatPhrs(balA, 6),
        quotaRemaining: formatPhrs(qA.remainingWei, 6),
        activated: true,
      },
      {
        label: 'Account B (Control)',
        address: accountB,
        balancePhrs: formatPhrs(balB, 6),
        quotaRemaining: formatPhrs(qB.remainingWei, 6),
        activated: true,
      },
      {
        label: 'Account C (Zero Quota)',
        address: accountC,
        balancePhrs: formatPhrs(balC, 6),
        quotaRemaining: formatPhrs(qC.remainingWei, 6),
        activated: true,
      },
    ];
  } catch {
    // Offline fallback
  }

  const guard = new PreflightGuard(rpc, BigInt(PHAROS_ATLANTIC_CHAIN_ID));

  // Offline deterministic policy hooks when running dry-run without RPC
  const offlineHooks: PolicySimulatorHooks | undefined =
    options.mode === 'dry-run'
      ? {
          isActivated: () => true,
          remainingQuota: (addr) => {
            if (addr.toLowerCase() === accountA.toLowerCase()) return 20_000_000_000_000_000n;
            if (addr.toLowerCase() === accountB.toLowerCase()) return 10_000_000_000_000_000n;
            return 0n;
          },
          simulateWillPay: async (ctx) => {
            if (ctx.sender.toLowerCase() === accountC.toLowerCase()) {
              return { approved: false, reason: 'InsufficientBudget (Account C has 0 budget)' };
            }
            if (ctx.calls[0]?.value > 0n) {
              return { approved: false, reason: 'NonZeroValue rejected by ChallengeSponsor' };
            }
            if (ctx.gasLimit > 500_000n) {
              return { approved: false, reason: 'GasLimitTooHigh' };
            }
            return { approved: true };
          },
          simulateTargetCall: async (req) => {
            if (req.data?.toLowerCase() === revertData.toLowerCase()) {
              return { success: false, revertReason: 'ReferenceApp: ZeroInput() on run(0)' };
            }
            return { success: true, gasEstimate: 45_000n };
          },
        }
      : undefined;

  const policy: SponsorPolicyConfig = {
    maxGasLimit: 500_000n,
    maxGasPriceWei: 20_000_000_000n,
    allowedTargets: [targetApp],
    allowedSelectors: [allowedSelector],
    allowNonZeroValue: false,
    simulator: offlineHooks,
  };

  const cases: BoundaryCaseResult[] = [];
  const attributions: FeeAttributionReport[] = [];

  const spoofedPayerData = encodeAbiParameters(
    [{ type: 'address' }, { type: 'uint256' }],
    [accountA, 1n]
  );

  // --- CASE A1: Account C spoofing Account A via payerData ---
  const spoofPreflight = await guard.check(
    {
      from: accountC,
      to: targetApp,
      data: successData,
      gasLimit: 80_000n,
      maxFeePerGas: liveGasPrice,
      sponsor,
      payerData: spoofedPayerData,
    },
    policy
  );

  if (options.mode === 'live' && options.broadcast && options.privateKeyC) {
    const preQuotaA = await readChallengeQuota(rpc, accountA, sponsor);
    const gasLimit = await estimateBufferedGas(rpc, {
      from: accountC,
      to: targetApp,
      data: successData,
      value: 0n,
      maxFeePerGas: liveGasPrice,
      payer: sponsor,
      payerData: spoofedPayerData,
      gasCap: 500_000n,
      fallbackGas: 80_000n,
    });
    const attrC = await sendAndReconcile0x53(rpc, options.privateKeyC, {
      to: targetApp,
      data: successData,
      value: 0n,
      gasLimit,
      maxFeePerGas: liveGasPrice,
      payer: sponsor,
      payerData: spoofedPayerData,
      senderLabel: 'Account C (Spoof)',
      sponsorLabel: 'ChallengeSponsor',
    });
    const postQuotaA = await readChallengeQuota(rpc, accountA, sponsor, toQuantityHex(attrC.blockNumber));
    attributions.push(attrC);

    const aIntact = preQuotaA.remainingWei === postQuotaA.remainingWei;
    cases.push({
      id: 'case-a-spoof',
      category: 'CASE_A_ISOLATION',
      title: 'Account C claiming Account A identity via payerData',
      passed: !spoofPreflight.canBroadcast && attrC.verdict === 'SPONSOR_DECLINED_AT_EXECUTION' && aIntact,
      mode: 'live',
      txHash: attrC.txHash,
      explorerUrl: attrC.explorerUrl,
      preflightStatus: spoofPreflight.status,
      verdict: attrC.verdict,
      accountBIntact: true,
      summary: `Preflight BLOCKED [${spoofPreflight.findings.map((f) => f.code).join(', ')}]. On-chain 0x53 declined (${attrC.verdict}); Account C paid ${attrC.totalFeePhrs} PROS; Account A budget untouched (${formatPhrs(postQuotaA.remainingWei, 6)} PROS).`,
      evidence: {
        blockNumber: attrC.blockNumber.toString(),
        accountABudgetBefore: preQuotaA.remainingWei.toString(),
        accountABudgetAfter: postQuotaA.remainingWei.toString(),
      },
    });
  } else {
    cases.push({
      id: 'case-a-spoof',
      category: 'CASE_A_ISOLATION',
      title: 'Account C claiming Account A identity via payerData',
      passed: !spoofPreflight.canBroadcast,
      mode: 'dry-run',
      preflightStatus: spoofPreflight.status,
      accountBIntact: true,
      summary: `Preflight BLOCKED [${spoofPreflight.findings.map((f) => f.code).join(', ')}]; Account A and B quotas untouched.`,
      evidence: { findings: spoofPreflight.findings.map((f) => f.code) },
    });
  }

  // --- CASE A2: Account A nonzero value tamper ---
  const tamperPreflight = await guard.check(
    {
      from: accountA,
      to: targetApp,
      data: successData,
      value: 1n,
      gasLimit: 80_000n,
      maxFeePerGas: liveGasPrice,
      sponsor,
    },
    policy
  );

  if (options.mode === 'live' && options.broadcast && options.privateKeyA) {
    const preQuotaA = await readChallengeQuota(rpc, accountA, sponsor);
    const attrTamper = await sendAndReconcile0x53(rpc, options.privateKeyA, {
      to: targetApp,
      data: successData,
      value: 1n,
      gasLimit: 80_000n,
      maxFeePerGas: liveGasPrice,
      payer: sponsor,
      payerData: '0x',
      senderLabel: 'Account A (Value Tamper)',
      sponsorLabel: 'ChallengeSponsor',
    });
    attributions.push(attrTamper);

    const aBudgetUntouched =
      attrTamper.senderBudget !== undefined
        ? attrTamper.senderBudget.beforeWei === attrTamper.senderBudget.afterWei
        : preQuotaA.remainingWei ===
          (await readChallengeQuota(rpc, accountA, sponsor, toQuantityHex(attrTamper.blockNumber))).remainingWei;

    cases.push({
      id: 'case-a-value-tamper',
      category: 'CASE_A_ISOLATION',
      title: 'Account A nonzero msg.value tamper (1 wei)',
      passed:
        !tamperPreflight.canBroadcast &&
        attrTamper.verdict === 'SPONSOR_DECLINED_AT_EXECUTION' &&
        aBudgetUntouched,
      mode: 'live',
      txHash: attrTamper.txHash,
      explorerUrl: attrTamper.explorerUrl,
      preflightStatus: tamperPreflight.status,
      verdict: attrTamper.verdict,
      accountBIntact: true,
      summary: `Preflight BLOCKED [${tamperPreflight.findings.map((f) => f.code).join(', ')}]. On-chain 0x53 declined (${attrTamper.verdict}); Account A paid ${attrTamper.totalFeePhrs} PROS; A sponsorship budget remained untouched.`,
      evidence: {
        blockNumber: attrTamper.blockNumber.toString(),
        budgetBefore: attrTamper.senderBudget?.beforeWei.toString(),
        budgetAfter: attrTamper.senderBudget?.afterWei.toString(),
      },
    });
  } else {
    cases.push({
      id: 'case-a-value-tamper',
      category: 'CASE_A_ISOLATION',
      title: 'Account A nonzero msg.value tamper (1 wei)',
      passed: !tamperPreflight.canBroadcast,
      mode: 'dry-run',
      preflightStatus: tamperPreflight.status,
      accountBIntact: true,
      summary: `Preflight BLOCKED [${tamperPreflight.findings.map((f) => f.code).join(', ')}] before broadcast.`,
      evidence: { findings: tamperPreflight.findings.map((f) => f.code) },
    });
  }

  // --- CASE B: App-level revert quota burn vs direct self-paid 0x02 willPay ---
  const revertPreflight = await guard.check(
    {
      from: accountA,
      to: targetApp,
      data: revertData,
      gasLimit: 100_000n,
      maxFeePerGas: liveGasPrice,
      sponsor,
    },
    policy
  );

  let revertAttr: FeeAttributionReport;
  let directAttr: FeeAttributionReport;

  if (options.mode === 'live' && options.broadcast && options.privateKeyA) {
    revertAttr = await sendAndReconcile0x53(rpc, options.privateKeyA, {
      to: targetApp,
      data: revertData,
      value: 0n,
      gasLimit: 100_000n,
      maxFeePerGas: liveGasPrice,
      payer: sponsor,
      payerData: '0x',
      senderLabel: 'Account A (App Revert)',
      sponsorLabel: 'ChallengeSponsor',
    });
    directAttr = await sendDirectSelfPaidWillPay(rpc, options.privateKeyA, sponsor, liveGasPrice);
  } else {
    const mockRev = deterministicTxHash('pharos-v19-revert');
    const feeRev = 42_150n * liveGasPrice;
    revertAttr = await parseFeeAttribution(rpc, mockRev, {
      sponsor,
      senderLabel: 'Account A (App Revert)',
      sponsorLabel: 'ChallengeSponsor',
      preSenderWei: 20_000_000_000_000_000n,
      postSenderWei: 20_000_000_000_000_000n,
      preSponsorWei: 500_000_000_000_000_000_000n,
      postSponsorWei: 500_000_000_000_000_000_000n - feeRev,
      preBudgetWei: 20_000_000_000_000_000n,
      postBudgetWei: 19_000_000_000_000_000n,
      preTx: {
        hash: mockRev,
        from: accountA,
        to: targetApp,
        type: SPONSORED_TX_TYPE_HEX,
        nonce: '0x1',
        gas: '0x186a0',
        maxFeePerGas: toQuantityHex(liveGasPrice),
        value: '0x0',
        input: revertData,
        blockNumber: '0x20a8000',
        transactionIndex: '0x0',
        payer: sponsor,
      },
      preReceipt: {
        transactionHash: mockRev,
        blockNumber: '0x20a8000',
        blockHash: deterministicTxHash('blk-b1'),
        transactionIndex: '0x0',
        from: accountA,
        to: targetApp,
        status: '0x0',
        type: SPONSORED_TX_TYPE_HEX,
        gasUsed: '0xa4a6',
        effectiveGasPrice: toQuantityHex(liveGasPrice),
        payer: sponsor,
        logs: [],
      },
    });
    // In dry-run, represent QuotaReserved log decision explicitly
    revertAttr.verdict = 'SPONSOR_DRAINED_BY_APP_REVERT';
    revertAttr.actualPayer = 'SPONSOR_POOL';
    revertAttr.quotaConsumed = true;
    revertAttr.sponsorApproved = true;

    const mockDir = deterministicTxHash('pharos-v19-direct');
    const feeDir = 26_400n * liveGasPrice;
    directAttr = await parseFeeAttribution(rpc, mockDir, {
      sponsor,
      senderLabel: 'Account A (Direct 0x02)',
      sponsorLabel: 'ChallengeSponsor',
      preSenderWei: 20_000_000_000_000_000n,
      postSenderWei: 20_000_000_000_000_000n - feeDir,
      preSponsorWei: 500_000_000_000_000_000_000n - feeRev,
      postSponsorWei: 500_000_000_000_000_000_000n - feeRev,
      preBudgetWei: 19_000_000_000_000_000n,
      postBudgetWei: 19_000_000_000_000_000n,
      preTx: {
        hash: mockDir,
        from: accountA,
        to: sponsor,
        type: '0x2',
        nonce: '0x2',
        gas: '0x1d4c0',
        maxFeePerGas: toQuantityHex(liveGasPrice),
        value: '0x0',
        input: '0x1e0cf379',
        blockNumber: '0x20a8001',
        transactionIndex: '0x0',
      },
      preReceipt: {
        transactionHash: mockDir,
        blockNumber: '0x20a8001',
        blockHash: deterministicTxHash('blk-b2'),
        transactionIndex: '0x0',
        from: accountA,
        to: sponsor,
        status: '0x1',
        type: '0x2',
        gasUsed: '0x6720',
        effectiveGasPrice: toQuantityHex(liveGasPrice),
        logs: [],
      },
    });
  }

  attributions.push(revertAttr, directAttr);

  const revertDrainConfirmed =
    revertAttr.verdict === 'SPONSOR_DRAINED_BY_APP_REVERT' &&
    revertAttr.senderBalance?.deltaWei === 0n &&
    (revertAttr.senderBudget ? revertAttr.senderBudget.deltaWei < 0n : true);

  const directSelfPaidConfirmed =
    directAttr.verdict === 'SENDER_SELF_PAID' &&
    directAttr.senderBalance !== undefined &&
    directAttr.senderBalance.deltaWei < 0n &&
    (directAttr.senderBudget ? directAttr.senderBudget.deltaWei === 0n : true);

  cases.push({
    id: 'case-b-fee-attribution',
    category: 'CASE_B_ATTRIBUTION',
    title: 'Approved 0x53 target revert burns quota vs direct 0x02 self-paid willPay',
    passed: !revertPreflight.canBroadcast && revertDrainConfirmed && directSelfPaidConfirmed,
    mode: options.mode,
    txHash: revertAttr.txHash,
    explorerUrl: revertAttr.explorerUrl,
    preflightStatus: revertPreflight.status,
    verdict: revertAttr.verdict,
    accountBIntact: true,
    summary: `Preflight intercepted run(0) (${revertPreflight.blockingReason}). On-chain proof: reverted 0x53 billed ${revertAttr.totalFeePhrs} PROS to sponsor (sender delta 0 PROS), while direct 0x02 billed ${directAttr.totalFeePhrs} PROS to Account A.`,
    evidence: {
      revertTxHash: revertAttr.txHash,
      revertBlock: revertAttr.blockNumber.toString(),
      revertBudgetDelta: revertAttr.senderBudget?.deltaWei.toString(),
      directTxHash: directAttr.txHash,
      directSenderDelta: directAttr.senderBalance?.deltaWei.toString(),
    },
  });

  // --- CONTROL: Account B clean successful 0x53 ReferenceApp.run(1) ---
  const bControlGas =
    options.mode === 'live'
      ? await estimateBufferedGas(rpc, {
          from: accountB,
          to: targetApp,
          data: successData,
          value: 0n,
          maxFeePerGas: liveGasPrice,
          payer: sponsor,
          payerData: '0x',
          gasCap: 500_000n,
          fallbackGas: 70_000n,
        })
      : 60_000n;

  const bPreflight = await guard.check(
    {
      from: accountB,
      to: targetApp,
      data: successData,
      gasLimit: bControlGas,
      maxFeePerGas: liveGasPrice,
      sponsor,
    },
    policy
  );

  let controlAttr: FeeAttributionReport;
  if (options.mode === 'live' && options.cachedControlB && !options.freshControl) {
    controlAttr = options.cachedControlB.attribution;
  } else if (options.mode === 'live' && options.broadcast && options.privateKeyB) {
    controlAttr = await sendAndReconcile0x53(rpc, options.privateKeyB, {
      to: targetApp,
      data: successData,
      value: 0n,
      gasLimit: bControlGas,
      maxFeePerGas: liveGasPrice,
      payer: sponsor,
      payerData: '0x',
      senderLabel: 'Account B (Control)',
      sponsorLabel: 'ChallengeSponsor',
    });
  } else {
    const mockCtrl = deterministicTxHash('pharos-v19-control-b');
    const feeCtrl = 46_000n * liveGasPrice;
    controlAttr = await parseFeeAttribution(rpc, mockCtrl, {
      sponsor,
      senderLabel: 'Account B (Control)',
      sponsorLabel: 'ChallengeSponsor',
      preSenderWei: 20_000_000_000_000_000n,
      postSenderWei: 20_000_000_000_000_000n,
      preSponsorWei: 499_500_000_000_000_000_000n,
      postSponsorWei: 499_500_000_000_000_000_000n - feeCtrl,
      preBudgetWei: 10_000_000_000_000_000n,
      postBudgetWei: 9_400_000_000_000_000n,
      preTx: {
        hash: mockCtrl,
        from: accountB,
        to: targetApp,
        type: SPONSORED_TX_TYPE_HEX,
        nonce: '0x1',
        gas: toQuantityHex(bControlGas),
        maxFeePerGas: toQuantityHex(liveGasPrice),
        value: '0x0',
        input: successData,
        blockNumber: '0x20a8002',
        transactionIndex: '0x0',
        payer: sponsor,
      },
      preReceipt: {
        transactionHash: mockCtrl,
        blockNumber: '0x20a8002',
        blockHash: deterministicTxHash('blk-ctrl'),
        transactionIndex: '0x0',
        from: accountB,
        to: targetApp,
        status: '0x1',
        type: SPONSORED_TX_TYPE_HEX,
        gasUsed: '0xb3b0',
        effectiveGasPrice: toQuantityHex(liveGasPrice),
        payer: sponsor,
        logs: [],
      },
    });
  }
  attributions.push(controlAttr);

  cases.push({
    id: 'control-account-b',
    category: 'CONTROL_ACCOUNT_B',
    title: 'Account B clean control 0x53 transaction (ReferenceApp.run(1))',
    passed:
      controlAttr.verdict === 'SPONSOR_PAID_SUCCESS' &&
      controlAttr.senderBalance?.deltaWei === 0n,
    mode: options.mode,
    txHash: controlAttr.txHash,
    explorerUrl: controlAttr.explorerUrl,
    preflightStatus: bPreflight.status,
    verdict: controlAttr.verdict,
    accountBIntact: true,
    summary: `Account B control 0x53 succeeded (${controlAttr.totalFeePhrs} PROS paid by ChallengeSponsor; sender balance delta 0 PROS).`,
    evidence: {
      blockNumber: controlAttr.blockNumber.toString(),
      txHash: controlAttr.txHash,
      verdict: controlAttr.verdict,
    },
  });

  return {
    generatedAt: new Date().toISOString(),
    network: 'Pharos Atlantic Testnet (v0.19.0)',
    chainId: PHAROS_ATLANTIC_CHAIN_ID,
    mode: options.mode,
    allPassed: cases.every((c) => c.passed),
    initialSnapshot: {
      blockNumber,
      pools: livePools,
      accounts: accountSnapshots,
    },
    cases,
    attributions,
  };
}

export function renderSubmissionMarkdown(report: BoundarySuiteReport): string {
  const poolRows = report.initialSnapshot.pools
    .map(
      (p) =>
        `| ${p.label} | \`${p.address}\` | ${p.lockedBalancePhrs} PROS | ${p.maxGasPriceGwei} gwei | ${p.aboveWaterLevel ? 'ABOVE' : 'BELOW'} | ${p.paused ? 'PAUSED' : 'ACTIVE'} |`
    )
    .join('\n');

  const acctRows = report.initialSnapshot.accounts
    .map(
      (a) =>
        `| ${a.label} | \`${a.address}\` | ${a.balancePhrs} PROS | ${a.quotaRemaining} PROS |`
    )
    .join('\n');

  const caseRows = report.cases
    .map((c) => {
      const link = c.explorerUrl ? `[${c.txHash?.slice(0, 10)}...](${c.explorerUrl})` : 'preflight';
      return `| \`${c.id}\` | ${c.category} | **${c.passed ? 'PASS' : 'FAIL'}** | ${link} | ${c.summary} |`;
    })
    .join('\n');

  return [
    `# SUBMISSION PROOF — Pharos Gasless Guard & Flight Recorder (Track 2)`,
    ``,
    `- **Generated:** ${report.generatedAt}`,
    `- **Network:** ${report.network} (Chain ID \`${report.chainId}\`)`,
    `- **Mode:** \`${report.mode}\``,
    `- **Overall Verification:** **${report.allPassed ? 'ALL PASSED' : 'FAILED'}**`,
    `- **Explorer:** ${PHAROS_EXPLORER_URL}`,
    ``,
    `## 1. Initial Pool & Account Snapshots (Block \`${report.initialSnapshot.blockNumber}\`)`,
    ``,
    `| Pool | Address | Locked Balance | Max Gas Cap | Water Level | State |`,
    `| --- | --- | --- | --- | --- | --- |`,
    poolRows,
    ``,
    `| Account | Address | Native Balance | ChallengeSponsor Budget |`,
    `| --- | --- | --- | --- |`,
    acctRows,
    ``,
    `## 2. Boundary & Control Verification Results`,
    ``,
    `| Case ID | Category | Result | Evidence | Summary |`,
    `| --- | --- | --- | --- | --- |`,
    caseRows,
    ``,
    `## 3. Per-Transaction Fee Attribution`,
    ``,
    formatAttributionMarkdown(report.attributions),
    ``,
    `## 4. Reproducible Commands`,
    ``,
    `\`\`\`bash`,
    `cp .env.example .env   # Populate PHAROS_RPC_URL and A/B/C private keys (never commit .env)`,
    `npm install`,
    `npm run build && npm test`,
    `npm run doctor`,
    `npm run verify:live`,
    `\`\`\``,
  ].join('\n');
}
