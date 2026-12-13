package cymru.ffocws.app.ui.screens

import android.Manifest
import android.annotation.SuppressLint
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import cymru.ffocws.app.FfocwsApp
import cymru.ffocws.app.R
import cymru.ffocws.app.ble.DockBonding
import cymru.ffocws.app.ble.DockModel
import cymru.ffocws.app.ble.DockModels
import cymru.ffocws.app.ble.DockProtocol
import cymru.ffocws.app.ble.DockScanner
import cymru.ffocws.app.ble.FoundDock
import cymru.ffocws.app.ble.PairingMethod
import cymru.ffocws.app.data.PairedDock
import cymru.ffocws.app.focus.FocusService
import cymru.ffocws.app.ui.ErrorText
import cymru.ffocws.app.ui.FfCard
import cymru.ffocws.app.ui.FfColor
import cymru.ffocws.app.ui.FfSpace
import cymru.ffocws.app.ui.FfTextField
import cymru.ffocws.app.ui.Intro
import cymru.ffocws.app.ui.LinkButton
import cymru.ffocws.app.ui.Muted
import cymru.ffocws.app.ui.PrimaryButton
import cymru.ffocws.app.ui.SecondaryButton
import cymru.ffocws.app.ui.Title
import cymru.ffocws.app.ui.errorMessage
import kotlinx.coroutines.launch

/** Permissions to find and connect to the dock, plus notifications for the foreground service. */
fun dockPermissions(): Array<String> = buildList {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        add(Manifest.permission.BLUETOOTH_SCAN); add(Manifest.permission.BLUETOOTH_CONNECT)
    } else {
        add(Manifest.permission.ACCESS_FINE_LOCATION)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) add(Manifest.permission.POST_NOTIFICATIONS)
}.toTypedArray()

private sealed interface Step {
    data object Find : Step
    data class Code(val dock: FoundDock, val model: DockModel) : Step
    data object Done : Step
}

/**
 * Pair a dock: find it, then prove it's yours. The app is model-aware: FfocwsB-1 has no display,
 * so it asks for the 6-digit setup code from the dock's sticker (this replaces the old
 * "does this 4-digit code match your dock's screen" step). Order, per docs/ble-protocol.md:
 * the API checks the code first (a wrong code never touches Bluetooth), then the phone bonds
 * using the same code as the BLE passkey.
 */
@SuppressLint("MissingPermission")
@Composable
fun PairingScreen(app: FfocwsApp, onClose: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val scanner = remember { DockScanner(context) }
    var step by remember { mutableStateOf<Step>(Step.Find) }
    var scanning by remember { mutableStateOf(false) }
    val docks = remember { mutableStateListOf<FoundDock>() }
    var code by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableIntStateOf(0) }

    fun stopScan() {
        if (scanning) runCatching { scanner.stop() }
        scanning = false
    }
    DisposableEffect(Unit) { onDispose { stopScan() } }

    val requestPermissions = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        val bleGranted = result.filterKeys { it != Manifest.permission.POST_NOTIFICATIONS }.values.all { it }
        error = when {
            !bleGranted -> R.string.android_errorBluetoothPermission
            !scanner.isAvailable -> R.string.android_errorBluetoothOff
            else -> 0
        }
        if (error == 0) {
            docks.clear()
            scanning = true
            scanner.start { found -> if (docks.none { it.address == found.address }) docks.add(found) }
        }
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        when (val s = step) {
            Step.Find -> {
                Title(stringResource(R.string.android_pairTitle))
                Intro(stringResource(R.string.android_pairIntro))
                FfCard {
                    if (docks.isNotEmpty()) Muted(stringResource(R.string.android_pairChoose))
                    docks.forEach { dock ->
                        Text(
                            dock.name,
                            Modifier.fillMaxWidth().clickable {
                                stopScan()
                                code = ""
                                error = 0
                                step = Step.Code(dock, DockModels.forAdvertisedName(dock.name))
                            }.padding(vertical = 12.dp),
                            color = FfColor.Ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold,
                        )
                    }
                    if (scanning && docks.isEmpty()) Muted(stringResource(R.string.android_scanning))
                    if (!scanning && docks.isEmpty() && error == 0) Muted(stringResource(R.string.android_findDock))
                    SecondaryButton(stringResource(R.string.android_findDock)) { requestPermissions.launch(dockPermissions()) }
                }
                if (error != 0) Column(Modifier.padding(FfSpace.PageGutter)) { ErrorText(stringResource(error)) }
            }

            is Step.Code -> {
                val digits = when (val m = s.model.pairing) {
                    is PairingMethod.SetupCode -> m.digits
                    // No current dock has a display; a future model would get its own copy here.
                    is PairingMethod.DisplayedCode -> m.digits
                }
                Title(stringResource(R.string.android_setupCodeTitle))
                Intro(stringResource(R.string.android_setupCodeIntro))
                Column(Modifier.padding(horizontal = FfSpace.PageGutter, vertical = 12.dp)) {
                    Muted(s.dock.name)
                    Spacer(Modifier.height(8.dp))
                    FfTextField(
                        code,
                        { v -> code = v.filter(Char::isDigit).take(digits); error = 0 },
                        stringResource(R.string.android_setupCodeLabel),
                        KeyboardType.NumberPassword,
                    )
                    Spacer(Modifier.height(8.dp))
                    Muted(stringResource(R.string.android_setupCodeOsPrompt))
                    Spacer(Modifier.height(16.dp))
                    PrimaryButton(
                        stringResource(if (busy) R.string.android_pairing else R.string.android_pairButton),
                        enabled = !busy,
                    ) {
                        if (code.length != digits) {
                            error = R.string.android_errorSetupCodeFormat
                            return@PrimaryButton
                        }
                        busy = true
                        error = 0
                        scope.launch {
                            try {
                                val dockId = DockProtocol.dockIdFromAddress(s.dock.address)
                                val info = app.api.pairDock(dockId, code)
                                if (!DockBonding.bond(context, s.dock.address, code)) {
                                    error = R.string.android_errorBondFailed
                                    return@launch
                                }
                                app.dockStore.save(
                                    PairedDock(
                                        deviceId = info.id, dockId = info.dockId, address = s.dock.address,
                                        name = s.dock.name, model = info.model ?: s.model.id,
                                    ),
                                )
                                FocusService.start(context)
                                step = Step.Done
                            } catch (e: Exception) {
                                error = errorMessage(e)
                            } finally {
                                busy = false
                            }
                        }
                    }
                    if (error != 0) {
                        Spacer(Modifier.height(12.dp))
                        ErrorText(stringResource(error))
                    }
                }
                LinkButton(stringResource(R.string.common_back)) { step = Step.Find; error = 0 }
            }

            Step.Done -> {
                Title(stringResource(R.string.android_pairedTitle))
                Intro(stringResource(R.string.android_pairedIntro))
                Column(Modifier.padding(FfSpace.PageGutter)) {
                    PrimaryButton(stringResource(R.string.common_continue), onClick = onClose)
                }
            }
        }
        if (step is Step.Find) LinkButton(stringResource(R.string.common_back)) { onClose() }
    }
}
