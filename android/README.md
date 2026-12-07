# PropSara Android app (Trusted Web Activity)

The Android app is a thin shell that opens https://www.propsara.com full screen. Website deploys update the app
automatically; the app itself only needs a new release for shell changes (name, icon, version).

## One-time setup
1. Install Node 20+, JDK 17 and the Android SDK command-line tools (Bubblewrap can download JDK and SDK for you the first time you run it).
2. `npm i -g @bubblewrap/cli`

## Build
```bash
mkdir propsara-twa && cd propsara-twa
bubblewrap init --manifest https://www.propsara.com/manifest.webmanifest
```
Answer the prompts:
- Application ID (package name): `com.propsara.app`. **Permanent once published; pick it carefully.**
- Name: `PropSara - Amaravati Plots`. Launcher name: `PropSara`.
- Enable notifications: yes (the site already sends web push).
- Create a new signing key when asked. Keep the `.keystore` file and its passwords **out of git** and back them up; this is your *upload key*.

```bash
bubblewrap build        # makes app-release-bundle.aab (upload this) and app-release-signed.apk (test on a phone)
bubblewrap install      # optional: installs the APK on a phone connected with USB debugging
```

## Link the app to the site (removes the browser address bar)
1. Play Console: your app, Setup, **App signing**. Copy the **SHA-256 certificate fingerprint** of the app signing key (Play re-signs the app, so this is not your upload key's fingerprint).
2. Add it to the `sha256_cert_fingerprints` list in `web/public/.well-known/assetlinks.json` (it already holds the upload key's fingerprint, which is what a side-loaded test APK is signed with), deploy, and check https://www.propsara.com/.well-known/assetlinks.json opens:
```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "com.propsara.app",
    "sha256_cert_fingerprints": ["PASTE:THE:PLAY:APP:SIGNING:SHA256"]
  }
}]
```
Until this file is live the app opens with a browser bar showing.

## Play Console checklist (personal account, India)
- Closed testing track: upload the `.aab`, add 12+ testers (a Google Group or email list), keep them opted in for 14 days in a row, then apply for production access.
- Store listing: name, short and full description (English, plus Telugu if you like), 512px icon, 1024x500 feature graphic, 2-8 phone screenshots.
- Privacy policy URL: https://www.propsara.com/privacy. Account deletion URL: https://www.propsara.com/delete-account. Both must be live before you submit.
- Data safety form: personal info (name, phone, email), photos, and user content (listings, messages). Data is encrypted in transit; users can request deletion.
- App content: content rating questionnaire, target audience (18+), ads (none), "not a government app" declaration.
- Countries: India (add others if you want).
- Don't use government logos or wording suggesting APCRDA ownership in the icon or listing.
