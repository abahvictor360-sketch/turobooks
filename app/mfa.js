'use strict';
/* Two-step login (MFA) with an authenticator app, on top of supabase-js. Shared by the login pages (auth.js) and the app
   (supabase-repo.js). MfaFlow(client) never throws: failures come back as { error }. The database enforces the rule as well
   (supabase/migrations/20270102000000_turobook_mfa.sql); this file only asks for the code. */
(function (root) {
  const WRONG = /mfa_verification_failed|mfa_verification_rejected/;
  function message(e) {
    e = e || {}; const code = String(e.code || ''), msg = String(e.message || ''), status = Number(e.status);
    if (status === 429 || /rate_limit/.test(code)) return 'Too many attempts. Wait a minute and try again.';
    if (e.status === 0 || /failed to fetch|network|load failed|offline/i.test(msg)) return 'We could not reach the server. Check your connection and try again.';
    if (WRONG.test(code) || /invalid totp code/i.test(msg)) return 'That code is not right. Codes change every 30 seconds: type the one showing now.';
    if (code === 'mfa_challenge_expired') return 'That took too long. Type the code showing now.';
    if (/disabled/.test(code)) return 'Two-step login is switched off for this website. Contact support.';
    if (code === 'too_many_enrolled_mfa_factors') return 'You have the most authenticators allowed. Remove one first.';
    return 'Something went wrong. Please try again.';
  }
  const isWrong = (e) => WRONG.test(String(e.code || '')) || /invalid totp code/i.test(String(e.message || ''));
  const clean = (code) => String(code || '').replace(/\D/g, '');

  function MfaFlow(client) {
    const mfa = client.auth.mfa;
    const run = async (fn) => { try { const { data, error } = await fn(); return error ? { raw: error, error: message(error) } : { data }; } catch (e) { return { raw: e, error: message(e) }; } };
    /* Asks the server, so an authenticator added or removed on another device counts. */
    async function list() {
      const r = await run(() => mfa.listFactors()); if (r.error) return r;
      const all = r.data.all || []; return { all, on: all.filter((f) => f.factor_type === 'totp' && f.status === 'verified') };
    }
    /** 'ok' | 'code' | 'error': may the current session open the account? */
    async function state(trustServerOnly) {
      const l = await run(() => mfa.getAuthenticatorAssuranceLevel()); if (l.error) return 'error';
      if (l.data.currentLevel === 'aal2') return 'ok';
      if (!trustServerOnly && l.data.nextLevel !== 'aal2') return 'ok';
      const f = await list(); return f.error ? 'error' : f.on.length ? 'code' : 'ok';
    }
    /** Accepts a code from any of the account's authenticators. */
    async function verify(input) {
      const code = clean(input); if (code.length !== 6) return { error: 'Type the 6-digit code from your authenticator app.' };
      const f = await list(); if (f.error) return f;
      if (!f.on.length) return { ok: true };
      let last;
      for (const x of f.on) { last = await run(() => mfa.challengeAndVerify({ factorId: x.id, code })); if (!last.error) return { ok: true }; if (!isWrong(last.raw)) return last; }
      return last;
    }
    /** Starts setup: { id, qr, secret, uri }. Nothing changes for the account until confirm() succeeds. */
    async function begin() {
      const f = await list(); if (f.error) return f;
      for (const x of f.all) if (x.status !== 'verified') await run(() => mfa.unenroll({ factorId: x.id }));   // left over from a setup that was not finished
      const used = f.on.map((x) => x.friendly_name); let n = 1; while (used.includes('Authenticator ' + n)) n++;
      const r = await run(() => mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator ' + n, issuer: 'Finakut' })); if (r.error) return r;
      /* supabase-js puts the picture in the address unescaped, which breaks when it contains a '#' */
      const svg = String(r.data.totp.qr_code).replace(/^data:image\/svg\+xml;utf-8,/, '');
      return { id: r.data.id, qr: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), secret: r.data.totp.secret, uri: r.data.totp.uri };
    }
    async function confirm(id, input) {
      const code = clean(input); if (code.length !== 6) return { error: 'Type the 6-digit code from your authenticator app.' };
      const r = await run(() => mfa.challengeAndVerify({ factorId: id, code })); return r.error ? r : { ok: true };
    }
    const cancel = (id) => run(() => mfa.unenroll({ factorId: id }));
    /** Removing one needs a fresh code, so an unlocked computer is not enough to switch it off. */
    async function remove(id, input) {
      const v = await verify(input); if (v.error) return v;
      const r = await run(() => mfa.unenroll({ factorId: id })); if (r.error) return r;
      await run(() => client.auth.refreshSession()); return { ok: true };
    }
    return { list, state, verify, begin, confirm, cancel, remove };
  }
  MfaFlow.message = message;
  if (typeof module !== 'undefined' && module.exports) module.exports = MfaFlow; else root.MfaFlow = MfaFlow;
})(typeof window !== 'undefined' ? window : globalThis);
