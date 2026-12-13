// AGP 9 has Kotlin built in, so only the Compose compiler plugin is added here.
plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.compose) apply false
}
