export default function FilterDropdown({ id, label, value, onChange, children }) {
  return (
    <div className="toolbar__filter">
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <select id={id} className="input select" value={value} onChange={onChange}>
        {children}
      </select>
    </div>
  );
}
