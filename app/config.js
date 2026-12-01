/* Supabase hookup (not connected yet).
   Fill in the two values below (the anon key is public by design; Row Level Security protects data), or define
   window.TUROBOOK_CONFIG before this file loads (for example from your host) and it will be kept.
   With these set: sign-up and login use Supabase Auth, the app requires a session, and the landing page form saves leads. */
window.TUROBOOK_CONFIG = Object.assign({
  supabaseUrl: '',      // e.g. https://xxxx.supabase.co
  supabaseAnonKey: '',  // public anon key
}, window.TUROBOOK_CONFIG || {});
