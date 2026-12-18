import { lazy, Suspense } from 'react';
import { BrowserRouter, Outlet, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { getToken } from './api/client';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import Spinner from './components/Spinner';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const StudentsPage = lazy(() => import('./pages/StudentsPage'));
const StudentDetailPage = lazy(() => import('./pages/StudentDetailPage'));
const StudentFormPage = lazy(() => import('./pages/StudentFormPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const ActivityPage = lazy(() => import('./pages/ActivityPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const AccessDeniedPage = lazy(() => import('./pages/AccessDeniedPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

function RouteLoading() {
  return (
    <div className="route-check">
      <Spinner size={24} label="Loading page" />
    </div>
  );
}

/** 404 route: render inside the app shell when signed in, bare otherwise. */
function NotFoundRoute() {
  const { isAuthenticated } = useAuth();
  if (getToken() && isAuthenticated) return <Layout />;
  return <Outlet />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ThemeProvider>
          <ToastProvider>
            <Suspense fallback={<RouteLoading />}>
              <Routes>
                <Route path="/login" element={<LoginPage />} />

                <Route element={<ProtectedRoute />}>
                  <Route element={<Layout />}>
                    <Route path="/profile" element={<ProfilePage />} />
                    <Route path="/access-denied" element={<AccessDeniedPage />} />

                    <Route element={<ProtectedRoute requireAdmin />}>
                      <Route path="/" element={<DashboardPage />} />
                      <Route path="/students" element={<StudentsPage />} />
                      <Route path="/students/new" element={<StudentFormPage />} />
                      <Route path="/students/:id" element={<StudentDetailPage />} />
                      <Route path="/students/:id/edit" element={<StudentFormPage />} />
                      <Route path="/activity" element={<ActivityPage />} />
                      <Route path="/users" element={<UsersPage />} />
                    </Route>
                  </Route>
                </Route>

                <Route element={<NotFoundRoute />}>
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Routes>
            </Suspense>
          </ToastProvider>
        </ThemeProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
