import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeAbiParameters, encodeFunctionResult, type Address, type Hex } from 'viem';
import {
  CHALLENGE_SPONSOR_ABI,
  FAUCET_SPONSOR_ABI,
  PHAROS_CONTRACTS,
  PharosRpcClient,
  SPONSOR_REGISTRY_ABI,
  inspectSponsorPool,
  readChallengeQuota,
  readFaucetAllowance,
} from '../index.js';

class MockPoolRpc extends PharosRpcClient {
  constructor(
    private readonly state: {
      regPaused: boolean;
      sponsorPaused: boolean;
      lockedWei: bigint;
      maxGasPriceWei: bigint;
      pendingWithdrawWei: bigint;
      exitReadyBlock: bigint;
      remainingBudgetWei: bigint;
      granted: boolean;
    }
  ) {
    super('http://localhost:0');
  }

  override async getBlockNumber(): Promise<bigint> {
    return 34569500n;
  }

  override async getGasPrice(): Promise<bigint> {
    return 10_000_000_000n;
  }

  override async ethCall(tx: { to: Address; data?: Hex }): Promise<Hex> {
    const sel = (tx.data ?? '0x').slice(0, 10).toLowerCase();
    // paused() = 0x5c975abb
    if (sel === '0x5c975abb') {
      const val =
        tx.to.toLowerCase() === PHAROS_CONTRACTS.sponsorRegistry.toLowerCase()
          ? this.state.regPaused
          : this.state.sponsorPaused;
      return encodeAbiParameters([{ type: 'bool' }], [val]);
    }
    // lockedBalanceOf(address) = 0x59355736
    if (sel === '0x59355736') {
      return encodeAbiParameters([{ type: 'uint256' }], [this.state.lockedWei]);
    }
    // maxGasPriceOf(address) = 0xbb... -> check encodeFunctionResult dynamically
    if (tx.to.toLowerCase() === PHAROS_CONTRACTS.sponsorRegistry.toLowerCase()) {
      // withdrawalOf(address) returns (uint256, uint256) = 0x14bf9d2b
      if (sel === '0x14bf9d2b') {
        return encodeFunctionResult({
          abi: SPONSOR_REGISTRY_ABI,
          functionName: 'withdrawalOf',
          result: [this.state.pendingWithdrawWei, this.state.exitReadyBlock],
        });
      }
      return encodeAbiParameters([{ type: 'uint256' }], [this.state.maxGasPriceWei]);
    }
    // ChallengeSponsor remainingBudgetWei & granted
    if (sel === '0xa7222668' || tx.data?.toLowerCase().startsWith('0x53')) {
      return encodeAbiParameters([{ type: 'uint256' }], [this.state.remainingBudgetWei]);
    }
    // allowanceOf on FaucetSponsor
    if (sel === '0xbfd2385e') {
      return encodeFunctionResult({
        abi: FAUCET_SPONSOR_ABI,
        functionName: 'allowanceOf',
        result: [10_000_000_000_000_000n, 20800n],
      });
    }
    return encodeAbiParameters([{ type: 'uint256' }], [this.state.remainingBudgetWei]);
  }
}

test('inspectSponsorPool classifies HEALTHY pool above water level', async () => {
  const rpc = new MockPoolRpc({
    regPaused: false,
    sponsorPaused: false,
    lockedWei: 410n * 10n ** 18n,
    maxGasPriceWei: 20_000_000_000n,
    pendingWithdrawWei: 0n,
    exitReadyBlock: 0n,
    remainingBudgetWei: 20_000_000_000_000_000n,
    granted: true,
  });

  const health = await inspectSponsorPool(rpc, PHAROS_CONTRACTS.challengeSponsor, 'ChallengeSponsor');
  assert.equal(health.status, 'HEALTHY');
  assert.equal(health.aboveWaterLevel, true);
  assert.equal(health.alerts.length, 0);
});

test('inspectSponsorPool flags BELOW_WATER_LEVEL, WITHDRAWING, DEPLETED, and PAUSED states', async () => {
  const below = await inspectSponsorPool(
    new MockPoolRpc({
      regPaused: false,
      sponsorPaused: false,
      lockedWei: 150n * 10n ** 18n, // below 400 PROS water level at 20 gwei cap
      maxGasPriceWei: 20_000_000_000n,
      pendingWithdrawWei: 0n,
      exitReadyBlock: 0n,
      remainingBudgetWei: 0n,
      granted: false,
    }),
    PHAROS_CONTRACTS.challengeSponsor
  );
  assert.equal(below.status, 'BELOW_WATER_LEVEL');
  assert.equal(below.aboveWaterLevel, false);

  const withdrawing = await inspectSponsorPool(
    new MockPoolRpc({
      regPaused: false,
      sponsorPaused: false,
      lockedWei: 450n * 10n ** 18n,
      maxGasPriceWei: 20_000_000_000n,
      pendingWithdrawWei: 450n * 10n ** 18n,
      exitReadyBlock: 34569999n,
      remainingBudgetWei: 0n,
      granted: false,
    }),
    PHAROS_CONTRACTS.challengeSponsor
  );
  assert.equal(withdrawing.status, 'WITHDRAWING');

  const depleted = await inspectSponsorPool(
    new MockPoolRpc({
      regPaused: false,
      sponsorPaused: false,
      lockedWei: 0n,
      maxGasPriceWei: 20_000_000_000n,
      pendingWithdrawWei: 0n,
      exitReadyBlock: 0n,
      remainingBudgetWei: 0n,
      granted: false,
    }),
    PHAROS_CONTRACTS.challengeSponsor
  );
  assert.equal(depleted.status, 'DEPLETED');

  const paused = await inspectSponsorPool(
    new MockPoolRpc({
      regPaused: true,
      sponsorPaused: false,
      lockedWei: 450n * 10n ** 18n,
      maxGasPriceWei: 20_000_000_000n,
      pendingWithdrawWei: 0n,
      exitReadyBlock: 0n,
      remainingBudgetWei: 0n,
      granted: false,
    }),
    PHAROS_CONTRACTS.challengeSponsor
  );
  assert.equal(paused.status, 'PAUSED');
});

test('readFaucetAllowance & readChallengeQuota decode mocked contract responses', async () => {
  const rpc = new MockPoolRpc({
    regPaused: false,
    sponsorPaused: false,
    lockedWei: 500n * 10n ** 18n,
    maxGasPriceWei: 20_000_000_000n,
    pendingWithdrawWei: 0n,
    exitReadyBlock: 0n,
    remainingBudgetWei: 19_000_000_000_000_000n,
    granted: true,
  });

  const faucet = await readFaucetAllowance(rpc, '0x761902Ff435612955C3fE6e32539C286495f612b');
  assert.equal(faucet?.remainingWei, 10_000_000_000_000_000n);
  assert.equal(faucet?.periodId, 20800n);

  const quota = await readChallengeQuota(rpc, '0x761902Ff435612955C3fE6e32539C286495f612b');
  assert.equal(quota.remainingWei, 19_000_000_000_000_000n);
  assert.ok(CHALLENGE_SPONSOR_ABI.length > 0);
});
