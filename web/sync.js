/* Daily 100 sync: keeps one copy of the log in Supabase (table app_state, see supabase/schema.sql).
   The device copy (localStorage) stays the working copy, so the app works offline.
   Each save marks the log "dirty" and uploads shortly after. The server's version number
   catches the case where another device saved in between; then the two logs are merged. */
window.D100Sync = (function () {
  const META = 'daily100-sync';
  let sb = null, uid = null, email = null, hooks = null;
  let meta = readMeta();   // read now: the app may save before init() runs
  let busy = false, again = false, timer = null, edits = 0, lastOk = null, status = 'off', detail = '';

  function readMeta() {
    try { return Object.assign({ v: 0, dirty: false, uid: null }, JSON.parse(localStorage.getItem(META))); }
    catch (e) { return { v: 0, dirty: false, uid: null }; }
  }
  function writeMeta() { try { localStorage.setItem(META, JSON.stringify(meta)); } catch (e) {} }
  function setStatus(s, d) { status = s; detail = d || ''; if (hooks) hooks.status(s, { email, lastOk, detail }); }

  async function init(h) {
    hooks = h;
    const c = window.D100_CONFIG || {};
    if (!c.supabaseUrl || !c.supabaseKey) return setStatus('unconfigured');
    if (!window.supabase || !window.supabase.createClient) return setStatus('unavailable');
    sb = window.supabase.createClient(c.supabaseUrl, c.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'daily100-auth',
        experimental: { passkey: true } }   // Supabase passkeys are experimental (needs supabase-js 2.105+)
    });
    sb.auth.onAuthStateChange((ev, session) => {
      // Supabase advises against awaiting its own calls inside this callback.
      setTimeout(() => {
        if (session && session.user && session.user.id !== uid) signedIn(session.user);
        else if (!session && uid) { uid = null; email = null; setStatus('signedout'); }
      }, 0);
    });
    let session = null;
    try { session = (await sb.auth.getSession()).data.session; } catch (e) {}
    if (session) signedIn(session.user); else if (!uid) setStatus('signedout');
    addEventListener('online', () => sync());
    addEventListener('offline', () => uid && setStatus('offline'));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  }

  function signedIn(user) {
    uid = user.id; email = user.email || '';
    // A different account than this device last synced with: treat local data as new.
    if (meta.uid !== uid) { meta = { v: 0, dirty: true, uid }; writeMeta(); }
    sync();
  }

  function changed() {
    meta.dirty = true; edits++; writeMeta();
    if (!uid) return;
    clearTimeout(timer); timer = setTimeout(sync, 800);
  }

  async function sync() {
    if (!sb || !uid) return;
    if (!navigator.onLine) return setStatus('offline');
    if (busy) { again = true; return; }
    busy = true; setStatus('syncing');
    let tries = 0;
    try {
      do { again = false; await run(); } while (again && ++tries < 4);
      if (again) { again = false; setStatus('error', 'Another device kept saving at the same moment. It will retry shortly.'); timer = setTimeout(sync, 5000); }
    } catch (e) {
      setStatus(navigator.onLine ? 'error' : 'offline', (e && e.message) || '');
    } finally { busy = false; }
  }

  async function run() {
    const got = await sb.from('app_state').select('doc,version').eq('user_id', uid).maybeSingle();
    if (got.error) throw got.error;
    const row = got.data;
    if (row && row.version !== meta.v) {
      hooks.set(meta.dirty ? hooks.merge(hooks.get(), row.doc) : row.doc);
      meta.v = row.version; writeMeta();
    }
    if (!row) { meta.v = 0; meta.dirty = true; }
    if (meta.dirty) {
      const n = edits, doc = hooks.get();
      const res = meta.v === 0
        ? await sb.from('app_state').insert({ user_id: uid, doc }).select('version').single()
        : await sb.from('app_state').update({ doc }).eq('user_id', uid).eq('version', meta.v).select('version').maybeSingle();
      if (res.error) { if (res.error.code === '23505') { again = true; return; } throw res.error; }
      if (!res.data) { again = true; return; }   // another device saved first: pull and merge
      meta.v = res.data.version;
      if (edits === n) meta.dirty = false;
      writeMeta();
      if (meta.dirty) { again = true; return; }
    }
    lastOk = new Date(); setStatus('synced');
  }

  async function signIn(addr, password) {
    const r = await sb.auth.signInWithPassword({ email: addr, password });
    if (r.error) throw r.error;
    if (r.data && r.data.user) signedIn(r.data.user);
  }
  async function createAccount(addr, password) {
    const r = await sb.auth.signUp({ email: addr, password });
    if (r.error) throw r.error;
    // With "Confirm email" switched on in Supabase, no session comes back.
    if (!r.data || !r.data.session) { const e = new Error('confirm email is on'); e.code = 'confirm_on'; throw e; }
    signedIn(r.data.user);
  }
  // ---- Passkeys (Face ID / Touch ID) ----
  const passkeysSupported = () => !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create);
  async function passkeySignIn() {
    const r = await sb.auth.signInWithPasskey();
    if (r.error) throw r.error;
    const u = (r.data && (r.data.user || (r.data.session && r.data.session.user))) ||
      ((await sb.auth.getSession()).data.session || {}).user;
    if (u) signedIn(u);
  }
  async function addPasskey() { const r = await sb.auth.registerPasskey(); if (r.error) throw r.error; return r.data; }
  async function listPasskeys() { const r = await sb.auth.passkey.list(); if (r.error) throw r.error; return r.data || []; }
  async function removePasskey(passkeyId) { const r = await sb.auth.passkey.delete({ passkeyId }); if (r.error) throw r.error; }

  // ---- Reminder notifications ----
  const isSignedIn = () => !!uid;
  async function savePushSub(json, tz) {
    const r = await sb.from('push_subs').upsert({ endpoint: json.endpoint, user_id: uid, p256dh: json.keys.p256dh, auth: json.keys.auth, tz });
    if (r.error) throw r.error;
  }
  async function deletePushSub(endpoint) {
    const r = await sb.from('push_subs').delete().eq('endpoint', endpoint);
    if (r.error) throw r.error;
  }
  async function testPush() {
    const r = await sb.functions.invoke((window.D100_CONFIG || {}).pushFunction || 'daily100-nudge', { body: { action: 'test' } });
    if (r.error) {
      let why = r.error.message;
      try { const j = await r.error.context.json(); if (j && j.error) why = j.error; } catch (e) {}
      const e = new Error(why); e.status = r.error.context && r.error.context.status; throw e;
    }
    return r.data;
  }

  // ---- Friends (see supabase/friends.sql) ----
  // Friends only ever see shared_stats: name, streak, today's percent. Never the log.
  async function publishStats(s) {
    const r = await sb.from('shared_stats').upsert({ user_id: uid, ...s, updated_at: new Date().toISOString() });
    if (r.error) throw r.error;
  }
  async function myStats() {
    const r = await sb.from('shared_stats').select('*').eq('user_id', uid).maybeSingle();
    if (r.error) throw r.error; return r.data;
  }
  async function listFriends() {
    const l = await sb.from('friend_links').select('b,created_at').eq('a', uid);
    if (l.error) throw l.error;
    const ids = (l.data || []).map((x) => x.b);
    if (!ids.length) return [];
    const s = await sb.from('shared_stats').select('user_id,name,streak,pct,safe,day,updated_at').in('user_id', ids);
    if (s.error) throw s.error;
    return ids.map((id) => Object.assign({ user_id: id, name: '', streak: 0, pct: 0, safe: false, day: null }, (s.data || []).find((x) => x.user_id === id) || {}));
  }
  async function createInvite() { const r = await sb.rpc('create_invite'); if (r.error) throw r.error; return r.data; }
  async function acceptInvite(code) { const r = await sb.rpc('accept_invite', { invite: code }); if (r.error) throw r.error; return r.data; }
  async function removeFriend(id) { const r = await sb.rpc('remove_friend', { friend: id }); if (r.error) throw r.error; }
  async function nudgeFriend(id) {
    const r = await sb.functions.invoke((window.D100_CONFIG || {}).pushFunction || 'daily100-nudge', { body: { action: 'nudge', to: id } });
    if (r.error) {
      let why = r.error.message;
      try { const j = await r.error.context.json(); if (j && j.error) why = j.error; } catch (e) {}
      throw new Error(why);
    }
    return r.data;
  }

  async function signOut() {
    await sync();
    try { await sb.auth.signOut({ scope: 'local' }); } catch (e) {}
    uid = null; email = null; setStatus('signedout');
  }

  return { init, changed, sync, signIn, createAccount, signOut,
    passkeysSupported, passkeySignIn, addPasskey, listPasskeys, removePasskey,
    isSignedIn, savePushSub, deletePushSub, testPush,
    publishStats, myStats, listFriends, createInvite, acceptInvite, removeFriend, nudgeFriend,
    get status() { return status; } };
})();
