# ffocws for Android

Native Kotlin app with Jetpack Compose. Open this folder (`apps/android`) in Android Studio.

- **Language:** chosen on first launch, stored with Android's per-app language setting, never mixed.
  Strings come from `packages/i18n`: after changing copy there, run
  `pnpm --filter @ffocws/i18n android-strings` to regenerate `res/values*/strings.xml`.
- **Design tokens:** `ui/Tokens.kt` mirrors `packages/tokens`.
- **Do Not Disturb:** `dnd/DndController.kt` (needs "Do Not Disturb access", granted once in settings).
- **Dock:** `ble/DockScanner.kt` scans for FfocwsB-1 using the UUIDs in `ble/DockProtocol.kt`.
- **Wireless charging check:** `power/PowerState.kt`.

## Build

```sh
./gradlew assembleDebug        # needs JDK 17+ and the Android SDK (Android Studio installs both)
./gradlew installDebug         # onto a phone with USB debugging on
```

Versions (AGP 9.5, Gradle 9.6, Compose BOM 2026.12.00, compileSdk 36) are in
`gradle/libs.versions.toml`. This skeleton was written without an Android SDK to hand, so the
first Gradle sync in Android Studio is the first real build: accept any version bumps it suggests.
