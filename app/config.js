/* Supabase connection.
   The anon key is public by design: Row Level Security on `turobook_workspaces` limits every signed-in user to their own
   row. Never put the service_role key here. Leave both values empty to run without an account (data stays in this browser).
   A window.TUROBOOK_CONFIG defined before this file loads (for example by your host, or by a test) overrides these values. */
window.TUROBOOK_CONFIG = Object.assign({
  /* PHP + MySQL hosting (Hostinger, cPanel): set apiUrl to '/api/' after uploading the api folder and importing
     database/turobook-mysql.sql (see docs/php-mysql.md). When apiUrl is set it is used instead of Supabase. */
  apiUrl: '',
  supabaseUrl: 'https://mctrsqbupbptlrqjamid.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1jdHJzcWJ1cGJwdGxycWphbWlkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU0NzcxNzYsImV4cCI6MjExMTA1MzE3Nn0.D-5VIyBUnfY9U78vh2sCW__KaaL4WziBZ9330xZvntM',
  /* Only if a Supabase function's address differs from its name (see docs/billing.md): { 'turobook-admin-stripe': 'quick-response-xxxx', ... } */
  functionSlugs: { 'turobook-admin-stripe': 'quick-responder', 'turobook-checkout': 'rapid-api', 'turobook-portal': 'smart-handler', 'turobook-stripe-webhook': 'swift-responder' },
  table: 'turobook_workspaces',
  requireSubscription: false,   // true: nobody without a live (trial or paid) subscription can use the books, only the Billing page
}, window.TUROBOOK_CONFIG || {});
