# Android release signing

Every APK we publish (GitHub Releases, and the website's download link) is signed with **one
permanent key**. Android only installs an update over an app signed with the same key, so if the key
changes or is lost, everyone has to uninstall ffocws (losing its local history) and install it again.

The key lives in a keystore file that **never goes in git**. GitHub Actions gets it from repository
secrets, and `apps/android/app/build.gradle.kts` reads it from environment variables.

## 1. Make the keystore (once, on your PC)

Android Studio ships `keytool`. In PowerShell, from a folder **outside** the repo (for example
`Documents\ffocws-keys`):

```powershell
& "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -v `
  -keystore ffocws-release.jks -storetype PKCS12 `
  -alias ffocws -keyalg RSA -keysize 4096 -validity 10000 `
  -dname "CN=ffocws, O=ffocws, C=GB"
```

It asks for a password twice. Use a long random one (a password manager can make it). With PKCS12
the key password is the same as the store password, so there is only one to keep.

**Back up `ffocws-release.jks` and the password** in two places (for example your password manager
and an encrypted USB stick). Don't put the file in the repo, OneDrive's shared folders, or chat.

## 2. Add the GitHub secrets

With the GitHub CLI, in the same folder:

```powershell
$b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\ffocws-release.jks"))
$b64 | gh secret set ANDROID_KEYSTORE_BASE64 --repo owentriggs/ffocws
gh secret set ANDROID_KEYSTORE_PASSWORD --repo owentriggs/ffocws   # paste the password, Enter
gh secret set ANDROID_KEY_PASSWORD --repo owentriggs/ffocws        # the same password again
"ffocws" | gh secret set ANDROID_KEY_ALIAS --repo owentriggs/ffocws
```

Or on github.com: the repo, **Settings → Secrets and variables → Actions → New repository secret**,
once per name:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the base64 text of `ffocws-release.jks` (the `$b64` above) |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_PASSWORD` | the same password (PKCS12) |
| `ANDROID_KEY_ALIAS` | `ffocws` |

## 3. Release

```powershell
git tag v0.1.0
git push origin v0.1.0
```

or run **Actions → Android release → Run workflow** with a version. The workflow builds a signed
release APK and publishes it as a GitHub Release with `ffocws.apk` (always the newest, which is what
the website links to) and `ffocws-<version>.apk`. A release **refuses to publish** if the secrets
are missing, so a debug-signed APK can't go out by accident. Pull request builds don't need the
secrets.

The run's summary shows the signing certificate's SHA-256. That value goes in the website's
`/.well-known/assetlinks.json` so emailed sign-in links open the app.

## Building a signed APK locally (optional)

```powershell
$env:FFOCWS_KEYSTORE = "$HOME\Documents\ffocws-keys\ffocws-release.jks"
$env:FFOCWS_KEYSTORE_PASSWORD = "<password>"
$env:FFOCWS_KEY_ALIAS = "ffocws"
cd apps\android; .\gradlew assembleRelease
```

## Later: Google Play

When ffocws goes on Google Play, use **Play App Signing** (the default for new apps). Google keeps
the app signing key in its own key store and signs what phones download; you sign uploads with a
separate **upload key**, which Google can reset if it's ever lost or leaked.

When you set it up, choose to **use an existing app signing key** and upload this keystore's key
(Play Console gives you its encryption tool for that), then make a new keystore with the command
above as your upload key. That way the Play version and the website APK share one signing key, and
people who installed from the website can update from Play without reinstalling. If Play generates a
new key instead, website installs and Play installs become separate, and moving between them means
uninstalling first.
