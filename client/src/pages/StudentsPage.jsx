import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Eye,
  Pencil,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import { deleteStudent, exportStudentsCsv, listGrades, listStudents } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import ErrorState from '../components/ErrorState';
import Pagination from '../components/Pagination';
import Badge from '../components/Badge';
import PageHeader from '../components/PageHeader';
import SearchBar from '../components/SearchBar';
import FilterDropdown from '../components/FilterDropdown';
import StatusBadge from '../components/StatusBadge';

const COLUMNS = [
  { key: 'studentId', label: 'Student ID', sortable: false },
  { key: 'name', label: 'Name', sortable: true },
  { key: 'email', label: 'Email', sortable: false },
  { key: 'department', label: 'Department / course', sortable: false },
  { key: 'academicYear', label: 'Academic year', sortable: false },
  { key: 'age', label: 'Age', sortable: true },
  { key: 'grade', label: 'Grade', sortable: false },
  { key: 'status', label: 'Status', sortable: false },
  { key: 'createdAt', label: 'Added', sortable: true },
];

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function TableSkeleton({ rows = 6 }) {
  return (
    <div className="table-wrap" aria-hidden="true">
      <table className="table table--skeleton">
        <tbody>
          {Array.from({ length: rows }).map((_, i) => (
            <tr key={i}>
              {[38, 54, 72, 60, 48, 30, 38, 44, 52, 64].map((width, column) => (
                <td key={column}>
                  <span className="skeleton skeleton--line" style={{ width: `${width}%` }} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function StudentsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const { pushToast } = useToast();
  const isAdmin = user?.role === 'admin';

  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [debouncedSearch, setDebouncedSearch] = useState(() => searchParams.get('search') || '');
  const [grade, setGrade] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [order, setOrder] = useState('desc');
  const [page, setPage] = useState(1);
  const [limit] = useState(10);

  const [grades, setGrades] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [deleting, setDeleting] = useState(null); // student being deleted
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const firstRender = useRef(true);

  // Debounce search (300ms)
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Keep the toolbar in sync with navbar searches (?search=...) and links.
  useEffect(() => {
    setSearch(searchParams.get('search') || '');
  }, [searchParams]);

  // Reset page when filters change
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setPage(1);
  }, [debouncedSearch, grade, sortBy, order]);

  const load = useCallback((signal) => {
    const abortSignal = signal instanceof AbortSignal ? signal : undefined;
    setLoading(true);
    setError(null);
    listStudents({
      search: debouncedSearch,
      grade,
      sortBy,
      order,
      page,
      limit,
    }, { signal: abortSignal })
      .then((res) => setData(res))
      .catch((err) => {
        if (err?.name === 'AbortError') return; // superseded by a newer request
        setError(err?.message || 'Could not load students.');
      })
      .finally(() => {
        if (!abortSignal || !abortSignal.aborted) setLoading(false);
      });
  }, [debouncedSearch, grade, sortBy, order, page, limit]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    listGrades()
      .then((res) => setGrades(res?.grades || []))
      .catch(() => setGrades([]));
  }, []);

  const toggleSort = (key) => {
    if (sortBy === key) {
      setOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setOrder(key === 'name' ? 'asc' : 'desc');
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const blob = await exportStudentsCsv({
        search: debouncedSearch || undefined,
        grade: grade || undefined,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'students.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Revoke lazily so the browser has time to start the download.
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      pushToast('Students exported as CSV.', 'success');
    } catch (err) {
      pushToast(err?.message || 'Export failed.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await deleteStudent(deleting._id);
      pushToast(`“${deleting.name}” deleted.`, 'success');
      setDeleting(null);
      load();
    } catch (err) {
      pushToast(err?.message || 'Could not delete student.', 'error');
    } finally {
      setDeleteBusy(false);
    }
  };

  const students = data?.students || [];
  const pagination = data?.pagination || { page: 1, limit: 10, total: 0, totalPages: 0 };
  const hasFilters = Boolean(debouncedSearch || grade);

  const sortIcon = useMemo(() => {
    return (key) => {
      if (sortBy !== key) return <ArrowDown size={13} className="table__sort-idle" aria-hidden="true" />;
      return order === 'asc' ? (
        <ArrowUp size={13} aria-hidden="true" />
      ) : (
        <ArrowDown size={13} aria-hidden="true" />
      );
    };
  }, [sortBy, order]);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Student registry"
        title="Students"
        description="Search, filter and manage student records. Exports use the current search and grade filter."
        actions={
          isAdmin ? (
            <>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={handleExport}
                disabled={exporting || loading}
                aria-busy={exporting || undefined}
              >
                <Download size={15} aria-hidden="true" />
                {exporting ? 'Exporting…' : 'Export CSV'}
              </button>
              <Link to="/students/new" className="btn btn--primary">
                <Plus size={15} aria-hidden="true" />
                Add Student
              </Link>
            </>
          ) : undefined
        }
      />

      <div className="card card--flush">
        <div className="toolbar">
          <SearchBar
            label="Search students by name or ID"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or student ID…"
          />
          <FilterDropdown
            id="grade-filter"
            label="Filter by grade"
            value={grade}
            onChange={(e) => setGrade(e.target.value)}
          >
            <option value="">All grades</option>
            {grades.map((g) => (
              <option key={g} value={g}>
                Grade {g}
              </option>
            ))}
          </FilterDropdown>
        </div>

        {error ? (
          <div className="card__body">
            <ErrorState message={error} onRetry={load} />
          </div>
        ) : loading && !data ? (
          <TableSkeleton />
        ) : students.length === 0 ? (
          <div className="card__body">
            <EmptyState
              icon={Users}
              title={hasFilters ? 'No students match your filters' : 'No students yet'}
              hint={
                hasFilters
                  ? 'Try a different search term or clear the grade filter.'
                  : isAdmin
                    ? 'Add your first student to get started.'
                    : 'No student records have been added yet.'
              }
              action={
                hasFilters ? (
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={() => {
                      setSearch('');
                      setGrade('');
                    }}
                  >
                    Clear filters
                  </button>
                ) : isAdmin ? (
                  <Link to="/students/new" className="btn btn--primary">
                    <Plus size={15} aria-hidden="true" />
                    Add student
                  </Link>
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    {COLUMNS.map((col) => (
                      <th
                        key={col.key}
                        scope="col"
                        aria-sort={
                          col.sortable && sortBy === col.key
                            ? order === 'asc'
                              ? 'ascending'
                              : 'descending'
                            : col.sortable
                              ? 'none'
                              : undefined
                        }
                      >
                        {col.sortable ? (
                          <button type="button" className="table__sort" onClick={() => toggleSort(col.key)}>
                            {col.label}
                            {sortIcon(col.key)}
                          </button>
                        ) : (
                          col.label
                        )}
                      </th>
                    ))}
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody className={loading ? 'table__body--loading' : ''}>
                  {students.map((student) => (
                    <tr
                      key={student._id}
                      className="table__row"
                      onClick={() => navigate(`/students/${student._id}`)}
                    >
                      <td><span className="table__student-id">{student.admissionInfo?.studentId || '—'}</span></td>
                      <td>
                        <span className="table__name">{student.name}</span>
                      </td>
                      <td className="table__muted">{student.personalInfo?.email || '—'}</td>
                      <td>{student.academicInfo?.department || student.academicInfo?.course || '—'}</td>
                      <td>{student.academicInfo?.academicYear || '—'}</td>
                      <td>{student.age}</td>
                      <td><Badge tone="accent">Grade {student.grade}</Badge></td>
                      <td>
                        <StatusBadge status={student.admissionInfo?.enrollmentStatus} />
                      </td>
                      <td className="table__muted">{formatDate(student.createdAt)}</td>
                      <td>
                        <div className="table__actions" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className="icon-btn icon-btn--sm"
                            aria-label={`View ${student.name}`}
                            title="View"
                            onClick={() => navigate(`/students/${student._id}`)}
                          >
                            <Eye size={15} aria-hidden="true" />
                          </button>
                          {isAdmin ? (
                            <>
                              <button
                                type="button"
                                className="icon-btn icon-btn--sm"
                                aria-label={`Edit ${student.name}`}
                                title="Edit"
                                onClick={() => navigate(`/students/${student._id}/edit`)}
                              >
                                <Pencil size={15} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="icon-btn icon-btn--sm icon-btn--danger"
                                aria-label={`Delete ${student.name}`}
                                title="Delete"
                                onClick={() => setDeleting(student)}
                              >
                                <Trash2 size={15} aria-hidden="true" />
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card__footer">
              <Pagination
                page={pagination.page}
                totalPages={pagination.totalPages}
                total={pagination.total}
                limit={pagination.limit}
                onPageChange={setPage}
              />
            </div>
          </>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete student"
        message={
          deleting
            ? `Are you sure you want to delete “${deleting.name}”? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete"
        loading={deleteBusy}
        onConfirm={confirmDelete}
        onCancel={() => !deleteBusy && setDeleting(null)}
      />
    </div>
  );
}
