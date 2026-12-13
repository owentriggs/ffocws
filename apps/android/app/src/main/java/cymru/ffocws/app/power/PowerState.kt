package cymru.ffocws.app.power

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager

/**
 * Is the phone charging, and is it wireless? Android reports wireless charging directly,
 * which backs up the dock's "occupied" signal (the ±5 s match from the plan).
 * TODO: listen for ACTION_POWER_CONNECTED / DISCONNECTED and match against BLE state events.
 */
object PowerState {
    fun isWirelessCharging(context: Context): Boolean {
        val battery = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        return battery?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) == BatteryManager.BATTERY_PLUGGED_WIRELESS
    }
}
