import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, UserPlus } from 'lucide-react';
import { createStudent, getStudent, updateStudent } from '../api/client';
import { useToast } from '../context/ToastContext';
import StudentForm from '../components/StudentForm';
import ErrorState from '../components/ErrorState';
import EmptyState from '../components/EmptyState';
import Spinner from '../components/Spinner';

export default function StudentFormPage() {
  const { id } = useParams();
  const mode = id ? 'edit' : 'add';
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(mode === 'edit');
  const [loadError, setLoadError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [serverErrors, setServerErrors] = useState([]);

  const load = useCallback(() => {
    if (mode !== 'edit') return;
    setLoading(true);
    setLoadError(null);
    getStudent(id)
      .then((res) => setStudent(res?.student || res))
      .catch((err) => setLoadError(err))
      .finally(() => setLoading(false));
  }, [id, mode]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSubmit = async (fields) => {
    setSubmitting(true);
    setServerErrors([]);
    try {
      if (mode === 'edit') {
        const updated = await updateStudent(id, fields);
        pushToast(`“${updated?.name || fields.name}” updated.`, 'success');
      } else {
        const created = await createStudent(fields);
        pushToast(`“${created?.name || fields.name}” added.`, 'success');
      }
      navigate(mode === 'edit' ? `/students/${id}` : '/students', { replace: true });
    } catch (err) {
      if (Array.isArray(err?.errors)) setServerErrors(err.errors);
      pushToast(err?.message || 'Could not save student.', 'error');
      setSubmitting(false);
    }
  };

  if (mode === 'edit' && loading) {
    return (
      <div className="page">
        <Spinner size={24} label="Loading student" />
      </div>
    );
  }

  if (mode === 'edit' && loadError) {
    if (loadError.status === 404 || loadError.status === 400) {
      return (
        <div className="page">
          <EmptyState
            icon={UserPlus}
            title={loadError.status === 400 ? 'Invalid student id' : 'Student not found'}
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
    return (
      <div className="page">
        <ErrorState message={loadError.message} onRetry={load} />
      </div>
    );
  }

  return (
    <div className="page page--narrow">
      <button
        type="button"
        className="back-link"
        onClick={() => navigate(mode === 'edit' ? `/students/${id}` : '/students')}
      >
        <ArrowLeft size={15} aria-hidden="true" />
        {mode === 'edit' ? 'Back to student' : 'Back to students'}
      </button>

      <div className="card">
        <header className="card__header">
          <div>
            <h2 className="card__title">{mode === 'edit' ? 'Edit student' : 'Add student'}</h2>
            <p className="card__subtitle">
              {mode === 'edit'
                ? 'Update the details for this student.'
                : 'Fill in the details to create a new student record.'}
            </p>
          </div>
        </header>
        <div className="card__body">
          <StudentForm
            initialValues={
              student
                ? {
                    name: student.name,
                    age: student.age,
                    grade: student.grade,
                    personalInfo: student.personalInfo || {},
                    guardianInfo: student.guardianInfo || {},
                    admissionInfo: student.admissionInfo || {},
                    academicInfo: student.academicInfo || {},
                  }
                : { name: '', age: '', grade: '', admissionInfo: { enrollmentStatus: 'active' } }
            }
            key={mode === 'edit' ? student?._id : 'new-student'}
            submitting={submitting}
            serverErrors={serverErrors}
            submitLabel={mode === 'edit' ? 'Save changes' : 'Add student'}
            onSubmit={handleSubmit}
            onCancel={() =>
              navigate(mode === 'edit' ? `/students/${id}` : '/students')
            }
          />
        </div>
      </div>
    </div>
  );
}
