import { Link } from 'react-router-dom';
import { Award, BookMarked, BookOpen, CalendarDays, Layers } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import Badge from '../components/Badge';

const SECTIONS = [
  {
    to: '/courses',
    icon: BookOpen,
    title: 'Courses',
    description: 'Course and program catalogue. Not connected to a backend module yet.',
  },
  {
    to: '/academic-years',
    icon: CalendarDays,
    title: 'Academic years',
    description: 'Academic calendars and enrollment periods. Not connected yet.',
  },
  {
    to: '/semesters',
    icon: Layers,
    title: 'Semesters',
    description: 'Semester schedules and term dates. Not connected yet.',
  },
  {
    to: '/subjects',
    icon: BookMarked,
    title: 'Subjects',
    description: 'Subject catalogue and course mappings. Not connected yet.',
  },
  {
    to: '/results',
    icon: Award,
    title: 'Results',
    description: 'Semester results, SGPA and CGPA reporting. Not connected yet.',
  },
];

export default function AcademicsPage() {
  return (
    <div>
      <PageHeader
        eyebrow="Academics"
        title="Academics"
        description="Academic structure modules. Each section opens its own page; none are connected to a backend API yet."
      />
      <div className="module-grid">
        {SECTIONS.map(({ to, icon: Icon, title, description }) => (
          <section key={to} className="module-card">
            <span className="module-card__icon" aria-hidden="true">
              <Icon size={19} />
            </span>
            <h2 className="module-card__title">{title}</h2>
            <p className="module-card__desc">{description}</p>
            <div className="module-card__foot">
              <Badge tone="warning">Not connected yet</Badge>
              <Link className="module-card__link" to={to}>Open</Link>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
