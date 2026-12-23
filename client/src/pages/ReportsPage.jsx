import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { CalendarCheck, CreditCard, Download, FileText } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import Badge from '../components/Badge';
import { exportStudentsCsv } from '../api/client';
import { useToast } from '../context/ToastContext';

export default function ReportsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const { pushToast } = useToast();
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      const blob = await exportStudentsCsv({});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'students.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      pushToast('Student registry exported as CSV.', 'success');
    } catch (err) {
      pushToast(err?.message || 'Export failed.', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Reports"
        title="Reports"
        description="Downloadable reports backed by the live student registry. Additional report types will appear here once their modules are connected."
      />
      <div className="module-grid">
        <section className="module-card">
          <span className="module-card__icon" aria-hidden="true">
            <FileText size={19} />
          </span>
          <h2 className="module-card__title">Student registry</h2>
          <p className="module-card__desc">
            Export the current student records as a CSV file using the live backend data.
          </p>
          <div className="report-card__actions">
            {isAdmin ? (
              <>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={handleExport}
                  disabled={exporting}
                  aria-busy={exporting || undefined}
                >
                  <Download size={15} aria-hidden="true" />
                  {exporting ? 'Exporting…' : 'Download CSV'}
                </button>
                <Badge tone="success">Available</Badge>
              </>
            ) : (
              <>
                <p className="module-card__desc" style={{ margin: 0 }}>
                  You can view reports here; administrators download the CSV export.
                </p>
                <Badge tone="neutral">View only</Badge>
              </>
            )}
          </div>
        </section>

        <section className="module-card">
          <span className="module-card__icon" aria-hidden="true">
            <CalendarCheck size={19} />
          </span>
          <h2 className="module-card__title">Attendance report</h2>
          <p className="module-card__desc">
            Attendance summaries will be available here once the attendance module is connected.
          </p>
          <div className="module-card__foot">
            <Badge tone="warning">Not connected yet</Badge>
          </div>
        </section>

        <section className="module-card">
          <span className="module-card__icon" aria-hidden="true">
            <CreditCard size={19} />
          </span>
          <h2 className="module-card__title">Fee collection report</h2>
          <p className="module-card__desc">
            Fee collection summaries will be available here once the fees module is connected.
          </p>
          <div className="module-card__foot">
            <Badge tone="warning">Not connected yet</Badge>
          </div>
        </section>
      </div>
    </div>
  );
}
