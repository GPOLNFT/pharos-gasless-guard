import { decodeFunctionResult, encodeFunctionData, type Hex } from 'viem';
import {
  CHALLENGE_DECISIONS,
  CHALLENGE_SPONSOR_ABI,
  ISONSOR_ABI,
  PHAROS_ATLANTIC_CHAIN_ID,
  PHAROS_CONTRACTS,
} from './constants.js';
import { createFinding, diagnoseRawError } from './diagnostics.js';
import { inspectSponsorPool } from './poolMonitor.js';
import { PharosRpcClient, extractSelector, formatGwei, formatPhrs, toQuantityHex } from './rpc.js';
import type {
  DiagnosticFinding,
  PayerAtRisk,
  PaymentContext,
  PreflightReport,
  PreflightStatus,
  SponsorPolicyConfig,
  SponsoredTxRequest,
} from './types.js';

const DEFAULT_MIN_GAS = 21_000n;
const DEFAULT_MAX_GAS = 1_500_000n;

function worstStatus(findings: DiagnosticFinding[]): PreflightStatus {
  if (findings.some((f) => f.status === 'BLOCK')) return 'BLOCK';
  if (findings.some((f) => f.status === 'WARN')) return 'WARN';
  return 'ALLOW';
}

function highestRisk(findings: DiagnosticFinding[]): PayerAtRisk {
  const blocking = findings.find((f) => f.status === 'BLOCK');
  if (blocking) return blocking.payerAtRisk;
  const warning = findings.find((f) => f.status === 'WARN');
  return warning ? warning.payerAtRisk : 'NONE';
}

export class PreflightGuard {
  private readonly rpc: PharosRpcClient;
  private readonly chainId: bigint;

  constructor(rpc: PharosRpcClient, chainId = BigInt(PHAROS_ATLANTIC_CHAIN_ID)) {
    this.rpc = rpc;
    this.chainId = chainId;
  }

  buildPaymentContext(req: SponsoredTxRequest): PaymentContext {
    return {
      chainId: this.chainId,
      sender: req.from,
      nonce: req.nonce ?? 0n,
      gasLimit: req.gasLimit,
      maxFeePerGas: req.maxFeePerGas,
      effectivePriorityFeePerGas: req.maxPriorityFeePerGas ?? 0n,
      calls: [
        {
          to: req.to,
          value: req.value ?? 0n,
          data: req.data ?? '0x',
        },
      ],
      payerData: req.payerData ?? '0x',
    };
  }

  async check(
    req: SponsoredTxRequest,
    policy: SponsorPolicyConfig = {}
  ): Promise<PreflightReport> {
    const findings: DiagnosticFinding[] = [];
    const value = req.value ?? 0n;
    const data = req.data ?? ('0x' as Hex);
    const selector = extractSelector(data);
    const estimatedMaxFeeWei = req.gasLimit * req.maxFeePerGas;

    await this.checkActivationAndQuota(req, policy, findings);
    await this.checkRegistryHealth(req, estimatedMaxFeeWei, policy, findings);
    this.checkStaticPolicy(req, value, selector, policy, findings);

    const ctx = this.buildPaymentContext(req);
    const willPayDecision = await this.checkWillPay(ctx, req.sponsor, policy, findings);
    const estimatedGas = await this.checkTargetExecution(req, value, data, policy, findings);

    if (findings.length === 0) {
      findings.push(
        createFinding(
          'TARGET_EXECUTION',
          'OK',
          `All preflight checks passed. Upfront reservation: ${formatPhrs(estimatedMaxFeeWei)} PROS.`
        )
      );
    }

    const status = worstStatus(findings);
    const firstBlock = findings.find((f) => f.status === 'BLOCK');

    return {
      timestamp: new Date().toISOString(),
      status,
      canBroadcast: status !== 'BLOCK',
      payerAtRisk: highestRisk(findings),
      estimatedMaxFeeWei,
      estimatedGas,
      willPayDecision,
      txSummary: {
        from: req.from,
        to: req.to,
        sponsor: req.sponsor,
        selector,
        gasLimit: req.gasLimit.toString(),
        maxFeePerGas: req.maxFeePerGas.toString(),
        value: value.toString(),
      },
      findings,
      blockingReason: firstBlock ? `${firstBlock.code}: ${firstBlock.title}` : undefined,
    };
  }

  private async checkActivationAndQuota(
    req: SponsoredTxRequest,
    policy: SponsorPolicyConfig,
    findings: DiagnosticFinding[]
  ): Promise<void> {
    if (policy.simulator?.isActivated) {
      const ok = await policy.simulator.isActivated(req.from);
      if (!ok) {
        findings.push(
          createFinding(
            'ACTIVATION',
            'NOT_ACTIVATED',
            `Address ${req.from} has not been activated on-chain yet.`
          )
        );
      }
    } else {
      try {
        const [nonce, bal] = await Promise.all([
          this.rpc.getTransactionCount(req.from),
          this.rpc.getBalance(req.from),
        ]);
        if (nonce === 0n && bal === 0n) {
          findings.push(
            createFinding(
              'ACTIVATION',
              'NOT_ACTIVATED',
              `Address ${req.from} has nonce=0 and balance=0 PROS (not activated on v0.19.0).`
            )
          );
        }
      } catch {
        // Ignore if checking offline
      }
    }

    if (policy.simulator?.remainingQuota) {
      const quota = await policy.simulator.remainingQuota(req.from, req.sponsor);
      if (quota !== null && quota <= 0n) {
        findings.push(
          createFinding(
            'WILL_PAY_SIMULATION',
            'QUOTA_EXHAUSTED',
            `Account ${req.from} has 0 remaining sponsorship quota on sponsor ${req.sponsor}.`
          )
        );
      }
    }
  }

  private async checkRegistryHealth(
    req: SponsoredTxRequest,
    estimatedMaxFeeWei: bigint,
    policy: SponsorPolicyConfig,
    findings: DiagnosticFinding[]
  ): Promise<void> {
    if (policy.simulator?.simulateWillPay) return;

    try {
      const pool = await inspectSponsorPool(this.rpc, req.sponsor, 'TargetSponsor', {
        registryAddress: PHAROS_CONTRACTS.sponsorRegistry,
        lowRunwayThresholdWei: policy.lowPoolThresholdWei,
      });

      if (pool.paused) {
        findings.push(
          createFinding('REGISTRY_HEALTH', 'SPONSOR_PAUSED', 'Sponsor or SponsorRegistry is paused.')
        );
      } else if (pool.pendingWithdrawalWei > 0n) {
        findings.push(
          createFinding('REGISTRY_HEALTH', 'WITHDRAWAL_PENDING', pool.alerts.join(' '))
        );
      } else if (pool.lockedBalanceWei < estimatedMaxFeeWei) {
        findings.push(
          createFinding(
            'REGISTRY_HEALTH',
            'POOL_DEPLETED',
            `Sponsor lockedBalance (${pool.lockedBalancePhrs} PROS) cannot cover upfront fee (${formatPhrs(estimatedMaxFeeWei)} PROS).`
          )
        );
      } else if (!pool.aboveWaterLevel) {
        findings.push(
          createFinding('REGISTRY_HEALTH', 'POOL_BELOW_WATER_LEVEL', pool.alerts.join(' '))
        );
      } else if (pool.status === 'LOW_RUNWAY') {
        findings.push(
          createFinding('REGISTRY_HEALTH', 'POOL_LOW_RUNWAY', pool.alerts.join(' '))
        );
      }

      if (pool.maxGasPriceWei > 0n && req.maxFeePerGas > pool.maxGasPriceWei) {
        findings.push(
          createFinding(
            'REGISTRY_HEALTH',
            'GAS_PRICE_TOO_HIGH',
            `Signed maxFeePerGas (${formatGwei(req.maxFeePerGas)} gwei) exceeds SponsorRegistry cap (${pool.maxGasPriceGwei} gwei).`
          )
        );
      }
    } catch (err) {
      findings.push(
        createFinding(
          'REGISTRY_HEALTH',
          'RPC_ERROR',
          `Could not inspect SponsorRegistry health: ${(err as Error).message}`,
          { status: 'WARN', payerAtRisk: 'NONE' }
        )
      );
    }
  }

  private checkStaticPolicy(
    req: SponsoredTxRequest,
    value: bigint,
    selector: Hex,
    policy: SponsorPolicyConfig,
    findings: DiagnosticFinding[]
  ): void {
    const minGas = policy.minGasLimit ?? DEFAULT_MIN_GAS;
    const maxGas = policy.maxGasLimit ?? DEFAULT_MAX_GAS;

    if (!policy.allowNonZeroValue && value > 0n) {
      findings.push(
        createFinding(
          'STATIC_POLICY',
          'UNAUTHORIZED_VALUE',
          `Transaction carries nonzero value (${formatPhrs(value)} PROS), disallowed by sponsor policy.`
        )
      );
    }

    if (req.gasLimit < minGas) {
      findings.push(
        createFinding(
          'STATIC_POLICY',
          'GAS_LIMIT_TOO_LOW',
          `gasLimit ${req.gasLimit} is below minimum ${minGas} and risks an out-of-gas revert.`
        )
      );
    }

    if (req.gasLimit > maxGas) {
      findings.push(
        createFinding(
          'STATIC_POLICY',
          'GAS_CAP_EXCEEDED',
          `gasLimit ${req.gasLimit} exceeds policy cap ${maxGas}.`
        )
      );
    }

    if (policy.maxGasPriceWei && req.maxFeePerGas > policy.maxGasPriceWei) {
      findings.push(
        createFinding(
          'STATIC_POLICY',
          'GAS_PRICE_TOO_HIGH',
          `maxFeePerGas (${formatGwei(req.maxFeePerGas)} gwei) exceeds policy cap (${formatGwei(policy.maxGasPriceWei)} gwei).`
        )
      );
    }

    if (policy.allowedTargets?.length) {
      const allowed = policy.allowedTargets.map((a) => a.toLowerCase());
      if (!allowed.includes(req.to.toLowerCase())) {
        findings.push(
          createFinding(
            'STATIC_POLICY',
            'UNAUTHORIZED_TARGET_OR_SELECTOR',
            `Target contract ${req.to} is not allowlisted.`
          )
        );
      }
    }

    if (policy.allowedSelectors?.length) {
      const allowedSels = policy.allowedSelectors.map((s) => s.toLowerCase());
      if (!allowedSels.includes(selector)) {
        findings.push(
          createFinding(
            'STATIC_POLICY',
            'UNAUTHORIZED_TARGET_OR_SELECTOR',
            `Function selector ${selector} is not allowlisted.`
          )
        );
      }
    }

    // Detect ABI-encoded or raw 20-byte address identity spoofing inside payerData
    if (req.payerData && req.payerData.startsWith('0x') && req.payerData.length >= 42) {
      const raw = req.payerData.slice(2).toLowerCase();
      let claimed: string | null = null;
      if (raw.length === 40) {
        claimed = `0x${raw}`;
      } else if (raw.length >= 64 && raw.startsWith('000000000000000000000000')) {
        claimed = `0x${raw.slice(24, 64)}`;
      }
      if (claimed && /^0x[0-9a-f]{40}$/.test(claimed) && claimed !== req.from.toLowerCase()) {
        findings.push(
          createFinding(
            'STATIC_POLICY',
            'PAYER_DATA_SPOOF',
            `payerData encodes ${claimed}, which differs from signed tx.from (${req.from.toLowerCase()}).`
          )
        );
      }
    }
  }

  private async checkWillPay(
    ctx: PaymentContext,
    sponsor: SponsoredTxRequest['sponsor'],
    policy: SponsorPolicyConfig,
    findings: DiagnosticFinding[]
  ): Promise<string | undefined> {
    if (policy.simulator?.simulateWillPay) {
      const res = await policy.simulator.simulateWillPay(ctx, sponsor);
      if (!res.approved) {
        findings.push(diagnoseRawError(res.reason ?? 'willPay(PaymentContext) declined'));
      }
      return res.approved ? 'Approved' : res.reason ?? 'Declined';
    }

    // If querying ChallengeSponsor, read exact checkPayment(PaymentContext) reason enum first
    if (sponsor.toLowerCase() === PHAROS_CONTRACTS.challengeSponsor.toLowerCase()) {
      try {
        const raw = await this.rpc.ethCall({
          to: sponsor,
          data: encodeFunctionData({
            abi: CHALLENGE_SPONSOR_ABI,
            functionName: 'checkPayment',
            args: [ctx],
          }),
        });
        const [decisionIdx, reserveWei, remainingWei] = decodeFunctionResult({
          abi: CHALLENGE_SPONSOR_ABI,
          functionName: 'checkPayment',
          data: raw,
        });
        const label = CHALLENGE_DECISIONS[Number(decisionIdx)] ?? `Decision(${decisionIdx})`;
        if (Number(decisionIdx) !== 0) {
          findings.push(
            diagnoseRawError(
              `ChallengeSponsor.checkPayment=${label} (needs ${formatPhrs(reserveWei, 6)} PROS, remaining ${formatPhrs(remainingWei, 6)} PROS)`
            )
          );
        }
        return label;
      } catch {
        // Fall through to generic willPay(PaymentContext) eth_call
      }
    }

    try {
      const calldata = encodeFunctionData({
        abi: ISONSOR_ABI,
        functionName: 'willPay',
        args: [ctx],
      });
      const result = await this.rpc.ethCall({
        from: ctx.sender,
        to: sponsor,
        data: calldata,
      });
      if (result === '0x' || BigInt(result) === 0n) {
        findings.push(
          createFinding(
            'WILL_PAY_SIMULATION',
            'SPONSOR_REJECTED',
            `Sponsor ${sponsor} willPay(PaymentContext) returned false for sender ${ctx.sender}.`
          )
        );
        return 'Declined (false)';
      }
      return 'Approved';
    } catch (err) {
      findings.push(diagnoseRawError(`willPay eth_call failed: ${(err as Error).message}`));
      return 'Reverted';
    }
  }

  private async checkTargetExecution(
    req: SponsoredTxRequest,
    value: bigint,
    data: Hex,
    policy: SponsorPolicyConfig,
    findings: DiagnosticFinding[]
  ): Promise<bigint | undefined> {
    if (policy.simulator?.simulateTargetCall) {
      const sim = await policy.simulator.simulateTargetCall(req);
      if (!sim.success) {
        findings.push(
          createFinding(
            'TARGET_EXECUTION',
            'REVERT_PRONE_QUOTA_BURN',
            sim.revertReason ?? 'Simulated target call reverted.'
          )
        );
      }
      return sim.gasEstimate;
    }

    try {
      await this.rpc.ethCall({
        from: req.from,
        to: req.to,
        data,
        value: toQuantityHex(value),
        gas: toQuantityHex(req.gasLimit),
        maxFeePerGas: toQuantityHex(req.maxFeePerGas),
        maxPriorityFeePerGas: toQuantityHex(req.maxPriorityFeePerGas ?? 0n),
        payer: req.sponsor,
        payerData: req.payerData ?? '0x',
      });

      const gasEst = await this.rpc
        .estimateGas({
          from: req.from,
          to: req.to,
          data,
          value: toQuantityHex(value),
          maxFeePerGas: toQuantityHex(req.maxFeePerGas),
          maxPriorityFeePerGas: toQuantityHex(req.maxPriorityFeePerGas ?? 0n),
          payer: req.sponsor,
          payerData: req.payerData ?? '0x',
          gas: policy.maxGasLimit ? toQuantityHex(policy.maxGasLimit) : undefined,
        })
        .catch(() => undefined);

      if (gasEst && req.gasLimit < gasEst) {
        findings.push(
          createFinding(
            'TARGET_EXECUTION',
            'GAS_LIMIT_TOO_LOW',
            `Configured gasLimit (${req.gasLimit}) is lower than sponsored eth_estimateGas (${gasEst}).`
          )
        );
      }
      return gasEst;
    } catch (err) {
      findings.push(
        createFinding(
          'TARGET_EXECUTION',
          'REVERT_PRONE_QUOTA_BURN',
          `Sponsored eth_call reverted: ${(err as Error).message}`
        )
      );
      return undefined;
    }
  }
}
