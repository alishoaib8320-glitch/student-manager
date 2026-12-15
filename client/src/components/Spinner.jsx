export default function Spinner({ size = 24, label = 'Loading' }) {
  return (
    <div className="spinner-wrap" role="status" aria-label={label}>
      <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />
      <span className="spinner__label">{label}…</span>
    </div>
  );
}
