import { getDefaultConfig } from '@rainbow-me/rainbowkit';
import { defineChain } from 'viem';
import { fallback, http } from 'wagmi';
import { baseNetwork, BRIDGE_NAME, robinhoodNetwork } from '../../shared/bridge.js';

function walletChain<Id extends number>(network: {
  id: Id;
  name: string;
  rpcUrl: string;
  explorerName: string;
  explorerUrl: string;
}) {
  return defineChain({
    id: network.id,
    name: network.name,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [network.rpcUrl] } },
    blockExplorers: { default: { name: network.explorerName, url: network.explorerUrl } },
  });
}

function rpcTransport(defaultUrl: string, primary?: string, backup?: string) {
  const urls = [...new Set([primary, backup, defaultUrl].filter((url): url is string => Boolean(url)))];
  return fallback(urls.map((url) => http(url)));
}

export const wagmiConfig = getDefaultConfig({
  appName: BRIDGE_NAME,
  appUrl: 'https://bridge.buytaot.com',
  appIcon: 'https://bridge.buytaot.com/taot.png',
  projectId: import.meta.env.VITE_WALLETCONNECT_PROJECT_ID || 'local-development',
  chains: [walletChain(baseNetwork), walletChain(robinhoodNetwork)],
  transports: {
    [baseNetwork.id]: rpcTransport(
      baseNetwork.rpcUrl,
      import.meta.env.VITE_BASE_RPC_URL,
      import.meta.env.VITE_BASE_FALLBACK_RPC_URL,
    ),
    [robinhoodNetwork.id]: rpcTransport(
      robinhoodNetwork.rpcUrl,
      import.meta.env.VITE_ROBINHOOD_RPC_URL,
      import.meta.env.VITE_ROBINHOOD_FALLBACK_RPC_URL,
    ),
  },
});
