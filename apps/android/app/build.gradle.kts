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
        // TODO: set the real application id before the first Play upload; it can never change after that.
        // "com.example." is a placeholder that Google Play refuses, so it can't ship by accident.
        applicationId = "com.example.ffocws"
        minSdk = 26
        targetSdk = 36
        // CI sets these from the release tag (v0.2.0 -> versionName 0.2.0); local builds use the defaults.
        versionCode = (project.findProperty("ffocws.versionCode") as String?)?.toInt() ?: 1
        versionName = (project.findProperty("ffocws.versionName") as String?) ?: "0.1.0"

        // The live API. Override for a local API with -Pffocws.apiUrl=http://10.0.2.2:8787 (emulator).
        val apiUrl = (project.findProperty("ffocws.apiUrl") as String?) ?: "https://ffocws-api.owen-triggs.workers.dev"
        buildConfigField("String", "API_URL", "\"$apiUrl\"")
    }

    androidResources {
        // Only the two languages ffocws supports; generates the per-app language list.
        generateLocaleConfig = true
        localeFilters += listOf("en", "cy")
    }

    // Release signing for the APK we hand out (GitHub Releases and the website). Every update must be
    // signed with the same key or Android refuses to install it over the old one, so CI reads the
    // keystore from secrets (see README). Without them, release falls back to the debug key.
    val releaseKeystore = System.getenv("FFOCWS_KEYSTORE")?.let { file(it) }?.takeIf { it.exists() }
    signingConfigs {
        if (releaseKeystore != null) {
            create("release") {
                storeFile = releaseKeystore
                storePassword = System.getenv("FFOCWS_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("FFOCWS_KEY_ALIAS")
                keyPassword = System.getenv("FFOCWS_KEY_PASSWORD")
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
