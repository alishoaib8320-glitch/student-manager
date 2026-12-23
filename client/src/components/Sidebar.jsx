import { NavLink } from 'react-router-dom';
import {
  Activity,
  BookOpen,
  Building2,
  CalendarDays,
  FileText,
  LayoutDashboard,
  UserRound,
  Users,
  GraduationCap,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

/** Primary administrator navigation shown in the horizontal navbar. */
export const PRIMARY_NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/students', label: 'Students', icon: GraduationCap },
  { to: '/departments', label: 'Departments', icon: Building2 },
  { to: '/academics', label: 'Academics', icon: BookOpen },
  { to: '/attendance', label: 'Attendance', icon: CalendarDays },
  { to: '/fees', label: 'Fees', icon: Wallet },
  { to: '/reports', label: 'Reports', icon: FileText },
];

/** Full administrator navigation used by the mobile drawer. */
export const NAV_ITEMS = [
  ...PRIMARY_NAV_ITEMS,
  { to: '/activity', label: 'Activity', icon: Activity },
  { to: '/users', label: 'Users', icon: Users },
  { to: '/profile', label: 'Profile', icon: UserRound },
];

/** Members get a read-only slice of the nav: view students, stats and
 *  reports; every mutating module stays administrator-only. */
const MEMBER_NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/students', label: 'Students', icon: GraduationCap },
  { to: '/reports', label: 'Reports', icon: FileText },
  { to: '/profile', label: 'Profile', icon: UserRound },
];

/** Mobile-drawer links for a role. Student data is administrator-only. */
export function navItemsFor(role) {
  if (role === 'admin') return NAV_ITEMS;
  return MEMBER_NAV_ITEMS;
}

/** Horizontal navbar links for a role. */
export function primaryNavItemsFor(role) {
  if (role === 'admin') return PRIMARY_NAV_ITEMS;
  return MEMBER_NAV_ITEMS;
}

export default function Sidebar({ open, onClose }) {
  const { user } = useAuth();
  const items = navItemsFor(user?.role);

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
          <NavLink to="/" className="sidebar__logo" onClick={onClose}>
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
