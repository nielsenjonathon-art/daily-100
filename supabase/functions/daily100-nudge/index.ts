// @ts-nocheck
/* Daily 100 — reminder sender (Supabase Edge Function "daily100-nudge").
   Paste this whole file into Supabase → Edge Functions → daily100-nudge.

   Two ways it is called:
   - {"action":"cron"} every 15 minutes by pg_cron, with header x-cron-secret = CRON_SECRET.
     For each person with reminders on: at their nudge time (default 19:00) and streak-alert time
     (default 21:30) in their own time zone, if today isn't finished, send a notification.
   - {"action":"test"} from the app by a signed-in person: sends a test to their own devices.

   Secrets it needs (Edge Functions → Secrets): VAPID_PUBLIC_KEY, VAPID_PRIVATE_JWK, CRON_SECRET.
   SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
   Web Push encryption (RFC 8291) and VAPID (RFC 8292) are done with built-in WebCrypto: no libraries. */

const SUBJECT = 'https://nielsenjonathon-art.github.io/daily-100/';
const APP_URL = 'https://nielsenjonathon-art.github.io/daily-100/';
const DEFAULTS = { nudge: '19:00', last: '21:30', lastOn: true };
const LATE_LIMIT_MIN = 120;   // don't send a reminder more than 2 hours after its time

/* ===== WEBPUSH START (plain JS; tested against RFC 8291 Appendix A) ===== */
const te = new TextEncoder();
function b64uEnc(bytes) {
  let s = ''; const b = new Uint8Array(bytes);
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64uDec(str) {
  str = String(str).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const s = atob(str), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
function concat(...parts) {
  const n = parts.reduce((a, p) => a + p.length, 0), out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}
// Encrypt one push message for one device (aes128gcm, RFC 8291).
// `fixed` lets the RFC test supply the sender key pair and salt; normal use leaves it empty.
async function encryptPush(plaintext, p256dh, authSecret, fixed) {
  const uaPublic = b64uDec(p256dh), auth = b64uDec(authSecret);
  let asKeys, asPublic;
  if (fixed) {
    asPublic = b64uDec(fixed.asPublic);
    const jwk = { kty: 'EC', crv: 'P-256', d: fixed.asPrivate, x: b64uEnc(asPublic.slice(1, 33)), y: b64uEnc(asPublic.slice(33, 65)), ext: true };
    asKeys = { privateKey: await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']) };
  } else {
    asKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', asKeys.publicKey));
  }
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asKeys.privateKey, 256));
  const salt = fixed ? b64uDec(fixed.salt) : crypto.getRandomValues(new Uint8Array(16));
  const prkKey = await hmac(auth, ecdh);
  const keyInfo = concat(te.encode('WebPush: info'), new Uint8Array([0]), uaPublic, asPublic);
  const ikm = await hmac(prkKey, concat(keyInfo, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(te.encode('Content-Encoding: aes128gcm'), new Uint8Array([0, 1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(te.encode('Content-Encoding: nonce'), new Uint8Array([0, 1])))).slice(0, 12);
  const body = concat(typeof plaintext === 'string' ? te.encode(plaintext) : plaintext, new Uint8Array([2]));
  const aes = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, body));
  const header = concat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([65]), asPublic); // rs = 4096
  return concat(header, ct);
}
// VAPID: a short signed note that says which app server is sending (RFC 8292).
async function vapidAuth(endpoint, publicKey, privateJwk, subject) {
  const aud = new URL(endpoint).origin;
  const enc = (o) => b64uEnc(te.encode(JSON.stringify(o)));
  const unsigned = enc({ typ: 'JWT', alg: 'ES256' }) + '.' + enc({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject });
  const key = await crypto.subtle.importKey('jwk', privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(unsigned));
  return `vapid t=${unsigned}.${b64uEnc(sig)}, k=${publicKey}`;
}
/* ===== WEBPUSH END ===== */

/* ---------- workout rules (same as web/app.js) ---------- */
// Each person's exercises are in their log: ex {id:{name,unit}} and plan [{from, req:[[id,target]]}].
// Logs from before that are push-ups + sit-ups at 100 each.
const parse = (k) => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const key = (t) => new Date(t).toISOString().slice(0, 10);
const add = (k, n) => key(parse(k) + n * 864e5);
const dow = (k) => (new Date(parse(k)).getUTCDay() + 6) % 7;   // Monday = 0
const DEF_EX = { p: { name: 'Push-ups', unit: 'reps' }, s: { name: 'Sit-ups', unit: 'reps' } };
function rules(doc) {
  const log = doc.log || {}, start = doc.start, frozen = doc.frozen || {}, refunded = doc.refunded || {}, memo = {};
  const isFrozen = (k) => !!(frozen[k] && !refunded[k]);   // a freeze handed back (day finished anyway) doesn't count
  const ex = { ...DEF_EX, ...(doc.ex || {}) };
  const ok = Array.isArray(doc.plan) && doc.plan.length && doc.plan.every((p) => p && p.from && Array.isArray(p.req) && p.req.length);
  const plan = (ok ? [...doc.plan] : [{ from: start, req: [['p', 100], ['s', 100]] }]).sort((a, b) => (a.from < b.from ? -1 : 1));
  const planOn = (k) => { let r = plan[0]; for (const p of plan) if (p.from <= k) r = p; return r; };
  const baseOf = (k, e) => { const r = planOn(k).req.find((x) => x[0] === e); return r ? r[1] : null; };
  const reqOn = (k) => planOn(k).req.map((r) => r[0]);
  const done = (k, e) => ((log[k] && log[k][e]) || []).reduce((a, s) => a + s[0], 0);
  const target = (k, e) => {
    const id = k + '|' + e; if (memo[id] != null) return memo[id];
    const b = baseOf(k, e); if (b == null) return (memo[id] = 0);
    let c = 0;
    if (dow(k) > 0) { const p = add(k, -1); if (p >= start && baseOf(p, e) != null) c = Math.max(0, target(p, e) - done(p, e)); }
    return (memo[id] = b + c);
  };
  const left = (k, e) => Math.max(0, target(k, e) - done(k, e));
  const complete = (k) => reqOn(k).every((e) => done(k, e) >= target(k, e));
  const streakFrom = (k) => { let n = 0; while (k >= start) { if (complete(k)) n++; else if (!isFrozen(k)) break; k = add(k, -1); } return n; };
  const info = (e) => ex[e] || { name: e, unit: 'reps' };
  return { done, target, left, complete, streakFrom, reqOn, info, isFrozen };
}
function localNow(tz) {
  let parts;
  try { parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()); }
  catch (e) { return localNow('UTC'); }
  const g = (t) => parts.find((p) => p.type === t).value;
  return { day: `${g('year')}-${g('month')}-${g('day')}`, min: Number(g('hour')) * 60 + Number(g('minute')) };
}
const toMin = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };
const plural = (n, w) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;

function messageFor(kind, doc, day) {
  if (doc.setup === false) return null;                  // hasn't picked exercises yet
  const r = rules(doc);
  if (!doc.start || day < doc.start || r.complete(day) || r.isFrozen(day)) return null;   // done, or a freeze is on today
  const items = r.reqOn(day).map((e) => ({ e, n: r.left(day, e), ...r.info(e) })).filter((x) => x.n > 0);
  const reps = items.filter((x) => x.unit !== 'sec').reduce((a, x) => a + x.n, 0);
  const timed = items.some((x) => x.unit === 'sec');
  const amount = (x) => (x.unit === 'sec' ? `${Math.floor(x.n / 60)}:${String(x.n % 60).padStart(2, '0')} ${x.name.toLowerCase()}` : `${x.n.toLocaleString('en-US')} ${x.name.toLowerCase()}`);
  const list = items.map(amount);
  const detail = list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0];
  const lead = timed ? 'Left today' : `${plural(reps, 'rep')} left today`;
  if (kind === 'nudge') return { title: 'Workout reminder', body: `${lead}: ${detail}.` };
  const streak = r.streakFrom(add(day, -1));
  if (streak <= 0) return null;                         // nothing at risk
  const fz = (doc.freezes || 0) > 0 ? ' Or open the app and use a streak freeze before midnight.' : '';
  return { title: 'Streak at risk', body: `Your ${streak.toLocaleString('en-US')}-day streak ends at midnight unless you finish today. ${timed ? 'Left' : `${plural(reps, 'rep')} left`}: ${detail}.${fz}` };
}

/* ---------- database (service role, bypasses row security) ---------- */
const SB_URL = Deno.env.get('SUPABASE_URL');
const SRK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const ANON = Deno.env.get('SUPABASE_ANON_KEY');
async function rest(path, init = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SRK, Authorization: `Bearer ${SRK}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  if (!res.ok) throw new Error(`database ${res.status}: ${await res.text()}`);
  const t = await res.text(); return t ? JSON.parse(t) : null;
}

async function sendTo(sub, payload) {
  const body = await encryptPush(JSON.stringify(payload), sub.p256dh, sub.auth);
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidAuth(sub.endpoint, Deno.env.get('VAPID_PUBLIC_KEY'), JSON.parse(Deno.env.get('VAPID_PRIVATE_JWK')), SUBJECT),
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'high'
    },
    body
  });
  const detail = res.ok ? '' : await res.text();
  if (res.status === 404 || res.status === 410) {           // device unsubscribed: forget it
    await rest(`push_subs?endpoint=eq.${encodeURIComponent(sub.endpoint)}`, { method: 'DELETE' });
  } else if (res.ok) {
    await rest(`push_subs?endpoint=eq.${encodeURIComponent(sub.endpoint)}`, { method: 'PATCH', body: JSON.stringify({ last_ok: new Date().toISOString() }) });
  }
  return { status: res.status, detail: detail.slice(0, 200), host: new URL(sub.endpoint).host };
}

async function runCron() {
  const subs = await rest('push_subs?select=*');
  if (!subs.length) return { users: 0 };
  const byUser = {};
  for (const s of subs) (byUser[s.user_id] = byUser[s.user_id] || []).push(s);
  const ids = Object.keys(byUser);
  const docs = await rest(`app_state?select=user_id,doc&user_id=in.(${ids.join(',')})`);
  const since = key(Date.now() - 2 * 864e5);
  const sent = new Set((await rest(`push_sent?select=user_id,day,kind&day=gte.${since}`)).map((r) => `${r.user_id}|${r.day}|${r.kind}`));
  const out = [];
  for (const row of docs) {
    const devices = byUser[row.user_id], doc = row.doc || {};
    const prefs = { ...DEFAULTS, ...(doc.notify || {}) };
    const { day, min } = localNow(devices[0].tz);
    for (const kind of ['nudge', 'last']) {
      if (kind === 'last' && !prefs.lastOn) continue;
      const at = toMin(prefs[kind]);
      if (!(min >= at && min - at <= LATE_LIMIT_MIN)) continue;
      if (sent.has(`${row.user_id}|${day}|${kind}`)) continue;
      // Claim it first, so overlapping runs can't send twice.
      try { await rest('push_sent', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ user_id: row.user_id, day, kind }) }); }
      catch (e) { continue; }
      const msg = messageFor(kind, doc, day);
      if (!msg) { out.push({ kind, skipped: 'done or nothing at risk' }); continue; }
      for (const d of devices) out.push({ kind, ...(await sendTo(d, { ...msg, url: APP_URL, tag: `daily100-${kind}` })) });
    }
  }
  return { users: ids.length, results: out };
}

async function runTest(req) {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const who = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: ANON, Authorization: `Bearer ${token}` } });
  if (!who.ok) return { error: 'not signed in', status: 401 };
  const user = await who.json();
  const devices = await rest(`push_subs?select=*&user_id=eq.${user.id}`);
  if (!devices.length) return { error: 'no devices with reminders on', status: 404 };
  const docs = await rest(`app_state?select=doc&user_id=eq.${user.id}`);
  const doc = (docs[0] && docs[0].doc) || {};
  const { day } = localNow(devices[0].tz);
  const m = messageFor('nudge', doc, day);
  const payload = { title: 'Test reminder', body: m ? `Reminders work. ${m.body}` : 'Reminders work. Today is already done!', url: APP_URL, tag: 'daily100-test' };
  const results = [];
  for (const d of devices) results.push(await sendTo(d, payload));
  return { results };
}

/* ---------- nudges between friends (see supabase/friends.sql) ---------- */
// Encouraging, fixed wording (no typed messages). One per sender → friend per day, only between
// linked friends, never on a day the friend has already finished (or frozen).
function cheer(name, streak) {
  const lines = [
    `${name} is cheering you on. You've got this!`,
    `${name} believes in you. Let's get today's reps in!`,
    `${name} sent you a boost. Every set counts.`,
    `${name} is in your corner. One set at a time!`
  ];
  if (streak >= 2) lines.push(`${name} says: ${streak} days strong. Keep it going!`);
  return lines[Math.floor(Math.random() * lines.length)];
}
async function runNudge(req, to) {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const who = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: ANON, Authorization: `Bearer ${token}` } });
  if (!who.ok) return { error: 'not signed in', status: 401 };
  const me = (await who.json()).id;
  if (!to || !/^[0-9a-f-]{36}$/i.test(to)) return { error: 'no friend given', status: 400 };
  const linked = await rest(`friend_links?select=b&a=eq.${me}&b=eq.${to}`);
  if (!linked.length) return { error: 'not friends', status: 403 };
  const stats = await rest(`shared_stats?select=user_id,name,nudges_ok&user_id=in.(${me},${to})`);
  const mine = stats.find((s) => s.user_id === me) || {}, theirs = stats.find((s) => s.user_id === to) || {};
  if (theirs.nudges_ok === false) return { skipped: 'off' };
  const devices = await rest(`push_subs?select=*&user_id=eq.${to}`);
  if (!devices.length) return { skipped: 'no devices' };
  const { day } = localNow(devices[0].tz);
  const docs = await rest(`app_state?select=doc&user_id=eq.${to}`);
  const doc = (docs[0] && docs[0].doc) || {};
  const r = rules(doc);
  if (doc.start && (r.complete(day) || r.isFrozen(day))) return { skipped: 'done' };
  try { await rest('nudges_sent', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ from_id: me, to_id: to, day }) }); }
  catch (e) { return { skipped: 'already' }; }
  // Names are limited in the database too; clean again so nothing but a plain name reaches a notification.
  const name = String(mine.name || '').replace(/[^\p{L} '-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30) || 'A friend';
  const streak = doc.start ? r.streakFrom(add(day, -1)) : 0;
  const payload = { title: `${name} nudged you`, body: cheer(name, streak), url: APP_URL, tag: `daily100-friend-${me}` };
  const results = [];
  for (const d of devices) results.push(await sendTo(d, payload));
  return { sent: results.filter((x) => x.status < 300).length, results };
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  try {
    for (const k of ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_JWK', 'CRON_SECRET']) if (!Deno.env.get(k)) return json({ error: `missing secret ${k}` }, 500);
    if (!SRK) return json({ error: 'missing SUPABASE_SERVICE_ROLE_KEY' }, 500);
    const body = await req.json().catch(() => ({}));
    if (body.action === 'cron') {
      if (req.headers.get('x-cron-secret') !== Deno.env.get('CRON_SECRET')) return json({ error: 'forbidden' }, 403);
      return json(await runCron());
    }
    if (body.action === 'test') { const r = await runTest(req); return json(r, r.status || 200); }
    if (body.action === 'nudge') { const r = await runNudge(req, body.to); return json(r, r.status || 200); }
    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    return json({ error: String(e && e.message || e) }, 500);
  }
});
