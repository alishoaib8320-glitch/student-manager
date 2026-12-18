import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import EmptyState from '../components/EmptyState';

export default function AccessDeniedPage() {
  return (
    <div className="page page--centered access-denied-page">
      <EmptyState
        icon={ShieldCheck}
        title="Administrator access required"
        hint="Student records and college reporting are available only to authorized administrators."
        action={<Link className="btn btn--secondary" to="/profile">Open your profile</Link>}
      />
    </div>
  );
}
