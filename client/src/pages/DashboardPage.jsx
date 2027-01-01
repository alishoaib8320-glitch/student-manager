import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarPlus,
  GraduationCap,
  Layers,
  Plus,
  Ruler,
  Users,
} from 'lucide-react';
import { getDashboard } from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatCard from '../components/StatCard';
import BarChart from '../components/BarChart';
import LineChart from '../components/LineChart';
import ActivityFeed from '../components/ActivityFeed';
import Badge from '../components/Badge';
import EmptyState from '../components/EmptyState';
import ErrorState from '../components/ErrorState';
import StudentFeature from '../components/StudentFeature';
import ChartCard from '../components/ChartCard';

function currentMonthKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function SkeletonBlock() {
  return (
    <div className="dashboard">
      <div className="stat-grid">
        {[0, 1, 2, 3].map((i) => (
          <div className="stat-card" key={i}>
            <span className="skeleton skeleton--circle" />
            <span className="skeleton-block" style={{ flex: 1 }}>
              <span className="skeleton skeleton--line" style={{ width: '50%' }} />
              <span className="skeleton skeleton--line" style={{ width: '70%' }} />
            </span>
          </div>
        ))}
      </div>
      <div className="dashboard__grid">
        <div className="card">
          <span className="skeleton skeleton--line" style={{ width: '40%' }} />
          <span className="skeleton skeleton--block" style={{ height: 180 }} />
        </div>
        <div className="card">
          <span className="skeleton skeleton--line" style={{ width: '40%' }} />
          <span className="skeleton skeleton--block" style={{ height: 180 }} />
        </div>
        <div className="card">
          <span className="skeleton skeleton--line" style={{ width: '40%' }} />
          <span className="skeleton skeleton--block" style={{ height: 180 }} />
        </div>
        <div className="card">
          <span className="skeleton skeleton--line" style={{ width: '40%' }} />
          <span className="skeleton skeleton--block" style={{ height: 180 }} />
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    getDashboard()
      .then((res) => setData(res))
      .catch((err) => setError(err?.message || 'Could not load the dashboard.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !data) return <SkeletonBlock />;

  if (error) {
    return (
      <div className="page">
        <ErrorState message={error} onRetry={load} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="page">
        <EmptyState
          icon={Layers}
          title="No dashboard data"
          hint="Once students are added, your overview will appear here."
        />
      </div>
    );
  }

  const { totals = {}, gradeDistribution = [], ageDistribution = [], monthlyAdds = [], recentStudents = [], recentActivity = [] } = data;

  const thisMonth = monthlyAdds.find((m) => m.month === currentMonthKey());
  const addedThisMonth =
    typeof totals.addedThisMonth === 'number'
      ? totals.addedThisMonth
      : thisMonth
        ? thisMonth.count
        : 0;
  const avgAge =
    typeof totals.avgAge === 'number'
      ? Number.isInteger(totals.avgAge)
        ? totals.avgAge
        : totals.avgAge.toFixed(1)
      : 0;

  return (
    <div className="page page--dashboard">
      <StudentFeature students={recentStudents} total={totals.students ?? recentStudents.length} />

      <section className="dashboard-header">
        <div className="dashboard-header__text">
          <h1 className="dashboard-header__title">Dashboard</h1>
          <p className="dashboard-header__subtitle">
            Overview of your students and institute activity
          </p>
        </div>
        <div className="dashboard-header__actions">
          {isAdmin ? (
            <Link to="/students/new" className="btn btn--primary">
              <Plus size={15} aria-hidden="true" /> Add Student
            </Link>
          ) : null}
        </div>
      </section>

      <section className="stat-grid" aria-label="Key statistics">
        <StatCard icon={Users} label="Total students" value={totals.students ?? 0} accent="accent" />
        <StatCard icon={Ruler} label="Average age" value={avgAge} accent="blue" />
        <StatCard icon={GraduationCap} label="Distinct grades" value={totals.grades ?? 0} accent="success" />
        <StatCard icon={CalendarPlus} label="Added this month" value={addedThisMonth} accent="warning" />
      </section>

      <section className="dashboard__grid">
        <ChartCard title="Grade distribution" subtitle="Students per grade level">
          {gradeDistribution.length ? (
            <BarChart data={gradeDistribution} />
          ) : (
            <EmptyState
              icon={GraduationCap}
              title="No grades yet"
              hint="Add students to see how they are distributed across grades."
            />
          )}
        </ChartCard>

        <ChartCard title="Students added" subtitle="Monthly admissions — last 6 months">
          {monthlyAdds.length ? (
            <LineChart data={monthlyAdds} />
          ) : (
            <EmptyState
              icon={CalendarPlus}
              title="No monthly data"
              hint="New students will be charted here over time."
            />
          )}
        </ChartCard>
      </section>

      <section className="dashboard__grid dashboard__grid--secondary">
        <ChartCard title="Age distribution" subtitle="How ages group across your students">
          {ageDistribution.length ? (
            <ul className="age-dist">
              {ageDistribution.map((bucket) => {
                const total = ageDistribution.reduce((sum, b) => sum + (b.count || 0), 0) || 1;
                const pct = Math.round(((bucket.count || 0) / total) * 100);
                return (
                  <li className="age-dist__row" key={bucket.label}>
                    <span className="age-dist__label">{bucket.label}</span>
                    <span className="age-dist__bar" aria-hidden="true">
                      <span className="age-dist__fill" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="age-dist__count">
                      {bucket.count} <span className="age-dist__pct">({pct}%)</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState icon={Ruler} title="No age data" hint="Age buckets appear once students exist." />
          )}
        </ChartCard>

        <div className="card">
          <header className="card__header">
            <div>
              <h2 className="card__title">Recently added</h2>
              <p className="card__subtitle">Newest students first</p>
            </div>
            <Link className="card__link" to="/students">
              View all
            </Link>
          </header>
          <div className="card__body">
            {recentStudents.length ? (
              <ul className="recent-list">
                {recentStudents.map((student) => (
                  <li key={student._id}>
                    <Link className="recent-list__item" to={`/students/${student._id}`}>
                      <span className="avatar avatar--sm" aria-hidden="true">
                        {(student.name || '?')
                          .split(/\s+/)
                          .map((p) => p[0])
                          .filter(Boolean)
                          .slice(0, 2)
                          .join('')
                          .toUpperCase()}
                      </span>
                      <span className="recent-list__info">
                        <span className="recent-list__name">{student.name}</span>
                        <span className="recent-list__meta">
                          Age {student.age} ·{' '}
                          <Badge tone="accent">Grade {student.grade}</Badge>
                        </span>
                      </span>
                      <ArrowRight size={15} className="recent-list__chevron" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={Users}
                title="No students yet"
                hint={isAdmin ? 'Add your first student to get started.' : 'No student records have been added yet.'}
                action={
                  isAdmin ? (
                    <Link to="/students/new" className="btn btn--primary">
                      <Plus size={15} aria-hidden="true" />
                      Add Student
                    </Link>
                  ) : undefined
                }
              />
            )}
          </div>
        </div>
      </section>

      {isAdmin ? (
        <>
          <section className="card">
            <header className="card__header">
              <div>
                <h2 className="card__title">Recent activity</h2>
                <p className="card__subtitle">Latest actions across the system</p>
              </div>
              <Link className="card__link" to="/activity">
                View all
              </Link>
            </header>
            <div className="card__body">
              {recentActivity.length ? (
                <ActivityFeed items={recentActivity} />
              ) : (
                <EmptyState
                  icon={CalendarPlus}
                  title="No activity yet"
                  hint="Actions like logins and student changes will show up here."
                />
              )}
            </div>
          </section>

          <section className="card">
            <header className="card__header">
              <div>
                <h2 className="card__title">Attendance &amp; fees</h2>
                <p className="card__subtitle">These modules are not connected yet</p>
              </div>
              <Badge tone="warning">Not connected yet</Badge>
            </header>
            <div className="card__body">
              <p className="card__subtitle" style={{ marginTop: 0 }}>
                Attendance tracking and fee collection have no backend module yet, so no figures are
                shown here. Open a module page to see its current status.
              </p>
              <div className="dash-modules__links" style={{ marginTop: 12 }}>
                <Link className="btn btn--secondary" to="/attendance">Open attendance</Link>
                <Link className="btn btn--secondary" to="/fees">Open fees</Link>
                <Link className="btn btn--secondary" to="/reports">Open reports</Link>
              </div>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}