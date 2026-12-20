# Apple sign-in: what to build

Write these five files into the customer's Base44 app with the Base44 connector. Follow the Base44 coding skills for file layout, imports and the backend function format. Fill in the app id, the workspace id (`organization_id` from the preflight) and the AppNative bundle ID where this spec mentions them. Keep every security rule below exactly; they are what makes this safe.

## 1. Entity `AppleNonce` (base44/entities/AppleNonce.jsonc)

Single-use nonces for one sign-in attempt each.

- Fields: `nonce` (string, required), `expires_at` (date-time, required), `used` (boolean, default false), `used_at` (date-time).
- Row-level security: create, read, update and delete all limited to `role: admin`. Only the two backend functions touch it, through the service role.

## 2. Entity `AppleIdentity` (base44/entities/AppleIdentity.jsonc)

The durable link between one Apple account and one app account.

- Fields: `issuer` (string, required: Apple's verified `iss`), `apple_sub` (string, required: Apple's verified `sub`, stable per developer team), `user_email` (string, required: the Base44 account it signs in to), `apple_email` (string: the verified email Apple shared, may be a Hide My Email relay), `is_private_relay` (boolean), `linked_by` (enum `new_account` | `signed_in_link`), `last_sign_in_at` (date-time).
- Row-level security: all four operations limited to `role: admin`.

## 3. Backend function `appleSignInNonce`

- POST only (405 otherwise).
- Make 32 cryptographically random bytes, encode them base64url without padding.
- Save an `AppleNonce` with that value, `expires_at` five minutes from now, `used: false`, using the service role.
- Return `{ nonce }`. On failure log only the error message and return a 500 with a friendly message.

## 4. Backend function `appleSignInNative`

POST only. Body has `action`: `sign_in` (default), `link`, or `check`. Every error response is `{ success: false, error: <code>, message: <user-facing text> }` with the status shown.

### Configuration

- App id, workspace id and the allowed bundle ID list come from env vars `BASE44_APP_ID`, `BASE44_WORKSPACE_ID` and `APPLE_BUNDLE_IDS` (comma-separated), falling back to the values you fill in.
- The credential comes only from the secret `BASE44_EMBED_ACCESS_TOKEN`. If the secret `BASE44_EMBED_CREDENTIAL_TYPE` is `api_key`, send it in an `api_key` header; otherwise send it as `Authorization: Bearer`. Always add `X-Active-Workspace-Id` and `Content-Type: application/json`. The credential never leaves this function and never appears in logs or responses.
- Embed API calls go to Base44's platform API (the same host the Base44 connector's `execute_api` uses), paths `/apps/{app_id}/users/provisions` and `/apps/{app_id}/embed-url`.

### Verifying Apple's token (used by `sign_in` and `link`)

1. Require `identityToken` and `nonce` as non-empty strings, else 400 `invalid_request`.
2. Verify the identity token as a JWT against Apple's published Sign in with Apple JSON Web Key Set: algorithm RS256, issuer must be Apple's Sign in with Apple issuer, audience must be one of the allowed bundle IDs, 30 seconds clock tolerance. Any failure: 401 `invalid_token`.
3. The token's `nonce` claim must equal the request's `nonce`, else 401 `nonce_mismatch`.
4. Look up that nonce in `AppleNonce` (service role). It must exist, be unused and unexpired, else 401 `nonce_invalid` ("This sign-in attempt expired. Try again."). Mark it used with `used_at` now.
5. Require a `sub` claim, else 401 `invalid_token`.

Treat `email_verified` and `is_private_email` as true when they are `true` or `"true"`. An address ending in `@privaterelay.appleid.com` also counts as a relay.

### action `check` (admins only)

- Caller must be signed in with `role: admin`, else 403 `forbidden`.
- No secret: return `{ secret_present: false, ready: false }`.
- Otherwise call the embed-url endpoint for a made-up address like `setup-check-<uuid>@invalid.example` with `target: live_site`. A 404 or success means the credential is accepted. Return `{ secret_present: true, credential_accepted, base44_status, base44_error (only when not accepted), bundle_ids, ready }`. Creates nothing.

### action `link` (signed-in user attaches Apple)

1. Verify Apple's token as above.
2. Caller must be signed in (401 `not_signed_in`) and not an admin (403 `privileged_account`).
3. If this issuer + sub is already linked: same account returns `{ success: true, already_linked: true }`; another account returns 409 `apple_in_use`.
4. If the caller's account already has a different Apple link: 409 `already_linked`.
5. Create the `AppleIdentity` with `linked_by: signed_in_link`, the verified email only if `email_verified`, and the relay flag. Return `{ success: true, linked: true }`.

### action `sign_in` (signed out)

1. If the credential secret is missing: log that it is missing and return 503 `setup_incomplete` ("Sign in with Apple isn't set up yet. Please use another sign-in option.").
2. Verify Apple's token as above.
3. Find the `AppleIdentity` by issuer + sub.
   - Found: use its `user_email`.
   - Not found (new Apple ID): Apple must have shared a verified email, else 400 `email_unavailable`. Lowercase it. If any app user already has that email, return 409 `account_exists` with "You already have an account with this email. Log in with your email or Google, then connect Apple in your Profile." Never attach an Apple ID to an existing account by email, and never use an email sent by the app.
4. If the account exists and is an admin: 403 `privileged_account`. If it is deleted: 403 `account_closed`.
5. Provision the user through the embed provisions endpoint with `{ email, role: "user" }`. A 403 maps to `privileged_account`; other failures log only status and error code and return 502 `provision_failed`. For a new Apple ID, a provision result of `exists` means 409 `account_exists`.
6. New Apple ID: create the `AppleIdentity` (`linked_by: new_account`). Existing: update `last_sign_in_at`.
7. Mint the one-time sign-in URL through the embed-url endpoint with `{ email, target: "live_site" }`. 403 maps to `privileged_account`; other failures return 502 `mint_failed`. Never log the URL.
8. Return `{ success: true, new_account, embed_url }`.

Never create User records or sessions directly, never turn off MFA, and never loosen the app's sign-in rules. Unexpected errors log only the message and return 500 `server_error`.

## 5. Client helper (src/lib/nativeAppleSignIn.js)

Uses the app's existing Base44 client.

- `hasNativeAppleSignIn()`: true only when `window.AppNative.appleSignIn.signIn` is a function (AppNative's iOS wrapper adds it; browsers don't have it).
- `NativeAppleError`: an Error with a `code`.
- Internal `appleCredential()`: invoke `appleSignInNonce`, then `window.AppNative.appleSignIn.signIn({ nonce })`. If the result isn't successful, throw `canceled` or `in_progress` with an empty message for those two errors, otherwise a friendly message. Return the result and the nonce.
- Internal `callServer(body)`: invoke `appleSignInNative`; on error, rethrow as `NativeAppleError` with the server's `error` and `message`.
- `nativeAppleSignIn()`: get the credential, call `sign_in` with `identityToken` and `nonce`, require `success` and `embed_url`. If it's a new account and Apple shared a given/family name, save the joined name (max 80 characters) in localStorage under `apple-signin-pending-name`, ignoring storage errors. Then `window.location.replace(embed_url)`.
- `linkNativeApple()`: get the credential, call `link`, require `success`, return the data.
- `applyPendingAppleName(user, refreshUser)`: read and remove the pending name. Skip if there's no name or user, if the user has a `display_name`, or if `full_name` is set to something other than the email's local part (Base44 fills the email's local part as a placeholder). Otherwise `updateMe({ full_name: name })` and call `refreshUser`. Ignore errors.
