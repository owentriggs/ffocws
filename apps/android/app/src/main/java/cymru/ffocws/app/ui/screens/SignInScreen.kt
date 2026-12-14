package cymru.ffocws.app.ui.screens

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import android.content.Intent
import android.net.Uri
import cymru.ffocws.app.BuildConfig
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import cymru.ffocws.app.FfocwsApp
import cymru.ffocws.app.R
import cymru.ffocws.app.ui.ErrorText
import cymru.ffocws.app.ui.FfSpace
import cymru.ffocws.app.ui.FfTextField
import cymru.ffocws.app.ui.LinkButton
import cymru.ffocws.app.ui.Muted
import cymru.ffocws.app.ui.PrimaryButton
import cymru.ffocws.app.ui.Title
import cymru.ffocws.app.ui.errorMessage
import kotlinx.coroutines.launch
import java.net.URLDecoder

/** Pulls the sign-in token out of an emailed link (…/sign-in/verify#token=…) or takes a bare token. */
fun tokenFromLink(text: String): String? {
    val t = text.trim()
    if (t.isEmpty()) return null
    // Also look inside a percent-encoded link, as click-tracking redirects carry the real one.
    val decoded = runCatching { URLDecoder.decode(t, "UTF-8") }.getOrDefault(t)
    val pattern = Regex("[#?&]token=([^&#\\s]+)")
    val found = (pattern.find(t) ?: pattern.find(decoded))?.groupValues?.get(1)
        ?.let { runCatching { URLDecoder.decode(it, "UTF-8") }.getOrDefault(it) }
    return found ?: t.takeIf { !it.contains("/") && !it.contains(" ") }
}

private enum class Mode { Link, LinkSent, Password }

/**
 * Sign in with an emailed link (the API's default) or a password.
 * The link points at the website; the app catches it when the App Link is verified (see README),
 * and otherwise the person pastes it here.
 */
@Composable
fun SignInScreen(app: FfocwsApp, language: String, linkToken: String?, onLinkConsumed: () -> Unit) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var mode by rememberSaveable { mutableStateOf(Mode.Link) }
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var pasted by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableIntStateOf(0) }

    fun launchTask(block: suspend () -> Unit) {
        busy = true
        error = 0
        scope.launch {
            try { block() } catch (e: Exception) { error = errorMessage(e) } finally { busy = false }
        }
    }

    fun verify(token: String) = launchTask {
        val signedIn = app.api.verifyEmail(token)
        finishSignIn(app, signedIn.token, language)
    }

    LaunchedEffect(linkToken) {
        if (linkToken != null) {
            onLinkConsumed()
            verify(linkToken)
        }
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        Title(stringResource(R.string.android_signInTitle))
        Column(Modifier.padding(horizontal = FfSpace.PageGutter, vertical = 12.dp)) {
            when (mode) {
                Mode.Link -> {
                    Muted(stringResource(R.string.android_signInIntro))
                    Spacer(Modifier.height(16.dp))
                    FfTextField(email, { email = it.trim() }, stringResource(R.string.android_email), KeyboardType.Email)
                    Spacer(Modifier.height(16.dp))
                    PrimaryButton(stringResource(R.string.android_sendLink), enabled = !busy && email.contains("@")) {
                        launchTask {
                            app.api.startEmailSignIn(email, language)
                            mode = Mode.LinkSent
                        }
                    }
                }
                Mode.LinkSent -> {
                    Muted(stringResource(R.string.android_linkSent))
                    Spacer(Modifier.height(8.dp))
                    Muted(stringResource(R.string.android_linkNotArrived))
                    Spacer(Modifier.height(16.dp))
                    Muted(stringResource(R.string.android_pasteIntro))
                    Spacer(Modifier.height(8.dp))
                    FfTextField(pasted, { pasted = it }, stringResource(R.string.android_pasteLink), KeyboardType.Uri)
                    Spacer(Modifier.height(16.dp))
                    val token = tokenFromLink(pasted)
                    PrimaryButton(stringResource(R.string.android_signIn), enabled = !busy && token != null) {
                        token?.let(::verify)
                    }
                }
                Mode.Password -> {
                    FfTextField(email, { email = it.trim() }, stringResource(R.string.android_email), KeyboardType.Email)
                    Spacer(Modifier.height(8.dp))
                    FfTextField(password, { password = it }, stringResource(R.string.android_password), KeyboardType.Password, password = true)
                    Spacer(Modifier.height(16.dp))
                    PrimaryButton(
                        stringResource(R.string.android_signIn),
                        enabled = !busy && email.contains("@") && password.isNotEmpty(),
                    ) {
                        launchTask {
                            val signedIn = app.api.signInWithPassword(email, password)
                            finishSignIn(app, signedIn.token, language)
                        }
                    }
                }
            }
            if (busy) {
                Spacer(Modifier.height(12.dp))
                Muted(stringResource(R.string.android_signingIn))
            }
            if (error != 0) {
                Spacer(Modifier.height(12.dp))
                ErrorText(stringResource(error))
            }
        }
        when (mode) {
            Mode.Password -> {
                LinkButton(stringResource(R.string.android_forgotPassword)) {
                    // Reset happens on the website; then sign in here with the new password.
                    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("${BuildConfig.WEB_URL}/$language/forgot-password/")))
                }
                LinkButton(stringResource(R.string.android_useLink)) { mode = Mode.Link; error = 0 }
            }
            Mode.LinkSent -> LinkButton(stringResource(R.string.common_back)) { mode = Mode.Link; error = 0 }
            Mode.Link -> LinkButton(stringResource(R.string.android_usePassword)) { mode = Mode.Password; error = 0 }
        }
    }
}

/** Save the session, load the account, and keep the account's email language in step with the app's. */
private suspend fun finishSignIn(app: FfocwsApp, token: String, language: String) {
    app.auth.signIn(token, null)
    val account = runCatching { app.api.me() }.getOrNull()
    val updated = if (account != null && account.language != language) {
        runCatching { app.api.setLanguage(language) }.getOrNull() ?: account
    } else account
    updated?.let(app.auth::saveAccount)
    app.focus.sync()
}
