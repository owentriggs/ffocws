# ffocws for Android

Native Kotlin app with Jetpack Compose. Open this folder (`apps/android`) in Android Studio.

## What it does

1. **Language** chosen on first launch, stored with Android's per-app language setting, never mixed.
2. **Sign in** with an emailed link (the API's default) or a password. The app uses the API's
   `mode: "token"` and keeps the `fss_…` session token in app-private storage (backup is off).
3. **Pair the dock.** The app is model-aware (`ble/DockModels.kt`). FfocwsB-1 has no display, so it
   asks for the **6-digit setup code** from the dock's sticker. The API checks the code first
   (`POST /v1/devices/pair { dockId, setupCode }`), then the phone bonds with the same code as the BLE
   passkey (`ble/DockBonding.kt`). `dockId` is the dock's public BLE address, colons removed, lowercase.
4. **Focus.** `focus/FocusService.kt` is a `connectedDevice` foreground service holding the BLE link.
   The dock's State characteristic drives `focus/FocusController.kt`:
   - placed (1): Do Not Disturb on, new session, `POST /v1/sessions` with the start;
   - lifted (0): Do Not Disturb back as it was, the same session id posted again with `endedAt`.
   - Backup ends: link lost for 90 s (`signal_lost`, at the last time the dock saw the phone),
     charging stops while the link is down (`lifted`), a restart mid-session (`recover()` at app
     start and boot), a 12-hour cap, and the "End session" button (`manual`).
   - Sessions queue on the phone first and upload when there's a connection, so nothing is lost offline.
5. **Unpair** sends `forget` to the dock over Config, then `DELETE /v1/devices/:id`, then removes the bond.

Strings come from `packages/i18n` (the `android` section). After changing copy there, run
`pnpm --filter @ffocws/i18n android-strings` to regenerate `res/values*/strings.xml`.
Design tokens: `ui/Tokens.kt` mirrors `packages/tokens`.

## Build

```sh
./gradlew assembleDebug        # needs JDK 17+ and the Android SDK (Android Studio installs both)
./gradlew installDebug         # onto a phone with USB debugging on
./gradlew assembleDebug -Pffocws.apiUrl=http://10.0.2.2:8787   # against `pnpm dev` from the emulator
```

The API address is `BuildConfig.API_URL`, the live Worker by default.

## Releases

`.github/workflows/android-release.yml` builds the APK on every pull request that touches the app
(as a check, with the APK attached to the run) and publishes a **GitHub Release** on a version tag:

```sh
git tag v0.2.0 && git push origin v0.2.0
```

or run "Android release" from the Actions tab with a version. The release asset is always called
`ffocws.apk`, so `https://github.com/owentriggs/ffocws/releases/latest/download/ffocws.apk`
(the website's download link) is always the newest.

**Signing key (do this before the first release people install).** Android only installs an update
over an app signed with the same key, so every release must use one permanent key:

```sh
keytool -genkeypair -v -keystore ffocws-release.jks -alias ffocws -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 ffocws-release.jks    # PowerShell: [Convert]::ToBase64String([IO.File]::ReadAllBytes("ffocws-release.jks"))
```

Add repository secrets `ANDROID_KEYSTORE_BASE64` (that output), `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS` (`ffocws`) and `ANDROID_KEY_PASSWORD`. Keep the `.jks` file and passwords
somewhere safe: losing them means everyone has to uninstall and reinstall. Without the secrets, CI
signs with a throwaway debug key.

## Still to do

- **Application id**: still the placeholder `com.example.ffocws`. Choose it before the first release
  people install; changing it later makes a different app.
- **Sign-in link opening the app** needs `https://ffocws-web.pages.dev/.well-known/assetlinks.json`
  with the app id and the release key's SHA-256. Until then the link opens the website, and the app
  lets the person paste the link instead (or use a password).
- **Reconcile with the final BLE/pairing contract** (`docs/ble-protocol.md` and the device routes):
  look for `RECONCILE` in the code. Field names of the pair response, error codes, and `dockId` on
  `/v1/sessions` were built to the agreed contract before those routes merged.
- **Needs a real phone and dock**: BLE bonding with the passkey (phone makers differ), background
  reconnection, Do Not Disturb on Android 15+ (consider `AutomaticZenRule`), the boot receiver.
