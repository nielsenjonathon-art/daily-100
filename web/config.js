/* Daily 100 settings. Everything here is public by design:
   - the Supabase "publishable" key (Row Level Security keeps each log private),
   - the VAPID public key for notifications (its private half lives only in Supabase secrets).
   Never put the secret / service_role key or the VAPID private key here. */
window.D100_CONFIG = {
  supabaseUrl: 'https://zsqzyabugawdzslwjwxu.supabase.co',
  supabaseKey: 'sb_publishable_IKc_HAgJMNNdDrT6k1Y7yA_fPTUumqB',
  vapidPublicKey: 'BBxFdlKCfH2uyQAqHAZZaIL_srM22Q0OHQigdX0j9Fztsu92gl8HvzcM1Xrgt9xD5mEqPjCTjMYQH4wGYgdFQU4',
  pushFunction: 'daily100-nudge'
};
