package cymru.ffocws.app.ui

import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import cymru.ffocws.app.R
import cymru.ffocws.app.api.ApiException

@Composable
fun HeaderTab() {
    Box(
        Modifier
            .padding(horizontal = FfSpace.PageGutter)
            .fillMaxWidth()
            .height(FfSize.HeaderTab)
            .background(FfColor.Orange, squircleBottom(FfRadius.Panel)),
        contentAlignment = Alignment.Center,
    ) {
        Text("ffocws", color = FfColor.Chalk100, fontSize = 26.sp, fontWeight = FontWeight.Medium)
    }
}

@Composable
fun Title(text: String) {
    Text(
        text,
        Modifier.padding(start = FfSpace.TextGutter, end = FfSpace.TextGutter, top = 18.dp),
        fontSize = 36.sp, fontWeight = FontWeight.Bold, color = FfColor.Ink, lineHeight = 40.sp,
    )
}

@Composable
fun Intro(text: String) {
    Text(
        text,
        Modifier.padding(horizontal = FfSpace.TextGutter, vertical = 4.dp),
        fontSize = 16.sp, color = FfColor.InkMuted,
    )
}

@Composable
fun FfCard(content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier
            .padding(start = FfSpace.PageGutter, end = FfSpace.PageGutter, top = FfSpace.CardGap)
            .fillMaxWidth()
            .background(FfColor.Chalk200, squircle(FfRadius.Card))
            .padding(horizontal = 22.dp, vertical = 18.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        content = content,
    )
}

@Composable
fun CardTitle(text: String) = Text(text, fontWeight = FontWeight.SemiBold, color = FfColor.Ink, fontSize = 17.sp)

@Composable
fun Muted(text: String) = Text(text, color = FfColor.InkMuted, fontSize = 15.sp)

@Composable
fun ErrorText(text: String) = Text(text, color = FfColor.Ink, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)

@Composable
fun PrimaryButton(
    label: String,
    height: Dp = FfSize.Button,
    enabled: Boolean = true,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.fillMaxWidth().height(height),
        shape = squircle(FfRadius.ButtonXl),
        colors = ButtonDefaults.buttonColors(
            containerColor = FfColor.Ink, contentColor = FfColor.Chalk100,
            disabledContainerColor = FfColor.Chalk400, disabledContentColor = FfColor.InkMuted,
        ),
    ) { Text(label, fontSize = 20.sp, fontWeight = FontWeight.SemiBold) }
}

@Composable
fun SecondaryButton(label: String, enabled: Boolean = true, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = Modifier.fillMaxWidth().height(FfSize.Touch + 4.dp),
        shape = squircle(FfRadius.Control),
        colors = ButtonDefaults.buttonColors(containerColor = FfColor.Chalk300, contentColor = FfColor.Ink),
    ) { Text(label, fontSize = 15.sp, fontWeight = FontWeight.SemiBold) }
}

@Composable
fun LinkButton(label: String, onClick: () -> Unit) {
    TextButton(onClick = onClick, modifier = Modifier.padding(horizontal = FfSpace.PageGutter)) {
        Text(label, color = FfColor.Ink, fontSize = 15.sp)
    }
}

@Composable
fun FfTextField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    keyboardType: KeyboardType = KeyboardType.Text,
    password: Boolean = false,
    modifier: Modifier = Modifier,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        label = { Text(label) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
        visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None,
        shape = squircle(FfRadius.Control),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = FfColor.Ink, unfocusedBorderColor = FfColor.Chalk400,
            focusedLabelColor = FfColor.Ink, unfocusedLabelColor = FfColor.InkMuted,
            cursorColor = FfColor.Ink, focusedTextColor = FfColor.Ink, unfocusedTextColor = FfColor.Ink,
        ),
        modifier = modifier.fillMaxWidth(),
    )
}

/** API error codes to the app's own copy (the API never sends user-facing text). */
@StringRes
fun errorMessage(e: Throwable): Int {
    val code = (e as? ApiException)?.code ?: return R.string.android_errorGeneric
    return when {
        code == "network" -> R.string.android_errorNetwork
        code == "invalid_email" -> R.string.android_errorInvalidEmail
        code == "invalid_credentials" -> R.string.android_errorInvalidCredentials
        code == "invalid_token" -> R.string.android_errorInvalidLink
        code == "email_throttled" -> R.string.android_errorEmailThrottled
        code == "account_suspended" -> R.string.android_errorSuspended
        code == "account_pending_deletion" -> R.string.android_errorPendingDeletion
        code == "account_paused" -> R.string.android_accountPaused
        code == "wrong_password" -> R.string.android_errorWrongPassword
        code == "password_too_short" -> R.string.android_errorPasswordTooShort
        code == "unauthenticated" || code == "session_required" || e.status == 401 -> R.string.android_errorSignInAgain
        // Device routes (services/api/src/lib/devices.ts pairDevice).
        code == "invalid_setup_code" -> R.string.android_errorSetupCodeWrong
        code == "too_many_attempts" -> R.string.android_errorTooManyAttempts
        code == "device_already_paired" -> R.string.android_errorDockTaken
        code == "too_many_devices" -> R.string.android_errorTooManyDocks
        else -> R.string.android_errorGeneric
    }
}
