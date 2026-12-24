# Word Snap for Android

This application runs only packaged assets on a fixed local HTTPS origin in Android
System WebView. The native updater and uncached Bai recordings use the network. The system speech engine
may need to download Mandarin voice data before its first playback. The browser,
PWA and APK have independent databases. The full JSON backup in the offline panel
is the transfer format. A restore replaces the local records after confirmation.

## Listening

The official pack reads English from packaged Ogg recordings. For Chinese,
install a Mandarin voice in Android text-to-speech settings for offline playback.
The optional 柏老师 pack uses recorded MP3s for both languages, including
on the lock screen. A group needs both recordings for each word to be selectable.
The foreground media service owns the bilingual playlist, handles headset pause,
audio focus and the sleep deadline, and stops when the player closes. Verify
screen-off playback and airplane mode after preparing the device voice.

## Updates

For 1.4 or earlier install 1.5 over the existing app once (do not uninstall).
On launch and when resuming, the native client checks downloads/android-version.json
on teacherdai.loc.cc with harry0226.github.io/word-snap-mvp as fallback. It does
not send saved records. With notifications enabled, Android also schedules a
network-only check every six hours. Delivery depends on OS scheduling, not a
real-time push service. The student initiates the download, grants install
permission if necessary, then confirms the update in the system installer.
The WebView loads only packaged assets, including when an update fails.
The home-screen web app continues to update separately via its service worker.

## Build

Use JDK 17, Android SDK platform 35 and Build Tools 35, Node.js, zip, and ffmpeg
with libopus. Set ANDROID_HOME, JAVA_HOME and put build-tools, JDK bin and ffmpeg
on PATH. For a release, increment versionCode and versionName in AndroidManifest.xml.
Both APKs embed the current app shell and all official English recordings.
Before releasing a new build, update the
two versioned APK URLs, download names and labels in docs/index.html, the
attachment name in docs/_headers. The installed version is read from Android.

1. Run npm run build:offline.
2. Run npm run build:android -- --publish-file and then npm run sync.
3. Run npm test, npm run check:sync, node tools/browser_smoke_check.js and
   node tools/check_offline_browser.js with Chrome and WebKit.
4. Verify the certificate fingerprint (SHA-256) and use adb install -r to test
   an upgrade over the previous version without deleting the app. In airplane
   mode, check audio, replay, mistakes, backup export/import and a cold start.
5. Publish both directories, including downloads/word-snap.apk and its generated
   downloads/android-version.json together. Never reuse a published versionCode.
   Check both hosts for a matching SHA-256 and test the in-app upgrade flow.

## 柏老师 voice pack in 1.7

The standard upgrade includes the English and Chinese sample, the full catalog
and SHA-256 checksums for every clip. For the first playback of each recording,
the native loader requests the MP3 from the production site, falls back to
GitHub Pages if needed, verifies the bytes and stores them in private app
storage. WebView and the background listening service share these recordings.
Version 1.6 will only install an APK up to 25 MiB served directly from the
original download path. Keep the update metadata and standard APK together.

Run `npm run build:android -- --bai` for a separate fully offline edition.
It has the same ID, version code and signing certificate. Distribute the large
`output/android/word-snap-bai.apk` as a separate release asset. Its build checks
the packaged recordings against the source bytes.

For the persistent data test run `node tools/check_bai_upgrade.js docs/downloads/word-snap.apk`
with Playwright available. It loads the real 1.6 and current APK web assets on
the Android WebView origin, with an isolated Chrome user profile. A device test
also needs to check audio, app updates and lock screen controls.

## Signing

The signing directory defaults to ~/.local/share/word-snap-android or can be set
with WORD_SNAP_SIGNING_DIR. Store release.p12 and release.pass privately and back
them up securely. Never publish them or put them in the repository. Use --init-key
only for a new application identity, never to replace an existing signing key.
Release certificate SHA-256:
79342eadcb6981cd313f20ce12fa7cf57c819ab8cc2cdb84b7ea6dc51786f0ab.
