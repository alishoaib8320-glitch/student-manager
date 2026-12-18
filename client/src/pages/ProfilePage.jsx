import { useState } from 'react';
import { KeyRound, Mail, Save, ShieldCheck, UserRound } from 'lucide-react';
import { changePassword } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Badge from '../components/Badge';
import FormField from '../components/FormField';
import PasswordInput from '../components/PasswordInput';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function serverFieldErrors(errors, setErrors) {
  if (!Array.isArray(errors)) return;
  const map = {};
  errors.forEach((e) => {
    if (e && e.field) map[e.field] = e.message;
  });
  if (Object.keys(map).length) setErrors((prev) => ({ ...prev, ...map }));
}

export default function ProfilePage() {
  const { user, updateProfile } = useAuth();
  const { pushToast } = useToast();

  // Account form
  const [profile, setProfile] = useState({ name: user?.name || '', email: user?.email || '' });
  const [profileErrors, setProfileErrors] = useState({});
  const [profileBusy, setProfileBusy] = useState(false);

  // Password form
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [pwErrors, setPwErrors] = useState({});
  const [pwBusy, setPwBusy] = useState(false);

  const validateProfile = () => {
    const errors = {};
    const name = profile.name.trim();
    if (!name) errors.name = 'Name is required.';
    else if (name.length < 2 || name.length > 80) errors.name = 'Name must be 2–80 characters.';
    if (!profile.email.trim()) errors.email = 'Email is required.';
    else if (!EMAIL_RE.test(profile.email.trim())) errors.email = 'Enter a valid email address.';
    return errors;
  };

  const submitProfile = async (event) => {
    event.preventDefault();
    const errors = validateProfile();
    setProfileErrors(errors);
    if (Object.values(errors).some(Boolean)) return;

    setProfileBusy(true);
    try {
      const data = await updateProfile({
        name: profile.name.trim(),
        email: profile.email.trim(),
      });
      pushToast(data?.message || 'Profile updated.', 'success');
      setProfileErrors({});
    } catch (err) {
      if (Array.isArray(err?.errors)) serverFieldErrors(err.errors, setProfileErrors);
      pushToast(err?.message || 'Could not update profile.', 'error');
    } finally {
      setProfileBusy(false);
    }
  };

  const validatePw = () => {
    const errors = {};
    if (!pw.currentPassword) errors.currentPassword = 'Current password is required.';
    if (!pw.newPassword) errors.newPassword = 'New password is required.';
    else if (pw.newPassword.length < 8) errors.newPassword = 'New password must be at least 8 characters.';
    if (pw.confirmPassword !== pw.newPassword) errors.confirmPassword = 'Passwords do not match.';
    return errors;
  };

  const submitPassword = async (event) => {
    event.preventDefault();
    const errors = validatePw();
    setPwErrors(errors);
    if (Object.values(errors).some(Boolean)) return;

    setPwBusy(true);
    try {
      const data = await changePassword(pw.currentPassword, pw.newPassword);
      pushToast(data?.message || 'Password changed.', 'success');
      setPw({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPwErrors({});
    } catch (err) {
      if (err?.code === 'BAD_PASSWORD') {
        setPwErrors({ currentPassword: err.message || 'Current password is incorrect.' });
      } else if (Array.isArray(err?.errors)) {
        serverFieldErrors(err.errors, setPwErrors);
      }
      pushToast(err?.message || 'Could not change password.', 'error');
    } finally {
      setPwBusy(false);
    }
  };

  const setProfileField = (field) => (event) => {
    setProfile((prev) => ({ ...prev, [field]: event.target.value }));
    if (profileErrors[field]) setProfileErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const setPwField = (field) => (event) => {
    setPw((prev) => ({ ...prev, [field]: event.target.value }));
    if (pwErrors[field]) setPwErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  return (
    <div className="page page--narrow">
      <section className="card">
        <header className="card__header">
          <div>
            <h2 className="card__title">Account settings</h2>
            <p className="card__subtitle">Your personal details and sign-in email.</p>
          </div>
          <div className="profile-identity">
            <Badge tone={user?.role === 'admin' ? 'accent' : 'neutral'}>
              <ShieldCheck size={12} aria-hidden="true" />
              {user?.role || 'user'}
            </Badge>
          </div>
        </header>
        <div className="card__body">
          <div className="profile-summary">
            <span className="avatar avatar--lg" aria-hidden="true">
              {(user?.name || user?.email || '?')
                .split(/\s+/)
                .map((p) => p[0])
                .slice(0, 2)
                .join('')
                .toUpperCase()}
            </span>
            <div>
              <p className="profile-summary__name">{user?.name}</p>
              <p className="profile-summary__email">
                <Mail size={14} aria-hidden="true" /> {user?.email}
              </p>
            </div>
          </div>

          <form className="stack-form" onSubmit={submitProfile} noValidate>
            <FormField label="Full name" id="profile-name" required error={profileErrors.name}>
              {({ id, describedBy, invalid }) => (
                <div className="input-icon">
                  <UserRound size={16} aria-hidden="true" />
                  <input
                    className={`input${invalid ? ' input--invalid' : ''}`}
                    id={id}
                    name="name"
                    type="text"
                    value={profile.name}
                    onChange={setProfileField('name')}
                    autoComplete="name"
                    aria-describedby={describedBy}
                    aria-invalid={invalid || undefined}
                    disabled={profileBusy}
                  />
                </div>
              )}
            </FormField>

            <FormField label="Email address" id="profile-email" required error={profileErrors.email}>
              {({ id, describedBy, invalid }) => (
                <div className="input-icon">
                  <Mail size={16} aria-hidden="true" />
                  <input
                    className={`input${invalid ? ' input--invalid' : ''}`}
                    id={id}
                    name="email"
                    type="email"
                    value={profile.email}
                    onChange={setProfileField('email')}
                    autoComplete="email"
                    aria-describedby={describedBy}
                    aria-invalid={invalid || undefined}
                    disabled={profileBusy}
                  />
                </div>
              )}
            </FormField>

            <div className="form-actions">
              <button
                type="submit"
                className="btn btn--primary"
                disabled={profileBusy}
                aria-busy={profileBusy || undefined}
              >
                <Save size={15} aria-hidden="true" />
                {profileBusy ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        </div>
      </section>

      <section className="card">
        <header className="card__header">
          <div>
            <h2 className="card__title">Password sign-in</h2>
            <p className="card__subtitle">Manage the password used to access your account.</p>
          </div>
        </header>
        {user?.hasPassword === false ? (
          <div className="card__body">
            <p className="profile-password-note">
              This account signs in with{' '}
              {user.authProviders
                ?.filter((provider) => provider !== 'password')
                .map((provider) => provider === 'google' ? 'Google' : 'GitHub')
                .join(' and ') || 'a connected provider'}.
              {' '}Password changes are managed by that provider.
            </p>
          </div>
        ) : (
          <div className="card__body">
          <form className="stack-form" onSubmit={submitPassword} noValidate>
            <FormField
              label="Current password"
              id="pw-current"
              required
              error={pwErrors.currentPassword}
            >
              {({ id, describedBy, invalid }) => (
                <PasswordInput
                  id={id}
                  name="currentPassword"
                  value={pw.currentPassword}
                  onChange={setPwField('currentPassword')}
                  autoComplete="current-password"
                  describedBy={describedBy}
                  invalid={invalid}
                  disabled={pwBusy}
                />
              )}
            </FormField>

            <FormField label="New password" id="pw-new" required error={pwErrors.newPassword} hint="At least 8 characters">
              {({ id, describedBy, invalid }) => (
                <PasswordInput
                  id={id}
                  name="newPassword"
                  value={pw.newPassword}
                  onChange={setPwField('newPassword')}
                  autoComplete="new-password"
                  describedBy={describedBy}
                  invalid={invalid}
                  disabled={pwBusy}
                />
              )}
            </FormField>

            <FormField
              label="Confirm new password"
              id="pw-confirm"
              required
              error={pwErrors.confirmPassword}
            >
              {({ id, describedBy, invalid }) => (
                <PasswordInput
                  id={id}
                  name="confirmPassword"
                  value={pw.confirmPassword}
                  onChange={setPwField('confirmPassword')}
                  autoComplete="new-password"
                  describedBy={describedBy}
                  invalid={invalid}
                  disabled={pwBusy}
                />
              )}
            </FormField>

            <div className="form-actions">
              <button
                type="submit"
                className="btn btn--primary"
                disabled={pwBusy}
                aria-busy={pwBusy || undefined}
              >
                <KeyRound size={15} aria-hidden="true" />
                {pwBusy ? 'Updating…' : 'Update password'}
              </button>
            </div>
          </form>
          </div>
        )}
      </section>
    </div>
  );
}
