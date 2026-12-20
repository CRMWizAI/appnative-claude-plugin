---
name: appnative-apple-sign-in
description: Sets up native Sign in with Apple for a Base44 app wrapped with AppNative, so Apple's own sheet signs users in and new users land in the app's App Users. Use when the user says "set up Apple sign in", "Apple rejected my app for Sign in with Apple", "guideline 4.8", "native Apple login", "Sign in with Apple isn't working in my iOS app", or asks to make Apple sign-in work in their AppNative app.
---

# Native Sign in with Apple for AppNative + Base44

Apple rejects iOS apps that offer Google or other social logins without Sign in with Apple, and rejects web-based Apple sign-in pages inside an app. AppNative's iOS wrapper ships a native bridge (`window.AppNative.appleSignIn.signIn({ nonce })`) that opens Apple's own sheet and returns Apple's identity token. This skill wires the customer's Base44 app to that bridge with Base44's documented embed APIs so a verified Apple user becomes a real App User with a real Base44 session.

Do the work yourself with the Base44 connector (read_file, write_file, edit_file, execute_api) and the AppNative connector. The user only does the one step Base44 doesn't allow over the API: creating an access token. Keep everything else off their plate.

## What you need first

- The customer's Base44 app id, and that the app is **published** (one-time sign-in URLs use the live site).
- Their AppNative app (`list_my_apps` / `get_app`): note `bundle_id` and confirm `ios_features.apple_sign_in` is true. If not, turn it on with `update_app_settings` (features: { apple_sign_in: true }). That needs one new iOS build; `start_build` also enables the Sign in with Apple capability on the bundle ID through the signing profile.
- The Base44 app's sign-in settings: `GET https://<app-domain>/api/apps/public/login-info/by-id/<app_id>` (no auth). Read `auth_config.mfa_policy` and `organization_id` (the workspace id).

## Preflight (stop and report if any fails; change nothing)

1. `mfa_policy` must not be `required`. Base44's embedded sign-in doesn't work when MFA is required. Never turn MFA off to make this work.
2. The app must be published (`last_deployed_at` set, `is_unpublished` false).
3. `organization_id` gives the workspace id for the `X-Active-Workspace-Id` header.
4. Find how the app signs in today: custom Login/Register pages calling `base44.auth.loginWithProvider('apple', …)` or a shared helper, or Base44's hosted login. Find the exact place the Apple button's click lands.

## Build it (follow references/implementation-spec.md)

Read references/implementation-spec.md and the Base44 coding skills, then write the code yourself. The spec gives every field, step, error code and security rule; keep them exactly.

1. Entities: `base44/entities/AppleNonce.jsonc`, `base44/entities/AppleIdentity.jsonc` (admin-only access; functions use the service role).
2. Functions: `base44/functions/appleSignInNonce/entry.ts` and `base44/functions/appleSignInNative/entry.ts`, with the app id, workspace id and the AppNative bundle ID filled in (several bundle IDs can be comma-separated).
3. Client helper: `src/lib/nativeAppleSignIn.js`.
4. Wire the Apple button: where the app starts Apple sign-in, add first: `if (provider === 'apple' && hasNativeAppleSignIn()) return nativeAppleSignIn();` Browsers keep their current flow untouched. Never fall back to the web Apple flow on iOS; show the server's `message` instead.
5. Make the Login/Register error handlers ignore `err.code === 'canceled'` and `'in_progress'` (the user just closed Apple's sheet).
6. Add a "Connect Sign in with Apple" row to the profile/settings page, shown only when `hasNativeAppleSignIn()`, calling `linkNativeApple()`. This is how existing members (email/Google accounts) attach Apple after proving ownership by being signed in.
7. After the app loads the signed-in user, call `applyPendingAppleName(user, reload)` once so the name Apple shares on first sign-in fills an empty profile name.
8. Lint/build, `create_checkpoint`, then publish. No new iOS build is needed for these web changes.

## The one step for the user: the access token

Check first: `GET /api/apps/{app_id}/secrets` (names only). If `BASE44_EMBED_ACCESS_TOKEN` is already there, skip to Verify.

Otherwise give the user exactly this, filled in with their workspace and app names:

1. In Base44, open your workspace settings → **API keys and tokens** (older accounts: **Secrets**) → **Personal access tokens** tab → **Create access token**. Name it "AppNative Apple sign-in". Make it in the same workspace the app lives in, with access to this app and full access.
2. Copy the token once it's shown.
3. Open the app in Base44 → **Dashboard → Secrets → Add Secret**. Name: `BASE44_EMBED_ACCESS_TOKEN`. Value: paste the token. Save.
4. Tell me when it's saved.

If they'd rather use a workspace API key (plans that include it): give it **Provision app users** and **Mint embed sign-in tokens** permissions and access to the app, save it as `BASE44_EMBED_ACCESS_TOKEN`, and add a second secret `BASE44_EMBED_CREDENTIAL_TYPE` = `api_key`.

Never ask for the token in chat, never set it yourself, never put it in code, URLs or logs.

## Verify

1. `GET /api/apps/{app_id}/secrets` shows `BASE44_EMBED_ACCESS_TOKEN`.
2. Run the admin check: call the `appleSignInNative` function with `{ "action": "check" }` as an admin of the app (for example, mint a `live_site` embed URL for an admin test account with the Base44 API, open it in a browser tab, then `fetch('/api/apps/<app_id>/functions/appleSignInNative', { method: 'POST', headers: { Authorization: 'Bearer ' + localStorage.getItem('base44_access_token'), 'Content-Type': 'application/json' }, body: '{"action":"check"}' })`). Expect `ready: true` (Base44 answers 404 unknown_user for the fake address, which proves the credential works). `401/403` means the token is wrong, read-only, or from another workspace.
3. Without a real device you can still confirm a fake token is rejected: `{"action":"sign_in","identityToken":"a.b.c","nonce":"x"}` → `invalid_token`.

## Hand off with a TestFlight checklist

1. Login and Register: "Continue with Apple" opens Apple's native sheet, not the appleid.apple.com page.
2. A new Apple ID (try Hide My Email) signs in, appears in App Users with an @privaterelay.appleid.com address, and opens a protected page.
3. Sign out and back in with Apple: same user, no duplicate in App Users.
4. Cancel on Apple's sheet: stays signed out, no error.
5. An Apple ID whose email already has an account gets "log in another way, then connect Apple"; after Profile → Connect, Apple sign-in reaches that account.
State plainly what you could not verify (real Apple tokens only exist on a device).

## Things to tell the user

- Members who signed up earlier through Base44's web Apple flow and have no password or Google login will see the "already have an account" message in the iOS app until they connect Apple from a signed-in session. That's required so nobody can take over an account by email.
- Apple's user IDs are per developer team. If the app later ships under a different Apple team or bundle ID, update `APPLE_BUNDLE_IDS` and plan a migration for existing links.
