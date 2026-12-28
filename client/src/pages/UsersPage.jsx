import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Users as UsersIcon } from 'lucide-react';
import { listUsers } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Badge from '../components/Badge';
import EmptyState from '../components/EmptyState';
import ErrorState from '../components/ErrorState';
import FormField from '../components/FormField';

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
  const { user, updateInstitute } = useAuth();
  const { pushToast } = useToast();
  const [users, setUsers] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [instituteName, setInstituteName] = useState('');
  const [instituteError, setInstituteError] = useState(null);
  const [savingInstitute, setSavingInstitute] = useState(false);

  useEffect(() => {
    setInstituteName(user?.instituteName || '');
  }, [user?.instituteName]);

  const saveInstitute = async (event) => {
    event.preventDefault();
    const name = instituteName.trim();
    if (name.length < 2 || name.length > 120) {
      setInstituteError('Institute name must be 2–120 characters.');
      return;
    }
    setInstituteError(null);
    setSavingInstitute(true);
    try {
      await updateInstitute(name);
      pushToast('Institute updated.', 'success');
    } catch (err) {
      pushToast(err?.message || 'Could not update your institute.', 'error');
    } finally {
      setSavingInstitute(false);
    }
  };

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
      {user?.instituteName ? (
        <div className="card">
          <div className="card__body">
            <h2 className="card__title">Your institute</h2>
            <p className="card__subtitle">
              {user.instituteName}
              {user.instituteCode ? (
                <>
                  {' '}· Invite code: <code className="institute-code">{user.instituteCode}</code>
                </>
              ) : null}
            </p>
            <p className="card__subtitle">
              Share the invite code so others can join this institute when they create an account. Only members of your institute appear below.
            </p>
            <form className="institute-rename-form" onSubmit={saveInstitute} noValidate>
              <FormField label="Institute name" id="institute-name" error={instituteError}>
                {({ id, describedBy, invalid }) => (
                  <input
                    className={`input${invalid ? ' input--invalid' : ''}`}
                    id={id}
                    name="instituteName"
                    type="text"
                    value={instituteName}
                    onChange={(event) => {
                      setInstituteName(event.target.value);
                      if (instituteError) setInstituteError(null);
                    }}
                    aria-describedby={describedBy}
                    aria-invalid={invalid || undefined}
                    disabled={savingInstitute}
                  />
                )}
              </FormField>
              <button
                type="submit"
                className="btn btn--secondary"
                disabled={savingInstitute}
                aria-busy={savingInstitute || undefined}
              >
                {savingInstitute ? 'Saving…' : 'Save name'}
              </button>
            </form>
          </div>
        </div>
      ) : null}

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
