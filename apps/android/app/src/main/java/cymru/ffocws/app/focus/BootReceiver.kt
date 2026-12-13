package cymru.ffocws.app.focus

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import cymru.ffocws.app.FfocwsApp

/** After a reboot or an app update: close any session the restart cut short, then reconnect to the dock. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val app = context.applicationContext as FfocwsApp
        app.focus.recover()
        if (app.auth.isSignedIn && app.dockStore.dock.value != null) FocusService.start(context)
    }
}
