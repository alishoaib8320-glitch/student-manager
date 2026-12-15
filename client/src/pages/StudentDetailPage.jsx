import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Calendar, Clock, Pencil, Trash2, UserRound } from 'lucide-react';
import { deleteStudent, getStudent } from '../api/client';
import { useToast } from '../context/ToastContext';
import Badge from '../components/Badge';
import ConfirmDialog from '../components/ConfirmDialog';
import ErrorState from '../components/ErrorState';
import EmptyState from '../components/EmptyState';

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function DetailSkeleton() {
  return (
    <div className="detail-page">
      <span className="skeleton skeleton--line" style={{ width: 140 }} />
      <div className="card">
        <div className="detail-hero">
          <span className="skeleton skeleton--circle skeleton--lg" />
          <div className="skeleton-block" style={{ flex: 1 }}>
            <span className="skeleton skeleton--line" style={{ width: '40%', height: 26 }} />
            <span className="skeleton skeleton--line" style={{ width: '25%' }} />
          </div>
        </div>
        <div className="detail-meta">
          {[0, 1, 2].map((i) => (
            <span className="skeleton skeleton--line" key={i} style={{ width: '30%' }} />
          ))}
        </div>
      </div>
    </div>
  );
}

export default function StudentDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    getStudent(id)
      .then((res) => setStudent(res?.student || res))
      .catch((err) => setError(err))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleDelete = async () => {
    setDeleteBusy(true);
    try {
      await deleteStudent(id);
      pushToast(`“${student?.name || 'Student'}” deleted.`, 'success');
      navigate('/students', { replace: true });
    } catch (err) {
      pushToast(err?.message || 'Could not delete student.', 'error');
      setDeleteBusy(false);
      setConfirmOpen(false);
    }
  };

  if (loading) return <DetailSkeleton />;

  if (error) {
    if (error.status === 404 || error.status === 400) {
      return (
        <div className="page">
          <EmptyState
            icon={UserRound}
            title={error.status === 400 ? 'Invalid student' : 'Student not found'}
            hint={
              error.status === 400
                ? 'That student id doesn’t look valid.'
                : 'This student may have been deleted.'
            }
            action={
              <Link to="/students" className="btn btn--primary">
                Back to students
              </Link>
            }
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

  if (!student) {
    return (
      <div className="page">
        <EmptyState
          icon={UserRound}
          title="Student not found"
          hint="This student may have been deleted."
          action={
            <Link to="/students" className="btn btn--primary">
              Back to students
            </Link>
          }
        />
      </div>
    );
  }

  const initials = (student.name || '?')
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <div className="detail-page">
      <button type="button" className="back-link" onClick={() => navigate('/students')}>
        <ArrowLeft size={15} aria-hidden="true" />
        Back to students
      </button>

      <div className="card">
        <div className="detail-hero">
          <span className="avatar avatar--lg" aria-hidden="true">
            {initials}
          </span>
          <div className="detail-hero__info">
            <h2 className="detail-hero__name">{student.name}</h2>
            <div className="detail-hero__badges">
              <Badge tone="accent">Grade {student.grade}</Badge>
              <Badge tone="neutral">Age {student.age}</Badge>
            </div>
          </div>
          <div className="detail-hero__actions">
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => navigate(`/students/${student._id}/edit`)}
            >
              <Pencil size={15} aria-hidden="true" />
              Edit
            </button>
            <button type="button" className="btn btn--danger" onClick={() => setConfirmOpen(true)}>
              <Trash2 size={15} aria-hidden="true" />
              Delete
            </button>
          </div>
        </div>

        <dl className="detail-meta">
          <div className="detail-meta__item">
            <dt>
              <UserRound size={15} aria-hidden="true" /> Age
            </dt>
            <dd>{student.age} years</dd>
          </div>
          <div className="detail-meta__item">
            <dt>
              <Clock size={15} aria-hidden="true" /> Added
            </dt>
            <dd>{formatDate(student.createdAt)}</dd>
          </div>
          <div className="detail-meta__item">
            <dt>
              <Calendar size={15} aria-hidden="true" /> Last updated
            </dt>
            <dd>{formatDate(student.updatedAt)}</dd>
          </div>
        </dl>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Delete student"
        message={`Are you sure you want to delete “${student.name}”? This action cannot be undone.`}
        confirmLabel="Delete"
        loading={deleteBusy}
        onConfirm={handleDelete}
        onCancel={() => !deleteBusy && setConfirmOpen(false)}
      />
    </div>
  );
}
