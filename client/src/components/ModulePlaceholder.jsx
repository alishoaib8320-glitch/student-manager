import { Link } from 'react-router-dom';
import PageHeader from './PageHeader';
import EmptyState from './EmptyState';
import Badge from './Badge';

/**
 * Honest placeholder for a module that has no backend API yet. It renders no
 * data and offers only navigation to pages that do work.
 */
export default function ModulePlaceholder({ icon: Icon, title, description }) {
  return (
    <div>
      <PageHeader eyebrow="Module" title={title} description={description} />
      <section className="card">
        <div className="card__body placeholder-panel">
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 4 }}>
            <Badge tone="warning">Not connected yet</Badge>
          </div>
          <EmptyState
            icon={Icon}
            title="This module is not connected yet"
            hint="There is no backend API for this module yet, so no records are shown here. Nothing is being faked — this page will become functional once the module is implemented."
            action={
              <div className="empty-state__actions">
                <Link to="/" className="btn btn--primary">Back to dashboard</Link>
                <Link to="/students" className="btn btn--secondary">Open students</Link>
              </div>
            }
          />
        </div>
      </section>
    </div>
  );
}
