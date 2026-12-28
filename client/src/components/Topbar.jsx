import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronDown,
  GraduationCap,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  Sun,
  UserRound,
} from 'lucide-react';
import { primaryNavItemsFor } from './Sidebar';
import { relativeTime } from './ActivityFeed';
import { listActivity } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const PAGE_TITLES = {
  '/': 'Dashboard',
  '/departments': 'Departments',
  '/academics': 'Academics',
  '/attendance': 'Attendance',
  '/fees': 'Fees',
  '/reports': 'Reports',
  '/courses': 'Courses',
  '/academic-years': 'Academic years',
  '/semesters': 'Semesters',
  '/subjects': 'Subjects',
  '/results': 'Results',
  '/settings': 'Settings',
};

function pageTitle(pathname) {
  if (PAGE_TITLES[pathname]) return PAGE_TITLES[pathname];
  if (pathname === '/students') return 'Students';
  if (pathname === '/students/new') return 'New student';
  if (/^\/students\/[^/]+\/edit$/.test(pathname)) return 'Edit student';
  if (/^\/students\/[^/]+$/.test(pathname)) return 'Student details';
  if (pathname === '/profile') return 'Profile';
  if (pathname === '/activity') return 'Activity';
  if (pathname === '/users') return 'Users';
  return 'StudentHub';
}

export default function Topbar({ onMenuClick }) {
  const { user, logout, logoutAll } = useAuth();
  const isAdmin = user?.role === 'admin';
  const navItems = primaryNavItemsFor(user?.role);
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [notifItems, setNotifItems] = useState([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifError, setNotifError] = useState(null);
  const menuRef = useRef(null);
  const notifRef = useRef(null);

  useEffect(() => {
    setMenuOpen(false);
    setNotifOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen && !notifOpen) return undefined;
    const onClick = (event) => {
      if (menuOpen && menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
      if (notifOpen && notifRef.current && !notifRef.current.contains(event.target)) setNotifOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
      return undefined;
    };
  }, [menuOpen, notifOpen]);

  const loadNotifications = useCallback(() => {
    setNotifLoading(true);
    setNotifError(null);
    listActivity({ page: 1, limit: 5 })
      .then((res) => setNotifItems(res?.items || []))
      .catch((err) => setNotifError(err?.message || 'Could not load notifications.'))
      .finally(() => setNotifLoading(false));
  }, []);

  const toggleNotifications = () => {
    setMenuOpen(false);
    setNotifOpen((open) => {
      if (!open) loadNotifications();
      return !open;
    });
  };

  const submitSearch = (event) => {
    event.preventDefault();
    const term = query.trim();
    navigate(term ? `/students?search=${encodeURIComponent(term)}` : '/students');
  };

  const initials = (user?.name || user?.email || '?')
    .split(/\s+/)
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
    navigate('/login', { replace: true });
  };

  const handleLogoutAll = async () => {
    setMenuOpen(false);
    await logoutAll();
    navigate('/login', { replace: true });
  };

  return (
    <header className="topbar">
      <div className="topbar__left">
        <button
          type="button"
          className="topbar__menu-btn"
          onClick={onMenuClick}
          aria-label="Open navigation menu"
        >
          <Menu size={18} aria-hidden="true" />
        </button>
        <Link className="topbar__brand" to="/">
          <span className="topbar__logo-mark" aria-hidden="true">
            <GraduationCap size={17} />
          </span>
          <span className="topbar__brand-text">
            <span className="topbar__brand-name">StudentHub</span>
            {user?.instituteName ? <span className="topbar__institute">{user.instituteName}</span> : null}
          </span>
        </Link>
      </div>

      <nav className="topbar__nav" aria-label="Primary navigation">
        {navItems.map(({ to, label, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => `topbar__link${isActive ? ' is-active' : ''}`}
          >
            {label}
          </NavLink>
        ))}
      </nav>

      <h1 className="sr-only">{pageTitle(location.pathname)}</h1>

      <div className="topbar__right">
        {isAdmin ? (
          <>
            <form className="topbar__search" onSubmit={submitSearch} role="search">
              <Search size={15} aria-hidden="true" />
              <input
                className="topbar__search-input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search students"
                aria-label="Search students"
              />
            </form>

            <div className="topbar__notif" ref={notifRef}>
              <button
                type="button"
                className="icon-btn"
                onClick={toggleNotifications}
                aria-haspopup="true"
                aria-expanded={notifOpen}
                aria-label="Notifications"
              >
                <Bell size={17} aria-hidden="true" />
              </button>

              {notifOpen ? (
                <div className="notif-panel" role="menu" aria-label="Notifications">
                  <div className="notif-panel__head">
                    <div>
                      <p className="notif-panel__title">Notifications</p>
                      <p className="notif-panel__sub">Latest system activity</p>
                    </div>
                    <Link className="notif-panel__link" to="/activity" onClick={() => setNotifOpen(false)}>
                      View all
                    </Link>
                  </div>
                  {notifLoading ? (
                    <p className="notif-panel__state">Loading notifications…</p>
                  ) : notifError ? (
                    <p className="notif-panel__state" role="alert">{notifError}</p>
                  ) : notifItems.length ? (
                    <ul className="notif-panel__list">
                      {notifItems.map((item) => (
                        <li key={item._id || `${item.action}-${item.createdAt}`}>
                          <p className="notif-panel__desc">{item.description || item.action}</p>
                          <p className="notif-panel__meta">{relativeTime(item.createdAt)}</p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="notif-panel__state">No notifications yet. Activity will appear here.</p>
                  )}
                </div>
              ) : null}
            </div>
          </>
        ) : null}

        <button
          type="button"
          className="icon-btn"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
        >
          {theme === 'dark' ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
        </button>

        <div className="topbar__user" ref={menuRef}>
          <button
            type="button"
            className="user-chip"
            onClick={() => setMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Account menu"
          >
            <span className="avatar" aria-hidden="true">
              {initials}
            </span>
            <span className="user-chip__name">{user?.name || user?.email || ''}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </button>

          {menuOpen ? (
            <div className="user-menu" role="menu">
              <div className="user-menu__head">
                <p className="user-menu__name">{user?.name}</p>
                <p className="user-menu__email">{user?.email}</p>
                <span className={`badge badge--${user?.role === 'admin' ? 'accent' : 'neutral'}`}>
                  {user?.role}
                </span>
              </div>
              <Link className="user-menu__item" to="/profile" role="menuitem">
                <UserRound size={15} aria-hidden="true" />
                Profile
              </Link>
              <Link className="user-menu__item" to="/settings" role="menuitem">
                <Settings size={15} aria-hidden="true" />
                Settings
              </Link>
              <button
                type="button"
                className="user-menu__item user-menu__item--danger"
                onClick={handleLogout}
                role="menuitem"
              >
                <LogOut size={15} aria-hidden="true" />
                Log out
              </button>
              <button
                type="button"
                className="user-menu__item"
                onClick={handleLogoutAll}
                role="menuitem"
              >
                <LogOut size={15} aria-hidden="true" />
                Log out everywhere
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
