import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  Calendar,
  CalendarCheck,
  Clock,
  CreditCard,
  FolderOpen,
  Pencil,
  Trash2,
  UserRound,
} from 'lucide-react';
import { deleteStudent, getStudent } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Badge from '../components/Badge';
import StatusBadge from '../components/StatusBadge';
import ConfirmDialog from '../components/ConfirmDialog';
import ErrorState from '../components/ErrorState';
import EmptyState from '../components/EmptyState';

const PROFILE_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'personal', label: 'Personal' },
  { id: 'guardian', label: 'Guardian' },
  { id: 'admission', label: 'Admission' },
  { id: 'academic', label: 'Academic' },
  { id: 'results', label: 'Results' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'fees', label: 'Fees' },
  { id: 'documents', label: 'Documents' },
];

const PLACEHOLDER_TABS = {
  results: {
    icon: Award,
    title: 'Results are not connected yet',
    hint: 'Semester results, marks, SGPA and CGPA will appear here once the results module is connected. No result data is stored for this student yet.',
  },
  attendance: {
    icon: CalendarCheck,
    title: 'Attendance is not connected yet',
    hint: 'Attendance records will appear here once the attendance module is connected. No attendance data is stored for this student yet.',
  },
  fees: {
    icon: CreditCard,
    title: 'Fee details are not connected yet',
    hint: 'Fee records will appear here once the fees module is connected. No fee data is stored for this student yet.',
  },
  documents: {
    icon: FolderOpen,
    title: 'Documents are not connected yet',
    hint: 'Uploaded documents will appear here once the documents module is connected. No documents are stored for this student yet.',
  },
};

function formatDateTime(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function formatDate(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

function display(value) {
  if (value === undefined || value === null || value === '') return '—';
  return String(value);
}

function ProfileFields({ fields }) {
  return (
    <dl className="student-profile-fields">
      {fields.map(({ label, value }) => (
        <div className="student-profile-fields__item" key={label}>
          <dt>{label}</dt>
          <dd>{display(value)}</dd>
        </div>
      ))}
    </dl>
  );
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
          {[0, 1, 2].map((i) => <span className="skeleton skeleton--line" key={i} style={{ width: '30%' }} />)}
        </div>
      </div>
    </div>
  );
}

export default function StudentDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { pushToast } = useToast();
  const isAdmin = user?.role === 'admin';

  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  const [photoFailed, setPhotoFailed] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    getStudent(id)
      .then((res) => setStudent(res?.student || res))
      .catch((err) => setError(err))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    setActiveTab('overview');
    setPhotoFailed(false);
    load();
  }, [id, load]);

  const handleDelete = async () => {
    setDeleteBusy(true);
    try {
      await deleteStudent(id);
      pushToast(`"${student?.name || 'Student'}" deleted.`, 'success');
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
            hint={error.status === 400 ? 'That student id doesn’t look valid.' : 'This student may have been deleted.'}
            action={<Link to="/students" className="btn btn--primary">Back to students</Link>}
          />
        </div>
      );
    }
    return <div className="page"><ErrorState message={error.message} onRetry={load} /></div>;
  }

  if (!student) {
    return (
      <div className="page">
        <EmptyState icon={UserRound} title="Student not found" hint="This student may have been deleted." action={<Link to="/students" className="btn btn--primary">Back to students</Link>} />
      </div>
    );
  }

  const personal = student.personalInfo || {};
  const guardian = student.guardianInfo || {};
  const admission = student.admissionInfo || {};
  const academic = student.academicInfo || {};
  const initials = (student.name || '?').split(/\s+/).map((part) => part[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
  const hasPhoto = Boolean(personal.profilePhotoUrl && !photoFailed);

  const tabFields = {
    overview: [
      { label: 'Student ID', value: admission.studentId },
      { label: 'Enrollment status', value: admission.enrollmentStatus?.replaceAll('_', ' ') },
      { label: 'Department', value: academic.department },
      { label: 'Degree / course', value: [academic.degree, academic.course].filter(Boolean).join(' · ') },
      { label: 'Year of study', value: academic.yearOfStudy },
      { label: 'Semester / term', value: academic.currentSemester },
    ],
    personal: [
      { label: 'Date of birth', value: formatDate(personal.dateOfBirth) },
      { label: 'Gender', value: personal.gender },
      { label: 'Blood group', value: personal.bloodGroup },
      { label: 'Student email', value: personal.email },
      { label: 'Phone', value: personal.phone },
      { label: 'Address', value: personal.address },
      { label: 'City', value: personal.city },
      { label: 'State / province', value: personal.state },
      { label: 'Postal code', value: personal.postalCode },
    ],
    guardian: [
      { label: 'Guardian name', value: guardian.name },
      { label: 'Relationship', value: guardian.relationship },
      { label: 'Phone', value: guardian.phone },
      { label: 'Email', value: guardian.email },
      { label: 'Occupation', value: guardian.occupation },
    ],
    admission: [
      { label: 'Student ID', value: admission.studentId },
      { label: 'Roll number', value: admission.rollNumber },
      { label: 'Registration number', value: admission.registrationNumber },
      { label: 'Admission date', value: formatDate(admission.admissionDate) },
      { label: 'Admission type', value: admission.admissionType },
      { label: 'Enrollment status', value: admission.enrollmentStatus?.replaceAll('_', ' ') },
    ],
    academic: [
      { label: 'Department', value: academic.department },
      { label: 'Degree', value: academic.degree },
      { label: 'Course / program', value: academic.course },
      { label: 'Specialization', value: academic.specialization },
      { label: 'Admission batch', value: academic.admissionBatch },
      { label: 'Academic year', value: academic.academicYear },
      { label: 'Year of study', value: academic.yearOfStudy },
      { label: 'Current semester / term', value: academic.currentSemester },
      { label: 'Section', value: academic.section },
      { label: 'Faculty / class advisor', value: academic.advisor },
    ],
  };

  const selectTab = (nextTab) => {
    setActiveTab(nextTab);
    document.getElementById(`student-profile-tab-${nextTab}`)?.focus();
  };

  return (
    <div className="detail-page student-profile-page">
      <button type="button" className="back-link" onClick={() => navigate('/students')}>
        <ArrowLeft size={15} aria-hidden="true" /> Back to students
      </button>

      <section className="card student-profile-card" aria-label={`${student.name} student profile`}>
        <div className="detail-hero student-profile-hero">
          {hasPhoto ? (
            <img
              className="student-profile-hero__photo"
              src={personal.profilePhotoUrl}
              alt={`${student.name} profile`}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setPhotoFailed(true)}
            />
          ) : (
            <span className="avatar avatar--lg student-profile-hero__avatar" aria-hidden="true">{initials}</span>
          )}
          <div className="detail-hero__info student-profile-hero__info">
            <p className="student-profile-hero__eyebrow">STUDENT PROFILE / {display(admission.studentId)}</p>
            <h2 className="detail-hero__name">{student.name}</h2>
            <div className="detail-hero__badges">
              <Badge tone="accent">Grade {student.grade}</Badge>
              <Badge tone="neutral">Age {student.age}</Badge>
              {admission.enrollmentStatus ? <StatusBadge status={admission.enrollmentStatus} /> : null}
            </div>
          </div>
          {isAdmin ? (
            <div className="detail-hero__actions">
              <button type="button" className="btn btn--secondary" onClick={() => navigate(`/students/${student._id}/edit`)}>
                <Pencil size={15} aria-hidden="true" /> Edit profile
              </button>
              <button type="button" className="btn btn--danger" onClick={() => setConfirmOpen(true)}>
                <Trash2 size={15} aria-hidden="true" /> Delete
              </button>
            </div>
          ) : null}
        </div>

        <dl className="detail-meta student-profile-overview">
          <div className="detail-meta__item"><dt><UserRound size={15} aria-hidden="true" /> Age</dt><dd>{student.age} years</dd></div>
          <div className="detail-meta__item"><dt><Calendar size={15} aria-hidden="true" /> Added</dt><dd>{formatDateTime(student.createdAt)}</dd></div>
          <div className="detail-meta__item"><dt><Clock size={15} aria-hidden="true" /> Last updated</dt><dd>{formatDateTime(student.updatedAt)}</dd></div>
        </dl>

        <div className="student-profile-tabs-wrap">
          <div className="student-profile-tabs" role="tablist" aria-label="Student profile sections">
            {PROFILE_TABS.map((tab, index) => (
              <button
                id={`student-profile-tab-${tab.id}`}
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                aria-controls="student-profile-panel"
                tabIndex={activeTab === tab.id ? 0 : -1}
                className={`student-profile-tabs__tab${activeTab === tab.id ? ' is-active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                    event.preventDefault();
                    const direction = event.key === 'ArrowRight' ? 1 : -1;
                    const next = PROFILE_TABS[(index + direction + PROFILE_TABS.length) % PROFILE_TABS.length];
                    selectTab(next.id);
                  }
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div id="student-profile-panel" className="student-profile-panel" role="tabpanel" aria-labelledby={`student-profile-tab-${activeTab}`} tabIndex={0}>
            <div className="student-profile-panel__heading">
              <span>{String(PROFILE_TABS.findIndex((tab) => tab.id === activeTab) + 1).padStart(2, '0')}</span>
              <h3>{PROFILE_TABS.find((tab) => tab.id === activeTab)?.label} information</h3>
            </div>
            {PLACEHOLDER_TABS[activeTab] ? (
              <div className="profile-placeholder-panel">
                <EmptyState
                  icon={PLACEHOLDER_TABS[activeTab].icon}
                  title={PLACEHOLDER_TABS[activeTab].title}
                  hint={PLACEHOLDER_TABS[activeTab].hint}
                />
              </div>
            ) : (
              <ProfileFields fields={tabFields[activeTab]} />
            )}
          </div>
        </div>
      </section>

      {isAdmin ? (
        <ConfirmDialog
          open={confirmOpen}
          title="Delete student"
          message={`Are you sure you want to delete "${student.name}"? This action cannot be undone.`}
          confirmLabel="Delete"
          loading={deleteBusy}
          onConfirm={handleDelete}
          onCancel={() => !deleteBusy && setConfirmOpen(false)}
        />
      ) : null}
    </div>
  );
}
