import {
  KeyRound,
  LogIn,
  PencilLine,
  Trash2,
  UserPlus,
  UserRound,
} from 'lucide-react';
import Spinner from './Spinner';

const ACTION_META = {
  'student.create': { icon: UserPlus, tone: 'success' },
  'student.update': { icon: PencilLine, tone: 'info' },
  'student.delete': { icon: Trash2, tone: 'danger' },
  'auth.login': { icon: LogIn, tone: 'info' },
  'auth.register': { icon: UserPlus, tone: 'success' },
  'user.profile_update': { icon: UserRound, tone: 'info' },
  'user.password_change': { icon: KeyRound, tone: 'warning' },
};

export function relativeTime(iso) {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Math.max(0, Date.now() - then);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}

function SkeletonRow() {
  return (
    <li className="activity-item activity-item--skeleton" aria-hidden="true">
      <span className="skeleton skeleton--circle" />
      <span className="skeleton-block">
        <span className="skeleton skeleton--line" style={{ width: '70%' }} />
        <span className="skeleton skeleton--line" style={{ width: '40%' }} />
      </span>
    </li>
  );
}

export default function ActivityFeed({ items = [], loading = false }) {
  if (loading) {
    return (
      <ul className="activity-feed">
        {[0, 1, 2, 3].map((i) => (
          <SkeletonRow key={i} />
        ))}
      </ul>
    );
  }

  if (items.length === 0) {
    return <p className="activity-feed__empty">No activity recorded yet.</p>;
  }

  return (
    <ul className="activity-feed">
      {items.map((item) => {
        const meta = ACTION_META[item.action] || { icon: UserRound, tone: 'info' };
        const Icon = meta.icon;
        const who =
          item.user && item.user.name
            ? item.user.name
            : item.user && item.user.email
              ? item.user.email
              : 'Someone';
        return (
          <li className="activity-item" key={item._id || `${item.action}-${item.createdAt}`}>
            <span className={`activity-item__icon activity-item__icon--${meta.tone}`} aria-hidden="true">
              <Icon size={14} />
            </span>
            <div className="activity-item__body">
              <p className="activity-item__desc">
                <strong>{who}</strong> · {item.description || item.action}
              </p>
              <p className="activity-item__meta">
                <span className="activity-item__action">{item.action}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={item.createdAt} title={new Date(item.createdAt).toLocaleString()}>
                  {relativeTime(item.createdAt)}
                </time>
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function ActivityFeedLoading() {
  return (
    <div className="activity-feed-wrap">
      <Spinner size={20} label="Loading activity" />
    </div>
  );
}
