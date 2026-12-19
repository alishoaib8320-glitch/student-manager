import Badge from './Badge';

export default function StatusBadge({ status }) {
  if (!status) return <Badge tone="neutral">Not set</Badge>;
  return (
    <Badge tone={status === 'active' ? 'success' : 'info'}>
      {String(status).replaceAll('_', ' ')}
    </Badge>
  );
}
