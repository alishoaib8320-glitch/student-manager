import { NavLink } from 'react-router-dom';
import {
  Activity,
  LayoutDashboard,
  UserRound,
  Users,
  GraduationCap,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/students', label: 'Students', icon: GraduationCap },
  { to: '/activity', label: 'Activity', icon: Activity },
  { to: '/profile', label: 'Profile', icon: UserRound },
];

export default function Sidebar({ open, onClose }) {
  const { user } = useAuth();
  const items = user?.role === 'admin'
    ? [...NAV_ITEMS, { to: '/users', label: 'Users', icon: Users }]
    : [{ to: '/profile', label: 'Profile', icon: UserRound }];

  return (
    <>
      <div
        className={`sidebar-overlay${open ? ' is-open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
        tabIndex={-1}
      />
      <aside className={`sidebar${open ? ' sidebar--open' : ''}`} aria-label="Main navigation">
        <div className="sidebar__head">
          <NavLink to={user?.role === 'admin' ? '/' : '/profile'} className="sidebar__logo" onClick={onClose}>
            <span className="sidebar__logo-text">StudentHub</span>
          </NavLink>
          <button
            type="button"
            className="sidebar__close"
            onClick={onClose}
            aria-label="Close navigation menu"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <nav className="sidebar__nav">
          <p className="sidebar__section-label">Sections / Contents</p>
          <ul className="sidebar__list">
            {items.map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  onClick={onClose}
                  className={({ isActive }) =>
                    `sidebar__link${isActive ? ' sidebar__link--active' : ''}`
                  }
                >
                  <Icon size={17} aria-hidden="true" />
                  <span>{label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="sidebar__footer">
          <p>Signed in as</p>
          <p className="sidebar__footer-user">{user ? user.email : '—'}</p>
        </div>
      </aside>
    </>
  );
}
