import { CreditCard } from 'lucide-react';
import ModulePlaceholder from '../components/ModulePlaceholder';

export default function FeesPage() {
  return (
    <ModulePlaceholder
      icon={CreditCard}
      title="Fees"
      description="Fee structures, invoices and payment tracking will appear here once the fees module is connected."
    />
  );
}
