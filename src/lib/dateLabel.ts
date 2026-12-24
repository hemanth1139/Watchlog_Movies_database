/** "YYYY-MM" key (or full ISO date) → "Month YYYY" label for group headings. */
export function monthLabel(dateStr: string): string {
  const d = new Date(`${dateStr.slice(0, 7)}-01T12:00:00`);
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

/** Compact day + weekday stub for diary ticket stubs; '—' / 'EARLIER' when unparseable. */
export function dayStub(dateStr: string): { day: string; weekday: string } {
  const d = new Date(`${dateStr.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return { day: '—', weekday: 'EARLIER' };
  return {
    day: String(d.getDate()),
    weekday: d.toLocaleDateString(undefined, { weekday: 'short' }),
  };
}

/** Full logbook-style date: "Tue, Oct 14, 2025". */
export function watchDateLabel(dateStr: string): string {
  return new Date(`${dateStr.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** Banner-style date: "14 October" (en-GB). */
export function bannerWatchDate(dateStr: string): string {
  return new Date(`${dateStr.slice(0, 10)}T12:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
  });
}
