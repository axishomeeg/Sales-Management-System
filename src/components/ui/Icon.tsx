// Small outline icon set (24×24, inherits the text colour). Server and client safe.
const PATHS = {
  home: 'M3 11l9-8 9 8M5 9.5V21h14V9.5M9.5 21v-6h5v6',
  orders: 'M6 7h12l1 14H5L6 7zM9 9V6a3 3 0 016 0v3',
  scan: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M7 12h10',
  truck: 'M2 6h12v10H2zM14 10h4l3 3v3h-7M6 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z',
  users: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M16 3.5a4 4 0 010 7.5M18 14.5a7 7 0 014 6.5',
  user: 'M12 11a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  box: 'M12 3l9 5v8l-9 5-9-5V8l9-5zM3 8l9 5 9-5M12 13v8',
  invoice: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3zM9 8h6M9 12h6',
  chart: 'M4 4v16h16M8 15v-3M12 15V8M16 15v-5',
  map: 'M12 21s7-6.2 7-11.5a7 7 0 10-14 0C5 14.800 12 21 12 21zM12 12a2.500 2.500 0 100-5 2.500 2.500 0 000 5z',
  wallet: 'M3 7h16a2 2 0 012 2v10H5a2 2 0 01-2-2V7zM3 7V6a2 2 0 012-2h12v3M17 14h.01',
  tag: 'M3 12V3h9l9 9-9 9-9-9zM8 8h.01',
  team: 'M12 8a3 3 0 100-6 3 3 0 000 6zM5 22v-3a7 7 0 0114 0v3M5 12a2 2 0 100-4M19 12a2 2 0 110-4',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM12 2v3M12 19v3M4.200 4.200l2.100 2.100M17.700 17.700l2.100 2.100M2 12h3M19 12h3M4.200 19.800l2.100-2.100M17.700 6.300l2.100-2.100',
  bell: 'M6 9a6 6 0 0112 0c0 6 2 7 2 8H4c0-1 2-2 2-8zM10 21h4',
  sun: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M4.900 4.900l1.400 1.400M17.700 17.700l1.400 1.400M2 12h2M20 12h2M4.900 19.100l1.400-1.400M17.700 6.300l1.400-1.400',
  moon: 'M20 14.500A8 8 0 019.500 4a8 8 0 1010.500 10.500z',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4',
  chevron: 'M6 9l6 6 6-6',
  inbox: 'M4 4h16l2 9v7H2v-7l2-9zM2 13h6l2 3h4l2-3h6',
  report: 'M9 4H6v17h12V4h-3M9 3h6v3H9zM9 11h6M9 15h6',
  panel: 'M4 4h16v16H4zM15 4v16',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6L6 18',
  logout: 'M9 4H4v16h5M15 8l4 4-4 4M19 12H9',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  print: 'M7 8V3h10v5M7 17H3V8h18v9h-4M7 14h10v7H7z',
  chat: 'M4 5h16v11H9l-5 4V5zM8 9h8M8 12.500h5',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 018 0v4',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = 'h-5 w-5' }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>
      <path d={PATHS[name]} />
    </svg>
  );
}
