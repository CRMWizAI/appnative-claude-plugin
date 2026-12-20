# Common AppNative issues

- **"No Apple account is attached"**: set `apple_store_connection_id` with `update_app_settings` (ids from `list_store_connections`).
- **"Not linked to App Store Connect"**: the App Store Connect app doesn't exist yet or lives in another Apple team. Create it with the same bundle ID, or connect an API key from the team that owns it, then `link_app_store_app`.
- **App limit reached / needs_plan**: the plan's app allowance or monthly build limit is used up. Failed builds don't count. Point to https://appnative.io/pricing.
- **Feature switched off by plan**: the plan doesn't include it. Name the feature and point to Pricing; don't retry.
- **Build didn't start, no GitHub repo**: the user has no GitHub connected. Connect it at https://appnative.io/settings, or pass an existing `github_repo_url`.
- **Build failed on signing**: usually an expired certificate or wrong team. Check the Apple account in Store Connections.
- **Build succeeded but not in TestFlight**: Apple is still processing (5 to 30 minutes). Check `listBuilds` again later.
- **White screen in the app**: the web URL is wrong or the site isn't published. Fix `web_url`; no rebuild needed.
- **Apple rejection for "minimum functionality" (4.2)**: add native value (push, Face ID, haptics, offline screen) and make sure the app isn't just a website clone.
