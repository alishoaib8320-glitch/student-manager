import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function StudentFeature({ students = [], total = 0 }) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const records = useMemo(() => students.filter((student) => student?._id), [students]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const index = records.length ? selectedIndex % records.length : 0;
  const student = records[index];

  const move = (offset) => {
    if (!records.length) return;
    setSelectedIndex((current) => (current + offset + records.length) % records.length);
  };

  return (
    <section className="student-feature" aria-label="College dashboard">
      <div className="student-feature__intro">
        <p className="student-feature__eyebrow">STUDENTHUB <span>/</span> COLLEGE OVERVIEW</p>
        <h1>Dashboard</h1>
        <p className="student-feature__description">
          A clear view of student records and recent admissions.
        </p>
        <div className="student-feature__actions">
          {isAdmin ? (
            <Link to="/students/new" className="btn btn--primary"><Plus size={15} aria-hidden="true" /> Add student</Link>
          ) : null}
          <Link to="/students" className="btn btn--secondary">Student directory <ArrowUpRight size={15} aria-hidden="true" /></Link>
        </div>
      </div>

      <div className="student-feature__recent" aria-label="Recently added student">
        <div className="student-feature__recent-head">
          <p className="student-feature__recent-label">RECENT ADMISSIONS</p>
          {student ? <span>{String(index + 1).padStart(2, '0')} / {String(records.length).padStart(2, '0')}</span> : null}
        </div>
        {student ? (
          <>
            <Link to={`/students/${student._id}`} className="student-feature__student">
              <span className="student-feature__initials" aria-hidden="true">
                {(student.name || '?').trim().split(/\s+/).map((part) => part[0]).filter(Boolean).slice(0, 2).join('').toUpperCase()}
              </span>
              <span className="student-feature__student-info">
                <strong>{student.name}</strong>
                <span>
                  {student.admissionInfo?.studentId || 'ID pending'}
                  {' · '}
                  {student.academicInfo?.department || `Grade ${student.grade}`}
                </span>
              </span>
              <ArrowUpRight className="student-feature__student-link" size={17} aria-hidden="true" />
            </Link>
            {records.length > 1 ? (
              <div className="student-feature__controls" aria-label="Browse recent student records">
                <button type="button" className="student-feature__arrow" onClick={() => move(-1)} aria-label="Previous student"><ArrowLeft size={16} aria-hidden="true" /></button>
                <div className="student-feature__dots" aria-label="Choose a recent student">
                  {records.map((record, recordIndex) => (
                    <button
                      type="button"
                      key={record._id}
                      className={`student-feature__dot${recordIndex === index ? ' is-active' : ''}`}
                      onClick={() => setSelectedIndex(recordIndex)}
                      aria-label={`Show ${record.name}`}
                      aria-current={recordIndex === index ? 'true' : undefined}
                    />
                  ))}
                </div>
                <button type="button" className="student-feature__arrow" onClick={() => move(1)} aria-label="Next student"><ArrowRight size={16} aria-hidden="true" /></button>
              </div>
            ) : null}
          </>
        ) : (
          <div className="student-feature__empty">
            <p>No student records yet.</p>
            {isAdmin ? (
              <Link to="/students/new">Add the first student <ArrowUpRight size={14} aria-hidden="true" /></Link>
            ) : null}
          </div>
        )}
        <p className="student-feature__total">{total} student {total === 1 ? 'record' : 'records'} in the directory</p>
      </div>
    </section>
  );
}
