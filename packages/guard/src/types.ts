import type { Address, Hex } from 'viem';

export interface PaymentCall {
  to: Address;
  value: bigint;
  data: Hex;
}

/**
 * Exact 8-field PaymentContext passed by Pharos nodes into ISponsor.willPay (selector 0x1e0cf379).
 */
export interface PaymentContext {
  chainId: bigint;
  sender: Address;
  nonce: bigint;
  gasLimit: bigint;
  maxFeePerGas: bigint;
  effectivePriorityFeePerGas: bigint;
  calls: PaymentCall[];
  payerData: Hex;
}

export interface SponsoredTxRequest {
  from: Address;
  to: Address;
  value?: bigint;
  data?: Hex;
  gasLimit: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas?: bigint;
  nonce?: bigint;
  sponsor: Address;
  payerData?: Hex;
}

export type PreflightStatus = 'ALLOW' | 'WARN' | 'BLOCK';
export type PayerAtRisk = 'SPONSOR' | 'SENDER' | 'NONE';

export type DiagnosticCode =
  | 'OK'
  | 'NOT_ACTIVATED'
  | 'SPONSOR_PAUSED'
  | 'POOL_DEPLETED'
  | 'POOL_BELOW_WATER_LEVEL'
  | 'POOL_LOW_RUNWAY'
  | 'WITHDRAWAL_PENDING'
  | 'REVERT_PRONE_QUOTA_BURN'
  | 'SPONSOR_REJECTED'
  | 'PAYER_DATA_SPOOF'
  | 'UNAUTHORIZED_TARGET_OR_SELECTOR'
  | 'UNAUTHORIZED_VALUE'
  | 'GAS_CAP_EXCEEDED'
  | 'GAS_LIMIT_TOO_LOW'
  | 'GAS_PRICE_TOO_HIGH'
  | 'QUOTA_EXHAUSTED'
  | 'CONCURRENCY_SLOT_CONTENTION'
  | 'TX_DECODE_FAILED'
  | 'RPC_ERROR';

export interface DiagnosticFinding {
  stage:
    | 'ACTIVATION'
    | 'REGISTRY_HEALTH'
    | 'STATIC_POLICY'
    | 'WILL_PAY_SIMULATION'
    | 'TARGET_EXECUTION';
  status: PreflightStatus;
  code: DiagnosticCode;
  payerAtRisk: PayerAtRisk;
  title: string;
  message: string;
  remediation: string;
}

export interface SponsorPolicyConfig {
  maxGasLimit?: bigint;
  minGasLimit?: bigint;
  maxGasPriceWei?: bigint;
  allowedTargets?: Address[];
  allowedSelectors?: Hex[];
  allowNonZeroValue?: boolean;
  lowPoolThresholdWei?: bigint;
  simulator?: PolicySimulatorHooks;
}

export interface PolicySimulatorHooks {
  isActivated?: (address: Address) => Promise<boolean> | boolean;
  remainingQuota?: (address: Address, sponsor: Address) => Promise<bigint | null> | bigint | null;
  simulateWillPay?: (ctx: PaymentContext, sponsor: Address) => Promise<{ approved: boolean; reason?: string }>;
  simulateTargetCall?: (req: SponsoredTxRequest) => Promise<{ success: boolean; revertReason?: string; gasEstimate?: bigint }>;
}

export interface PreflightReport {
  timestamp: string;
  status: PreflightStatus;
  canBroadcast: boolean;
  payerAtRisk: PayerAtRisk;
  estimatedMaxFeeWei: bigint;
  estimatedGas?: bigint;
  willPayDecision?: string;
  txSummary: {
    from: Address;
    to: Address;
    sponsor: Address;
    selector: Hex;
    gasLimit: string;
    maxFeePerGas: string;
    value: string;
  };
  findings: DiagnosticFinding[];
  blockingReason?: string;
}

export interface PoolHealth {
  sponsor: Address;
  label: string;
  registry: Address;
  paused: boolean;
  lockedBalanceWei: bigint;
  lockedBalancePhrs: string;
  maxGasPriceWei: bigint;
  maxGasPriceGwei: string;
  estimatedWaterLevelWei: bigint;
  aboveWaterLevel: boolean;
  pendingWithdrawalWei: bigint;
  exitReadyBlock: bigint;
  estimatedTxsRemaining: number;
  status: 'HEALTHY' | 'LOW_RUNWAY' | 'BELOW_WATER_LEVEL' | 'DEPLETED' | 'PAUSED' | 'WITHDRAWING';
  alerts: string[];
  checkedAt: string;
  blockNumber: bigint;
}

export type FeeAttributionVerdict =
  | 'SPONSOR_PAID_SUCCESS'
  | 'SPONSOR_DRAINED_BY_APP_REVERT'
  | 'SPONSOR_DECLINED_AT_EXECUTION'
  | 'SENDER_SELF_PAID'
  | 'REJECTED_NO_SETTLEMENT';

export interface DecodedSponsorLog {
  kind: 'QUOTA_SPONSOR_LOG' | 'CHALLENGE_QUOTA_RESERVED' | 'TARGETED_SPONSOR_LOG';
  payer: Address;
  sender: Address | null;
  reservedWei?: bigint;
  remainingWei?: bigint;
  nonce?: bigint;
  target?: Address | null;
}

export interface BalanceSnapshot {
  address: Address;
  label?: string;
  beforeWei: bigint;
  afterWei: bigint;
  deltaWei: bigint;
}

export type StepOutcome =
  | 'INCLUDED'
  | 'REJECTED_BEFORE_INCLUSION'
  | 'INCONCLUSIVE_TIMEOUT'
  | 'PREVIEW_ONLY';

export interface PolicyPreviewSnapshot {
  payer: Address;
  decision: string;
  approved: boolean;
  reserveWei?: string;
  remainingWei?: string;
}

export interface FeeAttributionReport {
  txHash: Hex;
  explorerUrl: string;
  outcome: StepOutcome;
  txType: string;
  blockNumber: bigint;
  preBlockNumber: bigint;
  transactionIndex: number;
  from: Address;
  to: Address | null;
  sponsor?: Address;
  executionStatus: 'SUCCESS' | 'REVERTED';
  sponsorApproved: boolean | null;
  sponsorDecisionSource: string;
  attributionProvenance: string;
  gasLimit?: bigint;
  gasUsed: bigint;
  effectiveGasPriceWei: bigint;
  totalFeeWei: bigint;
  totalFeePhrs: string;
  upfrontReservedWei?: bigint;
  verdict: FeeAttributionVerdict;
  actualPayer: 'SPONSOR_POOL' | 'SENDER' | 'NONE';
  quotaConsumed: boolean;
  senderBalance?: BalanceSnapshot;
  sponsorPool?: BalanceSnapshot;
  senderBudget?: BalanceSnapshot;
  sponsorLogs: DecodedSponsorLog[];
  explanation: string;
}

export interface BoundaryCaseResult {
  id: string;
  category:
    | 'CASE_A_ISOLATION'
    | 'CASE_B_ATTRIBUTION'
    | 'CASE_C_CONCURRENCY'
    | 'CASE_D_GAS_SIZING'
    | 'CASE_E_MULTI_SPONSOR'
    | 'CONTROL_ACCOUNT_B';
  title: string;
  passed: boolean;
  mode: 'dry-run' | 'live';
  outcome: StepOutcome;
  policyPreview?: PolicyPreviewSnapshot;
  txHash?: Hex;
  explorerUrl?: string;
  preflightStatus?: PreflightStatus;
  verdict?: FeeAttributionVerdict;
  accountBIntact: boolean;
  summary: string;
  evidence: Record<string, unknown>;
}

export interface BoundarySuiteReport {
  generatedAt: string;
  network: string;
  chainId: number;
  mode: 'dry-run' | 'live';
  allPassed: boolean;
  initialSnapshot: {
    blockNumber: string;
    pools: Array<{
      label: string;
      address: Address;
      lockedBalancePhrs: string;
      maxGasPriceGwei: string;
      aboveWaterLevel: boolean;
      paused: boolean;
    }>;
    accounts: Array<{
      label: string;
      address: Address;
      balancePhrs: string;
      quotaRemaining: string;
      activated: boolean;
    }>;
  };
  cases: BoundaryCaseResult[];
  attributions: FeeAttributionReport[];
}
