import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import EmptyState from '../components/EmptyState';

export default function AccessDeniedPage() {
  return (
    <div className="page page--centered access-denied-page">
      <EmptyState
        icon={ShieldCheck}
        title="Administrator access required"
        hint="Student records and analytics are restricted to administrators. You can manage your own account from your profile."
        action={
          <div className="empty-state__actions">
            <Link className="btn btn--primary" to="/profile">Open your profile</Link>
          </div>
        }
      />
    </div>
  );
}
