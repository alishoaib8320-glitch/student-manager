import { useEffect, useState } from 'react';
import FormField from './FormField';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+0-9().\s-]+$/;
const ENROLLMENT_STATUSES = ['active', 'on_leave', 'graduated', 'suspended', 'withdrawn', 'transferred'];
const GROUPS = {
  personalInfo: {
    profilePhotoUrl: '', dateOfBirth: '', gender: '', bloodGroup: '', email: '', phone: '',
    address: '', city: '', state: '', postalCode: '',
  },
  guardianInfo: { name: '', relationship: '', phone: '', email: '', occupation: '' },
  admissionInfo: {
    studentId: '', rollNumber: '', registrationNumber: '', admissionDate: '',
    admissionType: '', enrollmentStatus: '',
  },
  academicInfo: {
    department: '', degree: '', course: '', specialization: '', admissionBatch: '',
    academicYear: '', yearOfStudy: '', currentSemester: '', section: '', advisor: '',
  },
};

function initialFormValues(initialValues = {}) {
  const groups = {};
  Object.entries(GROUPS).forEach(([key, defaults]) => {
    groups[key] = { ...defaults, ...(initialValues[key] || {}) };
  });
  ['personalInfo.dateOfBirth', 'admissionInfo.admissionDate'].forEach((path) => {
    const [group, field] = path.split('.');
    const value = groups[group][field];
    if (value) {
      const date = new Date(value);
      groups[group][field] = Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
    }
  });
  return {
    name: initialValues.name ?? '',
    age: initialValues.age ?? '',
    grade: initialValues.grade ?? '',
    ...groups,
  };
}

function valueAt(values, path) {
  return path.split('.').reduce((value, part) => value?.[part], values) ?? '';
}

function setAt(values, path, value) {
  const [group, field] = path.split('.');
  if (!field) return { ...values, [group]: value };
  return { ...values, [group]: { ...values[group], [field]: value } };
}

function validateOptionalText(errors, values, path, { min = 1, max = 254, kind } = {}) {
  const value = String(valueAt(values, path) ?? '').trim();
  if (!value) return;
  if (value.length < min || value.length > max) {
    errors[path] = `Must be between ${min} and ${max} characters.`;
  } else if (kind === 'email' && !EMAIL_RE.test(value)) {
    errors[path] = 'Enter a valid email address.';
  } else if (kind === 'phone' && (!PHONE_RE.test(value) || value.replace(/\D/g, '').length < 7 || value.replace(/\D/g, '').length > 18)) {
    errors[path] = 'Enter a valid phone number.';
  } else if (kind === 'postalCode' && !/^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(value)) {
    errors[path] = 'Enter a valid postal code.';
  } else if (kind === 'httpsUrl') {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) throw new Error('Invalid URL');
    } catch {
      errors[path] = 'Use a secure HTTPS photo URL.';
    }
  }
}

/** Client validation mirrors API validation; profile fields remain optional. */
export function validateStudent(values) {
  const errors = {};
  const name = String(values.name || '').trim();
  if (!name) errors.name = 'Name is required.';
  else if (name.length < 2 || name.length > 80) errors.name = 'Name must be 2-80 characters.';

  const ageRaw = String(values.age ?? '').trim();
  if (!ageRaw) errors.age = 'Age is required.';
  else if (!/^-?\d+$/.test(ageRaw)) errors.age = 'Age must be a whole number.';
  else {
    const age = Number(ageRaw);
    if (age < 1 || age > 120) errors.age = 'Age must be between 1 and 120.';
  }

  const grade = String(values.grade || '').trim();
  if (!grade) errors.grade = 'Grade is required.';
  else if (grade.length > 30) errors.grade = 'Grade must be 30 characters or fewer.';

  validateOptionalText(errors, values, 'personalInfo.profilePhotoUrl', { max: 2048, kind: 'httpsUrl' });
  validateOptionalText(errors, values, 'personalInfo.gender', { max: 40 });
  validateOptionalText(errors, values, 'personalInfo.bloodGroup', { max: 12 });
  validateOptionalText(errors, values, 'personalInfo.email', { max: 254, kind: 'email' });
  validateOptionalText(errors, values, 'personalInfo.phone', { max: 25, kind: 'phone' });
  validateOptionalText(errors, values, 'personalInfo.address', { max: 240 });
  validateOptionalText(errors, values, 'personalInfo.city', { max: 100 });
  validateOptionalText(errors, values, 'personalInfo.state', { max: 100 });
  validateOptionalText(errors, values, 'personalInfo.postalCode', { max: 24, kind: 'postalCode' });
  validateOptionalText(errors, values, 'guardianInfo.name', { min: 2, max: 80 });
  validateOptionalText(errors, values, 'guardianInfo.relationship', { max: 50 });
  validateOptionalText(errors, values, 'guardianInfo.phone', { max: 25, kind: 'phone' });
  validateOptionalText(errors, values, 'guardianInfo.email', { max: 254, kind: 'email' });
  validateOptionalText(errors, values, 'guardianInfo.occupation', { max: 100 });
  validateOptionalText(errors, values, 'admissionInfo.studentId', { min: 3, max: 48 });
  validateOptionalText(errors, values, 'admissionInfo.rollNumber', { max: 48 });
  validateOptionalText(errors, values, 'admissionInfo.registrationNumber', { max: 64 });
  validateOptionalText(errors, values, 'admissionInfo.admissionType', { max: 60 });
  validateOptionalText(errors, values, 'admissionInfo.enrollmentStatus', { max: 24 });
  if (valueAt(values, 'admissionInfo.enrollmentStatus') &&
      !ENROLLMENT_STATUSES.includes(valueAt(values, 'admissionInfo.enrollmentStatus'))) {
    errors['admissionInfo.enrollmentStatus'] = 'Choose a valid enrollment status.';
  }
  ['personalInfo.dateOfBirth', 'admissionInfo.admissionDate'].forEach((path) => {
    const raw = valueAt(values, path);
    if (!raw) return;
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) errors[path] = 'Enter a valid date.';
    else if (path === 'personalInfo.dateOfBirth' && date > new Date()) errors[path] = 'Date of birth cannot be in the future.';
  });
  validateOptionalText(errors, values, 'academicInfo.department', { max: 120 });
  validateOptionalText(errors, values, 'academicInfo.degree', { max: 120 });
  validateOptionalText(errors, values, 'academicInfo.course', { max: 120 });
  validateOptionalText(errors, values, 'academicInfo.specialization', { max: 120 });
  validateOptionalText(errors, values, 'academicInfo.admissionBatch', { max: 40 });
  validateOptionalText(errors, values, 'academicInfo.academicYear', { max: 40 });
  validateOptionalText(errors, values, 'academicInfo.currentSemester', { max: 60 });
  validateOptionalText(errors, values, 'academicInfo.section', { max: 40 });
  validateOptionalText(errors, values, 'academicInfo.advisor', { max: 120 });
  const studyYear = String(valueAt(values, 'academicInfo.yearOfStudy')).trim();
  if (studyYear && (!/^\d+$/.test(studyYear) || Number(studyYear) < 1 || Number(studyYear) > 12)) {
    errors['academicInfo.yearOfStudy'] = 'Year of study must be a whole number from 1 to 12.';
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

function TextField({ path, label, values, errors, touched, onChange, onBlur, type = 'text', required, hint, min, max, step, minLength, maxLength, placeholder, autoComplete = 'off' }) {
  const value = valueAt(values, path);
  const error = touched[path] ? errors[path] : undefined;
  const inputId = `student-${path.replaceAll('.', '-')}`;
  return (
    <FormField label={label} id={inputId} required={required} hint={hint} error={error}>
      {({ id, describedBy, invalid }) => (
        <input
          className={`input${invalid ? ' input--invalid' : ''}`}
          id={id}
          name={path}
          type={type}
          value={value}
          min={min}
          max={max}
          step={step}
          minLength={minLength}
          onChange={onChange(path)}
          onBlur={onBlur(path)}
          maxLength={maxLength}
          placeholder={placeholder}
          autoComplete={autoComplete}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          disabled={values._submitting}
        />
      )}
    </FormField>
  );
}

function SelectField({ path, label, values, errors, touched, onChange, onBlur, options }) {
  const value = valueAt(values, path);
  const error = touched[path] ? errors[path] : undefined;
  const inputId = `student-${path.replaceAll('.', '-')}`;
  return (
    <FormField label={label} id={inputId} error={error}>
      {({ id, describedBy, invalid }) => (
        <select
          className={`input select${invalid ? ' input--invalid' : ''}`}
          id={id}
          name={path}
          value={value}
          onChange={onChange(path)}
          onBlur={onBlur(path)}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          disabled={values._submitting}
        >
          <option value="">Not set</option>
          {options.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
        </select>
      )}
    </FormField>
  );
}

export default function StudentForm({
  initialValues = { name: '', age: '', grade: '' },
  submitting = false,
  serverErrors,
  submitLabel = 'Save student',
  onSubmit,
  onCancel,
}) {
  const [values, setValues] = useState(() => initialFormValues(initialValues));
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});

  useEffect(() => {
    applyServerErrors(serverErrors, setErrors);
  }, [serverErrors]);

  const setField = (path) => (event) => {
    setValues((prev) => setAt(prev, path, event.target.value));
    if (errors[path]) setErrors((prev) => ({ ...prev, [path]: undefined }));
  };

  const handleBlur = (path) => () => {
    setTouched((prev) => ({ ...prev, [path]: true }));
    const clientErrors = validateStudent(values);
    setErrors((prev) => ({ ...prev, [path]: clientErrors[path] }));
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const clientErrors = validateStudent(values);
    setTouched(Object.keys(values).reduce((all, key) => {
      if (GROUPS[key]) {
        Object.keys(GROUPS[key]).forEach((field) => { all[`${key}.${field}`] = true; });
      } else {
        all[key] = true;
      }
      return all;
    }, {}));
    if (Object.values(clientErrors).some(Boolean)) {
      setErrors(clientErrors);
      return;
    }

    const submitted = {
      name: values.name.trim(),
      age: Number(values.age),
      grade: values.grade.trim(),
    };
    Object.keys(GROUPS).forEach((group) => {
      submitted[group] = { ...values[group] };
      Object.entries(submitted[group]).forEach(([field, value]) => {
        if (typeof value === 'string') submitted[group][field] = value.trim();
      });
    });
    const year = String(values.academicInfo.yearOfStudy || '').trim();
    submitted.academicInfo.yearOfStudy = year ? Number(year) : '';
    onSubmit(submitted);
  };

  const textField = (path, label, options = {}) => (
    <TextField
      key={path}
      path={path}
      label={label}
      values={{ ...values, _submitting: submitting }}
      errors={errors}
      touched={touched}
      onChange={setField}
      onBlur={handleBlur}
      {...options}
    />
  );

  const selectField = (path, label, options) => (
    <SelectField
      key={path}
      path={path}
      label={label}
      values={{ ...values, _submitting: submitting }}
      errors={errors}
      touched={touched}
      onChange={setField}
      onBlur={handleBlur}
      options={options}
    />
  );

  return (
    <form className="stack-form student-form" onSubmit={handleSubmit} noValidate>
      <section className="student-form-section" aria-labelledby="student-core-heading">
        <div className="student-form-section__heading">
          <span className="student-form-section__number">01</span>
          <div>
            <h3 id="student-core-heading">Core student record</h3>
            <p>The existing name, age, and grade fields remain required.</p>
          </div>
        </div>
        <div className="student-form-grid">
          {textField('name', 'Full name', { required: true, minLength: 2, maxLength: 80, placeholder: 'e.g. Ayesha Khan', autoComplete: 'name' })}
          {textField('age', 'Age', { required: true, type: 'number', min: 1, max: 120, step: 1, placeholder: 'e.g. 18' })}
          {textField('grade', 'Grade', { required: true, maxLength: 30, placeholder: 'e.g. Year 1 or A+' })}
        </div>
      </section>

      <section className="student-form-section" aria-labelledby="student-personal-heading">
        <div className="student-form-section__heading">
          <span className="student-form-section__number">02</span>
          <div><h3 id="student-personal-heading">Personal information</h3><p>Contact details and basic profile. All fields are optional.</p></div>
        </div>
        <div className="student-form-grid">
          {textField('personalInfo.profilePhotoUrl', 'Profile photo URL', { maxLength: 2048, placeholder: 'https://…', hint: 'Use a secure HTTPS image URL.' })}
          {textField('personalInfo.dateOfBirth', 'Date of birth', { type: 'date' })}
          {textField('personalInfo.gender', 'Gender', { maxLength: 40, placeholder: 'Optional' })}
          {textField('personalInfo.bloodGroup', 'Blood group', { maxLength: 12, placeholder: 'e.g. O+' })}
          {textField('personalInfo.email', 'Student email', { type: 'email', maxLength: 254, placeholder: 'student@example.edu', autoComplete: 'email' })}
          {textField('personalInfo.phone', 'Phone number', { type: 'tel', maxLength: 25, placeholder: '+1 555 010 1234', autoComplete: 'tel' })}
          {textField('personalInfo.address', 'Street address', { maxLength: 240, placeholder: 'Street and house number', autoComplete: 'street-address' })}
          {textField('personalInfo.city', 'City', { maxLength: 100, autoComplete: 'address-level2' })}
          {textField('personalInfo.state', 'State / province', { maxLength: 100, autoComplete: 'address-level1' })}
          {textField('personalInfo.postalCode', 'Postal code', { maxLength: 24, autoComplete: 'postal-code' })}
        </div>
      </section>

      <section className="student-form-section" aria-labelledby="student-guardian-heading">
        <div className="student-form-section__heading">
          <span className="student-form-section__number">03</span>
          <div><h3 id="student-guardian-heading">Guardian information</h3><p>Emergency and family contact details. All fields are optional.</p></div>
        </div>
        <div className="student-form-grid">
          {textField('guardianInfo.name', 'Guardian name', { maxLength: 80, placeholder: 'Full name' })}
          {textField('guardianInfo.relationship', 'Relationship', { maxLength: 50, placeholder: 'e.g. Parent, guardian' })}
          {textField('guardianInfo.phone', 'Guardian phone', { type: 'tel', maxLength: 25, placeholder: '+1 555 010 1234' })}
          {textField('guardianInfo.email', 'Guardian email', { type: 'email', maxLength: 254, placeholder: 'guardian@example.com' })}
          {textField('guardianInfo.occupation', 'Occupation', { maxLength: 100 })}
        </div>
      </section>

      <section className="student-form-section" aria-labelledby="student-admission-heading">
        <div className="student-form-section__heading">
          <span className="student-form-section__number">04</span>
          <div><h3 id="student-admission-heading">Admission information</h3><p>Identity fields are unique where appropriate. Leave student ID blank to generate one.</p></div>
        </div>
        <div className="student-form-grid">
          {textField('admissionInfo.studentId', 'Student ID', { maxLength: 48, placeholder: 'Auto-generated when blank', hint: 'Must be unique.' })}
          {textField('admissionInfo.rollNumber', 'Roll number', { maxLength: 48 })}
          {textField('admissionInfo.registrationNumber', 'Registration number', { maxLength: 64 })}
          {textField('admissionInfo.admissionDate', 'Admission date', { type: 'date' })}
          {textField('admissionInfo.admissionType', 'Admission type', { maxLength: 60, placeholder: 'e.g. Regular, transfer' })}
          {selectField('admissionInfo.enrollmentStatus', 'Enrollment status', ENROLLMENT_STATUSES.map((value) => ({ value, label: value.replace('_', ' ') })))}
        </div>
      </section>

      <section className="student-form-section" aria-labelledby="student-academic-heading">
        <div className="student-form-section__heading">
          <span className="student-form-section__number">05</span>
          <div><h3 id="student-academic-heading">Academic placement</h3><p>Flexible text fields for institution-specific department and course names.</p></div>
        </div>
        <div className="student-form-grid">
          {textField('academicInfo.department', 'Department', { maxLength: 120, placeholder: 'e.g. Computer Science' })}
          {textField('academicInfo.degree', 'Degree', { maxLength: 120, placeholder: 'e.g. Bachelor of Science' })}
          {textField('academicInfo.course', 'Course / program', { maxLength: 120, placeholder: 'e.g. Computer Science' })}
          {textField('academicInfo.specialization', 'Specialization', { maxLength: 120 })}
          {textField('academicInfo.admissionBatch', 'Admission batch', { maxLength: 40, placeholder: 'e.g. 2025-2029' })}
          {textField('academicInfo.academicYear', 'Academic year', { maxLength: 40, placeholder: 'e.g. 2025-2026' })}
          {textField('academicInfo.yearOfStudy', 'Year of study', { type: 'number', min: 1, max: 12, step: 1, placeholder: 'e.g. 1' })}
          {textField('academicInfo.currentSemester', 'Current semester / term', { maxLength: 60, placeholder: 'e.g. Semester 1, Fall term' })}
          {textField('academicInfo.section', 'Section', { maxLength: 40 })}
          {textField('academicInfo.advisor', 'Faculty / class advisor', { maxLength: 120 })}
        </div>
      </section>

      <div className="form-actions student-form__actions">
        <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={submitting}>Cancel</button>
        <button type="submit" className="btn btn--primary" disabled={submitting} aria-busy={submitting || undefined}>
          {submitting ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  );
}
