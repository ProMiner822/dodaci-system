const icons: Record<string, string> = {
  home: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z',
  truck: 'M3 5h12v12H3zM15 9h4l3 4v4h-7M7 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4M18 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  store: 'M4 10v11h16V10M3 10l2-7h14l2 7M3 10c0 3 4 3 4 0 0 3 5 3 5 0 0 3 5 3 5 0 0 3 4 3 4 0M9 21v-6h6v6',
  chart: 'M3 3v18h18M7 15l4-5 4 2 5-7',
  doc: 'M6 3h8l4 4v14H6zM14 3v5h5M9 12h6M9 16h6',
  calendar: 'M3 6h18v15H3zM7 3v6M17 3v6M3 11h18',
  chev: 'M9 18l6-6-6-6',
  down: 'M7 10l5 5 5-5',
  alert: 'M12 3 2 20h20L12 3zM12 9v4M12 16v.5',
  check: 'M5 12l4 4 10-10',
  search: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14M15 15l5 5',
  download: 'M12 3v12M7 10l5 5 5-5M4 17v4h16v-4',
  box: 'M3 8l9-5 9 5v9l-9 5-9-5zM3 8l9 5 9-5M12 13v9M7.5 5.5l9 5',
  euro: 'M19 5a8 8 0 1 0 0 14M3 10h13M3 14h10',
  coin: 'M12 3c5 0 9 2 9 5s-4 5-9 5-9-2-9-5 4-5 9-5zM3 8v8c0 3 4 5 9 5s9-2 9-5V8',
  dots: 'M5 12h.1M12 12h.1M19 12h.1',
  close: 'M6 6l12 12M18 6 6 18',
  arrow: 'M5 12h14M14 7l5 5-5 5',
  menu: 'M4 6h16M4 12h16M4 18h16',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2',
  leaf: 'M12 20C3 20 3 12 7 7s10-4 12-4c0 7 0 17-7 17zM5 21 15 9'
};
export const Icon = ({
  name,
  size = 20
}: {
  name: string;
  size?: number;
}) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name] || icons.home} /></svg>;
export const Mark = () => <svg width="37" height="43" viewBox="0 0 42 48" aria-hidden="true"><path fill="#9DB56B" d="M21 2c-7 0-8 9-14 17C-5 36 6 46 21 46s26-10 14-27C29 11 28 2 21 2z" /><path fill="#E8EDB4" d="M21 7c-5 0-6 7-11 14-9 12-1 20 11 20s20-8 11-20C27 14 26 7 21 7z" /><circle cx="21" cy="29" r="8" fill="#9A713F" /><path d="M21 2q2-4 8-2" stroke="#71894B" strokeWidth="3" fill="none" strokeLinecap="round" /></svg>;
