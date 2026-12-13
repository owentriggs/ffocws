package cymru.ffocws.app

import android.Manifest
import android.annotation.SuppressLint
import android.os.Build
import android.os.Bundle
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.os.LocaleListCompat
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import cymru.ffocws.app.ble.DockScanner
import cymru.ffocws.app.ble.FoundDock
import cymru.ffocws.app.dnd.DndController
import cymru.ffocws.app.power.PowerState
import cymru.ffocws.app.ui.FfColor
import cymru.ffocws.app.ui.FfRadius
import cymru.ffocws.app.ui.FfSize
import cymru.ffocws.app.ui.FfSpace
import cymru.ffocws.app.ui.squircle
import cymru.ffocws.app.ui.squircleBottom

/**
 * Skeleton: language picker, then one screen that exercises DND access, BLE scanning and power state.
 * The app is always one language, chosen at the start, and uses Android's per-app language
 * (AppCompatDelegate), so every string comes from values/ or values-cy/.
 * TODO: onboarding and Home / History / Dock / Settings screens from the design canvas; API sync.
 */
class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val languageChosen = !AppCompatDelegate.getApplicationLocales().isEmpty
        setContent {
            Column(Modifier.fillMaxSize().background(FfColor.Chalk100).safeDrawingPadding()) {
                HeaderTab()
                if (languageChosen) HomeScreen() else LanguagePicker()
            }
        }
    }
}

private fun setLanguage(tag: String?) {
    AppCompatDelegate.setApplicationLocales(
        if (tag == null) LocaleListCompat.getEmptyLocaleList() else LocaleListCompat.forLanguageTags(tag),
    ) // recreates the activity in the new language
}

@Composable
private fun HeaderTab() {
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

@SuppressLint("MissingPermission")
@Composable
private fun HomeScreen() {
    val context = LocalContext.current
    val dnd = remember { DndController(context) }
    val scanner = remember { DockScanner(context) }
    var dndAccess by remember { mutableStateOf(dnd.hasAccess) }
    var dndOn by remember { mutableStateOf(dnd.isOn) }
    var wireless by remember { mutableStateOf(false) }
    var scanning by remember { mutableStateOf(false) }
    val docks = remember { mutableStateListOf<FoundDock>() }

    // Refresh when coming back from system settings.
    LifecycleResumeEffect(Unit) {
        dndAccess = dnd.hasAccess
        dndOn = dnd.isOn
        wireless = PowerState.isWirelessCharging(context)
        onPauseOrDispose { }
    }
    DisposableEffect(Unit) { onDispose { if (scanning) scanner.stop() } }

    val blePermissions =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
        } else {
            arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)
        }
    val requestBle = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        if (result.values.all { it } && scanner.isAvailable) {
            docks.clear()
            scanning = true
            scanner.start { found -> if (docks.none { it.address == found.address }) docks.add(found) }
        }
    }

    Column(Modifier.fillMaxSize()) {
        Text(
            stringResource(R.string.welcome_title),
            Modifier.padding(start = FfSpace.TextGutter, end = FfSpace.TextGutter, top = 18.dp),
            fontSize = 36.sp, fontWeight = FontWeight.Bold, color = FfColor.Ink,
        )
        Text(
            stringResource(R.string.welcome_intro),
            Modifier.padding(horizontal = FfSpace.TextGutter, vertical = 4.dp),
            fontSize = 16.sp, color = FfColor.InkMuted,
        )

        Card {
            Text(stringResource(R.string.dnd_name), fontWeight = FontWeight.SemiBold, color = FfColor.Ink)
            if (!dndAccess) {
                Text(stringResource(R.string.android_dndAccessNeeded), color = FfColor.InkMuted)
                SecondaryButton(stringResource(R.string.android_grantAccess)) { dnd.openAccessSettings() }
            } else {
                Text(
                    stringResource(if (dndOn) R.string.android_dndOn else R.string.android_dndOff),
                    color = FfColor.InkMuted,
                )
                SecondaryButton(stringResource(if (dndOn) R.string.android_dndTurnOff else R.string.android_dndTurnOn)) {
                    dnd.set(!dndOn)
                    dndOn = dnd.isOn
                }
            }
        }

        Card {
            Text(stringResource(R.string.tabs_dock), fontWeight = FontWeight.SemiBold, color = FfColor.Ink)
            Text(
                stringResource(if (wireless) R.string.android_wirelessCharging else R.string.android_notCharging),
                color = FfColor.InkMuted,
            )
            docks.forEach { Text("${it.name}  ${it.rssi} dBm", color = FfColor.Ink) }
            if (scanning && docks.isEmpty()) Text(stringResource(R.string.android_scanning), color = FfColor.InkMuted)
            SecondaryButton(stringResource(R.string.android_findDock)) { requestBle.launch(blePermissions) }
        }

        Spacer(Modifier.weight(1f))
        Box(Modifier.padding(FfSpace.PageGutter)) {
            SecondaryButton(stringResource(R.string.android_changeLanguage)) { setLanguage(null) }
        }
    }
}

@Composable
private fun Card(content: @Composable () -> Unit) {
    Column(
        Modifier
            .padding(start = FfSpace.PageGutter, end = FfSpace.PageGutter, top = FfSpace.CardGap)
            .fillMaxWidth()
            .background(FfColor.Chalk200, squircle(FfRadius.Card))
            .padding(horizontal = 22.dp, vertical = 18.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) { content() }
}

@Composable
private fun PrimaryButton(label: String, height: Dp = FfSize.Button, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().height(height),
        shape = squircle(FfRadius.ButtonXl),
        colors = ButtonDefaults.buttonColors(containerColor = FfColor.Ink, contentColor = FfColor.Chalk100),
    ) { Text(label, fontSize = 20.sp, fontWeight = FontWeight.SemiBold) }
}

@Composable
private fun SecondaryButton(label: String, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().height(FfSize.Touch + 4.dp),
        shape = squircle(FfRadius.Control),
        colors = ButtonDefaults.buttonColors(containerColor = FfColor.Chalk300, contentColor = FfColor.Ink),
    ) { Text(label, fontSize = 15.sp, fontWeight = FontWeight.SemiBold) }
}
