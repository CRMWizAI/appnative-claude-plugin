---
name: appnative-wrap
description: Wraps a live web app as a native iOS/Android app with AppNative and takes it through builds, TestFlight and App Store setup. Use when the user says "wrap my app", "turn my Base44 app into an iPhone app", "put my web app on the App Store", "make a native app", "build my app for iOS/Android", "send it to TestFlight", "add testers", "check my build", "turn on push notifications / Face ID", or asks where their AppNative app stands.
---

# AppNative: web app to App Store

The AppNative connector runs as the signed-in AppNative customer. Every tool checks their plan, so never promise a feature or app count the tools haven't confirmed.

## Tools

The connector may list these with an `invoke_` prefix (for example `invoke_list_my_apps`); they're the same tools.


- `list_my_apps`, `get_app`: what exists, latest builds, a `readiness.todo` list. Start every session with `list_my_apps`.
- `list_store_connections`: the user's Apple and Google accounts (ids and status only).
- `list_capabilities`: the menu of native features with plain-language explanations and whether the plan includes each.
- `wrap_new_app`: creates the app, a private GitHub repo for the wrapper, registers the bundle ID and links App Store Connect when possible.
- `update_app_settings`: name, web URL, icon, colors, splash, start path, version, repo, store accounts, native features.
- `start_build`, `build_status`: iOS or Android builds on GitHub Actions. iOS uploads to App Store Connect automatically.
- `link_app_store_app`: links the App Store Connect app once it exists.
- `testflight`: builds, groups, testers, export compliance, beta review.
- `app_store_setup`: age rating, category, review contact, release, pricing, availability, new version, submit.

## Wrapping a new app

1. Confirm the web app is published and get its live https URL. For Base44 apps the published URL is the one to use, not a preview link.
2. Call `list_store_connections`. If there's no connected Apple account, stop the iOS path (Android can continue without one) and walk the user through connecting it. They do this themselves; never ask for the key in chat:
   1. In App Store Connect, open **Users and Access → Integrations → App Store Connect API** and generate a **Team key** with the **Admin** role. Note the Key ID and Issuer ID and download the .p8 file (Apple allows one download).
   2. Open https://appnative.io/store-connections, add an Apple connection, and enter the Key ID, Issuer ID and the .p8 file.
   3. Tell Claude when it's saved. Then call `list_store_connections` again to confirm before continuing.
3. Gather: app name (30 characters max), bundle ID (suggest `com.<brand>.app`, lowercase; it can't change after the first upload), a 1024x1024 PNG icon URL with no transparency, brand and background colors. Ask once for anything missing; don't invent an icon.
4. Call `list_capabilities` and show the user the menu grouped by its `group` field, with each feature's plain-language `what`. Never pick features for them. Point out what's on by default (Essentials), mark anything their plan doesn't include, and remind them to choose only what the web app really uses, since Apple rejects apps that request permissions they never use. If an interactive question tool is available, use it (multi-select, a few groups at a time); otherwise list them and let the user reply with their picks. Pass only their picks as `features`.
5. Call `wrap_new_app`. Report `features_removed_by_plan` plainly if present and point to https://appnative.io/pricing.
6. If `apple.needs_manual_creation` is true, give the user the one manual step: App Store Connect > Apps > + > New App, platform iOS, the same name and bundle ID, any SKU. Apple doesn't allow this through its API. When they say it's done, call `link_app_store_app`.

## Building

- Call `start_build` with `platform: "ios"` or `"android"`. Never rebuild for web-only changes: the native app loads the live site, so published web changes appear without a new build. Rebuild only for native features, icon, splash, name or version changes.
- Poll `build_status` every one to two minutes; iOS takes roughly 10 to 25 minutes plus Apple processing. If the conversation can't wait, tell the user the build_id and to ask "check my build" later.
- On failure, read `failure.github_says`, `failure.failed_step` and `failure.log_excerpt`. If `failure.never_started` is true, GitHub refused to run the job (usually GitHub billing or Actions spending limit on the repo's account); tell the user exactly what GitHub said and don't rebuild until they fix it. Otherwise explain the cause in plain words, fix what the tools can fix (repo, URL, store account, version) and rebuild once. Don't loop on the same failure.
- For each new App Store release, bump `version` with `update_app_settings` before building.

## TestFlight

After an iOS build succeeds and Apple finishes processing:
1. `testflight` `listBuilds`, pick the newest build's id (an App Store Connect id, not the AppNative build id).
2. `setExportCompliance` with `usesNonExemptEncryption: false` for normal HTTPS apps. This also adds the build to internal groups.
3. Internal testers (people on the App Store Connect team): `listGroups`, then `addInternalTesters` with emails. No Apple review needed.
4. External testers: `createGroup` (`isInternal: false`), `addTesters` with emails, fill `updateBetaTestInfo` (feedback email, description, review contact), then `submitForBetaReview`. `togglePublicLink` gives a shareable invite link.
Ask before inviting anyone; confirm the email list with the user first.

## App Store submission

Use `app_store_setup` with `section: "load"` to see what's missing, then save sections one at a time: category, age rating, review contact (with a demo login if the app needs sign-in), pricing, availability, release. Screenshots and description are done in App Store Connect or AppNative's dashboard.
Submitting (`section: "submit"`) sends the app to Apple. Only call it after the user explicitly says to submit, then pass `confirm: true`.

## Rules

- Check `get_app` or `build_status` before telling the user where something stands. Don't claim a build passed, an app is live or a tester was invited without a tool result saying so.
- Never ask for or handle Apple passwords, API private keys or certificates in chat. Those go into AppNative's Store Connections page.
- Keep answers short and plain. Link the user to `dashboard_url` for anything the tools don't cover.

See `references/troubleshooting.md` for common failures.
