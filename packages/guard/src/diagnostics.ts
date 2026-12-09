import type { DiagnosticCode, DiagnosticFinding, PayerAtRisk, PreflightStatus } from './types.js';

interface DiagnosticSpec {
  code: DiagnosticCode;
  status: PreflightStatus;
  payerAtRisk: PayerAtRisk;
  title: string;
  remediation: string;
}

const DIAGNOSTIC_SPECS: Record<DiagnosticCode, DiagnosticSpec> = {
  OK: {
    code: 'OK',
    status: 'ALLOW',
    payerAtRisk: 'NONE',
    title: 'Preflight Passed',
    remediation: 'Safe to sign and submit as a native 0x53 sponsored transaction.',
  },
  NOT_ACTIVATED: {
    code: 'NOT_ACTIVATED',
    status: 'BLOCK',
    payerAtRisk: 'SENDER',
    title: 'Sender Address Not Activated',
    remediation: 'Fund the sender once (or send a 0-value activation tx) before submitting 0x53 gasless transactions.',
  },
  SPONSOR_PAUSED: {
    code: 'SPONSOR_PAUSED',
    status: 'BLOCK',
    payerAtRisk: 'SENDER',
    title: 'Sponsor Is Paused',
    remediation: 'Wait for sponsor unpause or fall back to a self-paid standard transaction.',
  },
  POOL_DEPLETED: {
    code: 'POOL_DEPLETED',
    status: 'BLOCK',
    payerAtRisk: 'SENDER',
    title: 'Sponsor Pool Balance Insufficient',
    remediation: 'Top up SponsorRegistry via lockFor(sponsor) / fundAndLock(), or switch to another sponsor.',
  },
  POOL_BELOW_WATER_LEVEL: {
    code: 'POOL_BELOW_WATER_LEVEL',
    status: 'BLOCK',
    payerAtRisk: 'NONE',
    title: 'Sponsor Below Registry Water Level (TX_SPONSOR_BELOW_WATER_LEVEL / 159)',
    remediation:
      'SponsorRegistry requires locked balance above water_level (~200 PROS at 10 gwei cap, ~400 PROS at 20 gwei cap). Node rejects admission before nonce consumption.',
  },
  POOL_LOW_RUNWAY: {
    code: 'POOL_LOW_RUNWAY',
    status: 'WARN',
    payerAtRisk: 'SPONSOR',
    title: 'Sponsor Pool Runway Low',
    remediation: 'Schedule a pool top-up soon to avoid mid-session sponsorship rejections.',
  },
  WITHDRAWAL_PENDING: {
    code: 'WITHDRAWAL_PENDING',
    status: 'BLOCK',
    payerAtRisk: 'NONE',
    title: 'Sponsor Exit Pending (TX_SPONSOR_WITHDRAW_PENDING / 161)',
    remediation: 'Sponsorship stops immediately while a SponsorRegistry withdrawal is pending.',
  },
  REVERT_PRONE_QUOTA_BURN: {
    code: 'REVERT_PRONE_QUOTA_BURN',
    status: 'BLOCK',
    payerAtRisk: 'SPONSOR',
    title: 'Target Call Will Revert — Sponsor Quota Burn Prevented',
    remediation:
      'Fix call arguments before broadcast. On Pharos 0x53, willPay commits before the target call, so an approved tx that reverts STILL consumes quota and charges gas to the payer.',
  },
  SPONSOR_REJECTED: {
    code: 'SPONSOR_REJECTED',
    status: 'BLOCK',
    payerAtRisk: 'SENDER',
    title: 'Sponsor willPay(PaymentContext) Declined Request',
    remediation:
      'Do not broadcast: on Pharos v0.19.0, a declined 0x53 transaction is still included with status=0x0, uses a nonce, and charges gas to the sender.',
  },
  PAYER_DATA_SPOOF: {
    code: 'PAYER_DATA_SPOOF',
    status: 'BLOCK',
    payerAtRisk: 'SENDER',
    title: 'payerData Identity Mismatch Detected',
    remediation:
      'The node builds PaymentContext.sender from the signed 0x53 envelope (msg.sender); spoofing another account inside payerData cannot bypass quota.',
  },
  UNAUTHORIZED_TARGET_OR_SELECTOR: {
    code: 'UNAUTHORIZED_TARGET_OR_SELECTOR',
    status: 'BLOCK',
    payerAtRisk: 'SENDER',
    title: 'Target Contract or Function Selector Not Allowlisted',
    remediation: 'Call only the sponsor allowedTarget contract and allowedSelector.',
  },
  UNAUTHORIZED_VALUE: {
    code: 'UNAUTHORIZED_VALUE',
    status: 'BLOCK',
    payerAtRisk: 'SENDER',
    title: 'Unauthorized Non-Zero msg.value',
    remediation: 'Set tx value to 0 PROS for sponsored execution unless the sponsor policy permits value.',
  },
  GAS_CAP_EXCEEDED: {
    code: 'GAS_CAP_EXCEEDED',
    status: 'BLOCK',
    payerAtRisk: 'SENDER',
    title: 'Gas Limit Exceeds Sponsor Per-Call Cap',
    remediation: 'Size gasLimit tightly via eth_estimateGas (+20%) within the sponsor maxGasLimitPerTx cap.',
  },
  GAS_LIMIT_TOO_LOW: {
    code: 'GAS_LIMIT_TOO_LOW',
    status: 'BLOCK',
    payerAtRisk: 'SPONSOR',
    title: 'Gas Limit Below Intrinsic/Estimated Minimum',
    remediation: 'Raise gasLimit to eth_estimateGas * 1.2 to avoid an out-of-gas revert that burns quota.',
  },
  GAS_PRICE_TOO_HIGH: {
    code: 'GAS_PRICE_TOO_HIGH',
    status: 'BLOCK',
    payerAtRisk: 'NONE',
    title: 'maxFeePerGas Exceeds Sponsor Cap (TX_SPONSOR_GASPRICE_TOO_HIGH / 160)',
    remediation: 'Lower maxFeePerGas <= SponsorRegistry.maxGasPriceOf(payer).',
  },
  QUOTA_EXHAUSTED: {
    code: 'QUOTA_EXHAUSTED',
    status: 'BLOCK',
    payerAtRisk: 'SENDER',
    title: 'Account Sponsorship Quota Insufficient',
    remediation: 'Lower gasLimit to tight +20% sizing, switch to self-paid fallback, or request a quota top-up.',
  },
  CONCURRENCY_SLOT_CONTENTION: {
    code: 'CONCURRENCY_SLOT_CONTENTION',
    status: 'WARN',
    payerAtRisk: 'SENDER',
    title: 'Concurrent Slot Contention Risk',
    remediation: 'Only one request can claim a tight remaining budget in the same block.',
  },
  TX_DECODE_FAILED: {
    code: 'TX_DECODE_FAILED',
    status: 'BLOCK',
    payerAtRisk: 'NONE',
    title: 'Non-Canonical 0x53 RLP Encoding (TX_DECODE_FAILED)',
    remediation: 'Strip leading 0x00 bytes from signature scalars r/s and encode 0 as empty bytes 0x.',
  },
  RPC_ERROR: {
    code: 'RPC_ERROR',
    status: 'BLOCK',
    payerAtRisk: 'NONE',
    title: 'RPC Simulation Failed',
    remediation: 'Verify RPC endpoint health (consider dedicated ZAN/Alchemy RPC) and retry.',
  },
};

export function createFinding(
  stage: DiagnosticFinding['stage'],
  code: DiagnosticCode,
  message: string,
  overrides?: Partial<Pick<DiagnosticFinding, 'status' | 'payerAtRisk' | 'title' | 'remediation'>>
): DiagnosticFinding {
  const spec = DIAGNOSTIC_SPECS[code];
  return {
    stage,
    code,
    status: overrides?.status ?? spec.status,
    payerAtRisk: overrides?.payerAtRisk ?? spec.payerAtRisk,
    title: overrides?.title ?? spec.title,
    message,
    remediation: overrides?.remediation ?? spec.remediation,
  };
}

/**
 * Translates raw Pharos node RPC errors, EVM reverts, or ChallengeSponsor.Decision names
 * into structured 0x53 diagnostics.
 */
export function diagnoseRawError(rawError: string): DiagnosticFinding {
  const lower = rawError.toLowerCase();

  if (lower.includes('tx_sponsor_below_water_level') || lower.includes('water level')) {
    return createFinding('REGISTRY_HEALTH', 'POOL_BELOW_WATER_LEVEL', rawError);
  }
  if (lower.includes('tx_sponsor_withdraw_pending')) {
    return createFinding('REGISTRY_HEALTH', 'WITHDRAWAL_PENDING', rawError);
  }
  if (lower.includes('tx_sponsor_gasprice_too_high') || lower.includes('gas price') || lower.includes('maxgasprice')) {
    return createFinding('STATIC_POLICY', 'GAS_PRICE_TOO_HIGH', rawError);
  }
  if (lower.includes('tx_decode_failed')) {
    return createFinding('STATIC_POLICY', 'TX_DECODE_FAILED', rawError);
  }
  if (lower.includes('activat')) {
    return createFinding('ACTIVATION', 'NOT_ACTIVATED', rawError);
  }
  if (lower.includes('insufficientbudget') || lower.includes('quota') || lower.includes('allowance') || lower.includes('budget')) {
    return createFinding('WILL_PAY_SIMULATION', 'QUOTA_EXHAUSTED', rawError);
  }
  if (lower.includes('sendermismatch') || lower.includes('payerdata') || lower.includes('spoof')) {
    return createFinding('STATIC_POLICY', 'PAYER_DATA_SPOOF', rawError);
  }
  if (lower.includes('wrongtarget') || lower.includes('wrongselector') || lower.includes('selector') || lower.includes('target')) {
    return createFinding('STATIC_POLICY', 'UNAUTHORIZED_TARGET_OR_SELECTOR', rawError);
  }
  if (lower.includes('nonzerovalue') || lower.includes('value')) {
    return createFinding('STATIC_POLICY', 'UNAUTHORIZED_VALUE', rawError);
  }
  if (lower.includes('gaslimittoohigh') || lower.includes('gas cap') || lower.includes('gaslimit')) {
    return createFinding('STATIC_POLICY', 'GAS_CAP_EXCEEDED', rawError);
  }
  if (lower.includes('paused')) {
    return createFinding('REGISTRY_HEALTH', 'SPONSOR_PAUSED', rawError);
  }
  if (lower.includes('insufficient') || lower.includes('lockedbalance') || lower.includes('depleted')) {
    return createFinding('REGISTRY_HEALTH', 'POOL_DEPLETED', rawError);
  }
  if (lower.includes('revert') || lower.includes('zeroinput')) {
    return createFinding('TARGET_EXECUTION', 'REVERT_PRONE_QUOTA_BURN', rawError);
  }

  return createFinding('WILL_PAY_SIMULATION', 'SPONSOR_REJECTED', rawError);
}
