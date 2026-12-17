import test from 'node:test';
import assert from 'node:assert/strict';
import { keccak256, encodeFunctionData, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  ISONSOR_ABI,
  PHAROS_ATLANTIC_CHAIN_ID,
  PHAROS_CONTRACTS,
  PharosRpcClient,
  PreflightGuard,
  REFERENCE_APP_ABI,
  WILLPAY_SELECTOR,
  decodeSponsoredTx0x53,
  diagnoseRawError,
  parseFeeAttribution,
  renderSubmissionMarkdown,
  rlpSignatureScalar,
  rlpUint,
  runBoundarySuite,
  signSponsoredTx0x53,
  type SponsorPolicyConfig,
} from '../index.js';

const ACCOUNT_A = '0x761902Ff435612955C3fE6e32539C286495f612b' as Address;
const ACCOUNT_C = '0x5282B5938652cFdFBcD2fbfB16696e2055485CB9' as Address;
const TARGET_APP = PHAROS_CONTRACTS.referenceApp;
const RUN_1 = encodeFunctionData({ abi: REFERENCE_APP_ABI, functionName: 'run', args: [1n] });
const RUN_0 = encodeFunctionData({ abi: REFERENCE_APP_ABI, functionName: 'run', args: [0n] });
const ALLOWED_SEL = RUN_1.slice(0, 10) as Hex;

const mockRpc = new PharosRpcClient('http://localhost:0');

function basePolicy(inputPositive = true): SponsorPolicyConfig {
  return {
    maxGasLimit: 500_000n,
    maxGasPriceWei: 20_000_000_000n,
    allowedTargets: [TARGET_APP],
    allowedSelectors: [ALLOWED_SEL],
    allowNonZeroValue: false,
    simulator: {
      isActivated: (addr) => addr.toLowerCase() !== ACCOUNT_C.toLowerCase(),
      remainingQuota: (addr) => (addr.toLowerCase() === ACCOUNT_A.toLowerCase() ? 20_000_000_000_000_000n : 0n),
      simulateWillPay: async (ctx) => ({
        approved: ctx.sender.toLowerCase() === ACCOUNT_A.toLowerCase(),
        reason: 'InsufficientBudget',
      }),
      simulateTargetCall: async () =>
        inputPositive
          ? { success: true, gasEstimate: 45_000n }
          : { success: false, revertReason: 'ReferenceApp: ZeroInput() on run(0)' },
    },
  };
}

test('0x53 willPay selector matches Pharos v0.19.0 node selector 0x1e0cf379', () => {
  const sig = 'willPay((uint256,address,uint64,uint64,uint256,uint256,(address,uint256,bytes)[],bytes))';
  const computed = keccak256(new TextEncoder().encode(sig)).slice(0, 10);
  assert.equal(computed, WILLPAY_SELECTOR);
  assert.equal(rlpUint(0n), '0x');
  assert.equal(rlpSignatureScalar(`0x00ab${'11'.repeat(30)}` as Hex), `0xab${'11'.repeat(30)}`);
});

test('signSponsoredTx0x53 & decodeSponsoredTx0x53 pass 64-nonce canonical RLP roundtrip', async () => {
  const key = `0x${'42'.repeat(32)}` as Hex;
  const expectedSender = privateKeyToAccount(key).address;
  for (let nonce = 0n; nonce < 64n; nonce++) {
    const signed = await signSponsoredTx0x53(key, {
      chainId: BigInt(PHAROS_ATLANTIC_CHAIN_ID),
      nonce,
      maxPriorityFeePerGas: 0n,
      maxFeePerGas: 10_000_000_000n,
      gasLimit: 80_000n,
      to: TARGET_APP,
      value: 0n,
      data: RUN_1,
      payer: PHAROS_CONTRACTS.challengeSponsor,
      payerData: '0x',
    });
    const decoded = await decodeSponsoredTx0x53(signed.raw);
    assert.equal(decoded.sender, expectedSender);
    assert.equal(decoded.hash, signed.hash);
    assert.equal(decoded.payer, PHAROS_CONTRACTS.challengeSponsor);
  }
});

test('PreflightGuard allows clean 0x53 request for activated authorized sender', async () => {
  const guard = new PreflightGuard(mockRpc, BigInt(PHAROS_ATLANTIC_CHAIN_ID));
  const report = await guard.check(
    {
      from: ACCOUNT_A,
      to: TARGET_APP,
      data: RUN_1,
      gasLimit: 80_000n,
      maxFeePerGas: 10_000_000_000n,
      sponsor: PHAROS_CONTRACTS.challengeSponsor,
    },
    basePolicy(true)
  );

  assert.equal(report.status, 'ALLOW');
  assert.equal(report.canBroadcast, true);
  assert.equal(report.payerAtRisk, 'NONE');
});

test('PreflightGuard blocks app-level revert to prevent sponsor quota burn', async () => {
  const guard = new PreflightGuard(mockRpc, BigInt(PHAROS_ATLANTIC_CHAIN_ID));
  const report = await guard.check(
    {
      from: ACCOUNT_A,
      to: TARGET_APP,
      data: RUN_0,
      gasLimit: 100_000n,
      maxFeePerGas: 10_000_000_000n,
      sponsor: PHAROS_CONTRACTS.challengeSponsor,
    },
    basePolicy(false)
  );

  assert.equal(report.status, 'BLOCK');
  assert.equal(report.canBroadcast, false);
  assert.equal(report.payerAtRisk, 'SPONSOR');
  assert.ok(report.findings.some((f) => f.code === 'REVERT_PRONE_QUOTA_BURN'));
});

test('PreflightGuard catches payerData spoofing, nonzero value, and gas cap violation', async () => {
  const guard = new PreflightGuard(mockRpc, BigInt(PHAROS_ATLANTIC_CHAIN_ID));
  const report = await guard.check(
    {
      from: ACCOUNT_C,
      to: TARGET_APP,
      data: RUN_1,
      value: 1n,
      gasLimit: 999_000n,
      maxFeePerGas: 10_000_000_000n,
      sponsor: PHAROS_CONTRACTS.challengeSponsor,
      payerData: ACCOUNT_A,
    },
    basePolicy(true)
  );

  const codes = new Set(report.findings.map((f) => f.code));
  assert.equal(report.canBroadcast, false);
  assert.ok(codes.has('NOT_ACTIVATED'));
  assert.ok(codes.has('PAYER_DATA_SPOOF'));
  assert.ok(codes.has('UNAUTHORIZED_VALUE'));
  assert.ok(codes.has('GAS_CAP_EXCEEDED'));
});

test('parseFeeAttribution distinguishes execution-time sponsor decline from app revert drain', async () => {
  const hash = `0x${'ab'.repeat(32)}` as Hex;
  const fee = 35_000n * 10_000_000_000n;

  const declined = await parseFeeAttribution(mockRpc, hash, {
    sponsor: PHAROS_CONTRACTS.challengeSponsor,
    preSenderWei: 20_000_000_000_000_000n,
    postSenderWei: 20_000_000_000_000_000n - fee,
    preSponsorWei: 500_000_000_000_000_000_000n,
    postSponsorWei: 500_000_000_000_000_000_000n,
    preTx: {
      hash,
      from: ACCOUNT_C,
      to: TARGET_APP,
      type: '0x53',
      nonce: '0x1',
      gas: '0x13880',
      maxFeePerGas: '0x2540be400',
      value: '0x0',
      input: RUN_1,
      blockNumber: '0x100',
      transactionIndex: '0x0',
      payer: PHAROS_CONTRACTS.challengeSponsor,
    },
    preReceipt: {
      transactionHash: hash,
      blockNumber: '0x100',
      blockHash: `0x${'cd'.repeat(32)}` as Hex,
      transactionIndex: '0x0',
      from: ACCOUNT_C,
      to: TARGET_APP,
      status: '0x0',
      type: '0x53',
      gasUsed: '0x88b8',
      effectiveGasPrice: '0x2540be400',
      payer: PHAROS_CONTRACTS.challengeSponsor,
      logs: [],
    },
  });

  assert.equal(declined.verdict, 'SPONSOR_DECLINED_AT_EXECUTION');
  assert.equal(declined.actualPayer, 'SENDER');
  assert.equal(declined.quotaConsumed, false);
});

test('diagnoseRawError maps Pharos node error codes accurately', () => {
  assert.equal(diagnoseRawError('TX_SPONSOR_BELOW_WATER_LEVEL (159)').code, 'POOL_BELOW_WATER_LEVEL');
  assert.equal(diagnoseRawError('TX_SPONSOR_GASPRICE_TOO_HIGH (160)').code, 'GAS_PRICE_TOO_HIGH');
  assert.equal(diagnoseRawError('TX_SPONSOR_WITHDRAW_PENDING (161)').code, 'WITHDRAWAL_PENDING');
  assert.equal(diagnoseRawError('TX_DECODE_FAILED').code, 'TX_DECODE_FAILED');
  assert.equal(diagnoseRawError('ReferenceApp: ZeroInput()').code, 'REVERT_PRONE_QUOTA_BURN');
  assert.equal(ISONSOR_ABI[0].name, 'willPay');
});

test('runBoundarySuite produces complete passing dry-run verification including gas-bloat boundary', async () => {
  const suite = await runBoundarySuite(mockRpc, { mode: 'dry-run' });
  assert.equal(suite.allPassed, true);
  assert.equal(suite.cases.length, 6);
  assert.ok(suite.cases.some((c) => c.id === 'case-d-gas-bloat' && c.passed));
  assert.ok(suite.cases.some((c) => c.id === 'case-e-multi-sponsor' && c.passed));
  assert.ok(suite.attributions.length >= 7);

  const md = renderSubmissionMarkdown(suite);
  assert.match(md, /Outcome Legend/);
  assert.match(md, /remainingBudgetWei/);
});
