import { Search } from 'lucide-react';

export default function SearchBar({ id, label, value, onChange, placeholder }) {
  return (
    <div className="toolbar__search">
      <Search size={15} aria-hidden="true" />
      <input
        id={id}
        className="input toolbar__input"
        type="search"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        aria-label={label}
      />
    </div>
  );
}
