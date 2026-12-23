import { lazy, Suspense, useRef } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import Lenis from 'lenis';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { getToken } from './api/client';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import ShaderBackground from './components/ShaderBackground';
import Spinner from './components/Spinner';
import useCardTilt from './hooks/useCardTilt';

gsap.registerPlugin(ScrollTrigger, useGSAP);

const LoginPage = lazy(() => import('./pages/LoginPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const StudentsPage = lazy(() => import('./pages/StudentsPage'));
const StudentDetailPage = lazy(() => import('./pages/StudentDetailPage'));
const StudentFormPage = lazy(() => import('./pages/StudentFormPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const ActivityPage = lazy(() => import('./pages/ActivityPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const DepartmentsPage = lazy(() => import('./pages/DepartmentsPage'));
const AcademicsPage = lazy(() => import('./pages/AcademicsPage'));
const CoursesPage = lazy(() => import('./pages/CoursesPage'));
const AcademicYearsPage = lazy(() => import('./pages/AcademicYearsPage'));
const SemestersPage = lazy(() => import('./pages/SemestersPage'));
const SubjectsPage = lazy(() => import('./pages/SubjectsPage'));
const ResultsPage = lazy(() => import('./pages/ResultsPage'));
const AttendancePage = lazy(() => import('./pages/AttendancePage'));
const FeesPage = lazy(() => import('./pages/FeesPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const AccessDeniedPage = lazy(() => import('./pages/AccessDeniedPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

function RouteLoading() {
  return (
    <div className="route-check">
      <Spinner size={24} label="Loading page" />
    </div>
  );
}

/** Role-aware home: the dashboard is view-only for every signed-in role. */
function HomeRoute() {
  return <DashboardPage />;
}

/** 404 route: render inside the app shell when signed in, bare otherwise. */
function NotFoundRoute() {
  const { isAuthenticated } = useAuth();
  if (getToken() && isAuthenticated) return <Layout />;
  return <Outlet />;
}

export default function App() {
  const scrollProgressRef = useRef(0);
  const velocityRef = useRef(0);
  const reducedMotionRef = useRef(false);

  useCardTilt();

  useGSAP(() => {
    const mm = gsap.matchMedia();

    mm.add('(prefers-reduced-motion: reduce)', () => {
      reducedMotionRef.current = true;
      scrollProgressRef.current = 0;
      velocityRef.current = 0;
    });

    mm.add('(prefers-reduced-motion: no-preference)', () => {
      reducedMotionRef.current = false;
      const lenis = new Lenis({ smoothWheel: true });

      lenis.on('scroll', (e) => {
        scrollProgressRef.current = e.progress ?? 0;
        velocityRef.current = e.velocity ?? 0;
        ScrollTrigger.update();
      });

      const tick = (time) => {
        lenis.raf(time * 1000);
      };
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);

      return () => {
        gsap.ticker.remove(tick);
        lenis.destroy();
      };
    });

    return () => mm.revert();
  }, []);

  return (
    <BrowserRouter>
      <AuthProvider>
        <ThemeProvider>
          <ToastProvider>
            <ShaderBackground
              scrollProgressRef={scrollProgressRef}
              velocityRef={velocityRef}
              reducedMotionRef={reducedMotionRef}
            />
            <div className="app-content-layer">
              <Suspense fallback={<RouteLoading />}>
              <Routes>
                <Route path="/login" element={<LoginPage />} />

                <Route element={<ProtectedRoute />}>
                  <Route element={<Layout />}>
                    <Route path="/" element={<HomeRoute />} />
                    <Route path="/profile" element={<ProfilePage />} />
                    <Route path="/settings" element={<Navigate to="/profile" replace />} />
                    <Route path="/access-denied" element={<AccessDeniedPage />} />

                    {/* Viewing is open to every signed-in role; only the
                        create/edit routes below stay administrator-only. */}
                    <Route path="/students" element={<StudentsPage />} />
                    <Route path="/students/:id" element={<StudentDetailPage />} />
                    <Route path="/reports" element={<ReportsPage />} />

                    <Route element={<ProtectedRoute requireAdmin />}>
                      <Route path="/students/new" element={<StudentFormPage />} />
                      <Route path="/students/:id/edit" element={<StudentFormPage />} />
                      <Route path="/departments" element={<DepartmentsPage />} />
                      <Route path="/academics" element={<AcademicsPage />} />
                      <Route path="/courses" element={<CoursesPage />} />
                      <Route path="/academic-years" element={<AcademicYearsPage />} />
                      <Route path="/semesters" element={<SemestersPage />} />
                      <Route path="/subjects" element={<SubjectsPage />} />
                      <Route path="/results" element={<ResultsPage />} />
                      <Route path="/attendance" element={<AttendancePage />} />
                      <Route path="/fees" element={<FeesPage />} />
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
            </div>
          </ToastProvider>
        </ThemeProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
