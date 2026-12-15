import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import EmptyState from '../components/EmptyState';

export default function NotFoundPage() {
  return (
    <div className="page page--centered">
      <div className="not-found">
        <EmptyState
          icon={Compass}
          title="Page not found"
          hint="The page you’re looking for doesn’t exist or may have been moved."
        />
        <Link to="/" className="btn btn--primary">
          Back to dashboard
        </Link>
      </div>
    </div>
  );
}
