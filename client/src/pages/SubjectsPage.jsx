import { BookMarked } from 'lucide-react';
import ModulePlaceholder from '../components/ModulePlaceholder';

export default function SubjectsPage() {
  return (
    <ModulePlaceholder
      icon={BookMarked}
      title="Subjects"
      description="Subject catalogues and course mappings will be managed here once the academics module is connected."
    />
  );
}
