'use client';

import AuthGate from '@/components/AuthGate';
import StatsView from '@/components/StatsView';

export default function EstadisticasPage() {
  return <AuthGate>{() => <StatsView />}</AuthGate>;
}
