import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import EmptyState from '../components/EmptyState';

export default function AccessDeniedPage() {
  return (
    <div className="page page--centered access-denied-page">
      <EmptyState
        icon={ShieldCheck}
        title="Administrator access required"
        hint="This page is available only to administrators. You can still browse the student directory in read-only mode."
        action={
          <div className="empty-state__actions">
            <Link className="btn btn--primary" to="/students">Open student directory</Link>
            <Link className="btn btn--secondary" to="/profile">Open your profile</Link>
          </div>
        }
      />
    </div>
  );
}
