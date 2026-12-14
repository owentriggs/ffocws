package cymru.ffocws.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.core.os.LocaleListCompat
import cymru.ffocws.app.ui.FfColor
import cymru.ffocws.app.ui.FfSize
import cymru.ffocws.app.ui.FfSpace
import cymru.ffocws.app.ui.HeaderTab
import cymru.ffocws.app.ui.PrimaryButton
import cymru.ffocws.app.ui.screens.MainScreen
import cymru.ffocws.app.ui.screens.SignInScreen
import cymru.ffocws.app.ui.screens.tokenFromLink

/**
 * Language picker, then sign-in, then the app. The app is always one language, chosen at the start,
 * using Android's per-app language (AppCompatDelegate), so every string comes from values/ or values-cy/.
 * A sign-in link from the email (…/sign-in/verify#token=…) opens here once the App Link is verified.
 */
class MainActivity : AppCompatActivity() {
    private val linkToken = mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) readLink(intent)
        val app = application as FfocwsApp
        val language = AppCompatDelegate.getApplicationLocales()[0]?.language?.takeIf { it == "cy" || it == "en" }
        setContent {
            val signedIn by app.auth.signedIn.collectAsState()
            Column(Modifier.fillMaxSize().background(FfColor.Chalk100).safeDrawingPadding()) {
                HeaderTab()
                when {
                    language == null -> LanguagePicker()
                    !signedIn -> SignInScreen(app, language, linkToken.value) { linkToken.value = null }
                    else -> MainScreen(app, language) { setLanguage(null) }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        readLink(intent)
    }

    private fun readLink(intent: Intent?) {
        val uri = intent?.data ?: return
        val isSignInLink = (uri.scheme == "ffocws" && uri.host == "sign-in") || uri.path?.endsWith("/sign-in/verify") == true
        if (isSignInLink) linkToken.value = tokenFromLink(uri.toString())
    }
}

private fun setLanguage(tag: String?) {
    AppCompatDelegate.setApplicationLocales(
        if (tag == null) LocaleListCompat.getEmptyLocaleList() else LocaleListCompat.forLanguageTags(tag),
    ) // recreates the activity in the new language
}

/** The only screen that shows both languages; each name is written in its own language. */
@Composable
private fun LanguagePicker() {
    Column(
        Modifier.fillMaxSize().padding(FfSpace.PageGutter),
        verticalArrangement = Arrangement.spacedBy(FfSpace.ButtonGap, Alignment.Bottom),
    ) {
        PrimaryButton("Cymraeg", FfSize.ButtonXl) { setLanguage("cy") }
        PrimaryButton("English", FfSize.ButtonXl) { setLanguage("en") }
    }
}
