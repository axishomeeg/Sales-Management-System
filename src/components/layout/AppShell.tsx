'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Header } from '@/components/layout/Header';
import { Sidebar } from '@/components/layout/Sidebar';
import type { Access } from '@/lib/permissions';

/** Sidebar on the side, content in a rounded panel with the header on top. */
export function AppShell({ access, email, alerts, showAlerts, children }: { access: Access; email: string; alerts: number; showAlerts: boolean; children: ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  const pathname = usePathname();
  useEffect(() => setDrawer(false), [pathname]);
  return (
    <div className="app-shell flex min-h-screen">
      <Sidebar access={access} open={drawer} onClose={() => setDrawer(false)} />
      <div className="app-panel flex min-w-0 flex-1 flex-col border-line bg-surface/60 lg:my-2.5 lg:me-2.5 lg:rounded-2xl lg:border">
        <Header access={access} email={email} alerts={alerts} showAlerts={showAlerts} onMenu={() => setDrawer(true)} />
        <main className="p-4 md:p-6 xl:p-8">
          <div className="mx-auto max-w-[1500px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
