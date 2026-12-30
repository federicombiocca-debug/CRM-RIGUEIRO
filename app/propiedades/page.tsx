'use client';

import AuthGate from '@/components/AuthGate';
import PropertiesView from '@/components/PropertiesView';

export default function PropiedadesPage() {
  return <AuthGate>{() => <PropertiesView />}</AuthGate>;
}
