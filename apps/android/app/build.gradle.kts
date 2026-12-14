plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "cymru.ffocws.app"
    // Compose BOM 2026.12 needs SDK 37.1+ to compile against; targetSdk stays 36.
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        // Final (Owen, 13 Dec 2026). Never change it: a different id is a different app on Google Play
        // and on phones, and installed copies would stop getting updates.
        applicationId = "com.ffocws.app"
        minSdk = 26
        targetSdk = 36
        // CI sets these from the release tag (v0.2.0 -> versionName 0.2.0); local builds use the defaults.
        versionCode = (project.findProperty("ffocws.versionCode") as String?)?.toInt() ?: 1
        versionName = (project.findProperty("ffocws.versionName") as String?) ?: "0.1.0"

        // The live API. Override for a local API with -Pffocws.apiUrl=http://10.0.2.2:8787 (emulator).
        val apiUrl = (project.findProperty("ffocws.apiUrl") as String?) ?: "https://ffocws-api.owen-triggs.workers.dev"
        buildConfigField("String", "API_URL", "\"$apiUrl\"")
        // The website (password reset, sign-in link pages).
        val webUrl = (project.findProperty("ffocws.webUrl") as String?) ?: "https://ffocws-web.pages.dev"
        buildConfigField("String", "WEB_URL", "\"$webUrl\"")
    }

    androidResources {
        // Only the two languages ffocws supports; generates the per-app language list.
        generateLocaleConfig = true
        localeFilters += listOf("en", "cy")
    }

    // Release signing for the APK we hand out (GitHub Releases and the website). Android only installs an
    // update over an app signed with the same key, so CI reads one permanent keystore from secrets
    // (docs/android-signing.md). The keystore and passwords are never committed.
    //   FFOCWS_KEYSTORE           path to the .jks file
    //   FFOCWS_KEYSTORE_PASSWORD  store password
    //   FFOCWS_KEY_ALIAS          key alias (ffocws)
    //   FFOCWS_KEY_PASSWORD       key password (same as the store password if keytool didn't ask)
    // Without a keystore, release builds fall back to the debug key, unless -Pffocws.requireReleaseSigning=true
    // (set by the release workflow on tags), which fails the build instead of publishing a debug-signed APK.
    val releaseKeystore = System.getenv("FFOCWS_KEYSTORE")?.takeIf { it.isNotBlank() }?.let { file(it) }
    val requireReleaseSigning = (project.findProperty("ffocws.requireReleaseSigning") as String?) == "true"
    if (releaseKeystore != null) {
        check(releaseKeystore.exists()) { "FFOCWS_KEYSTORE points at a missing file: $releaseKeystore" }
        listOf("FFOCWS_KEYSTORE_PASSWORD", "FFOCWS_KEY_ALIAS").forEach { name ->
            check(!System.getenv(name).isNullOrBlank()) { "$name is not set, but FFOCWS_KEYSTORE is" }
        }
    } else {
        check(!requireReleaseSigning) {
            "Release signing is required but FFOCWS_KEYSTORE is not set. See docs/android-signing.md."
        }
    }
    signingConfigs {
        if (releaseKeystore != null) {
            create("release") {
                storeFile = releaseKeystore
                storePassword = System.getenv("FFOCWS_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("FFOCWS_KEY_ALIAS")
                keyPassword = System.getenv("FFOCWS_KEY_PASSWORD")?.takeIf { it.isNotBlank() }
                    ?: System.getenv("FFOCWS_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.kotlinx.coroutines.android)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    debugImplementation(libs.androidx.compose.ui.tooling)
}
