// Small DOM and text helpers shared by every screen.

export const $ = id => document.getElementById(id);

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** "1 city", "3 cities". */
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const fmtDay = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const parseDay = d => { const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day); };

/** "12 Mar 2024" for a date, an ISO timestamp or a Date. */
export const formatDay = d => fmtDay.format(d instanceof Date ? d : new Date(d));

/** Visit dates such as "12–20 Mar 2024" (or "Mar 12 – 20, 2024", depending on the phone's language). */
export function formatRange(start, end) {
  if (!start && !end) return 'No dates';
  if (!start || !end || start === end) return fmtDay.format(parseDay(start || end));
  return fmtDay.formatRange(parseDay(start), parseDay(end));
}
