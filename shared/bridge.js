export const BRIDGE_NAME = 'TAOT Bridge';
export const BRIDGE_VERSION = '1';
export const TOKEN_ADDRESS = '0x7f2f00e54Dcaa8b248BDfD75Da2ae859d4d8FF3E';
export const TOKEN_SYMBOL = 'TAOT';
export const TOKEN_DECIMALS = 18;

export const baseNetwork = /** @type {const} */ ({
  id: 8453,
  name: 'Base',
  rpcUrl: 'https://mainnet.base.org',
  explorerName: 'BaseScan',
  explorerUrl: 'https://basescan.org',
});

export const robinhoodNetwork = /** @type {const} */ ({
  id: 4663,
  name: 'Robinhood Chain',
  rpcUrl: 'https://rpc.mainnet.chain.robinhood.com',
  explorerName: 'Robinhood Chain Explorer',
  explorerUrl: 'https://robinhoodchain.blockscout.com',
});

export const bridgeNetworks = [baseNetwork, robinhoodNetwork];

export const bridgeRequestTypes = /** @type {const} */ ({
  BridgeRequest: [
    { name: 'account', type: 'address' },
    { name: 'recipient', type: 'address' },
    { name: 'amount', type: 'uint256' },
    { name: 'sourceChainId', type: 'uint256' },
    { name: 'destinationChainId', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' },
    { name: 'deadline', type: 'uint256' },
  ],
});

/** @param {number} chainId */
export function bridgeDomain(chainId) {
  return /** @type {const} */ ({
    name: BRIDGE_NAME,
    version: BRIDGE_VERSION,
    chainId,
    verifyingContract: TOKEN_ADDRESS,
  });
}
