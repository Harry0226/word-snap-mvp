# Word Snap for Android

This application runs only packaged assets on a fixed local HTTPS origin in Android
System WebView. It does not request network or storage permissions. The browser,
PWA and APK have independent databases. The full JSON backup in the offline panel
is the transfer format. A restore replaces the local records after confirmation.

## Build

Use JDK 17, Android SDK platform 35 and Build Tools 35, Node.js, zip, and ffmpeg
with libopus. Set ANDROID_HOME, JAVA_HOME and put build-tools, JDK bin and ffmpeg
on PATH. For a release, increment versionCode and versionName in AndroidManifest.xml.
The APK always embeds a snapshot of docs, including the current voice files. It
does not update itself from the web. Before releasing a new build, update the
two versioned APK URLs, download names and labels in docs/index.html, the
attachment name in docs/_headers and the version label in docs/offline.js.

1. Run npm run build:offline.
2. Run npm run build:android -- --publish-file and then npm run sync.
3. Run npm test, npm run check:sync, node tools/browser_smoke_check.js and
   node tools/check_offline_browser.js with Chrome and WebKit.
4. Verify the certificate fingerprint (SHA-256) and use adb install -r to test
   an upgrade over the previous version without deleting the app. In airplane
   mode, check audio, replay, mistakes, backup export/import and a cold start.
5. Publish both directories. Only the signed APK under downloads is public.

## Signing

The signing directory defaults to ~/.local/share/word-snap-android or can be set
with WORD_SNAP_SIGNING_DIR. Store release.p12 and release.pass privately and back
them up securely. Never publish them or put them in the repository. Use --init-key
only for a new application identity, never to replace an existing signing key.
Release certificate SHA-256:
79342eadcb6981cd313f20ce12fa7cf57c819ab8cc2cdb84b7ea6dc51786f0ab.
