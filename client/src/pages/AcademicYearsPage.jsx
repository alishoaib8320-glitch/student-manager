import { CalendarDays } from 'lucide-react';
import ModulePlaceholder from '../components/ModulePlaceholder';

export default function AcademicYearsPage() {
  return (
    <ModulePlaceholder
      icon={CalendarDays}
      title="Academic years"
      description="Academic year calendars and enrollment periods will be managed here once the academics module is connected."
    />
  );
}
