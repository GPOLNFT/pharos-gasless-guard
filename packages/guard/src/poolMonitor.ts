import { decodeFunctionResult, encodeFunctionData, formatEther, type Address, type Hex } from 'viem';
import {
  CHALLENGE_SPONSOR_ABI,
  FAUCET_SPONSOR_ABI,
  PHAROS_CONTRACTS,
  SPONSOR_REGISTRY_ABI,
} from './constants.js';
import { PharosRpcClient, formatGwei, formatPhrs, parseHexBigInt } from './rpc.js';
import type { PoolHealth } from './types.js';

export interface PoolMonitorOptions {
  registryAddress?: Address;
  lowRunwayThresholdWei?: bigint;
  avgSponsoredGas?: bigint;
  assumedGasPriceWei?: bigint;
}

const DEFAULT_LOW_RUNWAY_WEI = 1_000_000_000_000_000_000n; // 1 PROS
const DEFAULT_AVG_GAS = 80_000n;
const DEFAULT_GAS_PRICE = 10_000_000_000n; // 10 gwei
const ATLANTIC_BLOCK_GAS_MULTIPLIER = 20_000_000_000n; // ~200 PROS at 10 gwei

export async function inspectSponsorPool(
  rpc: PharosRpcClient,
  sponsor: Address,
  label = 'CustomSponsor',
  options: PoolMonitorOptions = {}
): Promise<PoolHealth> {
  const registry = options.registryAddress ?? PHAROS_CONTRACTS.sponsorRegistry;
  const lowThreshold = options.lowRunwayThresholdWei ?? DEFAULT_LOW_RUNWAY_WEI;
  const avgGas = options.avgSponsoredGas ?? DEFAULT_AVG_GAS;

  const [blockNumber, gasPrice, regPausedHex, sponsorPausedHex, lockedHex, maxGasHex, withdrawHex] =
    await Promise.all([
      rpc.getBlockNumber(),
      rpc.getGasPrice().catch(() => options.assumedGasPriceWei ?? DEFAULT_GAS_PRICE),
      rpc
        .ethCall({
          to: registry,
          data: encodeFunctionData({ abi: SPONSOR_REGISTRY_ABI, functionName: 'paused' }),
        })
        .catch(() => '0x0' as Hex),
      rpc
        .ethCall({
          to: sponsor,
          data: encodeFunctionData({ abi: CHALLENGE_SPONSOR_ABI, functionName: 'paused' }),
        })
        .catch(() => '0x0' as Hex),
      rpc.ethCall({
        to: registry,
        data: encodeFunctionData({
          abi: SPONSOR_REGISTRY_ABI,
          functionName: 'lockedBalanceOf',
          args: [sponsor],
        }),
      }),
      rpc
        .ethCall({
          to: registry,
          data: encodeFunctionData({
            abi: SPONSOR_REGISTRY_ABI,
            functionName: 'maxGasPriceOf',
            args: [sponsor],
          }),
        })
        .catch(() => '0x0' as Hex),
      rpc
        .ethCall({
          to: registry,
          data: encodeFunctionData({
            abi: SPONSOR_REGISTRY_ABI,
            functionName: 'withdrawalOf',
            args: [sponsor],
          }),
        })
        .catch(() => '0x' as Hex),
    ]);

  const regPaused =
    regPausedHex !== '0x0' && regPausedHex !== '0x' ? BigInt(regPausedHex) !== 0n : false;
  const sponsorPaused =
    sponsorPausedHex !== '0x0' && sponsorPausedHex !== '0x' ? BigInt(sponsorPausedHex) !== 0n : false;
  const paused = regPaused || sponsorPaused;

  const lockedBalanceWei = parseHexBigInt(lockedHex);
  const maxGasPriceWei = parseHexBigInt(maxGasHex);

  let pendingWithdrawalWei = 0n;
  let exitReadyBlock = 0n;
  if (withdrawHex && withdrawHex.length >= 130) {
    try {
      const decoded = decodeFunctionResult({
        abi: SPONSOR_REGISTRY_ABI,
        functionName: 'withdrawalOf',
        data: withdrawHex,
      });
      pendingWithdrawalWei = decoded[0];
      exitReadyBlock = decoded[1];
    } catch {
      pendingWithdrawalWei = parseHexBigInt(withdrawHex.slice(0, 66));
    }
  }

  // Atlantic rule: ~200 PROS at 10 gwei cap (~400 PROS at 20 gwei cap)
  const effectiveCap = maxGasPriceWei > 0n ? maxGasPriceWei : DEFAULT_GAS_PRICE;
  const estimatedWaterLevelWei = ATLANTIC_BLOCK_GAS_MULTIPLIER * effectiveCap;
  const aboveWaterLevel = lockedBalanceWei >= estimatedWaterLevelWei;

  const effectiveGasPrice = gasPrice > 0n ? gasPrice : DEFAULT_GAS_PRICE;
  const costPerTx = avgGas * effectiveGasPrice;
  const estimatedTxsRemaining = costPerTx > 0n ? Number(lockedBalanceWei / costPerTx) : 0;

  const alerts: string[] = [];
  let status: PoolHealth['status'] = 'HEALTHY';

  if (paused) {
    status = 'PAUSED';
    alerts.push(regPaused ? 'SponsorRegistry is PAUSED.' : 'Sponsor contract is PAUSED.');
  } else if (lockedBalanceWei === 0n) {
    status = 'DEPLETED';
    alerts.push('Sponsor pool lockedBalance is 0 PROS — all sponsored calls will fail.');
  } else if (pendingWithdrawalWei > 0n) {
    status = 'WITHDRAWING';
    alerts.push(
      `Exit pending (${formatPhrs(pendingWithdrawalWei)} PROS, ready block ${exitReadyBlock}); sponsorship halted.`
    );
  } else if (!aboveWaterLevel) {
    status = 'BELOW_WATER_LEVEL';
    alerts.push(
      `Locked balance (${formatPhrs(lockedBalanceWei)} PROS) may be below SponsorRegistry water level (~${formatPhrs(estimatedWaterLevelWei)} PROS at ${formatGwei(effectiveCap)} gwei cap).`
    );
  } else if (lockedBalanceWei < lowThreshold) {
    status = 'LOW_RUNWAY';
    alerts.push(
      `Locked balance (${formatPhrs(lockedBalanceWei)} PROS) is below threshold (${formatEther(lowThreshold)} PROS).`
    );
  }

  return {
    sponsor,
    label,
    registry,
    paused,
    lockedBalanceWei,
    lockedBalancePhrs: formatPhrs(lockedBalanceWei, 6),
    maxGasPriceWei,
    maxGasPriceGwei: formatGwei(maxGasPriceWei),
    estimatedWaterLevelWei,
    aboveWaterLevel,
    pendingWithdrawalWei,
    exitReadyBlock,
    estimatedTxsRemaining,
    status,
    alerts,
    checkedAt: new Date().toISOString(),
    blockNumber,
  };
}

export async function inspectChallengePools(
  rpc: PharosRpcClient,
  extraSponsors: Array<{ address: Address; label: string }> = []
): Promise<PoolHealth[]> {
  const targets: Array<{ address: Address; label: string }> = [
    { address: PHAROS_CONTRACTS.challengeSponsor, label: 'ChallengeSponsor (Step 2 A/B/C)' },
    { address: PHAROS_CONTRACTS.faucetSponsor, label: 'FaucetSponsor (Warmup)' },
    { address: PHAROS_CONTRACTS.targetedSponsor, label: 'TargetedSponsor (Allowlisted Apps)' },
    ...extraSponsors,
  ];
  return Promise.all(targets.map((t) => inspectSponsorPool(rpc, t.address, t.label)));
}

export async function readChallengeQuota(
  rpc: PharosRpcClient,
  account: Address,
  sponsor: Address = PHAROS_CONTRACTS.challengeSponsor,
  blockTag = 'latest'
): Promise<{ remainingWei: bigint; granted: boolean }> {
  const [remHex, grantedHex] = await Promise.all([
    rpc.ethCall(
      {
        to: sponsor,
        data: encodeFunctionData({
          abi: CHALLENGE_SPONSOR_ABI,
          functionName: 'remainingBudgetWei',
          args: [account],
        }),
      },
      blockTag
    ),
    rpc.ethCall(
      {
        to: sponsor,
        data: encodeFunctionData({
          abi: CHALLENGE_SPONSOR_ABI,
          functionName: 'granted',
          args: [account],
        }),
      },
      blockTag
    ),
  ]);

  return {
    remainingWei: parseHexBigInt(remHex),
    granted: BigInt(grantedHex) !== 0n,
  };
}

export async function readFaucetAllowance(
  rpc: PharosRpcClient,
  account: Address,
  sponsor: Address = PHAROS_CONTRACTS.faucetSponsor
): Promise<{ remainingWei: bigint; periodId: bigint } | null> {
  try {
    const raw = await rpc.ethCall({
      to: sponsor,
      data: encodeFunctionData({
        abi: FAUCET_SPONSOR_ABI,
        functionName: 'allowanceOf',
        args: [account],
      }),
    });
    const [remainingWei, periodId] = decodeFunctionResult({
      abi: FAUCET_SPONSOR_ABI,
      functionName: 'allowanceOf',
      data: raw,
    });
    return { remainingWei, periodId };
  } catch {
    return null;
  }
}
