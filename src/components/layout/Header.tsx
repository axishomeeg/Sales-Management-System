'use client';
import { CommandSearch } from '@/components/layout/CommandSearch';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { UserMenu } from '@/components/layout/UserMenu';
import { Icon } from '@/components/ui/Icon';
import { NotificationsBell } from '@/features/alerts/components/NotificationsBell';
import type { Access } from '@/lib/permissions';

export function Header({ access, email, alerts, showAlerts, onMenu }: { access: Access; email: string; alerts: number; showAlerts: boolean; onMenu: () => void }) {
  return (
    <header className="no-print sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-surface/95 px-3 py-3 backdrop-blur md:px-5 lg:rounded-t-2xl">
      <button type="button" onClick={onMenu} className="icon-btn lg:hidden" aria-label="فتح القائمة">
        <Icon name="menu" />
      </button>
      <CommandSearch access={access} />
      <div className="ms-auto flex items-center gap-2">
        <ThemeToggle />
        {showAlerts && <NotificationsBell initial={alerts} />}
        <UserMenu name={access.full_name || email} email={email} />
      </div>
    </header>
  );
}
