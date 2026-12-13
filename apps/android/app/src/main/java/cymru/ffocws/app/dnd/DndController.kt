package cymru.ffocws.app.dnd

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.provider.Settings

/**
 * Do Not Disturb control through NotificationManager.
 * The user must grant "Do Not Disturb access" once in system settings.
 *
 * TODO: on Android 15+ move to an AutomaticZenRule (addAutomaticZenRule + setAutomaticZenRuleState)
 *       so the system shows "ffocws" as the mode's owner, like a Focus mode.
 */
class DndController(private val context: Context) {
    private val nm = context.getSystemService(NotificationManager::class.java)

    val hasAccess: Boolean get() = nm.isNotificationPolicyAccessGranted

    val isOn: Boolean get() = nm.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL

    fun openAccessSettings() {
        context.startActivity(
            Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    }

    /** Returns false if access hasn't been granted yet. */
    fun set(on: Boolean): Boolean {
        if (!hasAccess) return false
        nm.setInterruptionFilter(
            if (on) NotificationManager.INTERRUPTION_FILTER_PRIORITY else NotificationManager.INTERRUPTION_FILTER_ALL,
        )
        return true
    }
}
