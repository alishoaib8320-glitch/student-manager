import { Layers } from 'lucide-react';
import ModulePlaceholder from '../components/ModulePlaceholder';

export default function SemestersPage() {
  return (
    <ModulePlaceholder
      icon={Layers}
      title="Semesters"
      description="Semester schedules and term dates will be managed here once the academics module is connected."
    />
  );
}
