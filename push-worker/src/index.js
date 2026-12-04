/* Work Dashboard push sender.
   Every minute: read the "Dashboard Reminders" Google Calendar (its secret iCal address), and for each reminder
   whose time has come, push a notification to every device that turned reminders on in the Dashboard app.
   Tapping the notification opens the Dashboard app on that device, which forwards to the dashboard's To-dos.

   Secrets (set when deploying): ICS_URL = the calendar's secret iCal address, PAIR_CODE = the code a device
   must enter to turn reminders on. Storage: one KV namespace (bound as KV) for device subscriptions,
   the VAPID keys (made on first use) and which reminders were already sent. */

import { b64u, newVapidKeys, sendPush } from './webpush.js';
import { parseEvents, plain } from './ics.js';

const LATE_MS = 20 * 60 * 1000; // still send a reminder up to 20 min late (calendar feed can lag a few minutes)
const EARLY_MS = 45 * 1000;     // and up to 45 s early, so the minute it's due is never missed

const json = (data, status = 200, origin) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json', ...cors(origin) },
});

function cors(origin) {
  return origin ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' } : {};
}

function allowedOrigin(req, env) {
  const o = req.headers.get('Origin') || '';
  const list = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  return list.includes(o) ? o : '';
}

async function sha(s) {
  return b64u.enc(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).slice(0, 22);
}

function codeOk(env, code) {
  const a = String(env.PAIR_CODE || ''), b = String(code || '');
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function vapid(env) {
  let keys = await env.KV.get('vapid', 'json');
  if (!keys) { keys = await newVapidKeys(); await env.KV.put('vapid', JSON.stringify(keys)); }
  return keys;
}

async function subscriptions(env) {
  const out = [];
  let cursor;
  do {
    const page = await env.KV.list({ prefix: 'sub:', cursor });
    for (const k of page.keys) { const v = await env.KV.get(k.name, 'json'); if (v) out.push({ key: k.name, ...v }); }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return out;
}

async function fetchEvents(env) {
  if (!env.ICS_URL) throw new Error('ICS_URL is not set');
  const r = await fetch(env.ICS_URL, { cf: { cacheTtl: 0, cacheEverything: false }, headers: { 'Cache-Control': 'no-cache' } });
  if (!r.ok) throw new Error('Calendar feed returned ' + r.status);
  return parseEvents(await r.text());
}

/* What a reminder says. The dashboard writes "Project: <name>" in the event description. */
function messageFor(ev, env) {
  const desc = plain(ev.description);
  const project = (desc.match(/^Project:\s*(.+)$/mi) || [])[1] || '';
  const todo = (desc.match(/todo:([A-Za-z0-9_\-.]+)/) || [])[1] || '';
  return {
    title: project ? project.trim() : 'Reminder',
    body: String(ev.summary || 'To-do').trim(),
    tag: 'r-' + ev.uid.slice(0, 40),
    todo,
    url: env.OPEN_PATH || './?open=todos',
  };
}

async function sendToAll(env, payload, opts = {}) {
  const subs = opts.only ? opts.only : await subscriptions(env);
  if (!subs.length) return { sent: 0, devices: 0 };
  const keys = await vapid(env);
  let sent = 0;
  for (const s of subs) {
    try {
      const status = await sendPush(s.sub, payload, keys, env.CONTACT || 'mailto:noreply@example.com', { topic: opts.topic });
      if (status === 404 || status === 410) await env.KV.delete(s.key); // device turned reminders off or reinstalled
      else if (status >= 200 && status < 300) sent++;
      else console.log('push status', status, s.device);
    } catch (e) { console.log('push error', String(e)); }
  }
  return { sent, devices: subs.length };
}

async function tick(env) {
  const now = Date.now();
  const due = (await fetchEvents(env)).filter(e => e.start <= now + EARLY_MS && e.start > now - LATE_MS);
  for (const ev of due) {
    const k = `sent:${ev.uid}:${ev.start}`;
    if (await env.KV.get(k)) continue;
    await env.KV.put(k, '1', { expirationTtl: 3 * 24 * 3600 });
    const msg = messageFor(ev, env);
    const r = await sendToAll(env, msg, { topic: msg.tag });
    console.log('reminder', ev.summary, JSON.stringify(r));
  }
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(tick(env).catch(e => console.log('tick failed', String(e))));
  },

  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = allowedOrigin(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });

    if (url.pathname === '/vapid') return json({ key: (await vapid(env)).pub }, 200, origin);

    if (req.method === 'POST' && ['/subscribe', '/unsubscribe', '/test', '/status'].includes(url.pathname)) {
      let body = {};
      try { body = await req.json(); } catch (e) {}
      if (!codeOk(env, body.code)) return json({ error: 'That pairing code doesn’t match.' }, 403, origin);

      if (url.pathname === '/subscribe') {
        const sub = body.subscription;
        if (!sub || !/^https:\/\//.test(sub.endpoint || '') || !sub.keys?.p256dh || !sub.keys?.auth) return json({ error: 'Bad subscription' }, 400, origin);
        const key = 'sub:' + await sha(sub.endpoint);
        await env.KV.put(key, JSON.stringify({ sub: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }, device: String(body.device || '').slice(0, 60), at: new Date().toISOString() }));
        return json({ ok: true }, 200, origin);
      }
      if (url.pathname === '/unsubscribe') {
        if (body.endpoint) await env.KV.delete('sub:' + await sha(body.endpoint));
        return json({ ok: true }, 200, origin);
      }
      if (url.pathname === '/test') {
        let only;
        if (body.endpoint) { const v = await env.KV.get('sub:' + await sha(body.endpoint), 'json'); only = v ? [{ key: 'sub:' + await sha(body.endpoint), ...v }] : []; }
        const r = await sendToAll(env, { title: 'Work Dashboard', body: 'Reminders are on for this device. Tap to open the dashboard.', tag: 'test', url: env.OPEN_PATH || './?open=todos' }, { only });
        return json(r, 200, origin);
      }
      if (url.pathname === '/status') {
        const subs = await subscriptions(env);
        let upcoming = [], feed = 'ok';
        try {
          const now = Date.now();
          upcoming = (await fetchEvents(env)).filter(e => e.start > now - LATE_MS).sort((a, b) => a.start - b.start).slice(0, 10)
            .map(e => ({ at: new Date(e.start).toISOString(), title: e.summary }));
        } catch (e) { feed = String(e.message || e); }
        return json({ devices: subs.map(s => ({ device: s.device, since: s.at })), feed, upcoming }, 200, origin);
      }
    }
    return new Response('Work Dashboard reminders: running.', { headers: { 'Content-Type': 'text/plain; charset=utf-8', ...cors(origin) } });
  },
};
