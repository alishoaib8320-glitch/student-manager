import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, LogOut, Menu, Moon, Sun, UserRound } from 'lucide-react';
import { NAV_ITEMS } from './Sidebar';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

function pageTitle(pathname) {
  if (pathname === '/') return 'Dashboard';
  if (pathname === '/students') return 'Students';
  if (pathname === '/students/new') return 'New student';
  if (/^\/students\/[^/]+\/edit$/.test(pathname)) return 'Edit student';
  if (/^\/students\/[^/]+$/.test(pathname)) return 'Student details';
  if (pathname === '/profile') return 'Profile';
  if (pathname === '/activity') return 'Activity';
  if (pathname === '/users') return 'Users';
  return 'Student Manager';
}

export default function Topbar({ onMenuClick }) {
  const { user, logout } = useAuth();
  const navItems = user?.role === 'admin'
    ? [...NAV_ITEMS, { to: '/users', label: 'Users', end: false }]
    : [{ to: '/profile', label: 'Profile', end: false }];
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onClick = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const initials = (user?.name || user?.email || '?')
    .split(/\s+/)
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const handleLogout = () => {
    setMenuOpen(false);
    logout();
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
        <Link className="topbar__brand" to={user?.role === 'admin' ? '/' : '/profile'}>StudentHub</Link>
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
              <button
                type="button"
                className="user-menu__item user-menu__item--danger"
                onClick={handleLogout}
                role="menuitem"
              >
                <LogOut size={15} aria-hidden="true" />
                Log out
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
