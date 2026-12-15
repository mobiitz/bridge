import { ConnectButton, useConnectModal } from '@rainbow-me/rainbowkit';
import { useEffect, useState, type FormEvent } from 'react';
import {
  BaseError,
  bytesToHex,
  erc20Abi,
  formatUnits,
  isAddress,
  parseUnits,
  zeroAddress,
  type Hex,
} from 'viem';
import {
  useAccount,
  usePublicClient,
  useReadContract,
  useSignTypedData,
  useSwitchChain,
  useWriteContract,
} from 'wagmi';
import { baseNetwork, bridgeNetworks, robinhoodNetwork, TOKEN_ADDRESS, TOKEN_DECIMALS, TOKEN_SYMBOL } from '../shared/bridge.js';
import coinbaseLogo from './assets/coinbase.png';
import robinhoodLogo from './assets/robinhood.png';
import { StatusPanel } from './components/StatusPanel';
import {
  buildBridgeTypedData,
  getBridgeRequestId,
  getRelayBaseUrl,
  getRoute,
  matchesBridge,
  phaseFromRelayRecord,
  type BridgeDirection,
  type BridgePhase,
  type BridgeRequestMessage,
  type RelayConfig,
  type RelayStatusRecord,
} from './lib/bridge';

const relayUrl = getRelayBaseUrl();
const logoUrl = `${import.meta.env.BASE_URL}taot.png`;
const networkLogos = {
  [baseNetwork.id]: coinbaseLogo,
  [robinhoodNetwork.id]: robinhoodLogo,
};
const percentages = [25, 50, 75, 100];

function App() {
  const [direction, setDirection] = useState<BridgeDirection>('base-to-robinhood');
  const [amount, setAmount] = useState('');
  const [recipient, setRecipient] = useState<string | null>(null);
  const [phase, setPhase] = useState<BridgePhase>('idle');
  const [formError, setFormError] = useState('');
  const [relayError, setRelayError] = useState('');
  const [relayRecord, setRelayRecord] = useState<RelayStatusRecord | null>(null);
  const [relayConfig, setRelayConfig] = useState<RelayConfig | null>(null);
  const [signedRequest, setSignedRequest] = useState<{ message: BridgeRequestMessage; signature: Hex } | null>(null);
  const [request, setRequest] = useState<BridgeRequestMessage | null>(null);
  const [contractCopied, setContractCopied] = useState(false);

  const { source, destination } = getRoute(direction);
  const { address, chainId, isConnected } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { switchChainAsync, isPending: isSwitching } = useSwitchChain();
  const { signTypedDataAsync } = useSignTypedData();
  const { writeContractAsync } = useWriteContract();
  const sourceClient = usePublicClient({ chainId: source.id });
  const operator = relayConfig?.operatorAddress;
  const wrongNetwork = isConnected && chainId !== source.id;
  const busy = isSwitching || ['confirming_approval', 'awaiting_signature', 'submitting_request', 'relay_processing'].includes(phase);
  const requestId = signedRequest ? getBridgeRequestId(signedRequest.message) : undefined;
  const relayStatus = relayRecord?.status;
  const rawAmount = parseAmount(amount);

  const { data: balance, refetch: refetchBalance } = useReadContract({
    abi: erc20Abi,
    address: TOKEN_ADDRESS,
    chainId: source.id,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address) },
  });

  const { data: allowance, refetch: refetchAllowance } = useReadContract({
    abi: erc20Abi,
    address: TOKEN_ADDRESS,
    chainId: source.id,
    functionName: 'allowance',
    args: address && operator ? [address, operator] : undefined,
    query: { enabled: Boolean(address && operator) },
  });

  useEffect(() => {
    if (!relayUrl) return;
    const controller = new AbortController();
    let timer: number;

    async function loadConfig() {
      try {
        const response = await fetch(`${relayUrl}/api/config`, { signal: controller.signal });
        if (!response.ok) throw new Error('Relay unavailable');
        const config = (await response.json()) as RelayConfig;
        if (
          matchesBridge(config) &&
          isAddress(config.operatorAddress) && config.operatorAddress !== zeroAddress &&
          Number.isSafeInteger(config.requestTtlSeconds) && config.requestTtlSeconds > 0
        ) {
          if (!controller.signal.aborted) setRelayConfig(config);
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      timer = window.setTimeout(() => void loadConfig(), 15000);
    }

    void loadConfig();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!requestId || (phase !== 'relay_processing' && !(phase === 'failed' && !relayStatus))) return;
    const controller = new AbortController();
    let timer: number;

    async function pollStatus() {
      try {
        const response = await fetch(`${relayUrl}/api/status/${requestId}`, { signal: controller.signal });
        if (!response.ok) throw new Error('Relay unavailable');
        const { record } = (await response.json()) as { record: RelayStatusRecord | null };
        if (controller.signal.aborted) return;

        if (record) {
          setRelayError('');
          setRelayRecord(record);
          const nextPhase = phaseFromRelayRecord(record);
          setPhase(nextPhase);
          if (nextPhase === 'completed') {
            void refetchAllowance();
            void refetchBalance();
          }
          if (nextPhase !== 'relay_processing') return;
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      timer = window.setTimeout(() => void pollStatus(), 10000);
    }

    void pollStatus();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [phase, relayStatus, requestId, refetchAllowance, refetchBalance]);

  async function submitToRelay(message: BridgeRequestMessage, signature: Hex) {
    setRelayError('');
    setPhase('submitting_request');
    try {
      const response = await fetch(`${relayUrl}/api/bridge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...message,
          amount: message.amount.toString(),
          sourceChainId: Number(message.sourceChainId),
          destinationChainId: Number(message.destinationChainId),
          deadline: Number(message.deadline),
          signature,
        }),
      });
      const payload = (await response.json()) as { record?: RelayStatusRecord; error?: string };
      if (!response.ok || !payload.record) {
        throw new Error(payload.error || 'The relay could not accept the bridge request.');
      }
      setRelayRecord(payload.record);
      const nextPhase = phaseFromRelayRecord(payload.record);
      setPhase(nextPhase);
      if (nextPhase === 'completed') {
        void refetchAllowance();
        void refetchBalance();
      }
    } catch (error) {
      setPhase('failed');
      setRelayError(errorMessage(error));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFormError('');
    if (!address || !isConnected) {
      openConnectModal?.();
      return;
    }
    if (wrongNetwork) {
      try {
        await switchChainAsync({ chainId: source.id });
      } catch (error) {
        setFormError(errorMessage(error));
      }
      return;
    }
    if (!relayConfig || !operator || !sourceClient) return;

    if (rawAmount === null || rawAmount <= 0n) {
      setFormError(`Enter a positive ${TOKEN_SYMBOL} amount with up to ${TOKEN_DECIMALS} decimal places.`);
      return;
    }
    if (balance === undefined || allowance === undefined) {
      setFormError(`Waiting for balance and allowance data from ${source.name}.`);
      return;
    }
    if (rawAmount > balance) {
      setFormError(`Amount exceeds your ${TOKEN_SYMBOL} balance on ${source.name}.`);
      return;
    }

    const destinationAddress = recipient?.trim() || address;
    if (!isAddress(destinationAddress) || destinationAddress === zeroAddress) {
      setFormError('Enter a valid destination wallet address.');
      return;
    }

    const message: BridgeRequestMessage = {
      account: address,
      recipient: destinationAddress,
      amount: rawAmount,
      sourceChainId: BigInt(source.id),
      destinationChainId: BigInt(destination.id),
      nonce: bytesToHex(window.crypto.getRandomValues(new Uint8Array(32))),
      deadline: 0n,
    };
    setRequest(message);
    setSignedRequest(null);
    setRelayRecord(null);
    setRelayError('');

    try {
      if (allowance < rawAmount) {
        setPhase('confirming_approval');
        const hash = await writeContractAsync({
          account: address,
          abi: erc20Abi,
          address: TOKEN_ADDRESS,
          args: [operator, rawAmount],
          chainId: source.id,
          functionName: 'approve',
        });
        const receipt = await sourceClient.waitForTransactionReceipt({ hash });
        if (receipt.status !== 'success') throw new Error('The approval transaction reverted.');
        await refetchAllowance();
      }

      setPhase('awaiting_signature');
      message.deadline = BigInt(Math.floor(Date.now() / 1000) + relayConfig.requestTtlSeconds);
      const signature = await signTypedDataAsync({ ...buildBridgeTypedData(message), account: address });
      setSignedRequest({ message, signature });
      await submitToRelay(message, signature);
    } catch (error) {
      setPhase('failed');
      setFormError(errorMessage(error));
    }
  }

  function reverseRoute() {
    setDirection(direction === 'base-to-robinhood' ? 'robinhood-to-base' : 'base-to-robinhood');
    setFormError('');
  }

  const actionLabel = isSwitching ? `Switching to ${source.name}…`
    : !isConnected ? 'Connect wallet'
    : wrongNetwork ? `Switch to ${source.name}`
    : phase === 'confirming_approval' ? 'Confirming approval…'
    : phase === 'awaiting_signature' ? 'Sign in your wallet…'
    : phase === 'submitting_request' ? 'Submitting request…'
    : phase === 'relay_processing' ? 'Transfer in progress…'
    : rawAmount !== null && allowance !== undefined && allowance < rawAmount ? 'Approve and bridge'
    : 'Bridge TAOT';

  return (
    <div className="layout-shell">
      <aside className="side-rail" aria-label="TAOT navigation">
        <a className="rail-brand" href="https://buytaot.com/" aria-label="TAOT home">
          <img className="brand-logo" src={logoUrl} alt="" width="58" height="58" />
          <span>TAOT</span>
        </a>
        <nav className="rail-nav">
          <a href="https://buytaot.com/">Home</a>
          <a href="https://buytaot.com/tokenomics.html">Tokenomics</a>
          <a href="https://buytaot.com/wallets.html">Wallets</a>
          <a href="https://bridge.buytaot.com/" aria-current="page">Bridge</a>
        </nav>
      </aside>
      <main className="main-stage">
        <div className="bridge-layout">
          <div className="overview">
            <section className="flag-panel" aria-labelledby="page-title">
              <div className="flag-stripes" aria-hidden="true"><span /><span /><span /><span /><span /></div>
              <div className="hero-copy">
                <img className="hero-logo" src={logoUrl} alt="" width="112" height="112" />
                <h1 id="page-title">TAOT Bridge</h1>
                <p>Move TAOT between Base and Robinhood Chain in either direction.</p>
              </div>
            </section>
            <section className="contract-panel panel" aria-labelledby="contract-title">
              <div className="contract-heading">
                <h2 id="contract-title">TAOT contract</h2>
                <button className="ghost-button" type="button" onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(TOKEN_ADDRESS);
                    setContractCopied(true);
                  } catch {
                    setContractCopied(false);
                  }
                }} aria-label="Copy TAOT contract address">{contractCopied ? 'Copied' : 'Copy'}</button>
              </div>
              <code className="contract-address">{TOKEN_ADDRESS}</code>
              <div className="explorer-links">
                {bridgeNetworks.map((network) => (
                  <a key={network.id} href={`${network.explorerUrl}/token/${TOKEN_ADDRESS}`} target="_blank" rel="noreferrer">
                    {network.explorerName} <span aria-hidden="true">↗</span>
                  </a>
                ))}
              </div>
            </section>
          </div>

          <section className="bridge-panel panel" aria-labelledby="transfer-title">
            <header className="transfer-heading">
              <h2 id="transfer-title">Transfer TAOT</h2>
              {isConnected && <ConnectButton showBalance={false} chainStatus="none" />}
            </header>
            <form className="bridge-form" onSubmit={handleSubmit}>
              <div className="route-row" aria-label="Transfer route">
                <div className="route-network">
                  <span className="field-caption">From</span>
                  <img className="route-logo" src={networkLogos[source.id]} alt="" />
                  <strong>{source.name}</strong>
                </div>
                <button className="route-reverse" type="button" disabled={busy} onClick={reverseRoute} aria-label="Reverse bridge direction">⇄</button>
                <div className="route-network">
                  <span className="field-caption">To</span>
                  <img className="route-logo" src={networkLogos[destination.id]} alt="" />
                  <strong>{destination.name}</strong>
                </div>
              </div>
              <div className="field">
                <div className="field-header">
                  <label htmlFor="bridge-amount">Amount to send</label>
                  {balance !== undefined && <span className="balance" title={`${formatUnits(balance, TOKEN_DECIMALS)} TAOT`}>
                    Balance {formatBalance(balance)} TAOT
                  </span>}
                </div>
                <div className="amount-input">
                  <input id="bridge-amount" inputMode="decimal" autoComplete="off" value={amount}
                    onChange={(event) => setAmount(event.target.value)} placeholder="0.00" disabled={busy} />
                  <span><img src={logoUrl} alt="" width="22" height="22" /> TAOT</span>
                </div>
                <div className="quick-fill-row" aria-label="Fill from balance">
                  {percentages.map((percentage) => (
                    <button key={percentage} className="ghost-button" disabled={busy || !balance} type="button"
                      onClick={() => setAmount(formatUnits((balance ?? 0n) * BigInt(percentage) / 100n, TOKEN_DECIMALS))}>
                      {percentage === 100 ? 'Max' : `${percentage}%`}
                    </button>
                  ))}
                </div>
              </div>
              <div className="field">
                <label htmlFor="bridge-recipient">Destination address</label>
                <input id="bridge-recipient" className="recipient-input" placeholder="0x…" autoComplete="off"
                  value={recipient ?? address ?? ''} onChange={(event) => setRecipient(event.target.value)} disabled={busy} />
                {recipient !== null && address && <button className="text-button" type="button" disabled={busy}
                  onClick={() => setRecipient(null)}>Use connected wallet</button>}
              </div>
              <div className="arrival-row">
                <span>You receive on {destination.name}</span>
                <strong>{formatUnits(rawAmount ?? 0n, TOKEN_DECIMALS)} TAOT</strong>
              </div>
              {!relayConfig && <p className="note" role="status">
                {relayUrl ? 'Waiting for the TAOT relay. Transfers are paused while it is unavailable.' : 'The TAOT relay is offline. Transfers are currently paused.'}
              </p>}
              {formError && <p className="error-banner" role="alert">{formError}</p>}
              <button className="primary-button" type="submit" disabled={busy || (isConnected && !wrongNetwork && !relayConfig)}>
                {actionLabel}
              </button>
            </form>
            {request && <StatusPanel
              request={request}
              requestId={requestId}
              relayRecord={relayRecord}
              relayError={relayError}
              phase={phase}
              onRetry={signedRequest ? () => void submitToRelay(signedRequest.message, signedRequest.signature) : undefined}
            />}
          </section>
        </div>
        <footer className="footer">
          <a href="https://buytaot.com/">The America Only Token</a>
          <a href="https://buytaot.com/privacy/">Privacy</a>
        </footer>
      </main>
    </div>
  );
}

function parseAmount(value: string) {
  const trimmed = value.trim();
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(trimmed) || (trimmed.split('.')[1]?.length ?? 0) > TOKEN_DECIMALS) {
    return null;
  }
  return parseUnits(trimmed, TOKEN_DECIMALS);
}

function formatBalance(balance: bigint) {
  const [whole, fraction] = formatUnits(balance, TOKEN_DECIMALS).split('.');
  const visibleFraction = fraction?.slice(0, 6).replace(/0+$/, '');
  if (balance > 0n && whole === '0' && !visibleFraction) return '<0.000001';
  return `${BigInt(whole).toLocaleString('en-US')}${visibleFraction ? `.${visibleFraction}` : ''}`;
}

function errorMessage(error: unknown) {
  if (error instanceof BaseError) return error.shortMessage;
  return error instanceof Error ? error.message : 'The bridge request failed.';
}

export default App;
