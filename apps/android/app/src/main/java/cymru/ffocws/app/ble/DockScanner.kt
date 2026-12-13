package cymru.ffocws.app.ble

import android.Manifest
import android.bluetooth.BluetoothManager
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.os.ParcelUuid
import androidx.annotation.RequiresPermission

data class FoundDock(val name: String, val address: String, val rssi: Int)

/**
 * Scans for FfocwsB-1 docks advertising the ffocws service.
 * TODO: connect (connectGatt), subscribe to DockProtocol.STATE notifications,
 *       run as a foreground service so it survives the app being in the background,
 *       pair with a code before release.
 */
class DockScanner(context: Context) {
    private val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
    private var callback: ScanCallback? = null

    val isAvailable: Boolean get() = adapter?.isEnabled == true

    @RequiresPermission(Manifest.permission.BLUETOOTH_SCAN)
    fun start(onFound: (FoundDock) -> Unit) {
        val scanner = adapter?.bluetoothLeScanner ?: return
        val cb = object : ScanCallback() {
            @Suppress("MissingPermission")
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                val name = result.scanRecord?.deviceName ?: result.device.name ?: return
                onFound(FoundDock(name, result.device.address, result.rssi))
            }
        }
        callback = cb
        val filters = listOf(ScanFilter.Builder().setServiceUuid(ParcelUuid(DockProtocol.SERVICE)).build())
        val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
        scanner.startScan(filters, settings, cb)
    }

    @RequiresPermission(Manifest.permission.BLUETOOTH_SCAN)
    fun stop() {
        callback?.let { adapter?.bluetoothLeScanner?.stopScan(it) }
        callback = null
    }
}
