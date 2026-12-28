import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Building2, Github, KeyRound, LockKeyhole, Mail, RefreshCw, UserRound } from 'lucide-react';
import { forgotPassword, getOAuthProviders, resetPassword } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import FormField from '../components/FormField';
import PasswordInput from '../components/PasswordInput';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_SECONDS = 60;

function validate(fields) {
  const errors = {};
  if (fields.mode === 'register') {
    const name = fields.name.trim();
    if (!name) errors.name = 'Name is required.';
    else if (name.length < 2 || name.length > 80) errors.name = 'Name must be 2–80 characters.';
    if (fields.instituteMode === 'join') {
      if (!fields.inviteCode?.trim()) errors.inviteCode = 'Institute invite code is required.';
    } else {
      const instituteName = fields.instituteName?.trim() || '';
      if (!instituteName) errors.instituteName = 'Institute name is required.';
      else if (instituteName.length < 2 || instituteName.length > 120) errors.instituteName = 'Institute name must be 2–120 characters.';
    }
  }
  if (!fields.email.trim()) errors.email = 'Email is required.';
  else if (!EMAIL_RE.test(fields.email.trim())) errors.email = 'Enter a valid email address.';
  if (!fields.password) errors.password = 'Password is required.';
  else if (fields.mode === 'register' && fields.password.length < 8) {
    errors.password = 'Password must be at least 8 characters.';
  }
  return errors;
}

const REASON_MESSAGES = {
  expired: 'Your session has expired. Please sign in again.',
  'login-required': 'You need to sign in to access that page.',
};

const OAUTH_ERROR_MESSAGES = {
  cancelled: 'Sign-in was cancelled. You can try again whenever you are ready.',
  invalid_state: 'That sign-in link has expired. Please start again.',
  email_unverified: 'The provider did not return a verified email address.',
  account_conflict: 'That provider account is already linked to another account.',
  not_configured: 'That sign-in provider is not configured yet.',
  provider_error: 'The provider could not complete sign-in. Please try again.',
  provider_unavailable: 'The provider is temporarily unavailable. Please try again.',
};

export default function LoginPage() {
  const { login, register, completeOAuth, isAuthenticated, status } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const reason = searchParams.get('reason');
  const oauthError = searchParams.get('oauth_error');
  const oauthTicket = new URLSearchParams(window.location.hash.slice(1)).get('oauth_ticket');

  const [mode, setMode] = useState('login');
  const [instituteMode, setInstituteMode] = useState('create');
  const [values, setValues] = useState({ name: '', email: '', password: '', instituteName: '', inviteCode: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [oauthProviders, setOauthProviders] = useState({ google: false, github: false });
  const [oauthReady, setOauthReady] = useState(false);
  const oauthExchangeStarted = useRef(false);

  // Forgot-password flow: request an emailed code, then reset with it.
  const [forgotStep, setForgotStep] = useState('email');
  const [forgot, setForgot] = useState({ code: '', newPassword: '', confirmPassword: '' });
  const [devCode, setDevCode] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((prev) => prev - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  useEffect(() => {
    let active = true;
    getOAuthProviders()
      .then((data) => {
        if (active && data?.providers) {
          setOauthProviders({
            google: data.providers.google === true,
            github: data.providers.github === true,
          });
        }
      })
      .catch(() => {
        // Password sign-in remains available when the API/OAuth config is offline.
      })
      .finally(() => {
        if (active) setOauthReady(true);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!oauthTicket || oauthExchangeStarted.current) return undefined;
    oauthExchangeStarted.current = true;
    // The ticket is short-lived and one-use; remove it from browser history
    // before exchanging it, and never put a JWT in the redirect URL.
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    setBusy(true);
    completeOAuth(oauthTicket)
      .then((data) => {
        pushToast(data?.message || 'You are signed in.', 'success');
        navigate('/', { replace: true });
      })
      .catch((err) => {
        setFormError(err?.message || 'OAuth sign-in could not be completed.');
      })
      .finally(() => setBusy(false));
    return undefined;
  }, [oauthTicket, completeOAuth, navigate, pushToast]);

  useEffect(() => {
    setFormError(null);
    setErrors({});
  }, [mode]);

  if (isAuthenticated && status === 'ready' && !oauthTicket) {
    return <Navigate to="/" replace />;
  }

  const setField = (field) => (event) => {
    const value = event.target.value;
    setValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
    if (formError) setFormError(null);
  };

  const setForgotField = (field) => (event) => {
    const value = event.target.value;
    setForgot((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
    if (formError) setFormError(null);
  };

  const switchMode = (next) => {
    if (busy) return;
    // Leaving (or entering) the reset flow always clears its scratch state.
    setForgot({ code: '', newPassword: '', confirmPassword: '' });
    setDevCode('');
    setCooldown(0);
    if (next === 'forgot') setForgotStep('email');
    setMode(next);
  };

  const beginOAuth = (provider) => {
    if (busy) return;
    setFormError(null);
    setBusy(true);
    window.location.assign(`/auth/oauth/${provider}`);
  };

  const resendForgotCode = async () => {
    if (busy || cooldown > 0) return;
    setFormError(null);
    setBusy(true);
    try {
      const data = await forgotPassword(values.email.trim());
      setDevCode(data?.devOtp || '');
      setCooldown(RESEND_SECONDS);
      pushToast(
        data?.message || 'If that address has an account, a verification code has been sent.',
        'success'
      );
    } catch (err) {
      setFormError(err?.message || 'Could not send the verification code.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    // --- forgot password: two steps, both keyed off the account email ----
    if (mode === 'forgot') {
      setFormError(null);

      if (forgotStep === 'email') {
        const emailErrors = {};
        const email = values.email.trim();
        if (!email) emailErrors.email = 'Email is required.';
        else if (!EMAIL_RE.test(email)) emailErrors.email = 'Enter a valid email address.';
        setErrors(emailErrors);
        if (Object.values(emailErrors).some(Boolean)) return;

        setBusy(true);
        try {
          const data = await forgotPassword(email);
          setDevCode(data?.devOtp || '');
          setForgotStep('code');
          setCooldown(RESEND_SECONDS);
          pushToast(
            data?.message || 'If that address has an account, a verification code has been sent.',
            'success'
          );
        } catch (err) {
          setFormError(err?.message || 'Could not send the verification code.');
        } finally {
          setBusy(false);
        }
        return;
      }

      const codeErrors = {};
      if (!/^\d{6}$/.test(forgot.code.trim())) codeErrors.code = 'Enter the 6-digit code from your email.';
      if (!forgot.newPassword) codeErrors.newPassword = 'New password is required.';
      else if (forgot.newPassword.length < 8) codeErrors.newPassword = 'New password must be at least 8 characters.';
      if (forgot.confirmPassword !== forgot.newPassword) codeErrors.confirmPassword = 'Passwords do not match.';
      setErrors(codeErrors);
      if (Object.values(codeErrors).some(Boolean)) return;

      setBusy(true);
      try {
        const data = await resetPassword(values.email.trim(), forgot.code.trim(), forgot.newPassword);
        pushToast(data?.message || 'Password reset. You can now sign in.', 'success');
        setForgot({ code: '', newPassword: '', confirmPassword: '' });
        setDevCode('');
        setCooldown(0);
        setValues((prev) => ({ ...prev, password: '' }));
        setErrors({});
        setForgotStep('email');
        setMode('login');
      } catch (err) {
        if (err?.code === 'OTP_INVALID' || err?.code === 'OTP_LOCKED') {
          setErrors({ code: err.message || 'Invalid or expired verification code.' });
        } else {
          if (err && Array.isArray(err.errors) && err.errors.length) {
            const map = {};
            err.errors.forEach((e) => {
              if (e && e.field) map[e.field] = e.message;
            });
            setErrors((prev) => ({ ...prev, ...map }));
          }
          setFormError(err?.message || 'Could not reset your password.');
        }
      } finally {
        setBusy(false);
      }
      return;
    }

    // --- login / register ----------------------------------------------
    const clientErrors = validate({ ...values, mode, instituteMode });
    setErrors(clientErrors);
    setFormError(null);
    if (Object.values(clientErrors).some(Boolean)) return;

    setBusy(true);
    try {
      if (mode === 'login') {
        const data = await login(values.email.trim(), values.password);
        pushToast(data?.message || 'Welcome back!', 'success');
      } else {
        const data = await register(values.name.trim(), values.email.trim(), values.password, {
          instituteMode,
          instituteName: values.instituteName.trim(),
          inviteCode: values.inviteCode.trim().toUpperCase(),
        });
        pushToast(data?.message || 'Account created successfully.', 'success');
      }
      navigate('/', { replace: true });
    } catch (err) {
      if (err && Array.isArray(err.errors) && err.errors.length) {
        const map = {};
        err.errors.forEach((e) => {
          if (e && e.field) map[e.field] = e.message;
        });
        setErrors((prev) => ({ ...prev, ...map }));
      }
      setFormError(err?.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-shell">
        <header className="auth-wordmark">
          <span>StudentHub</span>
          <span>COLLEGE INFORMATION SYSTEM</span>
        </header>

        <div className="auth-card" data-oauth-ready={oauthReady ? 'true' : 'false'}>
          <div className="auth-card__brand">
            <div>
              <p className="auth-card__eyebrow">ACCOUNT ACCESS</p>
              <h2 className="auth-card__title">
                {mode === 'login' ? 'Welcome back.' : mode === 'register' ? 'Make it yours.' : 'Reset your password.'}
              </h2>
              <p className="auth-card__subtitle">
                {mode === 'login'
                  ? 'Sign in to your classroom.'
                  : mode === 'register'
                    ? 'Create your private workspace.'
                    : 'We will email you a one-time code.'}
              </p>
            </div>
          </div>

        {mode !== 'forgot' ? (
        <div className="auth-tabs" role="tablist" aria-label="Authentication">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={`auth-tabs__tab${mode === 'login' ? ' auth-tabs__tab--active' : ''}`}
            onClick={() => switchMode('login')}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className={`auth-tabs__tab${mode === 'register' ? ' auth-tabs__tab--active' : ''}`}
            onClick={() => switchMode('register')}
          >
            Create account
          </button>
        </div>
        ) : null}

        {reason && REASON_MESSAGES[reason] ? (
          <div className="auth-banner auth-banner--warning" role="alert">
            {REASON_MESSAGES[reason]}
          </div>
        ) : null}
        {oauthError && OAUTH_ERROR_MESSAGES[oauthError] ? (
          <div className="auth-banner auth-banner--warning" role="alert">
            {OAUTH_ERROR_MESSAGES[oauthError]}
          </div>
        ) : null}
        {formError ? (
          <div className="auth-banner auth-banner--error" role="alert">
            {formError}
          </div>
        ) : null}

        <form className="stack-form" onSubmit={handleSubmit} noValidate>
          {mode === 'register' ? (
            <FormField label="Full name" id="auth-name" required error={errors.name}>
              {({ id, describedBy, invalid }) => (
                <div className="input-icon">
                  <UserRound size={16} aria-hidden="true" />
                  <input
                    className={`input${invalid ? ' input--invalid' : ''}`}
                    id={id}
                    name="name"
                    type="text"
                    value={values.name}
                    onChange={setField('name')}
                    placeholder="Your full name"
                    autoComplete="name"
                    aria-describedby={describedBy}
                    aria-invalid={invalid || undefined}
                    disabled={busy}
                  />
                </div>
              )}
            </FormField>
          ) : null}

          {mode === 'register' ? (
            <>
              <div className="auth-tabs" role="tablist" aria-label="Institute">
                <button
                  type="button"
                  role="tab"
                  aria-selected={instituteMode === 'create'}
                  className={`auth-tabs__tab${instituteMode === 'create' ? ' auth-tabs__tab--active' : ''}`}
                  onClick={() => setInstituteMode('create')}
                  disabled={busy}
                >
                  Create institute
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={instituteMode === 'join'}
                  className={`auth-tabs__tab${instituteMode === 'join' ? ' auth-tabs__tab--active' : ''}`}
                  onClick={() => setInstituteMode('join')}
                  disabled={busy}
                >
                  Join institute
                </button>
              </div>

              {instituteMode === 'create' ? (
                <FormField label="Institute name" id="auth-institute-name" required error={errors.instituteName} hint="You will be this institute's admin.">
                  {({ id, describedBy, invalid }) => (
                    <div className="input-icon">
                      <Building2 size={16} aria-hidden="true" />
                      <input
                        className={`input${invalid ? ' input--invalid' : ''}`}
                        id={id}
                        name="instituteName"
                        type="text"
                        value={values.instituteName}
                        onChange={setField('instituteName')}
                        placeholder="e.g. Sunrise College"
                        autoComplete="organization"
                        aria-describedby={describedBy}
                        aria-invalid={invalid || undefined}
                        disabled={busy}
                      />
                    </div>
                  )}
                </FormField>
              ) : (
                <FormField label="Institute invite code" id="auth-institute-code" required error={errors.inviteCode} hint="Ask your institute admin for the code.">
                  {({ id, describedBy, invalid }) => (
                    <div className="input-icon">
                      <KeyRound size={16} aria-hidden="true" />
                      <input
                        className={`input${invalid ? ' input--invalid' : ''}`}
                        id={id}
                        name="inviteCode"
                        type="text"
                        autoCapitalize="characters"
                        spellCheck={false}
                        value={values.inviteCode}
                        onChange={setField('inviteCode')}
                        placeholder="e.g. AB12CD34"
                        autoComplete="off"
                        aria-describedby={describedBy}
                        aria-invalid={invalid || undefined}
                        disabled={busy}
                      />
                    </div>
                  )}
                </FormField>
              )}
            </>
          ) : null}

          <FormField label="Email" id="auth-email" required error={errors.email}>
            {({ id, describedBy, invalid }) => (
              <div className="input-icon">
                <Mail size={16} aria-hidden="true" />
                <input
                  className={`input${invalid ? ' input--invalid' : ''}`}
                  id={id}
                  name="email"
                  type="email"
                  value={values.email}
                  onChange={setField('email')}
                  placeholder="you@example.com"
                  autoComplete="email"
                  aria-describedby={describedBy}
                  aria-invalid={invalid || undefined}
                  disabled={busy}
                />
              </div>
            )}
          </FormField>

          {mode !== 'forgot' ? (
            <FormField label="Password" id="auth-password" required error={errors.password}>
              {({ id, describedBy, invalid }) => (
                <div className="input-icon input-icon--with-toggle">
                  <LockKeyhole size={16} aria-hidden="true" />
                  <PasswordInput
                    id={id}
                    name="password"
                    value={values.password}
                    onChange={setField('password')}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'}
                    describedBy={describedBy}
                    invalid={invalid}
                    required
                    disabled={busy}
                  />
                </div>
              )}
            </FormField>
          ) : null}

          {mode === 'login' ? (
            <p style={{ marginTop: -4, marginBottom: 2 }}>
              <button
                type="button"
                className="link-btn"
                onClick={() => switchMode('forgot')}
                disabled={busy}
              >
                Forgot password?
              </button>
            </p>
          ) : null}

          {mode === 'forgot' && forgotStep === 'code' ? (
            <>
              {devCode ? (
                <div className="auth-banner auth-banner--warning" role="status">
                  SMTP is not configured, so the code is shown here instead: <strong>{devCode}</strong>
                </div>
              ) : null}
              <p className="auth-card__subtitle">
                We sent a 6-digit code to <strong>{values.email}</strong>. It expires in 10 minutes.
              </p>
              <FormField label="Verification code" id="auth-code" required error={errors.code}>
                {({ id, describedBy, invalid }) => (
                  <div className="input-icon">
                    <LockKeyhole size={16} aria-hidden="true" />
                    <input
                      className={`input${invalid ? ' input--invalid' : ''}`}
                      id={id}
                      name="code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="123456"
                      value={forgot.code}
                      onChange={setForgotField('code')}
                      aria-describedby={describedBy}
                      aria-invalid={invalid || undefined}
                      disabled={busy}
                    />
                  </div>
                )}
              </FormField>
              <FormField
                label="New password"
                id="auth-new-password"
                required
                error={errors.newPassword}
                hint="At least 8 characters"
              >
                {({ id, describedBy, invalid }) => (
                  <PasswordInput
                    id={id}
                    name="newPassword"
                    value={forgot.newPassword}
                    onChange={setForgotField('newPassword')}
                    autoComplete="new-password"
                    describedBy={describedBy}
                    invalid={invalid}
                    disabled={busy}
                  />
                )}
              </FormField>
              <FormField
                label="Confirm new password"
                id="auth-confirm-password"
                required
                error={errors.confirmPassword}
              >
                {({ id, describedBy, invalid }) => (
                  <PasswordInput
                    id={id}
                    name="confirmPassword"
                    value={forgot.confirmPassword}
                    onChange={setForgotField('confirmPassword')}
                    autoComplete="new-password"
                    describedBy={describedBy}
                    invalid={invalid}
                    disabled={busy}
                  />
                )}
              </FormField>
            </>
          ) : null}

          {mode === 'forgot' && forgotStep === 'code' ? (
            <div className="form-actions">
              <button
                type="submit"
                className="btn btn--primary"
                disabled={busy}
                aria-busy={busy || undefined}
              >
                {busy ? 'Please wait…' : 'Reset password'}
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={resendForgotCode}
                disabled={busy || cooldown > 0}
                aria-busy={busy || undefined}
              >
                <RefreshCw size={15} aria-hidden="true" />
                {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
              </button>
            </div>
          ) : (
            <button
              type="submit"
              className="btn btn--primary btn--block"
              disabled={busy}
              aria-busy={busy || undefined}
            >
              {busy
                ? 'Please wait…'
                : mode === 'login'
                  ? 'Sign in'
                  : mode === 'register'
                    ? 'Create account'
                    : 'Email me a code'}
            </button>
          )}
        </form>

        {mode !== 'forgot' && (oauthProviders.google || oauthProviders.github) ? (
          <div className="oauth-options">
            <div className="oauth-options__divider"><span>OR CONTINUE WITH</span></div>
            <div className="oauth-options__buttons">
              {oauthProviders.google ? (
                <button type="button" className="oauth-button" onClick={() => beginOAuth('google')} disabled={busy}>
                  <span className="oauth-button__google" aria-hidden="true">G</span>
                  Google
                </button>
              ) : null}
              {oauthProviders.github ? (
                <button type="button" className="oauth-button" onClick={() => beginOAuth('github')} disabled={busy}>
                  <Github size={16} aria-hidden="true" />
                  GitHub
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        <p className="auth-card__footer">
          {mode === 'forgot'
            ? 'Remember your password? '
            : mode === 'login'
              ? 'New here? '
              : 'Already have an account? '}
          <button
            type="button"
            className="link-btn"
            onClick={() => switchMode(mode === 'forgot' ? 'login' : mode === 'login' ? 'register' : 'login')}
            disabled={busy}
          >
            {mode === 'register' ? 'Sign in' : mode === 'login' ? 'Create an account' : 'Sign in'}
          </button>
        </p>
        </div>
        <p className="auth-page__note">Members can view students and reports; only administrators can change records. Password changes always use a code emailed to you.</p>
      </div>
    </div>
  );
}
