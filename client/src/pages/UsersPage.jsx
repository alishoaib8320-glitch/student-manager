import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Users as UsersIcon } from 'lucide-react';
import { listUsers } from '../api/client';
import Badge from '../components/Badge';
import EmptyState from '../components/EmptyState';
import ErrorState from '../components/ErrorState';

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function TableSkeleton() {
  return (
    <div className="table-wrap" aria-hidden="true">
      <table className="table table--skeleton">
        <tbody>
          {[0, 1, 2, 3].map((i) => (
            <tr key={i}>
              <td>
                <span className="skeleton skeleton--line" style={{ width: '60%' }} />
              </td>
              <td>
                <span className="skeleton skeleton--line" style={{ width: '80%' }} />
              </td>
              <td>
                <span className="skeleton skeleton--line" style={{ width: '40%' }} />
              </td>
              <td>
                <span className="skeleton skeleton--line" style={{ width: '60%' }} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function UsersPage() {
  const [users, setUsers] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    listUsers()
      .then((res) => setUsers(res?.users || []))
      .catch((err) => setError(err))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (error) {
    if (error.status === 403) {
      return (
        <div className="page">
          <EmptyState
            icon={ShieldCheck}
            title="Admins only"
            hint="This area is restricted to administrators. Your account doesn’t have access."
          />
        </div>
      );
    }
    return (
      <div className="page">
        <ErrorState message={error.message} onRetry={load} />
      </div>
    );
  }

  if (loading && !users) {
    return (
      <div className="page">
        <div className="card card--flush">
          <TableSkeleton />
        </div>
      </div>
    );
  }

  const list = users || [];

  return (
    <div className="page">
      <div className="card card--flush">
        <div className="toolbar">
          <div>
            <h2 className="card__title">Registered users</h2>
            <p className="card__subtitle">{list.length} account{list.length === 1 ? '' : 's'}</p>
          </div>
        </div>

        {list.length === 0 ? (
          <div className="card__body">
            <EmptyState icon={UsersIcon} title="No users" hint="Registered accounts will appear here." />
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Role</th>
                  <th scope="col">Joined</th>
                </tr>
              </thead>
              <tbody>
                {list.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <span className="table__name">{u.name}</span>
                    </td>
                    <td className="table__muted">{u.email}</td>
                    <td>
                      <Badge tone={u.role === 'admin' ? 'accent' : 'neutral'}>{u.role}</Badge>
                    </td>
                    <td className="table__muted">{formatDate(u.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
