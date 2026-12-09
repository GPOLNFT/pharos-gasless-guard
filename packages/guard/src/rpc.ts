import { formatEther, formatUnits, type Address, type Hex } from 'viem';
import { PHAROS_DEFAULT_RPC_URL, PHAROS_EXPLORER_URL } from './constants.js';

export interface RpcCallObject {
  from?: Address;
  to: Address;
  data?: Hex;
  value?: Hex;
  gas?: Hex;
  maxFeePerGas?: Hex;
  maxPriorityFeePerGas?: Hex;
  payer?: Address;
  payerData?: Hex;
}

export interface RpcTxReceipt {
  transactionHash: Hex;
  blockNumber: Hex;
  blockHash: Hex;
  transactionIndex: Hex;
  from: Address;
  to: Address | null;
  status: Hex;
  type: Hex;
  gasUsed: Hex;
  effectiveGasPrice: Hex;
  payer?: Address;
  logs: Array<{
    address: Address;
    topics: Hex[];
    data: Hex;
    logIndex: Hex;
  }>;
}

export interface RpcTransaction {
  hash: Hex;
  from: Address;
  to: Address | null;
  type: Hex;
  nonce: Hex;
  gas: Hex;
  gasPrice?: Hex;
  maxFeePerGas?: Hex;
  value: Hex;
  input: Hex;
  blockNumber: Hex | null;
  transactionIndex: Hex | null;
  sponsor?: Address;
  payer?: Address;
}

export function formatPhrs(wei: bigint, decimals = 6): string {
  const full = formatEther(wei);
  const [whole, frac = ''] = full.split('.');
  if (!frac) return whole;
  const trimmed = frac.slice(0, decimals).replace(/0+$/, '');
  return trimmed ? `${whole}.${trimmed}` : whole;
}

export function formatGwei(wei: bigint): string {
  return formatUnits(wei, 9);
}

export function parseHexBigInt(hex: string | null | undefined, fallback = 0n): bigint {
  if (!hex || hex === '0x') return fallback;
  return BigInt(hex);
}

export function toQuantityHex(val: bigint): Hex {
  return `0x${val.toString(16)}` as Hex;
}

export function explorerTxUrl(txHash: string, baseUrl = PHAROS_EXPLORER_URL): string {
  return `${baseUrl.replace(/\/$/, '')}/tx/${txHash}`;
}

export function extractSelector(data?: Hex): Hex {
  if (!data || data.length < 10) return '0x00000000';
  return data.slice(0, 10).toLowerCase() as Hex;
}

export class PharosRpcClient {
  readonly rpcUrl: string;
  private reqId = 1;

  constructor(rpcUrl = PHAROS_DEFAULT_RPC_URL) {
    this.rpcUrl = rpcUrl;
  }

  async call<T>(method: string, params: unknown[] = []): Promise<T> {
    const res = await fetch(this.rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: this.reqId++,
        method,
        params,
      }),
    });

    if (!res.ok) {
      throw new Error(`RPC HTTP ${res.status}: ${res.statusText}`);
    }

    const json = (await res.json()) as {
      result?: T;
      error?: { code: number; message: string; data?: unknown };
    };

    if (json.error) {
      const detail = json.error.data ? ` (${String(json.error.data)})` : '';
      throw new Error(`RPC Error ${json.error.code}: ${json.error.message}${detail}`);
    }

    return json.result as T;
  }

  async getChainId(): Promise<number> {
    const hex = await this.call<Hex>('eth_chainId');
    return Number(BigInt(hex));
  }

  async getBlockNumber(): Promise<bigint> {
    const hex = await this.call<Hex>('eth_blockNumber');
    return parseHexBigInt(hex);
  }

  async getBalance(address: Address, blockTag: string = 'latest'): Promise<bigint> {
    const hex = await this.call<Hex>('eth_getBalance', [address, blockTag]);
    return parseHexBigInt(hex);
  }

  async getTransactionCount(address: Address, blockTag: string = 'latest'): Promise<bigint> {
    const hex = await this.call<Hex>('eth_getTransactionCount', [address, blockTag]);
    return parseHexBigInt(hex);
  }

  async getGasPrice(): Promise<bigint> {
    const hex = await this.call<Hex>('eth_gasPrice');
    return parseHexBigInt(hex);
  }

  async getCode(address: Address): Promise<Hex> {
    return this.call<Hex>('eth_getCode', [address, 'latest']);
  }

  async ethCall(tx: RpcCallObject, blockTag = 'latest'): Promise<Hex> {
    return this.call<Hex>('eth_call', [tx, blockTag]);
  }

  async estimateGas(tx: RpcCallObject, blockTag = 'latest'): Promise<bigint> {
    const hex = await this.call<Hex>('eth_estimateGas', [tx, blockTag]);
    return parseHexBigInt(hex);
  }

  async sendRawTransaction(rawHex: Hex): Promise<Hex> {
    return this.call<Hex>('eth_sendRawTransaction', [rawHex]);
  }

  async getTransactionByHash(hash: Hex): Promise<RpcTransaction | null> {
    return this.call<RpcTransaction | null>('eth_getTransactionByHash', [hash]);
  }

  async getTransactionReceipt(hash: Hex): Promise<RpcTxReceipt | null> {
    return this.call<RpcTxReceipt | null>('eth_getTransactionReceipt', [hash]);
  }

  async waitForReceipt(hash: Hex, timeoutSeconds = 90): Promise<RpcTxReceipt | null> {
    const deadline = Date.now() + timeoutSeconds * 1000;
    while (Date.now() < deadline) {
      const rc = await this.getTransactionReceipt(hash);
      if (rc) return rc;
      await new Promise((r) => setTimeout(r, 2000));
    }
    return null;
  }
}
