/* Just enough iCalendar parsing for the reminder calendar: one-off timed events. */

function unfold(text) {
  return String(text).replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
}

function unescapeText(v) {
  return v.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}

/* Offset (ms) of a time zone from UTC at a given instant */
function tzOffset(utcMs, tz) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs))) p[x.type] = x.value;
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return asUtc - utcMs;
}

export function localToUtc(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  let off = tzOffset(guess, tz);
  let utc = guess - off;
  const off2 = tzOffset(utc, tz);
  if (off2 !== off) utc = guess - off2;
  return utc;
}

/* "20261204T150000Z" | "20261204T150000" + TZID → epoch ms; date-only → null (no time to remind at) */
export function parseDt(value, params, defaultTz) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim());
  if (!m || !m[4]) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (z) return Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  const tz = (params.match(/TZID=("?)([^;:"]+)\1/) || [])[2] || defaultTz || 'UTC';
  try { return localToUtc(+y, +mo, +d, +h, +mi, +s, tz); } catch (e) { return localToUtc(+y, +mo, +d, +h, +mi, +s, 'UTC'); }
}

export function parseEvents(text) {
  const lines = unfold(text).split('\n');
  const calTz = (lines.find(l => l.startsWith('X-WR-TIMEZONE:')) || '').slice(14).trim() || 'America/Los_Angeles';
  const events = [];
  let ev = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { ev = {}; continue; }
    if (line === 'END:VEVENT') { if (ev) events.push(ev); ev = null; continue; }
    if (!ev) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const head = line.slice(0, i), value = line.slice(i + 1);
    const semi = head.indexOf(';');
    const name = (semi < 0 ? head : head.slice(0, semi)).toUpperCase();
    const params = semi < 0 ? '' : head.slice(semi + 1);
    if (name === 'UID') ev.uid = value.trim();
    else if (name === 'SUMMARY') ev.summary = unescapeText(value);
    else if (name === 'DESCRIPTION') ev.description = unescapeText(value);
    else if (name === 'STATUS') ev.status = value.trim().toUpperCase();
    else if (name === 'DTSTART') ev.start = parseDt(value, params, calTz);
    else if (name === 'RRULE') ev.recurring = true;
    else if (name === 'RECURRENCE-ID') ev.recurrenceId = value.trim();
  }
  return events.filter(e => e.uid && e.start && e.status !== 'CANCELLED');
}

/* Text without HTML tags (Google can store descriptions as HTML) */
export function plain(s) {
  return String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}
