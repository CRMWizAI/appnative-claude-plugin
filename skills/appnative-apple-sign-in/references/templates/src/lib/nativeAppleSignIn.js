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
