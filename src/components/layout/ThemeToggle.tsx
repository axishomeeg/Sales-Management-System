'use client';
import { Icon } from '@/components/ui/Icon';

export function ThemeToggle({ withLabel = false }: { withLabel?: boolean }) {
  const toggle = () => {
    const dark = document.documentElement.classList.toggle('dark');
    try {
      localStorage.setItem('axis-theme', dark ? 'dark' : 'light');
    } catch {}
  };
  // Both icons are rendered and CSS picks one, so server and browser output always match.
  return (
    <button type="button" onClick={toggle} className={withLabel ? 'btn btn-sm' : 'icon-btn'} aria-label="تبديل الوضع الليلي" title="الوضع الليلي">
      <Icon name="moon" className="h-5 w-5 dark:hidden" />
      <Icon name="sun" className="hidden h-5 w-5 dark:block" />
      {withLabel && <span>تبديل الوضع الليلي</span>}
    </button>
  );
}
