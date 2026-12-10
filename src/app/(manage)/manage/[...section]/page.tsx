import { notFound } from 'next/navigation';
import ManagePage from '../page';

const allowedSections = new Set([
  'participants', 'attendance', 'batches', 'sessions', 'cashback',
  'payments', 'community', 'analytics', 'settings',
]);

export default async function ManageSectionRoute({ params }: { params: Promise<{ section: string[] }> }) {
  const { section } = await params;
  if (section.length !== 1 || !allowedSections.has(section[0])) notFound();
  return <ManagePage />;
}
