# Daily 100

A personal at-home workout accountability app for one user, used on an iPhone. It started as a Claude artifact (a single HTML page hosted on claude.ai). It is now moving to a real codebase so it can grow into an installable web app.

- Notes about the user are in `CLAUDE.local.md` (private, not pushed). This repo is public: keep personal details out of every committed file.
- The old artifact was deleted 2026-12-01; its full source is kept in `prototype/index.html`. Treat it as the reference for behavior and look. Do not edit it; build the new app beside it.

## What the app does today

### Workouts
- Each person picks their own exercises (version 9, 2026-12-01): at least 2 **required** workouts, each with a daily target, plus optional **extras** that only earn XP. Exercises count reps or seconds (timed, e.g. plank). The default (and every log from before version 9) is 100 push-ups + 100 sit-ups, both required.
- A first-run setup page ("Set up your streak") picks them and starts the streak today; it offers "Sign in instead" for people who already have an account. The button at the top left of the header opens the same page ("Your exercises") later. After setup, changes to required workouts or targets start tomorrow (on the setup day itself they apply at once); extras change right away. Removed exercises are hidden, not deleted, so their history and XP stay.
- Pick a workout with the Push-ups / Sit-ups toggle (or by tapping its card), then log sets with +10 / +20 / +30 / +40 / +50 buttons. Undo removes the last set.
- On load, and when switching days, the app selects the first workout that isn't finished yet.
- Tap an earlier day this week to log sets you forgot.
- The header shows what is left today across required workouts ("140 reps left today", or "200 reps + 0:30 timed left today").

### Carry-over rules
- Only the shortfall carries over: did 60 of 100 push-ups, so 40 carries to tomorrow (100 + 40 = 140). Each exercise carries separately.
- Carry-over builds Monday through Sunday, then resets every Monday to 100/100.
- Days before the user's start date have no targets and don't carry.

### Streaks and rewards
- **Streak:** a day counts only when both workouts hit that day's full target, including carry-over. Today doesn't break the streak until the day ends.
- **Streak freeze:** earn 1 each time the streak reaches a multiple of 7 (hold at most 2). Since version 11 (2026-12-01, the user's choice) freezes are used **by hand**: tap the snowflake chip → "Use a freeze today", only for today, only before midnight, only if the streak before today is above 0. A day that ends unfinished without one breaks the streak, even if freezes are held. A frozen day keeps the streak alive but doesn't add to it; the missed reps still carry over. Finishing a frozen day anyway hands the freeze back (`refunded: {date: 1}`; a day counts as frozen only if `frozen[date] && !refunded[date]`). The 9:30 PM streak alert says "ends at midnight unless you finish today" and suggests a freeze only if one is held; no reminders are sent on a frozen day. Freezes used automatically before version 11 stay as they are.
- **XP:** 1 per rep (timed: 1 per 2 seconds; extras count too), +50 per full day, +25 if that day included carry-over, +100 per perfect week (all 7 days Mon–Sun complete). XP is derived from the log, never stored, so Undo stays correct.
- **Levels:** level 2 at 500 XP; each level needs 100 more XP than the last. Titles: Rookie (1–4), Regular (5–9), Grinder (10–14), Iron (15–19), Machine (20–29), Legend (30+).
- **Badges (12):** First set, Full day, Early bird (day finished before 8 AM), On fire (7-day streak), Perfect week, Backlog buster (clear a 100+ rep carry-over), Push 1,000, Sit 1,000, Locked in (30-day streak), Month champ, 10K club, Centurion (100-day streak). The page shows earned badges plus the 2 closest locked ones (with progress bars). "See all" expands the rest.
- **Monthly challenge:** goal = the required rep exercises' daily base targets added up over the month (200 a day for 100 + 100), prorated from the start date in the first month. Month champ only counts for months with 7 or more challenge days. The bar has a pace line (where you should be by the start of today) with a line like "60 reps ahead of pace."
- **Celebrations:** a toast when one workout is finished; a full-screen graphite "Day complete" screen with the streak number counting up when the whole day is done; toasts for new badges and level-ups. Animations respect reduced-motion.

### Google Calendar (prototype only; dropped 2026-12-01)
- The user chose phone notifications (step 5) instead of calendar reminders, so the new app has no calendar feature. The rules below describe the old artifact only.
- Connect or disconnect in the app. When disconnecting: remove reminders or keep them.
- Reminders go on the user's **"Work-Out"** Google Calendar by default (the first calendar with "workout" in its name). A picker lets them choose another; changing it moves the reminders.
- Each month gets one daily repeating event (RRULE FREQ=DAILY until the month's last day), 6:30 AM by default, 15 minutes long, with a popup reminder at start time. Title: "Daily 100: push-ups + sit-ups". Changing the time moves the reminders.
- Next month's event is created the first time the app is opened on or after the last day of the month. The user chose this over a scheduled job.
- These are calendar events, not Google Tasks.

### Design
- Palette "Muted Artisan" (the user chose it 2026-12-01, replacing Milk/Stone/Clay/Graphite; keep it): Very Navy #3B495B, Shell White #F0EBE1, Bongo Drum #D3C0B2, Butcher Paper #B69786, Complex Grey #857B74, Graphic Charcoal #5C5E5F, Sky Glass #D2DCD7. Roles: Shell = page, Bongo = workout cards, Navy = text, header band, celebration screen and earned/"done" states, Charcoal = secondary text and missed days, Sky Glass = freezes and earned badges in dark mode. Derived shades: Butcher deep #8E6D5C (buttons and progress in light mode, so text on them stays readable) and Butcher light #E2C6B4 (highlights on the navy header).
- Butcher Paper (deep in light mode) is only for things you tap and progress. Earned badges and other "done" states use Navy.
- Fonts: Barlow Condensed for numbers and headings, Barlow for text, with system sans-serif fallbacks.
- Light and dark themes. Phone-first layout, 44px+ tap targets.

### Data shape (prototype)
One JSON document per user:
```
{ v, start: "YYYY-MM-DD", log: { "YYYY-MM-DD": { p: [[reps, minuteOfDay], ...], s: [...] } },
  freezes, frozen: {date: 1}, awarded: {date: 1}, proc: lastProcessedDate,
  seen: {badgeId: 1}, lvl, cal: { on, time: "HH:MM", calId, calName, series: { "YYYY-MM": { id, from, time, calId } } } }
```

## What is Claude-specific in the prototype (must be replaced)
The prototype relies on three things that only exist inside claude.ai (`window.claude.use(...)`):
1. `db` + `user`: saves the state document to the user's Claude account at `data/users/<id>/state`. Replace with Supabase (preferred) or Firebase.
2. `mcp`: calls Google Calendar through the user's Claude connector (`create_event`, `list_events`, `delete_event`, `list_calendars`). Replace with the app's own Google sign-in (Google Cloud project, OAuth consent screen, Calendar API).
3. Hosting and login: claude.ai hosts the page and the Claude login protects it. The new app needs its own hosting and login.

The user's existing log lives in their Claude account. Plan a one-time export: a temporary "Export my data" button in the artifact (copy JSON to the clipboard) and an import step in the new app.

## Codebase (new app)
- `web/` is the installable app: plain HTML/CSS/JS, no build step (Node and Python aren't installed on this PC). Deploy the `web/` folder as-is.
  - `index.html`, `styles.css` (copied from the prototype plus PWA additions), `app.js` (workout rules ported unchanged from the prototype).
  - `manifest.webmanifest`, `icons/` (PNG icons generated with PowerShell System.Drawing; iPhone needs `apple-touch-icon.png`), `sw.js` (offline cache).
  - **Bump `VERSION` in `sw.js` whenever any app file changes**, or installed phones keep the old version.
- Storage: localStorage key `daily100-state` (same data shape as the prototype) is always the working copy, so the app works offline.
- Sync (step 3): Supabase. `supabase/schema.sql` = one `app_state` row per user (`doc` jsonb, `version` bumped by a trigger, RLS own-row only, no delete). `web/sync.js` uploads ~0.8s after each `save()` using optimistic concurrency (`update … where version = known`); on a version mismatch it pulls and merges (`mergeDocs` in `app.js`: per day/workout keep the shared sets, then the server's extra sets, then this device's; union frozen/awarded/seen; freezes adjusted by the difference). Sync state lives in localStorage `daily100-sync`, the session in `daily100-auth`.
- Sign-in for now: email + password (Supabase `signUp` / `signInWithPassword`), with "Confirm email" turned off in Supabase. Chosen 2026-12-01 because the free Supabase email service cannot edit templates (no 6-digit codes without custom SMTP) and magic links open Safari instead of the home-screen app. iPhone Keychain saves the password (Face ID autofill). No password-reset email yet. Passkeys come in step 4 (Supabase shows Passkeys as beta).
- `web/config.js` holds the Supabase URL and publishable key (public by design; RLS protects data). Never put the secret/service_role key in the repo.
- The supabase-js library loads from jsDelivr pinned at 2.118.0 (passkeys need 2.105+). The service worker serves app files network-first (3s timeout, cached copy offline) and fonts/the library cache-first; Supabase API calls are never cached.
- "Your data" section: Import my log (paste or file, validated, confirm before replacing), Copy backup, Download backup.
- No Google Calendar feature (dropped 2026-12-01); the `cal` part of the data is kept as-is on import but unused.
- Local testing: `serve.ps1` serves `web/` at http://localhost:8080 (`.claude/launch.json` entry `daily100`).

## Progress
- Step 1 (PWA) built and tested in the browser on 2026-11-30: logging, Undo, carry-over, celebrations, import, offline reload. 
- Hosted on GitHub Pages since 2026-11-30: https://nielsenjonathon-art.github.io/daily-100/ (public repo `nielsenjonathon-art/daily-100`). Every push to `main` redeploys `web/` via `.github/workflows/pages.yml` (about a minute). Commits use the GitHub no-reply email set in this repo's git config.
- 2026-11-30: the live artifact (version 7) got a "Moving to the new app" section with an **Export my data** button (copies the full state JSON; falls back to a select-all text box; waits until the account copy has loaded). `prototype/index.html` was deliberately left as the pre-export reference. Remove the button once the user has moved their history.

- 2026-12-01: Step 3 (sync) working on the user's iPhone: account created, "Signed in · Synced". The first account had to be deleted in Supabase → Users because the earlier magic-link attempt left a password-less user. Sign-ups turned off 2026-12-01.
- 2026-12-01: Step 4 (Face ID passkeys) built as version 6: "Sign in with Face ID" when signed out (email + password stays as backup), "Set up / Turn off Face ID sign-in" when signed in. Uses Supabase experimental passkeys (`experimental: { passkey: true }`; `signInWithPasskey`, `registerPasskey`, `passkey.list/delete`). Supabase dashboard → Authentication → Passkeys must be on, RP ID `nielsenjonathon-art.github.io` (cannot change later without re-enrolling), origin `https://nielsenjonathon-art.github.io`. Passkeys cannot be tested on localhost against the real project (RP ID mismatch); test on the phone. Confirmed working on the user's iPhone 2026-12-01 (set up, sign out, Face ID sign-in).
- 2026-12-01: Export button removed from the live artifact (version 8 = `prototype/index.html` with title "Fitness App"). The artifact itself was deleted 2026-12-01 at the user's request (no calendar events were left on the Work-Out calendar).

- 2026-12-01: Step 5 (reminders) built as version 7. Rules the user chose: a workout nudge at 19:00 if today isn't complete, and a streak alert at 21:30 only if today isn't complete and the streak before today is above 0 (mentions a freeze will be used if one is held). Finished days send nothing. Times are editable in the app and stored in the log document as `notify: {nudge, last, lastOn}`. Pieces: `supabase/notifications.sql` (push_subs: one row per device with its time zone; push_sent: one row per user/day/kind so nothing sends twice), Edge Function `supabase/functions/daily100-nudge/index.ts` (pasted into the Supabase dashboard; runs every 15 min via pg_cron + pg_net with header x-cron-secret; sends up to 2 h late, never twice; Web Push encryption hand-written with WebCrypto and verified against RFC 8291 Appendix A), `sw.js` push + notificationclick handlers, Reminders section in `app.js`. Secrets (VAPID private key, cron secret) live only in Supabase and in the git-ignored `supabase/SETUP-SECRETS.local.md`. iPhone only allows notifications in the Home Screen app. Test notification confirmed on the iPhone 2026-12-01 (needed `grant … to service_role` on push_subs, push_sent and app_state, now in the SQL files).
- 2026-12-01: Version 8: notification titles are "Workout reminder" (nudge), "Streak at risk" (streak alert) and "Test reminder" (the function in the Supabase dashboard must be re-pasted after changing `index.ts`). Google Calendar section removed from the app.
- 2026-12-01: Version 9 (step 7): per-person exercises. Log document gains `ex: {id: {name, unit: "reps"|"sec", hide?}}`, `plan: [{from: "YYYY-MM-DD", req: [[id, target], ...]}]` (dated, so past days keep their rules; carry-over only while an exercise stays required) and `setup` (false until the setup page is done). Preset ids p, s, sq, lu, bu, pu, cr, dip, pl, ws; custom ids start with "c". `mergeDocs` unions `ex` and the dated plans. The Edge Function ports the same rules (must be re-pasted in the Supabase dashboard after `index.ts` changes). Meant to let other people (e.g. family) use the app with their own accounts.
- 2026-12-01: Version 12: **Friends.** `supabase/friends.sql` (run once in the SQL Editor): `shared_stats` (one row per person: name, streak, pct = today's required workouts percent done, safe = today finished or frozen, day, nudges_ok; readable by self and linked friends only, written only by self), `friend_links` (stored both directions), `friend_invites` (8-character codes since version 15, 24 hours, one use; only via the security-definer RPCs `create_invite`, `accept_invite`, `remove_friend`), `nudges_sent` (server only, one per sender to friend per day). Friends never read each other's `app_state`. The app publishes its summary ~1.5 s after each save and on sign-in. A summary from yesterday still shows the streak if that day was safe; older ones show no streak. **Nudges** (user's choice: encouraging, fixed wording, no typed text): Edge Function action `nudge` checks the link, the friend's nudges_ok and whether they're already done or frozen today (using their log on the server), then sends one of a few cheering lines titled "<name> nudged you". The user chose to share streak + percent only, not rep numbers.
- 2026-12-01: Version 13: abuse protections for friends (reviewed at the user's request before running friends.sql). Names: letters, spaces, ' and - only, 30 max (database check `shared_stats_name_plain`, app check, and the function cleans again) so a name can't be a web address or phone number in a notification. Invite codes: 10 wrong tries per hour per account (`invite_tries`; `accept_invite` returns null for a wrong code so the try is recorded), at most 20 friends each. Service worker: notification text clamped and treated as plain text; tapping a notification always opens the app's own address, never one from the message. Push messages can only come from our Supabase function (VAPID private key), and nudges only between people linked with a one-time code; sign-ups are off.

## Plan (agreed with the user)
1. **Installable web app (PWA)** for iPhone: web app manifest, icons, service worker for offline use, installed via Safari's Add to Home Screen. Not a native app for now.
2. **Hosting:** GitHub Pages, Netlify or Vercel (free tier).
3. **Sync:** Supabase or Firebase, so the log is backed up and works on phone and computer.
4. **Login:** passkey with Face ID as the main sign-in, with email (password or a sign-in link) as the backup.
5. **Push notifications** for workout nudges (supported for home-screen web apps on iPhone).
6. ~~Google Calendar~~ dropped 2026-12-01: the user prefers the phone notifications from step 5.
7. **More exercises**: done in version 9 (per-person setup page, required + extras, reps or timed).
8. A native app (Expo, $99/yr Apple Developer Program, TestFlight) only if widgets or Apple Health become must-haves.

## Working with this user
- Keep the app's rules exactly as written above unless the user asks to change them. When they do, update this file.
- More notes on the user are in `CLAUDE.local.md`.
