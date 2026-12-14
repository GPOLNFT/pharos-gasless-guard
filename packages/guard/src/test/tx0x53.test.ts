import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeFunctionData, type Hex } from 'viem';
import {
  PHAROS_ATLANTIC_CHAIN_ID,
  PHAROS_CONTRACTS,
  REFERENCE_APP_ABI,
  decodeSponsoredTx0x53,
  rlpSignatureScalar,
  rlpUint,
  signSponsoredTx0x53,
} from '../index.js';

const KEY = `0x${'33'.repeat(32)}` as Hex;
const RUN_1 = encodeFunctionData({ abi: REFERENCE_APP_ABI, functionName: 'run', args: [1n] });

test('rlpUint rejects negative values and encodes zero canonically', () => {
  assert.equal(rlpUint(0n), '0x');
  assert.equal(rlpUint(15n), '0x0f');
  assert.equal(rlpUint(256n), '0x0100');
  assert.throws(() => rlpUint(-1n));
  assert.equal(rlpSignatureScalar(`0x00000012${'aa'.repeat(28)}` as Hex), `0x12${'aa'.repeat(28)}`);
});

test('signSponsoredTx0x53 rejects zero-address payer and preserves contract creation null target', async () => {
  await assert.rejects(() =>
    signSponsoredTx0x53(KEY, {
      chainId: BigInt(PHAROS_ATLANTIC_CHAIN_ID),
      nonce: 0n,
      maxPriorityFeePerGas: 0n,
      maxFeePerGas: 10_000_000_000n,
      gasLimit: 80_000n,
      to: PHAROS_CONTRACTS.referenceApp,
      payer: '0x0000000000000000000000000000000000000000',
    })
  );

  const deployTx = await signSponsoredTx0x53(KEY, {
    chainId: BigInt(PHAROS_ATLANTIC_CHAIN_ID),
    nonce: 7n,
    maxPriorityFeePerGas: 0n,
    maxFeePerGas: 1_000_000_000n,
    gasLimit: 120_000n,
    to: null,
    data: '0x60006000',
    payer: PHAROS_CONTRACTS.challengeSponsor,
    payerData: '0xdeadbeef',
  });
  const decoded = await decodeSponsoredTx0x53(deployTx.raw);
  assert.equal(decoded.to, null);
  assert.equal(decoded.payerData, '0xdeadbeef');
  assert.equal(decoded.upfrontMaxCostWei, 120_000_000_000_000n);
});

test('decodeSponsoredTx0x53 rejects non-0x53 payloads and truncated envelopes', async () => {
  await assert.rejects(() => decodeSponsoredTx0x53('0x02f850'));
  await assert.rejects(() => decodeSponsoredTx0x53('0x53c0'));

  const valid = await signSponsoredTx0x53(KEY, {
    chainId: BigInt(PHAROS_ATLANTIC_CHAIN_ID),
    nonce: 1n,
    maxPriorityFeePerGas: 0n,
    maxFeePerGas: 10_000_000_000n,
    gasLimit: 50_000n,
    to: PHAROS_CONTRACTS.referenceApp,
    data: RUN_1,
    payer: PHAROS_CONTRACTS.challengeSponsor,
  });
  const decoded = await decodeSponsoredTx0x53(valid.raw);
  assert.equal(decoded.type, '0x53');
  assert.equal(decoded.nonce, 1n);
});
