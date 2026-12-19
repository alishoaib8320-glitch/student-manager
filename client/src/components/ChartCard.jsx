export default function ChartCard({ title, subtitle, action, children, className = '' }) {
  return (
    <section className={`card chart-card ${className}`.trim()}>
      <header className="card__header">
        <div>
          <h2 className="card__title">{title}</h2>
          {subtitle ? <p className="card__subtitle">{subtitle}</p> : null}
        </div>
        {action}
      </header>
      <div className="card__body">{children}</div>
    </section>
  );
}
