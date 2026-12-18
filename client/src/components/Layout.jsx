import { useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import { getToken } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { user, status, isAuthenticated } = useAuth();
  const location = useLocation();

  if (!getToken()) {
    return <Navigate to="/login?reason=login-required" replace state={{ from: location }} />;
  }
  if (status === 'checking') return null; // ProtectedRoute renders the spinner
  if (!isAuthenticated || !user) {
    return <Navigate to="/login?reason=login-required" replace />;
  }

  return (
    <div className="app-shell">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="app-main">
        <Topbar onMenuClick={() => setSidebarOpen(true)} />
        <main className="app-content" id="main-content">
          <Outlet />
        </main>
        <footer className="app-footer">
          <span>StudentHub</span>
          <span>College information system</span>
        </footer>
      </div>
    </div>
  );
}
