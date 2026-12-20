# Apple sign-in templates

Write each block below into the Base44 app at the path shown in its heading (with the Base44 connector's write_file), after replacing `{{APP_ID}}`, `{{WORKSPACE_ID}}` and `{{BUNDLE_ID}}`. Copy each block exactly; only the placeholders change.

## Entity: AppleNonce

Path in the app: `base44/entities/AppleNonce.jsonc`

```jsonc
{
  "name": "AppleNonce",
  "type": "object",
  "description": "Single-use nonces for native Sign in with Apple. Written and read only by the appleSignInNonce / appleSignInNative functions.",
  "properties": {
    "nonce": { "type": "string", "description": "Random value passed to Apple and echoed in the identity token" },
    "expires_at": { "type": "string", "format": "date-time" },
    "used": { "type": "boolean", "default": false },
    "used_at": { "type": "string", "format": "date-time" }
  },
  "required": ["nonce", "expires_at"],
  "rls": {
    "create": { "user_condition": { "role": "admin" } },
    "read": { "user_condition": { "role": "admin" } },
    "update": { "user_condition": { "role": "admin" } },
    "delete": { "user_condition": { "role": "admin" } }
  }
}
```

## Entity: AppleIdentity

Path in the app: `base44/entities/AppleIdentity.jsonc`

```jsonc
{
  "name": "AppleIdentity",
  "type": "object",
  "description": "Durable link between a verified Apple account (issuer + subject) and one app account. Managed only by the appleSignInNative function.",
  "properties": {
    "issuer": { "type": "string", "description": "Verified iss claim, https://appleid.apple.com" },
    "apple_sub": { "type": "string", "description": "Verified sub claim: Apple's stable user ID for this developer team" },
    "user_email": { "type": "string", "description": "Email of the Base44 account this Apple ID signs in to" },
    "apple_email": { "type": "string", "description": "Verified email Apple shared at first sign-in (may be a Hide My Email relay)" },
    "is_private_relay": { "type": "boolean" },
    "linked_by": { "type": "string", "enum": ["new_account", "signed_in_link"] },
    "last_sign_in_at": { "type": "string", "format": "date-time" }
  },
  "required": ["issuer", "apple_sub", "user_email"],
  "rls": {
    "create": { "user_condition": { "role": "admin" } },
    "read": { "user_condition": { "role": "admin" } },
    "update": { "user_condition": { "role": "admin" } },
    "delete": { "user_condition": { "role": "admin" } }
  }
}
```

## Backend function: appleSignInNonce

Path in the app: `base44/functions/appleSignInNonce/entry.ts`

```ts
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

// Step 1 of native Sign in with Apple (AppNative iOS app only): a fresh single-use nonce for
// this login attempt. The app passes it to Apple's sheet; Apple signs it into the identity
// token, and appleSignInNative accepts the token only if this exact nonce is unused and unexpired.
const TTL_MS = 5 * 60 * 1000;

function randomNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

Deno.serve(async (req) => {
  try {
    if (req.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405 });
    const base44 = createClientFromRequest(req);
    const nonce = randomNonce();
    await base44.asServiceRole.entities.AppleNonce.create({
      nonce,
      expires_at: new Date(Date.now() + TTL_MS).toISOString(),
      used: false,
    });
    return Response.json({ nonce });
  } catch (error) {
    console.error('appleSignInNonce failed', (error as Error).message);
    return Response.json({ error: 'Could not start Sign in with Apple. Try again.' }, { status: 500 });
  }
});
```

## Backend function: appleSignInNative

Path in the app: `base44/functions/appleSignInNative/entry.ts`

```ts
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@5.9.6';

// Native Sign in with Apple for an AppNative iOS app.
//
//   action "sign_in" (signed out): verify Apple's identity token, find the account by the
//     verified Apple issuer + subject, provision a new App User if this Apple ID is new,
//     then mint Base44's one-time sign-in URL. Base44 creates the session when the app
//     opens that URL; this function never creates User records or sessions itself.
//   action "link" (signed in): proves ownership of an existing account by its current
//     session, then binds the verified Apple ID to it.
//   action "check" (admins): is BASE44_EMBED_ACCESS_TOKEN present and accepted? Creates nothing.
//
// Uses Base44's documented embed APIs (docs.base44.com/developers/white-label/embed-the-app)
// with the BASE44_EMBED_ACCESS_TOKEN secret. That credential never leaves this function,
// and the one-time URL is returned only to the caller, never logged.

const APP_ID = Deno.env.get('BASE44_APP_ID') || '{{APP_ID}}';
const WORKSPACE_ID = Deno.env.get('BASE44_WORKSPACE_ID') || '{{WORKSPACE_ID}}';
// The iOS app's bundle ID(s): the token's audience must match one of these.
const BUNDLE_IDS = (Deno.env.get('APPLE_BUNDLE_IDS') || '{{BUNDLE_ID}}').split(',').map((s) => s.trim()).filter(Boolean);
const APPLE_ISSUER = 'https://appleid.apple.com';
const APPLE_JWKS = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'));
const API = 'https://app.base44.com/api';

const fail = (status: number, code: string, message: string) => Response.json({ success: false, error: code, message }, { status });

function embedHeaders() {
  const credential = Deno.env.get('BASE44_EMBED_ACCESS_TOKEN');
  if (!credential) return null;
  // Personal access token -> Authorization: Bearer. Workspace API key -> api_key.
  // Set BASE44_EMBED_CREDENTIAL_TYPE=api_key when the secret is a workspace API key.
  const asApiKey = (Deno.env.get('BASE44_EMBED_CREDENTIAL_TYPE') || '').toLowerCase() === 'api_key';
  return {
    'Content-Type': 'application/json',
    'X-Active-Workspace-Id': WORKSPACE_ID,
    ...(asApiKey ? { api_key: credential } : { Authorization: `Bearer ${credential}` }),
  };
}

async function base44Api(path: string, body: unknown, headers: Record<string, string>) {
  const res = await fetch(`${API}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

// Signature (Apple's keys), issuer, audience (bundle ID), expiry, and nonce (single use).
async function verifyApple(base44: any, identityToken: unknown, nonce: unknown) {
  if (typeof identityToken !== 'string' || typeof nonce !== 'string' || !identityToken || !nonce) {
    throw Object.assign(new Error('Missing Apple credential.'), { code: 'invalid_request', status: 400 });
  }
  let payload: any;
  try {
    ({ payload } = await jwtVerify(identityToken, APPLE_JWKS, {
      issuer: APPLE_ISSUER, audience: BUNDLE_IDS, algorithms: ['RS256'], clockTolerance: 30,
    }));
  } catch (_) {
    throw Object.assign(new Error('Apple sign-in could not be verified.'), { code: 'invalid_token', status: 401 });
  }
  if (payload.nonce !== nonce) throw Object.assign(new Error('Apple sign-in could not be verified.'), { code: 'nonce_mismatch', status: 401 });

  // Consume the nonce: it must exist, be unused and unexpired.
  const [record] = await base44.asServiceRole.entities.AppleNonce.filter({ nonce }, '-created_date', 1);
  if (!record || record.used || new Date(record.expires_at).getTime() < Date.now()) {
    throw Object.assign(new Error('This sign-in attempt expired. Try again.'), { code: 'nonce_invalid', status: 401 });
  }
  await base44.asServiceRole.entities.AppleNonce.update(record.id, { used: true, used_at: new Date().toISOString() });
  if (!payload.sub) throw Object.assign(new Error('Apple sign-in could not be verified.'), { code: 'invalid_token', status: 401 });
  return payload;
}

const emailVerified = (p: any) => p.email_verified === true || p.email_verified === 'true';
const isRelay = (p: any) => p.is_private_email === true || p.is_private_email === 'true' || /@privaterelay\.appleid\.com$/i.test(p.email || '');

async function findUser(base44: any, email: string) {
  const all = await base44.asServiceRole.entities.User.filter({ email }, '-created_date', 5).catch(() => []);
  return all.find((u: any) => (u.email || '').toLowerCase() === email.toLowerCase()) || null;
}

const ACCOUNT_EXISTS = 'You already have an account with this email. Log in with your email or Google, then connect Apple in your Profile.';

Deno.serve(async (req) => {
  try {
    if (req.method !== 'POST') return fail(405, 'method_not_allowed', 'Method not allowed');
    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));
    const action = body.action === 'link' ? 'link' : body.action === 'check' ? 'check' : 'sign_in';

    if (action === 'check') {
      const me = await base44.auth.me().catch(() => null);
      if (me?.role !== 'admin') return fail(403, 'forbidden', 'Admins only.');
      const h = embedHeaders();
      if (!h) return Response.json({ secret_present: false, ready: false });
      const probe = await base44Api(`/apps/${APP_ID}/embed-url`, { email: `setup-check-${crypto.randomUUID()}@invalid.example`, target: 'live_site' }, h);
      const accepted = probe.status === 404 || probe.ok;
      return Response.json({
        secret_present: true, credential_accepted: accepted, base44_status: probe.status,
        base44_error: accepted ? undefined : (probe.data?.error || probe.data?.detail || null),
        bundle_ids: BUNDLE_IDS, ready: accepted,
      });
    }

    const headers = embedHeaders();
    if (action === 'sign_in' && !headers) {
      console.error('appleSignInNative: BASE44_EMBED_ACCESS_TOKEN is not set');
      return fail(503, 'setup_incomplete', 'Sign in with Apple isn’t set up yet. Please use another sign-in option.');
    }

    const payload = await verifyApple(base44, body.identityToken, body.nonce);
    const ids = base44.asServiceRole.entities.AppleIdentity;
    const [binding] = await ids.filter({ issuer: APPLE_ISSUER, apple_sub: payload.sub }, '-created_date', 1);

    if (action === 'link') {
      const me = await base44.auth.me().catch(() => null);
      if (!me) return fail(401, 'not_signed_in', 'Sign in first, then connect Apple.');
      if (me.role === 'admin') return fail(403, 'privileged_account', 'Admin accounts can’t use Sign in with Apple.');
      if (binding) {
        if ((binding.user_email || '').toLowerCase() === me.email.toLowerCase()) return Response.json({ success: true, already_linked: true });
        return fail(409, 'apple_in_use', 'This Apple ID is already connected to a different account.');
      }
      const [mine] = await ids.filter({ user_email: me.email }, '-created_date', 1);
      if (mine) return fail(409, 'already_linked', 'Your account is already connected to a different Apple ID.');
      await ids.create({
        issuer: APPLE_ISSUER, apple_sub: payload.sub, user_email: me.email,
        apple_email: emailVerified(payload) ? payload.email || '' : '', is_private_relay: isRelay(payload),
        linked_by: 'signed_in_link', last_sign_in_at: new Date().toISOString(),
      });
      return Response.json({ success: true, linked: true });
    }

    let email: string;
    let isNew = false;
    if (binding) {
      email = binding.user_email;
    } else {
      // A brand-new Apple ID. Only Apple's verified email counts, never one the app sends.
      if (!payload.email || !emailVerified(payload)) {
        return fail(400, 'email_unavailable', 'Apple didn’t share a verified email. Please use another sign-in option.');
      }
      email = String(payload.email).toLowerCase();
      // Never attach to an existing account by email; the owner must prove it first.
      if (await findUser(base44, email)) return fail(409, 'account_exists', ACCOUNT_EXISTS);
      isNew = true;
    }

    const existing = await findUser(base44, email);
    if (existing?.role === 'admin') return fail(403, 'privileged_account', 'Admin accounts can’t use Sign in with Apple.');
    if (existing?.account_deleted) return fail(403, 'account_closed', 'This account was deleted.');

    // Provision as an ordinary user (idempotent: "created" the first time, "exists" after).
    const prov = await base44Api(`/apps/${APP_ID}/users/provisions`, { email, role: 'user' }, headers!);
    if (!prov.ok) {
      if (prov.status === 403) return fail(403, 'privileged_account', 'This account can’t use Sign in with Apple.');
      console.error('appleSignInNative: provision failed', prov.status, prov.data?.error || prov.data?.detail || '');
      return fail(502, 'provision_failed', 'Couldn’t finish signing in. Try again.');
    }
    if (isNew && prov.data?.status === 'exists') return fail(409, 'account_exists', ACCOUNT_EXISTS);

    if (isNew) {
      await ids.create({
        issuer: APPLE_ISSUER, apple_sub: payload.sub, user_email: email,
        apple_email: email, is_private_relay: isRelay(payload),
        linked_by: 'new_account', last_sign_in_at: new Date().toISOString(),
      });
    } else {
      await ids.update(binding.id, { last_sign_in_at: new Date().toISOString() }).catch(() => {});
    }

    // One-time sign-in URL for this same account on the published app. Not logged.
    const mint = await base44Api(`/apps/${APP_ID}/embed-url`, { email, target: 'live_site' }, headers!);
    if (!mint.ok || !mint.data?.embed_url) {
      if (mint.status === 403) return fail(403, 'privileged_account', 'This account can’t use Sign in with Apple.');
      console.error('appleSignInNative: mint failed', mint.status, mint.data?.error || mint.data?.detail || '');
      return fail(502, 'mint_failed', 'Couldn’t finish signing in. Try again.');
    }
    return Response.json({ success: true, new_account: isNew, embed_url: mint.data.embed_url });
  } catch (error) {
    const e = error as any;
    if (e?.status && e?.code) return fail(e.status, e.code, e.message);
    console.error('appleSignInNative failed', e?.message);
    return fail(500, 'server_error', 'Couldn’t finish signing in. Try again.');
  }
});
```

## Client helper: nativeAppleSignIn

Path in the app: `src/lib/nativeAppleSignIn.js`

```js
import { base44 } from '@/api/base44Client';

// Native Sign in with Apple inside the AppNative iOS app.
// AppNative's wrapper injects window.AppNative.appleSignIn on this site's own pages only.
// In a normal browser it's absent and the existing web sign-in is used instead.
export const hasNativeAppleSignIn = () =>
  typeof window !== 'undefined' && typeof window.AppNative?.appleSignIn?.signIn === 'function';

const PENDING_NAME_KEY = 'apple-signin-pending-name';

export class NativeAppleError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

async function appleCredential() {
  const { data } = await base44.functions.invoke('appleSignInNonce', {});
  if (!data?.nonce) throw new NativeAppleError('server_error', 'Couldn’t start Sign in with Apple. Try again.');
  const result = await window.AppNative.appleSignIn.signIn({ nonce: data.nonce });
  if (!result?.success) {
    if (result?.error === 'canceled') throw new NativeAppleError('canceled', '');
    if (result?.error === 'in_progress') throw new NativeAppleError('in_progress', '');
    throw new NativeAppleError(result?.error || 'failed', 'Sign in with Apple didn’t finish. Try again.');
  }
  return { result, nonce: data.nonce };
}

async function callServer(body) {
  try {
    const { data } = await base44.functions.invoke('appleSignInNative', body);
    return data;
  } catch (err) {
    const data = err?.response?.data || err?.data;
    throw new NativeAppleError(data?.error || 'server_error', data?.message || 'Couldn’t finish signing in. Try again.');
  }
}

// On a user tap: Apple's native sheet, server verification, then Base44's one-time sign-in URL.
export async function nativeAppleSignIn() {
  const { result, nonce } = await appleCredential();
  const data = await callServer({ action: 'sign_in', identityToken: result.identityToken, nonce });
  if (!data?.success || !data.embed_url) throw new NativeAppleError(data?.error || 'server_error', data?.message || 'Couldn’t finish signing in. Try again.');
  const name = [result.givenName, result.familyName].filter(Boolean).join(' ').trim();
  if (data.new_account && name) {
    try { localStorage.setItem(PENDING_NAME_KEY, name.slice(0, 80)); } catch { /* storage can be unavailable */ }
  }
  window.location.replace(data.embed_url);
}

// Signed-in user connects their Apple ID (proof of ownership is their current session).
export async function linkNativeApple() {
  const { result, nonce } = await appleCredential();
  const data = await callServer({ action: 'link', identityToken: result.identityToken, nonce });
  if (!data?.success) throw new NativeAppleError(data?.error || 'server_error', data?.message || 'Couldn’t connect Apple. Try again.');
  return data;
}

// After the one-time sign-in, fill the profile name Apple shared if the account has none yet.
export async function applyPendingAppleName(user, refreshUser) {
  let name = null;
  try { name = localStorage.getItem(PENDING_NAME_KEY); } catch { return; }
  if (!name || !user) return;
  try { localStorage.removeItem(PENDING_NAME_KEY); } catch { /* ignore */ }
  // Base44 fills full_name from the email ("jane.doe" for jane.doe@...): treat that as no name.
  const placeholder = (user.email || '').split('@')[0].toLowerCase();
  const current = (user.full_name || '').trim().toLowerCase();
  if (user.display_name || (current && current !== placeholder)) return;
  try { await base44.auth.updateMe({ full_name: name }); refreshUser?.(); } catch { /* not critical */ }
}
```
