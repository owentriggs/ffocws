package cymru.ffocws.app.ui.screens

import android.annotation.SuppressLint
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import cymru.ffocws.app.FfocwsApp
import cymru.ffocws.app.R
import cymru.ffocws.app.api.ApiException
import cymru.ffocws.app.ble.DockBonding
import cymru.ffocws.app.ble.DockProtocol
import cymru.ffocws.app.focus.DockLink
import cymru.ffocws.app.focus.EndReason
import cymru.ffocws.app.focus.FocusService
import cymru.ffocws.app.ui.CardTitle
import cymru.ffocws.app.ui.ErrorText
import cymru.ffocws.app.ui.FfCard
import cymru.ffocws.app.ui.FfColor
import cymru.ffocws.app.ui.FfRadius
import cymru.ffocws.app.ui.FfSpace
import cymru.ffocws.app.ui.FfTextField
import cymru.ffocws.app.ui.Muted
import cymru.ffocws.app.ui.PrimaryButton
import cymru.ffocws.app.ui.SecondaryButton
import cymru.ffocws.app.ui.Title
import cymru.ffocws.app.ui.errorMessage
import cymru.ffocws.app.ui.squircle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

private enum class Tab { Home, History, Dock, Settings }

/** The signed-in app: four tabs, as on the design canvas. */
@Composable
fun MainScreen(app: FfocwsApp, language: String, onChangeLanguage: () -> Unit) {
    var tab by rememberSaveable { mutableStateOf(Tab.Home) }
    var pairing by rememberSaveable { mutableStateOf(false) }

    // Keep the account (paused or not) fresh, push anything waiting, and reconnect to the dock.
    LifecycleResumeEffect(Unit) {
        app.focus.recover(dockLinkUp = FocusService.dockLink.value == DockLink.Connected)
        if (app.dockStore.dock.value != null) FocusService.start(app.applicationContext)
        val job = app.scope.launch {
            try {
                app.auth.saveAccount(app.api.me())
            } catch (e: ApiException) {
                if (e.isSignedOut) app.auth.signOut()
            }
            app.focus.sync()
        }
        onPauseOrDispose { job.cancel() }
    }

    if (pairing) {
        PairingScreen(app) { pairing = false; tab = Tab.Dock }
    } else {
        Tabs(app, language, tab, { tab = it }, { pairing = true }, onChangeLanguage)
    }
}

@Composable
private fun Tabs(
    app: FfocwsApp,
    language: String,
    tab: Tab,
    onTab: (Tab) -> Unit,
    onPair: () -> Unit,
    onChangeLanguage: () -> Unit,
) {
    Column(Modifier.fillMaxSize()) {
        Box(Modifier.weight(1f)) {
            when (tab) {
                Tab.Home -> HomeTab(app, language)
                Tab.History -> HistoryTab(app, language)
                Tab.Dock -> DockTab(app, onPair)
                Tab.Settings -> SettingsTab(app, onChangeLanguage)
            }
        }
        Row(
            Modifier
                .padding(horizontal = FfSpace.PageGutter, vertical = 10.dp)
                .fillMaxWidth()
                .background(FfColor.Chalk200, squircle(FfRadius.Card))
                .padding(6.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Tab.entries.forEach { t ->
                val selected = t == tab
                Box(
                    Modifier
                        .weight(1f)
                        .height(44.dp)
                        .background(if (selected) FfColor.Ink else FfColor.Chalk200, squircle(FfRadius.Control))
                        .clickable { onTab(t) },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        stringResource(
                            when (t) {
                                Tab.Home -> R.string.tabs_home
                                Tab.History -> R.string.tabs_history
                                Tab.Dock -> R.string.tabs_dock
                                Tab.Settings -> R.string.tabs_settings
                            },
                        ),
                        color = if (selected) FfColor.Chalk100 else FfColor.Ink,
                        fontSize = 14.sp, fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }
}

// ---------------------------------------------------------------- Home

@Composable
private fun HomeTab(app: FfocwsApp, language: String) {
    val active by app.sessions.active.collectAsState()
    val history by app.sessions.history.collectAsState()
    val account by app.auth.account.collectAsState()
    val dock by app.dockStore.dock.collectAsState()
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var dndAccess by remember { mutableStateOf(app.dnd.hasAccess) }

    LaunchedEffect(Unit) {
        while (true) { now = System.currentTimeMillis(); delay(1_000) }
    }
    LifecycleResumeEffect(Unit) {
        dndAccess = app.dnd.hasAccess
        onPauseOrDispose { }
    }

    val startOfToday = LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
    val todayMs = history.filter { (it.endedAt ?: 0) >= startOfToday }
        .sumOf { (it.endedAt!! - maxOf(it.startedAt, startOfToday)) } +
        (active?.let { now - maxOf(it.session.startedAt, startOfToday) } ?: 0L)

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        Title(stringResource(if (active != null) R.string.android_focusing else R.string.home_title))

        if (account?.dockEnabled == false) FfCard { Muted(stringResource(R.string.android_accountPaused)) }

        FfCard {
            val a = active
            if (a != null) {
                Text(
                    clock(now - a.session.startedAt),
                    color = FfColor.Ink, fontSize = 56.sp, fontWeight = FontWeight.Bold,
                )
                Muted(stringResource(R.string.android_notificationFocusing))
                SecondaryButton(stringResource(R.string.android_endSession)) { app.focus.end(EndReason.Manual) }
            } else if (dock == null) {
                Muted(stringResource(R.string.android_noDock))
            } else {
                Muted(stringResource(R.string.android_notFocusing))
            }
        }

        FfCard {
            CardTitle(stringResource(R.string.android_sessionsToday))
            Text(
                formatDuration(todayMs / 60_000, language),
                color = FfColor.Ink, fontSize = 32.sp, fontWeight = FontWeight.Bold,
            )
        }

        if (!dndAccess) {
            FfCard {
                CardTitle(stringResource(R.string.dnd_name))
                Muted(stringResource(R.string.android_dndAccessNeeded))
                SecondaryButton(stringResource(R.string.android_grantAccess)) { app.dnd.openAccessSettings() }
            }
        }
    }
}

// ---------------------------------------------------------------- History

@Composable
private fun HistoryTab(app: FfocwsApp, language: String) {
    val history by app.sessions.history.collectAsState()
    val locale = LocalConfiguration.current.locales[0]
    val formatter = remember(locale) {
        DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).withLocale(locale)
    }
    Column(Modifier.fillMaxSize()) {
        Title(stringResource(R.string.tabs_history))
        if (history.isEmpty()) {
            FfCard { Muted(stringResource(R.string.home_empty)) }
        } else {
            LazyColumn(Modifier.fillMaxSize()) {
                items(history, key = { it.id }) { s ->
                    Row(
                        Modifier.padding(horizontal = FfSpace.TextGutter, vertical = 10.dp).fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            formatter.format(Instant.ofEpochMilli(s.startedAt).atZone(ZoneId.systemDefault())),
                            color = FfColor.InkMuted, fontSize = 15.sp,
                        )
                        Text(
                            formatDuration(((s.endedAt ?: s.startedAt) - s.startedAt) / 60_000, language),
                            color = FfColor.Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------- Dock

@SuppressLint("MissingPermission")
@Composable
private fun DockTab(app: FfocwsApp, onPair: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val dock by app.dockStore.dock.collectAsState()
    val link by FocusService.dockLink.collectAsState()
    val onDock by FocusService.onDock.collectAsState()
    var confirmUnpair by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableIntStateOf(0) }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        Title(stringResource(R.string.tabs_dock))
        val d = dock
        if (d == null) {
            FfCard {
                Muted(stringResource(R.string.android_noDock))
            }
            Column(Modifier.padding(FfSpace.PageGutter)) {
                PrimaryButton(stringResource(R.string.android_pairDock), onClick = onPair)
            }
        } else {
        FfCard {
            CardTitle(d.name)
            Muted(d.model)
            Muted(
                stringResource(
                    when (link) {
                        DockLink.Connected -> R.string.android_dockConnected
                        else -> R.string.android_dockConnecting
                    },
                ),
            )
            // From the dock's NFC reader (State characteristic), not from phone charging.
            if (link == DockLink.Connected && onDock != null) {
                Muted(stringResource(if (onDock == true) R.string.android_onDock else R.string.android_notCharging))
            }
        }
        FfCard {
            SecondaryButton(
                stringResource(if (confirmUnpair) R.string.android_unpairConfirm else R.string.android_unpair),
                enabled = !busy,
            ) {
                if (!confirmUnpair) {
                    confirmUnpair = true
                    return@SecondaryButton
                }
                busy = true
                error = 0
                scope.launch {
                    try {
                        // Tell the dock to forget this phone first, so it can't reconnect after a transfer.
                        FocusService.sendConfig(DockProtocol.CMD_FORGET)
                        delay(500)
                        try {
                            app.api.unpairDock(d.deviceId)
                        } catch (e: ApiException) {
                            if (e.status != 404) throw e
                        }
                        app.focus.end(EndReason.Manual)
                        FocusService.stop(context)
                        DockBonding.removeBond(context, d.address)
                        app.dockStore.clear()
                    } catch (e: Exception) {
                        error = errorMessage(e)
                    } finally {
                        busy = false
                        confirmUnpair = false
                    }
                }
            }
            if (error != 0) ErrorText(stringResource(error))
        }
        }
    }
}

// ---------------------------------------------------------------- Settings

@Composable
private fun SettingsTab(app: FfocwsApp, onChangeLanguage: () -> Unit) {
    val context = LocalContext.current
    val account by app.auth.account.collectAsState()
    var dndAccess by remember { mutableStateOf(app.dnd.hasAccess) }
    var dndOn by remember { mutableStateOf(app.dnd.isOn) }

    LifecycleResumeEffect(Unit) {
        dndAccess = app.dnd.hasAccess
        dndOn = app.dnd.isOn
        onPauseOrDispose { }
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        Title(stringResource(R.string.tabs_settings))
        FfCard {
            CardTitle(stringResource(R.string.dnd_name))
            if (!dndAccess) {
                Muted(stringResource(R.string.android_dndAccessNeeded))
                SecondaryButton(stringResource(R.string.android_grantAccess)) { app.dnd.openAccessSettings() }
            } else {
                Muted(stringResource(if (dndOn) R.string.android_dndOn else R.string.android_dndOff))
                SecondaryButton(stringResource(if (dndOn) R.string.android_dndTurnOff else R.string.android_dndTurnOn)) {
                    app.dnd.set(!dndOn)
                    dndOn = app.dnd.isOn
                }
            }
        }
        FfCard {
            account?.let {
                Muted(stringResource(R.string.android_signedInAs))
                Text(it.email, color = FfColor.Ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                if (!it.syncEnabled) Muted(stringResource(R.string.android_accountPaused))
            }
            SecondaryButton(stringResource(R.string.android_signOut)) {
                app.focus.end(EndReason.Manual)
                FocusService.stop(context)
                app.scope.launch {
                    runCatching { app.api.postSessions(app.sessions.pending().map { s -> s.toJson() }) }
                    runCatching { app.api.signOut() }
                    app.sessions.clearAll()
                    app.dockStore.clear()
                    app.auth.signOut()
                }
            }
        }
        PasswordCard(app, hasPassword = account?.hasPassword == true)
        FfCard {
            SecondaryButton(stringResource(R.string.android_changeLanguage), onClick = onChangeLanguage)
        }
        Spacer(Modifier.height(24.dp))
    }
}

/** Set a first password, or change it. Accounts start from an email link, so a password is optional. */
@Composable
private fun PasswordCard(app: FfocwsApp, hasPassword: Boolean) {
    val scope = rememberCoroutineScope()
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var saved by remember { mutableStateOf(false) }
    var error by remember { mutableIntStateOf(0) }

    FfCard {
        CardTitle(stringResource(R.string.android_passwordTitle))
        Muted(stringResource(if (hasPassword) R.string.android_passwordChangeIntro else R.string.android_passwordIntro))
        if (hasPassword) {
            FfTextField(current, { current = it; error = 0 }, stringResource(R.string.android_passwordCurrent), KeyboardType.Password, password = true)
        }
        FfTextField(next, { next = it; error = 0; saved = false }, stringResource(R.string.android_passwordNew), KeyboardType.Password, password = true)
        FfTextField(confirm, { confirm = it; error = 0 }, stringResource(R.string.android_passwordConfirm), KeyboardType.Password, password = true)
        Muted(stringResource(R.string.android_passwordHint))
        if (error != 0) ErrorText(stringResource(error))
        if (saved) Muted(stringResource(R.string.android_passwordSaved))
        SecondaryButton(stringResource(R.string.android_passwordSave), enabled = !busy && next.isNotEmpty()) {
            error = when {
                next.length < 10 -> R.string.android_errorPasswordTooShort
                next != confirm -> R.string.android_errorPasswordMismatch
                hasPassword && current.isEmpty() -> R.string.android_errorWrongPassword
                else -> 0
            }
            if (error != 0) return@SecondaryButton
            busy = true
            scope.launch {
                try {
                    app.api.setPassword(next, current.takeIf { hasPassword })
                    current = ""; next = ""; confirm = ""
                    saved = true
                    runCatching { app.auth.saveAccount(app.api.me()) }
                } catch (e: Exception) {
                    error = errorMessage(e)
                } finally {
                    busy = false
                }
            }
        }
    }
}

// ---------------------------------------------------------------- formatting

/** House style, as formatDuration in packages/i18n: "38 min" / "1h 23m" (en), "38 mun" / "1a 23m" (cy). */
fun formatDuration(totalMinutes: Long, language: String): String {
    val h = totalMinutes / 60
    val m = totalMinutes % 60
    val cy = language == "cy"
    return if (h == 0L) (if (cy) "$m mun" else "$m min") else (if (cy) "${h}a ${m}m" else "${h}h ${m}m")
}

private fun clock(ms: Long): String {
    val s = (ms / 1000).coerceAtLeast(0)
    return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, s / 60 % 60, s % 60) else "%d:%02d".format(s / 60, s % 60)
}
