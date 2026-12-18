import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Github, LockKeyhole, Mail, UserRound } from 'lucide-react';
import { getOAuthProviders } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import FormField from '../components/FormField';
import PasswordInput from '../components/PasswordInput';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validate(fields) {
  const errors = {};
  if (fields.mode === 'register') {
    const name = fields.name.trim();
    if (!name) errors.name = 'Name is required.';
    else if (name.length < 2 || name.length > 80) errors.name = 'Name must be 2–80 characters.';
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
  const [values, setValues] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [oauthProviders, setOauthProviders] = useState({ google: false, github: false });
  const [oauthReady, setOauthReady] = useState(false);
  const oauthExchangeStarted = useRef(false);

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

  const switchMode = (next) => {
    if (busy) return;
    setMode(next);
  };

  const beginOAuth = (provider) => {
    if (busy) return;
    setFormError(null);
    setBusy(true);
    window.location.assign(`/auth/oauth/${provider}`);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const clientErrors = validate({ ...values, mode });
    setErrors(clientErrors);
    setFormError(null);
    if (Object.values(clientErrors).some(Boolean)) return;

    setBusy(true);
    try {
      if (mode === 'login') {
        const data = await login(values.email.trim(), values.password);
        pushToast(data?.message || 'Welcome back!', 'success');
      } else {
        const data = await register(values.name.trim(), values.email.trim(), values.password);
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
              <h2 className="auth-card__title">{mode === 'login' ? 'Welcome back.' : 'Make it yours.'}</h2>
              <p className="auth-card__subtitle">{mode === 'login' ? 'Sign in to your classroom.' : 'Create your private workspace.'}</p>
            </div>
          </div>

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

          <button
            type="submit"
            className="btn btn--primary btn--block"
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        {oauthProviders.google || oauthProviders.github ? (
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
          {mode === 'login' ? 'New here? ' : 'Already have an account? '}
          <button
            type="button"
            className="link-btn"
            onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
            disabled={busy}
          >
            {mode === 'login' ? 'Create an account' : 'Sign in'}
          </button>
        </p>
        </div>
        <p className="auth-page__note">Signed-in members can browse the student directory. Only administrators can add, edit, delete, or export records.</p>
      </div>
    </div>
  );
}
