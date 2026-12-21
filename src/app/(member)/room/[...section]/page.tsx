import { notFound } from 'next/navigation';
import MemberPage from '../page';

const allowedSections = new Set(['batch', 'progress', 'sessions', 'rewards', 'payments', 'community', 'profile', 'help']);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default async function MemberSectionRoute({ params }: { params: Promise<{ section: string[] }> }) {
  const { section } = await params;
  const validPage = section.length === 1 && allowedSections.has(section[0]);
  const validSessionDetail = section.length === 2 && section[0] === 'sessions' && uuidPattern.test(section[1]);
  if (!validPage && !validSessionDetail) notFound();
  return <MemberPage />;
}
