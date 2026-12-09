import {
  concatHex,
  fromRlp,
  getAddress,
  keccak256,
  padHex,
  recoverAddress,
  toHex,
  toRlp,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { SPONSORED_TX_TYPE } from './constants.js';

export interface AccessListEntry {
  address: Address;
  storageKeys?: Hex[];
}

export interface SponsoredTx0x53Params {
  chainId: bigint;
  nonce: bigint;
  maxPriorityFeePerGas: bigint;
  maxFeePerGas: bigint;
  gasLimit: bigint;
  to: Address | null;
  value?: bigint;
  data?: Hex;
  accessList?: AccessListEntry[];
  payer: Address;
  payerData?: Hex;
}

export interface SignedSponsoredTx0x53 {
  raw: Hex;
  hash: Hex;
  sender: Address;
  payer: Address;
  payerData: Hex;
}

export interface DecodedSponsoredTx0x53 {
  type: '0x53';
  hash: Hex;
  chainId: bigint;
  nonce: bigint;
  maxPriorityFeePerGas: bigint;
  maxFeePerGas: bigint;
  gasLimit: bigint;
  to: Address | null;
  value: bigint;
  data: Hex;
  payer: Address;
  payerData: Hex;
  sender: Address;
  upfrontMaxCostWei: bigint;
}

/**
 * Canonical minimal RLP unsigned integer encoding:
 * 0 -> '0x', strips leading 0x00 bytes (including ECDSA r/s scalars).
 */
export function rlpUint(value: bigint | Hex): Hex {
  const n = typeof value === 'bigint' ? value : BigInt(value);
  if (n < 0n) {
    throw new Error(`Negative value cannot be RLP-encoded: ${value}`);
  }
  if (n === 0n) return '0x';
  let hex = n.toString(16);
  if (hex.length % 2 !== 0) hex = `0${hex}`;
  return `0x${hex}` as Hex;
}

export function rlpSignatureScalar(hex32: Hex): Hex {
  return rlpUint(BigInt(hex32));
}

function rlpAddress(address: Address | null | undefined): Hex {
  if (!address) return '0x';
  return getAddress(address).toLowerCase() as Hex;
}

function rlpAccessList(list: AccessListEntry[] = []): Array<[Hex, Hex[]]> {
  return list.map(({ address, storageKeys }) => [
    rlpAddress(address),
    (storageKeys ?? []).map((k) => padHex(k, { size: 32 })),
  ]);
}

export function senderDigest0x53(tx: SponsoredTx0x53Params, payerData: Hex): Hex {
  const rlpBody = toRlp([
    rlpUint(tx.chainId),
    rlpUint(tx.nonce),
    rlpUint(tx.maxPriorityFeePerGas),
    rlpUint(tx.maxFeePerGas),
    rlpUint(tx.gasLimit),
    rlpAddress(tx.to),
    rlpUint(tx.value ?? 0n),
    tx.data ?? '0x',
    rlpAccessList(tx.accessList),
    rlpAddress(tx.payer),
    payerData,
  ]);
  const typeByte = toHex(SPONSORED_TX_TYPE, { size: 1 });
  return keccak256(concatHex([typeByte, rlpBody]));
}

/**
 * Signs a Pharos type 0x53 sponsored transaction offline for a contract payer.
 */
export async function signSponsoredTx0x53(
  privateKey: Hex,
  tx: SponsoredTx0x53Params
): Promise<SignedSponsoredTx0x53> {
  const payer = getAddress(tx.payer);
  if (payer === '0x0000000000000000000000000000000000000000') {
    throw new Error('payer must not be the zero address');
  }
  const account = privateKeyToAccount(privateKey);
  const payerData = tx.payerData ?? '0x';
  const value = tx.value ?? 0n;
  const data = tx.data ?? '0x';
  const accessList = tx.accessList ?? [];

  const digest = senderDigest0x53({ ...tx, value, data, accessList, payer }, payerData);
  const sigHex = await account.sign({ hash: digest });

  const r = `0x${sigHex.slice(2, 66)}` as Hex;
  const s = `0x${sigHex.slice(66, 130)}` as Hex;
  const v = Number(`0x${sigHex.slice(130, 132)}`);
  const yParity = v >= 27 ? BigInt(v - 27) : BigInt(v);

  const rlpEnvelope = toRlp([
    rlpUint(tx.chainId),
    rlpUint(tx.nonce),
    rlpUint(tx.maxPriorityFeePerGas),
    rlpUint(tx.maxFeePerGas),
    rlpUint(tx.gasLimit),
    rlpAddress(tx.to),
    rlpUint(value),
    data,
    rlpAccessList(accessList),
    rlpAddress(payer),
    payerData,
    rlpUint(yParity),
    rlpSignatureScalar(r),
    rlpSignatureScalar(s),
  ]);

  const raw = concatHex([toHex(SPONSORED_TX_TYPE, { size: 1 }), rlpEnvelope]);
  return {
    raw,
    hash: keccak256(raw),
    sender: account.address,
    payer,
    payerData,
  };
}

/**
 * Decodes a signed raw 0x53 transaction envelope and recovers the sender address.
 */
export async function decodeSponsoredTx0x53(rawHex: Hex): Promise<DecodedSponsoredTx0x53> {
  if (!rawHex.toLowerCase().startsWith('0x53')) {
    throw new Error(`Expected 0x53 type prefix, got ${rawHex.slice(0, 4)}`);
  }
  const fields = fromRlp(`0x${rawHex.slice(4)}` as Hex, 'hex');
  if (!Array.isArray(fields) || fields.length !== 14) {
    throw new Error(`Expected 14 RLP fields in 0x53 envelope, got ${Array.isArray(fields) ? fields.length : 'invalid'}`);
  }

  const toBig = (h: Hex | unknown): bigint => (h === '0x' ? 0n : BigInt(h as Hex));
  const preimage = keccak256(
    concatHex([toHex(SPONSORED_TX_TYPE, { size: 1 }), toRlp(fields.slice(0, 11) as Hex[])])
  );
  const yParity = Number(toBig(fields[11]));
  const r = padHex((fields[12] === '0x' ? '0x00' : fields[12]) as Hex, { size: 32 });
  const s = padHex((fields[13] === '0x' ? '0x00' : fields[13]) as Hex, { size: 32 });
  const vHex = toHex(yParity + 27, { size: 1 });
  const sender = await recoverAddress({
    hash: preimage,
    signature: concatHex([r, s, vHex]),
  });

  const gasLimit = toBig(fields[4]);
  const maxFeePerGas = toBig(fields[3]);

  return {
    type: '0x53',
    hash: keccak256(rawHex),
    chainId: toBig(fields[0]),
    nonce: toBig(fields[1]),
    maxPriorityFeePerGas: toBig(fields[2]),
    maxFeePerGas,
    gasLimit,
    to: fields[5] === '0x' ? null : getAddress(fields[5] as Hex),
    value: toBig(fields[6]),
    data: fields[7] as Hex,
    payer: getAddress(fields[9] as Hex),
    payerData: fields[10] as Hex,
    sender,
    upfrontMaxCostWei: gasLimit * maxFeePerGas,
  };
}
