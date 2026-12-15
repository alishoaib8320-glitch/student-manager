import { RefreshCw, TriangleAlert } from 'lucide-react';

export default function ErrorState({ message, onRetry }) {
  return (
    <div className="error-state" role="alert">
      <span className="error-state__icon" aria-hidden="true">
        <TriangleAlert size={26} />
      </span>
      <h3 className="error-state__title">Something went wrong</h3>
      <p className="error-state__message">{message || 'An unexpected error occurred.'}</p>
      {onRetry ? (
        <button type="button" className="btn btn--secondary" onClick={onRetry}>
          <RefreshCw size={15} aria-hidden="true" />
          Retry
        </button>
      ) : null}
    </div>
  );
}
