package cymru.ffocws.app.ble

import android.Manifest
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.util.Log
import androidx.annotation.RequiresPermission
import androidx.core.content.ContextCompat
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume

/**
 * Bonds the phone to a FfocwsB-1. The dock uses its 6-digit setup code as a static BLE passkey
 * (Secure Connections, MITM, display-only IO), so Android asks for the passkey. We offer the code
 * the person already typed via setPin; on most phones that fills the system prompt or skips it,
 * on some the person has to type it once more (the pairing screen says so).
 *
 * NEEDS A DEVICE: passkey handling differs between phone makers. Check on a real phone against
 * firmware with a code set.
 */
object DockBonding {
    private const val TAG = "DockBonding"
    private const val TIMEOUT_MS = 60_000L

    /** True once bonded (or already bonded). */
    @RequiresPermission(Manifest.permission.BLUETOOTH_CONNECT)
    suspend fun bond(context: Context, address: String, setupCode: String): Boolean {
        val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter ?: return false
        val device = adapter.getRemoteDevice(address)
        if (device.bondState == BluetoothDevice.BOND_BONDED) return true

        var receiver: BroadcastReceiver? = null
        try {
            val result = withTimeoutOrNull(TIMEOUT_MS) {
                suspendCancellableCoroutine { cont ->
                    val r = object : BroadcastReceiver() {
                        @Suppress("MissingPermission")
                        override fun onReceive(c: Context, intent: Intent) {
                            val d = intent.bluetoothDevice() ?: return
                            if (d.address != address) return
                            when (intent.action) {
                                BluetoothDevice.ACTION_PAIRING_REQUEST -> {
                                    val variant = intent.getIntExtra(BluetoothDevice.EXTRA_PAIRING_VARIANT, -1)
                                    Log.i(TAG, "pairing request, variant $variant")
                                    if (variant == BluetoothDevice.PAIRING_VARIANT_PIN) {
                                        runCatching { d.setPin(setupCode.toByteArray()) }
                                            .onFailure { Log.w(TAG, "setPin refused", it) }
                                    }
                                }
                                BluetoothDevice.ACTION_BOND_STATE_CHANGED -> {
                                    when (intent.getIntExtra(BluetoothDevice.EXTRA_BOND_STATE, BluetoothDevice.BOND_NONE)) {
                                        BluetoothDevice.BOND_BONDED -> if (cont.isActive) cont.resume(true)
                                        BluetoothDevice.BOND_NONE -> if (cont.isActive) cont.resume(false)
                                    }
                                }
                            }
                        }
                    }
                    receiver = r
                    val filter = IntentFilter().apply {
                        addAction(BluetoothDevice.ACTION_PAIRING_REQUEST)
                        addAction(BluetoothDevice.ACTION_BOND_STATE_CHANGED)
                        priority = IntentFilter.SYSTEM_HIGH_PRIORITY - 1
                    }
                    // System broadcasts; exported so the Bluetooth stack can deliver them.
                    ContextCompat.registerReceiver(context, r, filter, ContextCompat.RECEIVER_EXPORTED)
                    if (!device.createBond()) Log.w(TAG, "createBond returned false; waiting for the bond state")
                }
            }
            Log.i(TAG, "bond result: $result")
            return result ?: false
        } finally {
            receiver?.let { runCatching { context.unregisterReceiver(it) } }
        }
    }

    /** Remove the phone's bond with the dock (hidden API; best effort). */
    fun removeBond(context: Context, address: String) {
        try {
            val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter ?: return
            val device = adapter.getRemoteDevice(address)
            device.javaClass.getMethod("removeBond").invoke(device)
        } catch (e: Exception) {
            Log.w(TAG, "removeBond failed", e)
        }
    }

    private fun Intent.bluetoothDevice(): BluetoothDevice? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
        } else {
            @Suppress("DEPRECATION")
            getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
        }
}
