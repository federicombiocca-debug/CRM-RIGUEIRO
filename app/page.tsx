'use client';

import AuthGate from '@/components/AuthGate';
import CrmApp from '@/components/CrmApp';

export default function Home() {
  return <AuthGate>{(session, signOut) => <CrmApp userEmail={session.user.email ?? ''} onSignOut={signOut} />}</AuthGate>;
}
