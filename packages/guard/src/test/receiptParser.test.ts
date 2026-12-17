import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeAbiParameters, padHex, type Address, type Hex } from 'viem';
import {
  PHAROS_CONTRACTS,
  PharosRpcClient,
  TOPIC_CHALLENGE_QUOTA_RESERVED,
  TOPIC_QUOTA_SPONSORED,
  TOPIC_TARGETED_SPONSORED,
  decodeSponsorLogs,
  formatAttributionMarkdown,
  parseFeeAttribution,
} from '../index.js';

const SENDER = '0x761902Ff435612955C3fE6e32539C286495f612b' as Address;
const TARGET = PHAROS_CONTRACTS.referenceApp;
const SPONSOR = PHAROS_CONTRACTS.challengeSponsor;
const TX_HASH = `0x${'12'.repeat(32)}` as Hex;

test('decodeSponsorLogs decodes ChallengeQuotaReserved, QuotaSponsored, and TargetedSponsored logs', () => {
  const challengeData = encodeAbiParameters(
    [{ type: 'uint256' }, { type: 'uint256' }],
    [1_000_000_000_000_000n, 19_000_000_000_000_000n]
  );
  const quotaData = encodeAbiParameters(
    [{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }],
    [1n, 500_000_000_000_000n, 9_500_000_000_000_000n]
  );

  const decoded = decodeSponsorLogs([
    {
      address: SPONSOR,
      topics: [TOPIC_CHALLENGE_QUOTA_RESERVED, padHex(SENDER, { size: 32 }), padHex('0x2', { size: 32 })],
      data: challengeData,
      logIndex: '0x0',
    },
    {
      address: PHAROS_CONTRACTS.faucetSponsor,
      topics: [TOPIC_QUOTA_SPONSORED, padHex(SENDER, { size: 32 }), padHex('0x1', { size: 32 })],
      data: quotaData,
      logIndex: '0x1',
    },
    {
      address: PHAROS_CONTRACTS.targetedSponsor,
      topics: [TOPIC_TARGETED_SPONSORED, padHex(SENDER, { size: 32 }), padHex(TARGET, { size: 32 })],
      data: '0x',
      logIndex: '0x2',
    },
  ]);

  assert.equal(decoded.length, 3);
  assert.equal(decoded[0].kind, 'CHALLENGE_QUOTA_RESERVED');
  assert.equal(decoded[0].reservedWei, 1_000_000_000_000_000n);
  assert.equal(decoded[0].nonce, 2n);
  assert.equal(decoded[1].kind, 'QUOTA_SPONSOR_LOG');
  assert.equal(decoded[1].remainingWei, 9_500_000_000_000_000n);
  assert.equal(decoded[2].kind, 'TARGETED_SPONSOR_LOG');
  assert.equal(decoded[2].target, TARGET);
});

test('parseFeeAttribution reconciles SPONSOR_DRAINED_BY_APP_REVERT with QuotaReserved log and budget delta', async () => {
  const rpc = new PharosRpcClient('http://localhost:0');
  const challengeData = encodeAbiParameters(
    [{ type: 'uint256' }, { type: 'uint256' }],
    [1_000_000_000_000_000n, 19_000_000_000_000_000n]
  );

  const report = await parseFeeAttribution(rpc, TX_HASH, {
    sponsor: SPONSOR,
    senderLabel: 'Account A',
    sponsorLabel: 'ChallengeSponsor',
    preSenderWei: 20_000_000_000_000_000n,
    postSenderWei: 20_000_000_000_000_000n,
    preSponsorWei: 400_000_000_000_000_000_000n,
    postSponsorWei: 399_999_965_767_000_000_000n,
    preBudgetWei: 20_000_000_000_000_000n,
    postBudgetWei: 19_000_000_000_000_000n,
    preTx: {
      hash: TX_HASH,
      from: SENDER,
      to: TARGET,
      type: '0x53',
      nonce: '0x2',
      gas: '0x186a0',
      maxFeePerGas: '0x2540be400',
      value: '0x0',
      input: '0xa444f5e9',
      blockNumber: '0x100',
      transactionIndex: '0x0',
      payer: SPONSOR,
    },
    preReceipt: {
      transactionHash: TX_HASH,
      blockNumber: '0x100',
      blockHash: `0x${'aa'.repeat(32)}` as Hex,
      transactionIndex: '0x0',
      from: SENDER,
      to: TARGET,
      status: '0x0',
      type: '0x53',
      gasUsed: '0x85b9', // 34233
      effectiveGasPrice: '0x3b9aca00', // 1 gwei
      payer: SPONSOR,
      logs: [
        {
          address: SPONSOR,
          topics: [TOPIC_CHALLENGE_QUOTA_RESERVED, padHex(SENDER, { size: 32 }), padHex('0x2', { size: 32 })],
          data: challengeData,
          logIndex: '0x0',
        },
      ],
    },
  });

  assert.equal(report.outcome, 'INCLUDED');
  assert.equal(report.verdict, 'SPONSOR_DRAINED_BY_APP_REVERT');
  assert.equal(report.actualPayer, 'SPONSOR_POOL');
  assert.equal(report.quotaConsumed, true);
  assert.equal(report.preBlockNumber, 255n);
  assert.equal(report.blockNumber, 256n);
  assert.equal(report.senderBudget?.deltaWei, -1_000_000_000_000_000n);
  assert.match(report.attributionProvenance, /CHALLENGE_QUOTA_RESERVED/);

  const md = formatAttributionMarkdown([report]);
  assert.match(md, /255 -> 256/);
  assert.match(md, /20000000000000000.*19000000000000000/);
});

test('parseFeeAttribution handles REJECTED_NO_SETTLEMENT and SENDER_SELF_PAID', async () => {
  const rpc = new PharosRpcClient('http://localhost:0');
  const zeroFee = await parseFeeAttribution(rpc, TX_HASH, {
    preSenderWei: 100n,
    postSenderWei: 100n,
    preTx: {
      hash: TX_HASH,
      from: SENDER,
      to: TARGET,
      type: '0x53',
      nonce: '0x0',
      gas: '0x5208',
      value: '0x0',
      input: '0x',
      blockNumber: '0x10',
      transactionIndex: '0x0',
    },
    preReceipt: {
      transactionHash: TX_HASH,
      blockNumber: '0x10',
      blockHash: `0x${'bb'.repeat(32)}` as Hex,
      transactionIndex: '0x0',
      from: SENDER,
      to: TARGET,
      status: '0x0',
      type: '0x53',
      gasUsed: '0x0',
      effectiveGasPrice: '0x0',
      logs: [],
    },
  });

  assert.equal(zeroFee.verdict, 'REJECTED_NO_SETTLEMENT');
  assert.equal(zeroFee.actualPayer, 'NONE');

  const selfPaid = await parseFeeAttribution(rpc, TX_HASH, {
    preSenderWei: 1_000_000_000_000_000n,
    postSenderWei: 970_038_000_000_000n,
    preTx: {
      hash: TX_HASH,
      from: SENDER,
      to: SPONSOR,
      type: '0x2',
      nonce: '0x3',
      gas: '0x1d4c0',
      value: '0x0',
      input: '0x1e0cf379',
      blockNumber: '0x11',
      transactionIndex: '0x0',
    },
    preReceipt: {
      transactionHash: TX_HASH,
      blockNumber: '0x11',
      blockHash: `0x${'cc'.repeat(32)}` as Hex,
      transactionIndex: '0x0',
      from: SENDER,
      to: SPONSOR,
      status: '0x1',
      type: '0x2',
      gasUsed: '0x750a', // 29962
      effectiveGasPrice: '0x3b9aca00', // 1 gwei
      logs: [],
    },
  });

  assert.equal(selfPaid.verdict, 'SENDER_SELF_PAID');
  assert.equal(selfPaid.actualPayer, 'SENDER');
  assert.equal(selfPaid.quotaConsumed, false);
});
