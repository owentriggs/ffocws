package cymru.ffocws.app.ble

import android.Manifest
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.annotation.RequiresPermission

/** What the dock connection reports. Called on the main thread. */
interface DockListener {
    fun onLinkUp()
    fun onLinkDown()
    /** State characteristic: true = phone on the dock (placed), false = lifted. */
    fun onOccupied(occupied: Boolean)
    /** Info characteristic: "FfocwsB-1 <version> <feedback> id=<dockId> paired=<0|1>". */
    fun onInfo(info: String) {}
}

/**
 * One GATT connection to the paired dock. Uses autoConnect, so Android reconnects by itself when the
 * dock comes back in range, and keeps no more than one GATT operation in flight (BLE requires it).
 * Once the dock has a setup code its characteristics need an encrypted link; because the phone is
 * bonded, Android encrypts when the first read hits "insufficient authentication".
 */
class DockConnection(
    private val context: Context,
    private val address: String,
    private val listener: DockListener,
) {
    private val main = Handler(Looper.getMainLooper())
    private var gatt: BluetoothGatt? = null
    private var state: BluetoothGattCharacteristic? = null
    private var config: BluetoothGattCharacteristic? = null
    private var info: BluetoothGattCharacteristic? = null
    private val ops = ArrayDeque<(BluetoothGatt) -> Boolean>()
    private var busy = false
    private var closed = false

    @Volatile
    var isLinkUp = false
        private set

    @RequiresPermission(Manifest.permission.BLUETOOTH_CONNECT)
    fun connect() {
        closed = false
        val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter ?: return
        val device: BluetoothDevice = adapter.getRemoteDevice(address)
        gatt = device.connectGatt(context, true, callback, BluetoothDevice.TRANSPORT_LE)
    }

    @RequiresPermission(Manifest.permission.BLUETOOTH_CONNECT)
    fun close() {
        closed = true
        main.removeCallbacksAndMessages(null)
        gatt?.disconnect()
        gatt?.close()
        gatt = null
        isLinkUp = false
    }

    /** Ask the dock for its current State (the service polls this as a heartbeat). */
    @RequiresPermission(Manifest.permission.BLUETOOTH_CONNECT)
    fun readState() {
        val c = state ?: return
        enqueue { it.readCharacteristic(c) }
    }

    /** Send a Config line, such as [DockProtocol.CMD_FORGET]. */
    @RequiresPermission(Manifest.permission.BLUETOOTH_CONNECT)
    fun writeConfig(line: String) {
        val c = config ?: return
        val bytes = line.toByteArray(Charsets.UTF_8)
        enqueue { g ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                g.writeCharacteristic(c, bytes, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT) == BluetoothGatt.GATT_SUCCESS
            } else {
                @Suppress("DEPRECATION")
                c.value = bytes
                @Suppress("DEPRECATION")
                g.writeCharacteristic(c)
            }
        }
    }

    // ---------------------------------------------------------------- op queue

    private fun enqueue(op: (BluetoothGatt) -> Boolean) {
        main.post {
            ops.addLast(op)
            next()
        }
    }

    private fun next() {
        if (busy) return
        val g = gatt ?: return
        val op = ops.removeFirstOrNull() ?: return
        busy = try { op(g) } catch (e: SecurityException) { Log.w(TAG, "op refused", e); false }
        if (!busy) next()
    }

    private fun opDone() {
        main.post {
            busy = false
            next()
        }
    }

    // ---------------------------------------------------------------- callbacks (binder thread)

    private val callback = object : BluetoothGattCallback() {
        @Suppress("MissingPermission")
        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                main.post { g.discoverServices() }
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                main.post {
                    ops.clear(); busy = false; state = null; config = null
                    if (isLinkUp) { isLinkUp = false; listener.onLinkDown() }
                    // autoConnect keeps trying while the gatt object is open.
                    if (!closed) g.connect()
                }
            }
        }

        @Suppress("MissingPermission")
        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
            val service = g.getService(DockProtocol.SERVICE)
            main.post {
                if (status != BluetoothGatt.GATT_SUCCESS || service == null) {
                    Log.w(TAG, "dock service not found ($status)")
                    g.disconnect()
                    return@post
                }
                state = service.getCharacteristic(DockProtocol.STATE)
                config = service.getCharacteristic(DockProtocol.CONFIG)
                info = service.getCharacteristic(DockProtocol.INFO)
                isLinkUp = true
                listener.onLinkUp()
                val s = state ?: return@post
                // Read first (this also triggers encryption on a bonded dock), then subscribe.
                enqueue { it.readCharacteristic(s) }
                enqueue { gg ->
                    gg.setCharacteristicNotification(s, true)
                    val cccd = s.getDescriptor(DockProtocol.CCCD) ?: return@enqueue false
                    val on = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        gg.writeDescriptor(cccd, on) == BluetoothGatt.GATT_SUCCESS
                    } else {
                        @Suppress("DEPRECATION")
                        cccd.value = on
                        @Suppress("DEPRECATION")
                        gg.writeDescriptor(cccd)
                    }
                }
                info?.let { i -> enqueue { it.readCharacteristic(i) } }
            }
        }

        // Android 13+
        override fun onCharacteristicRead(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray, status: Int) {
            if (status == BluetoothGatt.GATT_SUCCESS && c.uuid == DockProtocol.STATE) deliver(value)
            if (status == BluetoothGatt.GATT_SUCCESS && c.uuid == DockProtocol.INFO) deliverInfo(value)
            opDone()
        }

        // Android 12 and below
        @Deprecated("Deprecated in Java")
        override fun onCharacteristicRead(g: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) {
            @Suppress("DEPRECATION")
            if (status == BluetoothGatt.GATT_SUCCESS && c.uuid == DockProtocol.STATE) deliver(c.value)
            @Suppress("DEPRECATION")
            if (status == BluetoothGatt.GATT_SUCCESS && c.uuid == DockProtocol.INFO) deliverInfo(c.value)
            opDone()
        }

        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray) {
            if (c.uuid == DockProtocol.STATE) deliver(value)
        }

        @Deprecated("Deprecated in Java")
        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) {
            @Suppress("DEPRECATION")
            if (c.uuid == DockProtocol.STATE) deliver(c.value)
        }

        override fun onCharacteristicWrite(g: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) = opDone()

        override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) = opDone()
    }

    private fun deliver(value: ByteArray?) {
        val b = value?.firstOrNull() ?: return
        main.post { listener.onOccupied(b == DockProtocol.STATE_OCCUPIED) }
    }

    private fun deliverInfo(value: ByteArray?) {
        val text = value?.toString(Charsets.UTF_8)?.trim() ?: return
        main.post { listener.onInfo(text) }
    }

    private companion object {
        const val TAG = "DockConnection"
    }
}
