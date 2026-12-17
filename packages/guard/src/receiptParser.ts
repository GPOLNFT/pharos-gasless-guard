import { decodeAbiParameters, encodeFunctionData, getAddress, type Address, type Hex } from 'viem';
import {
  PHAROS_CONTRACTS,
  SPONSORED_TX_TYPE_HEX,
  SPONSOR_REGISTRY_ABI,
  TOPIC_CHALLENGE_QUOTA_RESERVED,
  TOPIC_QUOTA_SPONSORED,
  TOPIC_TARGETED_SPONSORED,
} from './constants.js';
import { readChallengeQuota } from './poolMonitor.js';
import {
  PharosRpcClient,
  explorerTxUrl,
  formatPhrs,
  parseHexBigInt,
  toQuantityHex,
  type RpcTransaction,
  type RpcTxReceipt,
} from './rpc.js';
import type {
  BalanceSnapshot,
  DecodedSponsorLog,
  FeeAttributionReport,
  FeeAttributionVerdict,
} from './types.js';

export interface ParseAttributionOptions {
  sponsor?: Address;
  senderLabel?: string;
  sponsorLabel?: string;
  explorerBaseUrl?: string;
  preSenderWei?: bigint;
  postSenderWei?: bigint;
  preSponsorWei?: bigint;
  postSponsorWei?: bigint;
  preBudgetWei?: bigint;
  postBudgetWei?: bigint;
  preReceipt?: RpcTxReceipt;
  preTx?: RpcTransaction;
}

export function decodeSponsorLogs(logs: RpcTxReceipt['logs'] = []): DecodedSponsorLog[] {
  const decoded: DecodedSponsorLog[] = [];
  for (const log of logs) {
    const topic0 = (log.topics?.[0] || '').toLowerCase();
    if (topic0 === TOPIC_CHALLENGE_QUOTA_RESERVED.toLowerCase()) {
      const sender = log.topics[1] ? getAddress(`0x${log.topics[1].slice(-40)}`) : null;
      const nonce = log.topics[2] ? BigInt(log.topics[2]) : undefined;
      const [reservedWei, remainingWei] = decodeAbiParameters(
        [{ type: 'uint256' }, { type: 'uint256' }],
        log.data
      );
      decoded.push({
        kind: 'CHALLENGE_QUOTA_RESERVED',
        payer: getAddress(log.address),
        sender,
        nonce,
        reservedWei,
        remainingWei,
      });
    } else if (topic0 === TOPIC_QUOTA_SPONSORED.toLowerCase()) {
      const sender = log.topics[1] ? getAddress(`0x${log.topics[1].slice(-40)}`) : null;
      const [, reservedWei, remainingWei] = decodeAbiParameters(
        [{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }],
        log.data
      );
      decoded.push({
        kind: 'QUOTA_SPONSOR_LOG',
        payer: getAddress(log.address),
        sender,
        reservedWei,
        remainingWei,
      });
    } else if (topic0 === TOPIC_TARGETED_SPONSORED.toLowerCase()) {
      const sender = log.topics[1] ? getAddress(`0x${log.topics[1].slice(-40)}`) : null;
      const target = log.topics[2] ? getAddress(`0x${log.topics[2].slice(-40)}`) : null;
      decoded.push({
        kind: 'TARGETED_SPONSOR_LOG',
        payer: getAddress(log.address),
        sender,
        target,
      });
    }
  }
  return decoded;
}

function classifyVerdict(params: {
  isSponsoredType: boolean;
  executionSuccess: boolean;
  sponsorApproved: boolean | null;
  senderDeltaWei: bigint;
  totalFeeWei: bigint;
}): {
  verdict: FeeAttributionVerdict;
  actualPayer: FeeAttributionReport['actualPayer'];
  quotaConsumed: boolean;
  explanation: string;
} {
  const { isSponsoredType, executionSuccess, sponsorApproved, senderDeltaWei, totalFeeWei } = params;

  if (totalFeeWei === 0n) {
    return {
      verdict: 'REJECTED_NO_SETTLEMENT',
      actualPayer: 'NONE',
      quotaConsumed: false,
      explanation: 'Transaction was rejected prior to on-chain fee settlement.',
    };
  }

  if (isSponsoredType) {
    if (sponsorApproved === false || senderDeltaWei <= -totalFeeWei) {
      return {
        verdict: 'SPONSOR_DECLINED_AT_EXECUTION',
        actualPayer: 'SENDER',
        quotaConsumed: false,
        explanation: `Sponsor willPay declined 0x53 request at execution; receipt status=0x0, no QuotaReserved log emitted, and sender paid ${formatPhrs(totalFeeWei, 8)} PROS directly.`,
      };
    }

    if (executionSuccess) {
      return {
        verdict: 'SPONSOR_PAID_SUCCESS',
        actualPayer: 'SPONSOR_POOL',
        quotaConsumed: true,
        explanation: `Native 0x53 transaction succeeded; sponsor covered ${formatPhrs(totalFeeWei, 8)} PROS gas while sender balance remained unchanged.`,
      };
    }

    return {
      verdict: 'SPONSOR_DRAINED_BY_APP_REVERT',
      actualPayer: 'SPONSOR_POOL',
      quotaConsumed: true,
      explanation: `Target reverted after willPay approval; QuotaReserved persisted, sender balance delta was 0 PROS, and sponsor paid ${formatPhrs(totalFeeWei, 8)} PROS.`,
    };
  }

  return {
    verdict: 'SENDER_SELF_PAID',
    actualPayer: 'SENDER',
    quotaConsumed: false,
    explanation: `Standard self-paid transaction (${executionSuccess ? 'succeeded' : 'reverted'}); sender paid ${formatPhrs(totalFeeWei, 8)} PROS directly.`,
  };
}

export async function parseFeeAttribution(
  rpc: PharosRpcClient,
  txHash: Hex,
  options: ParseAttributionOptions = {}
): Promise<FeeAttributionReport> {
  const [tx, receipt] = await Promise.all([
    options.preTx ? Promise.resolve(options.preTx) : rpc.getTransactionByHash(txHash),
    options.preReceipt ? Promise.resolve(options.preReceipt) : rpc.getTransactionReceipt(txHash),
  ]);

  if (!tx || !receipt) {
    throw new Error(`Transaction or receipt not found on chain for ${txHash}`);
  }

  const blockNumber = parseHexBigInt(receipt.blockNumber);
  const preBlockNumber = blockNumber > 0n ? blockNumber - 1n : 0n;
  const prevBlockTag = blockNumber > 0n ? toQuantityHex(preBlockNumber) : 'earliest';
  const currBlockTag = receipt.blockNumber;

  const gasLimit = tx.gas ? parseHexBigInt(tx.gas) : undefined;
  const gasUsed = parseHexBigInt(receipt.gasUsed);
  const effectiveGasPriceWei = parseHexBigInt(receipt.effectiveGasPrice);
  const totalFeeWei = gasUsed * effectiveGasPriceWei;

  const sponsor = options.sponsor ?? receipt.payer ?? tx.payer ?? tx.sponsor;

  const [beforeSender, afterSender] =
    options.preSenderWei !== undefined && options.postSenderWei !== undefined
      ? [options.preSenderWei, options.postSenderWei]
      : await Promise.all([
          rpc.getBalance(receipt.from, prevBlockTag),
          rpc.getBalance(receipt.from, currBlockTag),
        ]);

  const senderBalance: BalanceSnapshot = {
    address: receipt.from,
    label: options.senderLabel,
    beforeWei: beforeSender,
    afterWei: afterSender,
    deltaWei: afterSender - beforeSender,
  };

  let sponsorPool: BalanceSnapshot | undefined;
  if (sponsor) {
    if (options.preSponsorWei !== undefined && options.postSponsorWei !== undefined) {
      sponsorPool = {
        address: sponsor,
        label: options.sponsorLabel,
        beforeWei: options.preSponsorWei,
        afterWei: options.postSponsorWei,
        deltaWei: options.postSponsorWei - options.preSponsorWei,
      };
    } else {
      const calldata = encodeFunctionData({
        abi: SPONSOR_REGISTRY_ABI,
        functionName: 'lockedBalanceOf',
        args: [sponsor],
      });
      const [preHex, postHex] = await Promise.all([
        rpc.ethCall({ to: PHAROS_CONTRACTS.sponsorRegistry, data: calldata }, prevBlockTag).catch(() => '0x0'),
        rpc.ethCall({ to: PHAROS_CONTRACTS.sponsorRegistry, data: calldata }, currBlockTag).catch(() => '0x0'),
      ]);
      const preSponsor = parseHexBigInt(preHex);
      const postSponsor = parseHexBigInt(postHex);
      sponsorPool = {
        address: sponsor,
        label: options.sponsorLabel,
        beforeWei: preSponsor,
        afterWei: postSponsor,
        deltaWei: postSponsor - preSponsor,
      };
    }
  }

  let senderBudget: BalanceSnapshot | undefined;
  if (options.preBudgetWei !== undefined && options.postBudgetWei !== undefined) {
    senderBudget = {
      address: receipt.from,
      label: 'ChallengeSponsor.remainingBudgetWei',
      beforeWei: options.preBudgetWei,
      afterWei: options.postBudgetWei,
      deltaWei: options.postBudgetWei - options.preBudgetWei,
    };
  } else if (sponsor && sponsor.toLowerCase() === PHAROS_CONTRACTS.challengeSponsor.toLowerCase()) {
    try {
      const [preQ, postQ] = await Promise.all([
        readChallengeQuota(rpc, receipt.from, sponsor, prevBlockTag),
        readChallengeQuota(rpc, receipt.from, sponsor, currBlockTag),
      ]);
      senderBudget = {
        address: receipt.from,
        label: 'ChallengeSponsor.remainingBudgetWei',
        beforeWei: preQ.remainingWei,
        afterWei: postQ.remainingWei,
        deltaWei: postQ.remainingWei - preQ.remainingWei,
      };
    } catch {
      // Optional if historical state unavailable
    }
  }

  const sponsorLogs = decodeSponsorLogs(
    (receipt.logs ?? []).filter(
      (l) => !sponsor || l.address.toLowerCase() === sponsor.toLowerCase()
    )
  );

  const isSponsoredType = receipt.type.toLowerCase() === SPONSORED_TX_TYPE_HEX;
  const executionSuccess = receipt.status === '0x1';

  let sponsorApproved: boolean | null = null;
  let sponsorDecisionSource = 'standard_tx';

  if (isSponsoredType) {
    if (executionSuccess) {
      sponsorApproved = true;
      sponsorDecisionSource = 'successful_0x53_receipt';
    } else if (sponsorLogs.some((l) => l.sender?.toLowerCase() === receipt.from.toLowerCase())) {
      sponsorApproved = true;
      sponsorDecisionSource = 'payer_approval_log_persisted';
    } else if (senderBalance.deltaWei <= -totalFeeWei) {
      sponsorApproved = false;
      sponsorDecisionSource = 'sender_balance_debited_no_approval_log';
    } else if (senderBalance.deltaWei === 0n) {
      sponsorApproved = true;
      sponsorDecisionSource = 'sender_balance_unchanged';
    }
  }

  const classification = classifyVerdict({
    isSponsoredType,
    executionSuccess,
    sponsorApproved,
    senderDeltaWei: senderBalance.deltaWei,
    totalFeeWei,
  });

  const reservedLog = sponsorLogs.find((l) => l.reservedWei !== undefined);
  const targetedLog = sponsorLogs.find((l) => l.kind === 'TARGETED_SPONSOR_LOG');

  const provenanceParts = [
    `receipt.type=${receipt.type}`,
    `gasUsed(${gasUsed})*effPrice(${effectiveGasPriceWei})`,
    `senderDelta(${formatPhrs(senderBalance.deltaWei, 8)})@blk(${preBlockNumber}->${blockNumber})`,
  ];
  if (reservedLog) {
    provenanceParts.push(`${reservedLog.kind}(reserved=${reservedLog.reservedWei})`);
  } else if (targetedLog) {
    provenanceParts.push(`TARGETED_SPONSOR_LOG(target=${targetedLog.target})`);
  } else {
    provenanceParts.push('no_sponsor_approval_log');
  }
  if (senderBudget) {
    provenanceParts.push(
      `remainingBudgetWei(${senderBudget.beforeWei}->${senderBudget.afterWei})`
    );
  }

  return {
    txHash,
    explorerUrl: explorerTxUrl(txHash, options.explorerBaseUrl),
    outcome: 'INCLUDED',
    txType: receipt.type,
    blockNumber,
    preBlockNumber,
    transactionIndex: Number(parseHexBigInt(receipt.transactionIndex)),
    from: receipt.from,
    to: receipt.to,
    sponsor,
    executionStatus: executionSuccess ? 'SUCCESS' : 'REVERTED',
    sponsorApproved,
    sponsorDecisionSource,
    attributionProvenance: provenanceParts.join(' + '),
    gasLimit,
    gasUsed,
    effectiveGasPriceWei,
    totalFeeWei,
    totalFeePhrs: formatPhrs(totalFeeWei, 8),
    upfrontReservedWei: reservedLog?.reservedWei,
    verdict: classification.verdict,
    actualPayer: classification.actualPayer,
    quotaConsumed: classification.quotaConsumed,
    senderBalance,
    sponsorPool,
    senderBudget,
    sponsorLogs,
    explanation: classification.explanation,
  };
}

export function formatAttributionMarkdown(reports: FeeAttributionReport[]): string {
  const header = [
    '| Tx Hash | Blocks (`N-1 -> N`) | Type / Status | Actual Payer (`Verdict`) | Settled Fee (PROS) | Sender Delta (PROS) | `remainingBudgetWei` (`Before -> After`, `Delta`) | Attribution Provenance |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];

  const rows = reports.map((r) => {
    const shortHash = `[${r.txHash.slice(0, 10)}...](${r.explorerUrl})`;
    const senderDelta = r.senderBalance ? formatPhrs(r.senderBalance.deltaWei, 8) : 'n/a';
    const budgetStr = r.senderBudget
      ? `\`${r.senderBudget.beforeWei}\` -> \`${r.senderBudget.afterWei}\` (\`${r.senderBudget.deltaWei}\`)`
      : 'n/a';
    return `| ${shortHash} | \`${r.preBlockNumber} -> ${r.blockNumber}\` | \`${r.txType}\` / ${r.executionStatus} | **${r.actualPayer}** (\`${r.verdict}\`) | ${r.totalFeePhrs} | ${senderDelta} | ${budgetStr} | ${r.attributionProvenance} |`;
  });

  return [...header, ...rows].join('\n');
}
