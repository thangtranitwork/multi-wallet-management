import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth';
import { AppShell } from '@/components/AppShell';
import { AiKeyBridge } from '@/components/AiKeyBridge';

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect('/login');
  }
  return (
    <>
      <AiKeyBridge />
      <AppShell user={user}>{children}</AppShell>
    </>
  );
}
