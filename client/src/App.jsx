import { BrowserRouter, Outlet, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { getToken } from './api/client';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import StudentsPage from './pages/StudentsPage';
import StudentDetailPage from './pages/StudentDetailPage';
import StudentFormPage from './pages/StudentFormPage';
import ProfilePage from './pages/ProfilePage';
import ActivityPage from './pages/ActivityPage';
import UsersPage from './pages/UsersPage';
import NotFoundPage from './pages/NotFoundPage';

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
            <Routes>
              <Route path="/login" element={<LoginPage />} />

              <Route element={<ProtectedRoute />}>
                <Route element={<Layout />}>
                  <Route path="/" element={<DashboardPage />} />
                  <Route path="/students" element={<StudentsPage />} />
                  <Route path="/students/new" element={<StudentFormPage />} />
                  <Route path="/students/:id" element={<StudentDetailPage />} />
                  <Route path="/students/:id/edit" element={<StudentFormPage />} />
                  <Route path="/profile" element={<ProfilePage />} />
                  <Route path="/activity" element={<ActivityPage />} />
                  <Route element={<ProtectedRoute requireAdmin />}>
                    <Route path="/users" element={<UsersPage />} />
                  </Route>
                </Route>
              </Route>

              <Route element={<NotFoundRoute />}>
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </ToastProvider>
        </ThemeProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
