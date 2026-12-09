import { keccak256, toBytes, type Address, type Hex } from 'viem';

export const PHAROS_ATLANTIC_CHAIN_ID = 688689;
export const PHAROS_DEFAULT_RPC_URL = 'https://atlantic.dplabs-internal.com/';
export const PHAROS_EXPLORER_URL = 'https://atlantic.pharosscan.xyz';

/** Verified live contracts on Pharos Atlantic Testnet (v0.19.0). */
export const PHAROS_CONTRACTS = {
  faucetSponsor: '0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356' as Address,
  targetedSponsor: '0x78e4F60a08118F57b63f063bAC296cC38a4adA66' as Address,
  challengeSponsor: '0xfa219F1493D5ee63cEbC266327E40F0A299D431B' as Address,
  sponsorRegistry: '0x6971878d08a820dcd2ac83a879752788ade4f6c5' as Address,
  referenceApp: '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983' as Address,
  chainConfig: '0x3100000000000000000000000000000000000000' as Address,
} as const;

export const SPONSORED_TX_TYPE = 0x53;
export const SPONSORED_TX_TYPE_HEX = '0x53';
export const WILLPAY_SELECTOR = '0x1e0cf379' as Hex;

/** Verified event topic[0] hashes emitted inside willPay(PaymentContext). */
export const TOPIC_QUOTA_SPONSORED =
  '0x7aeb3a6fc5527c1e9210b99d13a68b8456610b8d2d24aa64cf8ae060a911f372' as Hex;
export const TOPIC_TARGETED_SPONSORED =
  '0xb0cea34ae7776e233b4853d167b84e1b3c2cf280c406f3686b704fe85a9cf47b' as Hex;
export const TOPIC_CHALLENGE_QUOTA_RESERVED = keccak256(
  toBytes('QuotaReserved(address,uint64,uint256,uint256)')
);

export const CHALLENGE_DECISIONS = [
  'Approved',
  'Paused',
  'WrongChain',
  'SenderMismatch',
  'NotSingleCall',
  'WrongTarget',
  'NonZeroValue',
  'WrongSelector',
  'GasLimitTooHigh',
  'InsufficientBudget',
] as const;

export const PAYMENT_CONTEXT_TUPLE_COMPONENTS = [
  { name: 'chainId', type: 'uint256' },
  { name: 'sender', type: 'address' },
  { name: 'nonce', type: 'uint64' },
  { name: 'gasLimit', type: 'uint64' },
  { name: 'maxFeePerGas', type: 'uint256' },
  { name: 'effectivePriorityFeePerGas', type: 'uint256' },
  {
    name: 'calls',
    type: 'tuple[]',
    components: [
      { name: 'to', type: 'address' },
      { name: 'value', type: 'uint256' },
      { name: 'data', type: 'bytes' },
    ],
  },
  { name: 'payerData', type: 'bytes' },
] as const;

export const SPONSOR_REGISTRY_ABI = [
  {
    type: 'function',
    name: 'lockedBalanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'sponsor', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'maxGasPriceOf',
    stateMutability: 'view',
    inputs: [{ name: 'sponsor', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'withdrawalOf',
    stateMutability: 'view',
    inputs: [{ name: 'sponsor', type: 'address' }],
    outputs: [
      { name: 'amount', type: 'uint256' },
      { name: 'readyBlock', type: 'uint256' },
    ],
  },
  {
    type: 'function',
    name: 'getWithdrawDelayBlocks',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'paused',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;

export const ISONSOR_ABI = [
  {
    type: 'function',
    name: 'willPay',
    stateMutability: 'nonpayable',
    inputs: [
      {
        name: 'ctx',
        type: 'tuple',
        components: PAYMENT_CONTEXT_TUPLE_COMPONENTS,
      },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;

export const CHALLENGE_SPONSOR_ABI = [
  ...ISONSOR_FUNCTIONS(),
] as const;

function ISONSOR_FUNCTIONS() {
  return [
    {
      type: 'function',
      name: 'willPay',
      stateMutability: 'nonpayable',
      inputs: [{ name: 'ctx', type: 'tuple', components: PAYMENT_CONTEXT_TUPLE_COMPONENTS }],
      outputs: [{ name: '', type: 'bool' }],
    },
    {
      type: 'function',
      name: 'checkPayment',
      stateMutability: 'view',
      inputs: [{ name: 'ctx', type: 'tuple', components: PAYMENT_CONTEXT_TUPLE_COMPONENTS }],
      outputs: [
        { name: 'decision', type: 'uint8' },
        { name: 'reserveWei', type: 'uint256' },
        { name: 'remainingWei', type: 'uint256' },
      ],
    },
    {
      type: 'function',
      name: 'remainingBudgetWei',
      stateMutability: 'view',
      inputs: [{ name: 'account', type: 'address' }],
      outputs: [{ name: '', type: 'uint256' }],
    },
    {
      type: 'function',
      name: 'granted',
      stateMutability: 'view',
      inputs: [{ name: 'account', type: 'address' }],
      outputs: [{ name: '', type: 'bool' }],
    },
    {
      type: 'function',
      name: 'paused',
      stateMutability: 'view',
      inputs: [],
      outputs: [{ name: '', type: 'bool' }],
    },
    {
      type: 'function',
      name: 'allowedTarget',
      stateMutability: 'view',
      inputs: [],
      outputs: [{ name: '', type: 'address' }],
    },
    {
      type: 'function',
      name: 'allowedSelector',
      stateMutability: 'view',
      inputs: [],
      outputs: [{ name: '', type: 'bytes4' }],
    },
    {
      type: 'function',
      name: 'maxGasLimitPerTx',
      stateMutability: 'view',
      inputs: [],
      outputs: [{ name: '', type: 'uint64' }],
    },
    {
      type: 'function',
      name: 'vaultStatus',
      stateMutability: 'view',
      inputs: [],
      outputs: [
        { name: 'lockedWei', type: 'uint256' },
        { name: 'maxGasPriceWei', type: 'uint256' },
        { name: 'pendingExitWei', type: 'uint256' },
        { name: 'exitReadyBlock', type: 'uint256' },
      ],
    },
  ] as const;
}

export const FAUCET_SPONSOR_ABI = [
  {
    type: 'function',
    name: 'allowanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'user', type: 'address' }],
    outputs: [
      { name: 'remainingWei', type: 'uint256' },
      { name: 'periodId', type: 'uint256' },
    ],
  },
  {
    type: 'function',
    name: 'periodSeconds',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint32' }],
  },
  {
    type: 'function',
    name: 'currentPeriod',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
] as const;

export const TARGETED_SPONSOR_ABI = [
  {
    type: 'function',
    name: 'sponsoredTarget',
    stateMutability: 'view',
    inputs: [{ name: 'target', type: 'address' }],
    outputs: [{ name: '', type: 'address' }],
  },
] as const;

export const REFERENCE_APP_ABI = [
  {
    type: 'function',
    name: 'run',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'input', type: 'uint256' }],
    outputs: [],
  },
  {
    type: 'function',
    name: 'ping',
    stateMutability: 'pure',
    inputs: [],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;
