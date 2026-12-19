import { CalendarCheck } from 'lucide-react';
import ModulePlaceholder from '../components/ModulePlaceholder';

export default function AttendancePage() {
  return (
    <ModulePlaceholder
      icon={CalendarCheck}
      title="Attendance"
      description="Daily attendance tracking and summaries will appear here once the attendance module is connected."
    />
  );
}
