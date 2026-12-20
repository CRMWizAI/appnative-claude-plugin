# AppNative for Claude

Wrap a live web app as a native iOS and Android app, build it, send it to TestFlight and prepare the App Store listing, all from chat.

## Setup
1. Have an AppNative account (https://appnative.io) with an app wrap plan.
2. In AppNative, connect your Apple developer account (App Store Connect API key) and GitHub.
3. Install this plugin. The first time Claude uses it, sign in to AppNative when asked.

## Install

**Claude app:** find AppNative in the plugins directory and add it, or download the latest release and upload it under Plugins.

**Claude Code:**
```
/plugin marketplace add CRMWizAI/appnative-claude-plugin
/plugin install appnative@appnative
```

**Connector only:** add a custom connector with the URL `https://appnative.io/api/mcp`.

Full guide: https://appnative.io/claude

## What's inside
- `appnative-wrap` skill: wrap, pick native features, build, TestFlight and App Store setup
- `appnative-apple-sign-in` skill: native Sign in with Apple for Base44 apps (Apple guideline 4.8)
- The AppNative MCP connector

## Try
- "Wrap my Base44 app at https://myapp.base44.app as an iPhone app"
- "Turn on push notifications and Face ID, then build for iOS"
- "Check my build"
- "Add jamie@example.com as a TestFlight tester"
- "What's left before I can submit to the App Store?"
- "Set up native Sign in with Apple for my app" (needs the Base44 connector too)

Connector: https://appnative.io/api/mcp (OAuth sign-in with your AppNative account).
