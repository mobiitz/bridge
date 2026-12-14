import { formatUnits } from 'viem';
import { baseNetwork, robinhoodNetwork, TOKEN_DECIMALS } from '../../shared/bridge.js';
import {
  getExplorerTxUrl,
  shortAddress,
  type BridgePhase,
  type BridgeRequestMessage,
  type RelayStatusRecord,
} from '../lib/bridge';

type StatusPanelProps = {
  phase: BridgePhase;
  request: BridgeRequestMessage;
  requestId?: string;
  relayError: string;
  relayRecord: RelayStatusRecord | null;
  onRetry?: () => void;
};

const phaseLabels: Record<BridgePhase, string> = {
  idle: 'Transfer status',
  confirming_approval: 'Waiting for approval',
  awaiting_signature: 'Waiting for your signature',
  submitting_request: 'Submitting transfer',
  relay_processing: 'Transfer in progress',
  completed: 'Transfer delivered',
  failed: 'Transfer needs attention',
};

export function StatusPanel({ phase, request, requestId, relayError, relayRecord, onRetry }: StatusPanelProps) {
  const sourceId = Number(request.sourceChainId);
  const destinationId = Number(request.destinationChainId);
  const [source, destination] = sourceId === baseNetwork.id
    ? [baseNetwork, robinhoodNetwork] : [robinhoodNetwork, baseNetwork];
  const status = relayRecord?.status;
  const complete = status === 'completed';
  const burnConfirmed = complete || status === 'burn_confirmed' || status === 'mint_submitted' || status === 'failed_mint';
  const steps = [
    { label: 'Authorize transfer', done: Boolean(requestId) },
    { label: `Burn on ${source.name}`, done: burnConfirmed },
    { label: `Deliver on ${destination.name}`, done: complete },
  ];
  const activeStep = steps.findIndex((step) => !step.done);

  return (
    <section className="status-panel" aria-label="Transfer status">
      <div className="status-heading">
        <h3 role="status">{phaseLabels[phase]}</h3>
        <strong>{formatUnits(request.amount, TOKEN_DECIMALS)} TAOT</strong>
      </div>
      <ol className="progress-steps">
        {steps.map(({ label, done }, index) => (
          <li key={label} className={done ? 'complete' : ''} aria-current={index === activeStep ? 'step' : undefined}>
            <span className="step-mark" aria-hidden="true">{done ? '✓' : ''}</span>
            {label}
          </li>
        ))}
      </ol>
      <div className="transfer-details">
        <span title={request.recipient}>Recipient {shortAddress(request.recipient)}</span>
        {requestId && <span title={requestId}>Request {shortAddress(requestId)}</span>}
      </div>
      <div className="explorer-links">
        {relayRecord?.burnTxHash && <a href={getExplorerTxUrl(sourceId, relayRecord.burnTxHash)} target="_blank" rel="noreferrer">View burn transaction ↗</a>}
        {relayRecord?.mintTxHash && <a href={getExplorerTxUrl(destinationId, relayRecord.mintTxHash)} target="_blank" rel="noreferrer">View mint transaction ↗</a>}
      </div>
      {(relayError || relayRecord?.error) && <p className="error-banner" role="alert">{relayError || relayRecord?.error}</p>}
      {onRetry && phase === 'failed' && (
        <button className="ghost-button" type="button" onClick={onRetry}>Retry signed request</button>
      )}
    </section>
  );
}
