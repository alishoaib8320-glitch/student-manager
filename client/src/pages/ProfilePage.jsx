import { useEffect, useState } from 'react';
import { KeyRound, Mail, RefreshCw, Save, ShieldCheck, UserRound } from 'lucide-react';
import { requestPasswordOtp, verifyPasswordOtp } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Badge from '../components/Badge';
import FormField from '../components/FormField';
import PasswordInput from '../components/PasswordInput';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_SECONDS = 60;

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

  // Password form: a 6-digit code is emailed first, then the new password
  // is set with that code (no current password is ever typed).
  const [pwStep, setPwStep] = useState('request');
  const [pw, setPw] = useState({ code: '', newPassword: '', confirmPassword: '' });
  const [devCode, setDevCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [pwErrors, setPwErrors] = useState({});
  const [pwBusy, setPwBusy] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((prev) => prev - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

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

  const sendCode = async () => {
    setPwBusy(true);
    setPwErrors({});
    try {
      const data = await requestPasswordOtp();
      setDevCode(data?.devOtp || '');
      setPwStep('verify');
      setCooldown(RESEND_SECONDS);
      pushToast(data?.message || 'Verification code sent to your email.', 'success');
    } catch (err) {
      if (err?.code === 'OTP_COOLDOWN') setCooldown(RESEND_SECONDS);
      pushToast(err?.message || 'Could not send the verification code.', 'error');
    } finally {
      setPwBusy(false);
    }
  };

  const submitOtp = async (event) => {
    event.preventDefault();
    const errors = {};
    if (!/^\d{6}$/.test(pw.code.trim())) errors.code = 'Enter the 6-digit code from your email.';
    if (!pw.newPassword) errors.newPassword = 'New password is required.';
    else if (pw.newPassword.length < 8) errors.newPassword = 'New password must be at least 8 characters.';
    if (pw.confirmPassword !== pw.newPassword) errors.confirmPassword = 'Passwords do not match.';
    setPwErrors(errors);
    if (Object.values(errors).some(Boolean)) return;

    setPwBusy(true);
    try {
      const data = await verifyPasswordOtp(pw.code.trim(), pw.newPassword);
      pushToast(data?.message || 'Password updated.', 'success');
      setPw({ code: '', newPassword: '', confirmPassword: '' });
      setPwErrors({});
      setDevCode('');
      setCooldown(0);
      setPwStep('request');
    } catch (err) {
      if (err?.code === 'OTP_INVALID' || err?.code === 'OTP_LOCKED') {
        setPwErrors({ code: err.message || 'Invalid or expired verification code.' });
      } else if (Array.isArray(err?.errors)) {
        serverFieldErrors(err.errors, setPwErrors);
      }
      pushToast(err?.message || 'Could not update password.', 'error');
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
            <p className="card__subtitle">Change your password using a one-time code sent to your email.</p>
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
            {pwStep === 'request' ? (
              <div className="stack-form">
                <p className="profile-password-note">
                  For your security, changing your password starts with a 6-digit code sent to{' '}
                  <strong>{user?.email}</strong>. You will enter that code together with your new
                  password on the next step — your current password is never typed.
                </p>
                <div className="form-actions">
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={sendCode}
                    disabled={pwBusy}
                    aria-busy={pwBusy || undefined}
                  >
                    <Mail size={15} aria-hidden="true" />
                    {pwBusy ? 'Sending…' : 'Email me a code'}
                  </button>
                </div>
              </div>
            ) : (
          <form className="stack-form" onSubmit={submitOtp} noValidate>
            {devCode ? (
              <div className="auth-banner auth-banner--warning" role="status">
                SMTP is not configured, so the code is shown here instead: <strong>{devCode}</strong>
              </div>
            ) : null}

            <p className="profile-password-note">
              We sent a 6-digit code to <strong>{user?.email}</strong>. It expires in 10 minutes.
            </p>

            <FormField label="Verification code" id="pw-code" required error={pwErrors.code}>
              {({ id, describedBy, invalid }) => (
                <div className="input-icon">
                  <KeyRound size={16} aria-hidden="true" />
                  <input
                    className={`input${invalid ? ' input--invalid' : ''}`}
                    id={id}
                    name="code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="123456"
                    value={pw.code}
                    onChange={setPwField('code')}
                    aria-describedby={describedBy}
                    aria-invalid={invalid || undefined}
                    disabled={pwBusy}
                  />
                </div>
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
                {pwBusy ? 'Updating…' : 'Set new password'}
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={sendCode}
                disabled={pwBusy || cooldown > 0}
                aria-busy={pwBusy || undefined}
              >
                <RefreshCw size={15} aria-hidden="true" />
                {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
              </button>
            </div>
          </form>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
