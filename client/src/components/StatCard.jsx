export default function StatCard({ icon: Icon, label, value, accent = 'accent' }) {
  return (
    <div className={`stat-card stat-card--${accent}`}>
      <span className="stat-card__icon" aria-hidden="true">
        {Icon ? <Icon size={18} /> : null}
      </span>
      <div className="stat-card__body">
        <p className="stat-card__value">{value}</p>
        <p className="stat-card__label">{label}</p>
      </div>
    </div>
  );
}
