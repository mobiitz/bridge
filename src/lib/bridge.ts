import { hashTypedData, isAddressEqual, type Address, type Hex } from 'viem';
import {
  baseNetwork,
  bridgeDomain,
  bridgeRequestTypes,
  BRIDGE_NAME,
  BRIDGE_VERSION,
  robinhoodNetwork,
  TOKEN_ADDRESS,
} from '../../shared/bridge.js';

export type BridgeDirection = 'base-to-robinhood' | 'robinhood-to-base';

export type BridgePhase =
  | 'idle'
  | 'confirming_approval'
  | 'awaiting_signature'
  | 'submitting_request'
  | 'relay_processing'
  | 'completed'
  | 'failed';

export type RelayStatusRecord = {
  burnBlockNumber?: number;
  burnTxHash?: string;
  error?: string;
  id: string;
  mintTxHash?: string;
  recipient: string;
  status:
    | 'pending'
    | 'burn_submitted'
    | 'burn_confirmed'
    | 'mint_submitted'
    | 'completed'
    | 'failed_burn'
    | 'failed_mint';
};

export type RelayConfig = {
  bridgeName: string;
  bridgeVersion: string;
  chains: { chainId: number; tokenAddress: Address }[];
  operatorAddress: Address;
  requestTtlSeconds: number;
};

export type BridgeRequestMessage = {
  account: Address;
  recipient: Address;
  amount: bigint;
  sourceChainId: bigint;
  destinationChainId: bigint;
  nonce: Hex;
  deadline: bigint;
};

export function getRoute(direction: BridgeDirection) {
  return direction === 'base-to-robinhood'
    ? { source: baseNetwork, destination: robinhoodNetwork }
    : { source: robinhoodNetwork, destination: baseNetwork };
}

export function getRelayBaseUrl() {
  return import.meta.env.VITE_RELAYER_URL?.trim().replace(/\/+$/, '') || '';
}

export function matchesBridge(config: RelayConfig) {
  return (
    config.bridgeName === BRIDGE_NAME &&
    config.bridgeVersion === BRIDGE_VERSION &&
    config.chains.length === 2 &&
    [baseNetwork.id, robinhoodNetwork.id].every((id) =>
      config.chains.some((chain) => chain.chainId === id && isAddressEqual(chain.tokenAddress, TOKEN_ADDRESS)),
    )
  );
}

export function buildBridgeTypedData(message: BridgeRequestMessage) {
  return {
    domain: bridgeDomain(Number(message.sourceChainId)),
    primaryType: 'BridgeRequest' as const,
    types: bridgeRequestTypes,
    message,
  };
}

export function getBridgeRequestId(message: BridgeRequestMessage) {
  return hashTypedData(buildBridgeTypedData(message));
}

export function getExplorerTxUrl(chainId: number, txHash: string) {
  const network = chainId === baseNetwork.id ? baseNetwork : robinhoodNetwork;
  return `${network.explorerUrl}/tx/${txHash}`;
}

export function shortAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function phaseFromRelayRecord(record: RelayStatusRecord): BridgePhase {
  if (record.status === 'completed') {
    return 'completed';
  }
  if (record.status === 'failed_burn' || record.status === 'failed_mint') {
    return 'failed';
  }
  return 'relay_processing';
}
