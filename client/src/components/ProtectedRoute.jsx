import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { getToken } from '../api/client';
import { useAuth } from '../context/AuthContext';
import Spinner from './Spinner';

export default function ProtectedRoute({ requireAdmin = false }) {
  const { status, user, isAuthenticated } = useAuth();
  const location = useLocation();
  const hasToken = Boolean(getToken());

  if (!hasToken) {
    return <Navigate to="/login?reason=login-required" replace />;
  }

  if (status === 'checking') {
    return (
      <div className="route-check">
        <Spinner size={26} label="Checking your session" />
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login?reason=login-required" replace />;
  }

  if (requireAdmin && user.role !== 'admin') {
    return <Navigate to="/access-denied" replace state={{ from: location }} />;
  }

  return <Outlet />;
}
