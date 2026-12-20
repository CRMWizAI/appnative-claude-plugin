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
