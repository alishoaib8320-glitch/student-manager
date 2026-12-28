import { useState } from 'react';
import { Link } from 'react-router-dom';
import { GraduationCap } from 'lucide-react';
import Modal from './Modal';

const VERSION = import.meta.env.VITE_APP_VERSION || '1.0.0';

export default function Footer() {
  const [helpOpen, setHelpOpen] = useState(false);
  const year = new Date().getFullYear();

  return (
    <>
      <footer className="app-footer sims-footer">
        <div className="sims-footer__brand">
          <span className="sims-footer__mark" aria-hidden="true">
            <GraduationCap size={17} />
          </span>
          <span className="sims-footer__texts">
            <span className="sims-footer__name">StudentHub</span>
            <span className="sims-footer__tagline">College Information System</span>
          </span>
        </div>

        <div className="sims-footer__side">
          <button type="button" className="sims-footer__link-btn" onClick={() => setHelpOpen(true)}>
            Help &amp; support
          </button>
          <p className="sims-footer__meta">
            © {year} StudentHub · Version {VERSION}
          </p>
        </div>
      </footer>

      <Modal open={helpOpen} onClose={() => setHelpOpen(false)} title="Help & support">
        <div className="sims-help">
          <h3>Account and session help</h3>
          <p>
            Manage your name, email and password from your{' '}
            <Link to="/profile" onClick={() => setHelpOpen(false)}>profile page</Link>. If a session
            expires or is revoked, sign in again — logged-out tokens stop working immediately.
          </p>
          <h3>Student records</h3>
          <p>
            Student records, analytics and exports are restricted to administrators. If you need a
            record changed, ask an administrator to update it; members cannot edit student data.
          </p>
          <h3>Still stuck?</h3>
          <p>Contact your institution administrator who manages StudentHub accounts and roles.</p>
        </div>
      </Modal>
    </>
  );
}
