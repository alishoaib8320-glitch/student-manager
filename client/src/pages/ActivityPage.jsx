import { useCallback, useEffect, useState } from 'react';
import { Activity as ActivityIcon } from 'lucide-react';
import { listActivity } from '../api/client';
import ActivityFeed from '../components/ActivityFeed';
import EmptyState from '../components/EmptyState';
import ErrorState from '../components/ErrorState';
import Pagination from '../components/Pagination';

export default function ActivityPage() {
  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    listActivity({ page, limit })
      .then((res) => setData(res))
      .catch((err) => setError(err?.message || 'Could not load activity.'))
      .finally(() => setLoading(false));
  }, [page, limit]);

  useEffect(() => {
    load();
  }, [load]);

  const items = data?.items || [];
  const pagination = data?.pagination || { page: 1, limit: 20, total: 0, totalPages: 0 };

  if (error) {
    return (
      <div className="page">
        <ErrorState message={error} onRetry={load} />
      </div>
    );
  }

  if (!loading && items.length === 0 && page === 1) {
    return (
      <div className="page">
        <EmptyState
          icon={ActivityIcon}
          title="No activity yet"
          hint="Actions like sign-ins, student changes and profile updates will appear here."
        />
      </div>
    );
  }

  return (
    <div className="page page--narrow">
      <section className="card">
        <header className="card__header">
          <div>
            <h2 className="card__title">Activity log</h2>
            <p className="card__subtitle">
              {pagination.total ? `${pagination.total} events recorded` : 'Most recent events first'}
            </p>
          </div>
        </header>
        <div className="card__body">
          <ActivityFeed items={items} loading={loading} />
          {!loading && items.length === 0 ? (
            <p className="activity-feed__empty">No activity on this page.</p>
          ) : null}
        </div>
        {!loading && pagination.total > 0 ? (
          <div className="card__footer">
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              total={pagination.total}
              limit={pagination.limit}
              onPageChange={setPage}
            />
          </div>
        ) : null}
      </section>
    </div>
  );
}
