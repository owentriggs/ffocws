package cymru.ffocws.app.focus

import android.util.Log
import cymru.ffocws.app.api.ApiClient
import cymru.ffocws.app.api.ApiException
import cymru.ffocws.app.data.ActiveSession
import cymru.ffocws.app.data.AuthStore
import cymru.ffocws.app.data.FocusSession
import cymru.ffocws.app.data.SessionStore
import cymru.ffocws.app.dnd.DndController
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.UUID

/** Why a session ended; the values /v1/sessions accepts. */
enum class EndReason(val api: String) { Lifted("lifted"), SignalLost("signal_lost"), Manual("manual") }

/**
 * The focus rules, in one place:
 *  - dock reports placed (State 1)  -> Do Not Disturb on, new session, POST start (no endedAt)
 *  - dock reports lifted (State 0)  -> Do Not Disturb back as it was, POST end with the same id
 * Backup ends, for when the "lifted" message never arrives:
 *  - the BLE link drops and doesn't come back within [SIGNAL_GRACE_MS]: end as signal_lost, at the
 *    last moment the dock still saw the phone (FocusService runs the timer);
 *  - the link is down and the phone stops charging: end as lifted, now (FocusService);
 *  - the app or phone restarts mid-session and the dock hasn't been seen for [SIGNAL_GRACE_MS]:
 *    end as signal_lost at the last-seen time ([recover], run at app start and boot);
 *  - a session can't run past [MAX_SESSION_MS] without a fresh "placed" from the dock.
 * Sessions are queued locally first, so nothing is lost offline; [sync] uploads the queue.
 */
class FocusController(
    private val sessions: SessionStore,
    private val dnd: DndController,
    private val auth: AuthStore,
    private val api: ApiClient,
    private val scope: CoroutineScope,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val syncLock = Mutex()

    val isFocusing: Boolean get() = sessions.active.value != null

    @Synchronized
    fun onPlaced(dockId: String?) {
        val t = now()
        val active = sessions.active.value
        if (active != null) {
            sessions.touch(t)
            if (!dnd.isOn) dnd.set(true)
            return
        }
        if (auth.account.value?.dockEnabled == false) return // account paused: the dock is off
        val dndWasOn = dnd.isOn
        dnd.set(true)
        val session = FocusSession(id = UUID.randomUUID().toString(), startedAt = t, dockId = dockId)
        sessions.setActive(ActiveSession(session, lastSeenAt = t, dndWasOn = dndWasOn))
        sessions.enqueue(session)
        Log.i(TAG, "session ${session.id} started")
        sync()
    }

    /** The dock still sees the phone (a State read or notification of 1). */
    fun stillPlaced() {
        val active = sessions.active.value ?: return
        val t = now()
        if (t - active.session.startedAt > MAX_SESSION_MS) end(EndReason.SignalLost, at = active.lastSeenAt)
        else sessions.touch(t)
    }

    @Synchronized
    fun end(reason: EndReason, at: Long = now()) {
        val active = sessions.active.value ?: return
        val endedAt = at.coerceAtLeast(active.session.startedAt)
        if (!active.dndWasOn) dnd.set(false)
        val ended = active.session.copy(endedAt = endedAt, endReason = reason.api)
        sessions.setActive(null)
        sessions.enqueue(ended)
        Log.i(TAG, "session ${ended.id} ended: ${reason.api}")
        sync()
    }

    /** Backup end after a restart: the service wasn't running to see the phone lifted. */
    fun recover(dockLinkUp: Boolean = false) {
        val active = sessions.active.value ?: return
        val t = now()
        when {
            t - active.session.startedAt > MAX_SESSION_MS -> end(EndReason.SignalLost, at = active.lastSeenAt)
            !dockLinkUp && t - active.lastSeenAt > SIGNAL_GRACE_MS -> end(EndReason.SignalLost, at = active.lastSeenAt)
        }
        sync()
    }

    /** Upload queued sessions. Safe to call often; failures stay queued for next time. */
    fun sync() {
        if (!auth.isSignedIn) return
        if (auth.account.value?.syncEnabled == false) return // paused: the API would refuse with 403
        scope.launch {
            syncLock.withLock {
                val batch = sessions.pending().take(BATCH)
                if (batch.isEmpty()) return@withLock
                try {
                    api.postSessions(batch.map { it.toJson() })
                    sessions.markSent(batch)
                    if (sessions.pending().isNotEmpty()) sync()
                } catch (e: ApiException) {
                    Log.w(TAG, "sync failed: ${e.code}")
                    if (e.isSignedOut) auth.signOut()
                }
            }
        }
    }

    companion object {
        private const val TAG = "FocusController"
        const val SIGNAL_GRACE_MS = 30_000L // docs/ble-protocol.md section 6
        const val MAX_SESSION_MS = 12 * 60 * 60 * 1000L
        private const val BATCH = 100
    }
}
