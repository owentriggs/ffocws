package cymru.ffocws.app.focus

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import cymru.ffocws.app.FfocwsApp
import cymru.ffocws.app.MainActivity
import cymru.ffocws.app.R
import cymru.ffocws.app.ble.DockConnection
import cymru.ffocws.app.ble.DockListener
import cymru.ffocws.app.ble.DockProtocol
import kotlinx.coroutines.launch
import cymru.ffocws.app.power.PowerState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** What the UI shows about the dock link. */
enum class DockLink { Off, Connecting, Connected }

/**
 * Keeps a BLE connection to the paired dock while the app is in the background, as a
 * connectedDevice foreground service, and turns dock events into focus sessions.
 * Started after pairing, on app open and after a reboot; stopped on unpair or sign-out.
 */
@SuppressLint("MissingPermission") // every BLE call is behind hasConnectPermission()
class FocusService : Service(), DockListener {
    private val main = Handler(Looper.getMainLooper())
    private var connection: DockConnection? = null
    private val app get() = application as FfocwsApp
    private val focus get() = app.focus

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        createChannel()
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE else 0
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(), type)
        ContextCompat.registerReceiver(
            this, powerReceiver,
            IntentFilter().apply {
                addAction(Intent.ACTION_POWER_DISCONNECTED)
                addAction(Intent.ACTION_POWER_CONNECTED)
            },
            ContextCompat.RECEIVER_NOT_EXPORTED,
        )
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val dock = app.dockStore.dock.value
        if (dock == null || !app.auth.isSignedIn || !hasConnectPermission()) {
            stopSelf()
            return START_NOT_STICKY
        }
        focus.recover(dockLinkUp = connection?.isLinkUp == true)
        if (connection == null) {
                connection = DockConnection(this, dock.address, this).also { it.connect() }
            link.value = DockLink.Connecting
        }
        main.removeCallbacks(heartbeat)
        main.postDelayed(heartbeat, HEARTBEAT_MS)
        return START_STICKY
    }

    override fun onDestroy() {
        instance = null
        main.removeCallbacksAndMessages(null)
        runCatching { unregisterReceiver(powerReceiver) }
        if (hasConnectPermission()) connection?.close()
        connection = null
        link.value = DockLink.Off
        placed.value = null
        // The phone can't be watched any more, so don't leave a session (and DND) running.
        focus.end(EndReason.SignalLost, at = app.sessions.active.value?.lastSeenAt ?: System.currentTimeMillis())
        super.onDestroy()
    }

    // ---------------------------------------------------------------- dock events

    override fun onLinkUp() {
        link.value = DockLink.Connected
        main.removeCallbacks(signalLost)
        refreshNotification()
    }

    override fun onLinkDown() {
        link.value = DockLink.Connecting
        placed.value = null
        if (focus.isFocusing) {
            app.sessions.touch(System.currentTimeMillis())
            // Backup end: if the link doesn't come back in time, end at the last moment we saw the phone.
            main.removeCallbacks(signalLost)
            main.postDelayed(signalLost, FocusController.SIGNAL_GRACE_MS)
        }
        refreshNotification()
    }

    override fun onOccupied(occupied: Boolean) {
        main.removeCallbacks(signalLost)
        placed.value = occupied
        val dockId = app.dockStore.dock.value?.dockId
        if (occupied) focus.onPlaced(dockId) else focus.end(EndReason.Lifted)
        refreshNotification()
    }

    override fun onInfo(info: String) {
        val dock = app.dockStore.dock.value ?: return
        val parsed = DockProtocol.parseInfo(info) ?: return
        if (parsed.id != null && parsed.id != dock.dockId) {
            Log.w(TAG, "Info id ${parsed.id} doesn't match the paired dock ${dock.dockId}")
            return
        }
        app.scope.launch {
            runCatching { app.api.reportDock(dock.deviceId, parsed.version, parsed.feedback) }
                .onFailure { Log.w(TAG, "couldn't report dock info", it) }
        }
    }

    private val signalLost = Runnable {
        val active = app.sessions.active.value ?: return@Runnable
        Log.i(TAG, "dock link lost for ${FocusController.SIGNAL_GRACE_MS / 1000}s; ending session")
        focus.end(EndReason.SignalLost, at = active.lastSeenAt)
        refreshNotification()
    }

    /** Poll State as a heartbeat while focusing, so lastSeenAt stays fresh, and keep the queue moving. */
    private val heartbeat = object : Runnable {
        override fun run() {
            val c = connection
            if (focus.isFocusing && c?.isLinkUp == true) {
                focus.stillPlaced()
                        if (hasConnectPermission()) c.readState()
            }
            focus.sync()
            main.postDelayed(this, HEARTBEAT_MS)
        }
    }

    /**
     * Backup signal from the phone itself: the dock charges wirelessly, so if charging stops while
     * the BLE link is down, the phone has been lifted. With the link up, the dock's State wins.
     */
    private val powerReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_POWER_DISCONNECTED && focus.isFocusing && connection?.isLinkUp != true) {
                main.removeCallbacks(signalLost)
                focus.end(EndReason.Lifted)
                refreshNotification()
            } else if (intent.action == Intent.ACTION_POWER_CONNECTED && focus.isFocusing &&
                PowerState.isWirelessCharging(context)
            ) {
                app.sessions.touch(System.currentTimeMillis())
            }
        }
    }

    // ---------------------------------------------------------------- notification

    private fun createChannel() {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, getString(R.string.android_notificationChannel), NotificationManager.IMPORTANCE_LOW),
        )
    }

    private fun notification(): Notification {
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE,
        )
        val text = getString(
            if (focus.isFocusing) R.string.android_notificationFocusing else R.string.android_notificationConnected,
        )
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(text)
            .setContentIntent(open)
            .setOngoing(true)
            .setSilent(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    private fun refreshNotification() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, notification())
    }

    private fun hasConnectPermission() =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
            checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

    companion object {
        private const val TAG = "FocusService"
        private const val CHANNEL = "dock"
        private const val NOTIFICATION_ID = 1
        private const val HEARTBEAT_MS = 60_000L

        private val link = MutableStateFlow(DockLink.Off)
        val dockLink: StateFlow<DockLink> = link

        /** The dock's State as last reported: true = phone on it, false = empty, null = not known. */
        private val placed = MutableStateFlow<Boolean?>(null)
        val onDock: StateFlow<Boolean?> = placed

        fun start(context: Context) {
            runCatching { ContextCompat.startForegroundService(context, Intent(context, FocusService::class.java)) }
                .onFailure { Log.w(TAG, "could not start", it) }
        }

        private var instance: FocusService? = null

        /** Write a Config line to the dock if it's connected (main thread). */
        fun sendConfig(line: String) {
            val service = instance ?: return
            val c = service.connection ?: return
            if (c.isLinkUp && service.hasConnectPermission()) c.writeConfig(line)
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, FocusService::class.java))
        }
    }
}
