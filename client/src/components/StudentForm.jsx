import { useEffect, useState } from 'react';
import FormField from './FormField';

/**
 * Client-side validation matching the backend:
 * name 2–80 chars, age integer 1–120, grade integer 1–30.
 */
export function validateStudent(values) {
  const errors = {};
  const name = (values.name || '').trim();
  if (!name) errors.name = 'Name is required.';
  else if (name.length < 2 || name.length > 80) errors.name = 'Name must be 2–80 characters.';

  const ageRaw = String(values.age ?? '').trim();
  if (!ageRaw) errors.age = 'Age is required.';
  else if (!/^-?\d+$/.test(ageRaw)) errors.age = 'Age must be a whole number.';
  else {
    const age = Number(ageRaw);
    if (age < 1 || age > 120) errors.age = 'Age must be between 1 and 120.';
  }

  const gradeRaw = String(values.grade ?? '').trim();
  if (!gradeRaw) errors.grade = 'Grade is required.';
  else if (!/^-?\d+$/.test(gradeRaw)) errors.grade = 'Grade must be a whole number.';
  else {
    const grade = Number(gradeRaw);
    if (grade < 1 || grade > 30) errors.grade = 'Grade must be between 1 and 30.';
  }

  return errors;
}

/** Merge server validation errors ({field, message}) into a field error map. */
export function applyServerErrors(errors, setErrors) {
  if (!Array.isArray(errors) || errors.length === 0) return;
  const map = {};
  errors.forEach((e) => {
    if (e && e.field) map[e.field] = e.message || 'Invalid value.';
  });
  if (Object.keys(map).length) setErrors((prev) => ({ ...prev, ...map }));
}

export default function StudentForm({
  initialValues = { name: '', age: '', grade: '' },
  submitting = false,
  serverErrors,
  submitLabel = 'Save student',
  onSubmit,
  onCancel,
}) {
  const [values, setValues] = useState({
    name: initialValues.name ?? '',
    age: initialValues.age ?? '',
    grade: initialValues.grade ?? '',
  });
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});

  // Re-apply server errors whenever they change
  useEffect(() => {
    applyServerErrors(serverErrors, setErrors);
  }, [serverErrors]);

  const setField = (field) => (event) => {
    const value = event.target.value;
    setValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const handleBlur = (field) => () => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    const clientErrors = validateStudent(values);
    setErrors((prev) => ({ ...prev, [field]: clientErrors[field] }));
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const clientErrors = validateStudent(values);
    setTouched({ name: true, age: true, grade: true });
    if (Object.values(clientErrors).some(Boolean)) {
      setErrors(clientErrors);
      return;
    }
    onSubmit({
      name: values.name.trim(),
      age: Number(values.age),
      grade: Number(values.grade),
    });
  };

  const visibleError = (field) => (touched[field] ? errors[field] : undefined);

  return (
    <form className="stack-form" onSubmit={handleSubmit} noValidate>
      <FormField label="Full name" id="student-name" required error={visibleError('name')} hint="2–80 characters">
        {({ id, describedBy, invalid }) => (
          <input
            className={`input${invalid ? ' input--invalid' : ''}`}
            id={id}
            name="name"
            type="text"
            value={values.name}
            onChange={setField('name')}
            onBlur={handleBlur('name')}
            placeholder="e.g. Ayesha Khan"
            autoComplete="off"
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            disabled={submitting}
          />
        )}
      </FormField>

      <div className="form-row">
        <FormField label="Age" id="student-age" required error={visibleError('age')} hint="1–120">
          {({ id, describedBy, invalid }) => (
            <input
              className={`input${invalid ? ' input--invalid' : ''}`}
              id={id}
              name="age"
              type="number"
              min={1}
              max={120}
              step={1}
              inputMode="numeric"
              value={values.age}
              onChange={setField('age')}
              onBlur={handleBlur('age')}
              placeholder="e.g. 16"
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              disabled={submitting}
            />
          )}
        </FormField>

        <FormField label="Grade" id="student-grade" required error={visibleError('grade')} hint="1–30">
          {({ id, describedBy, invalid }) => (
            <input
              className={`input${invalid ? ' input--invalid' : ''}`}
              id={id}
              name="grade"
              type="number"
              min={1}
              max={30}
              step={1}
              inputMode="numeric"
              value={values.grade}
              onChange={setField('grade')}
              onBlur={handleBlur('grade')}
              placeholder="e.g. 10"
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              disabled={submitting}
            />
          )}
        </FormField>
      </div>

      <div className="form-actions">
        <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={submitting}>
          Cancel
        </button>
        <button type="submit" className="btn btn--primary" disabled={submitting} aria-busy={submitting || undefined}>
          {submitting ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  );
}

