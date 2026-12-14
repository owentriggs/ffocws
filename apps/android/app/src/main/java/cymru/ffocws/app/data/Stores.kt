package cymru.ffocws.app.data

import android.content.Context
import androidx.core.content.edit
import cymru.ffocws.app.api.Account
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONArray
import org.json.JSONObject

/**
 * Sign-in state. The session token lives in app-private storage, which is not backed up
 * (allowBackup is off in the manifest).
 */
class AuthStore(context: Context) {
    private val prefs = context.getSharedPreferences("auth", Context.MODE_PRIVATE)

    private val _account = MutableStateFlow(readAccount())
    val account: StateFlow<Account?> = _account

    val token: String? get() = prefs.getString("token", null)
    val isSignedIn: Boolean get() = token != null

    private val _signedIn = MutableStateFlow(isSignedIn)
    val signedIn: StateFlow<Boolean> = _signedIn

    fun signIn(token: String, account: Account?) {
        prefs.edit { putString("token", token) }
        _signedIn.value = true
        account?.let(::saveAccount)
    }

    fun saveAccount(account: Account) {
        prefs.edit {
            putString(
                "account",
                JSONObject()
                    .put("id", account.id).put("email", account.email).put("language", account.language)
                    .put("status", account.status).put("hasPassword", account.hasPassword)
                    .put("features", JSONObject().put("sync", account.syncEnabled).put("dock", account.dockEnabled))
                    .toString(),
            )
        }
        _account.value = account
    }

    fun signOut() {
        prefs.edit { clear() }
        _account.value = null
        _signedIn.value = false
    }

    private fun readAccount(): Account? =
        prefs.getString("account", null)?.let { runCatching { Account.from(JSONObject(it)) }.getOrNull() }
}

/** The dock this phone is paired with (one per phone for now). */
data class PairedDock(
    /** The API's device id, used for DELETE /v1/devices/:id. */
    val deviceId: String,
    /** 12 lowercase hex, the dock's BLE public address without colons (the firmware's `id=`). */
    val dockId: String,
    /** BLE address as Android writes it (AA:BB:…), for connectGatt. */
    val address: String,
    val name: String,
    val model: String,
)

class DockStore(context: Context) {
    private val prefs = context.getSharedPreferences("dock", Context.MODE_PRIVATE)
    private val _dock = MutableStateFlow(read())
    val dock: StateFlow<PairedDock?> = _dock

    fun save(dock: PairedDock) {
        prefs.edit {
            putString("deviceId", dock.deviceId); putString("dockId", dock.dockId); putString("address", dock.address)
            putString("name", dock.name); putString("model", dock.model)
        }
        _dock.value = dock
    }

    fun clear() {
        prefs.edit { clear() }
        _dock.value = null
    }

    private fun read(): PairedDock? {
        val address = prefs.getString("address", null) ?: return null
        return PairedDock(
            deviceId = prefs.getString("deviceId", null) ?: return null,
            dockId = prefs.getString("dockId", null) ?: return null,
            address = address,
            name = prefs.getString("name", null).orEmpty(),
            model = prefs.getString("model", null) ?: "FfocwsB-1",
        )
    }
}

/** A focus session as the phone records it. Times are epoch milliseconds. */
data class FocusSession(
    val id: String,
    val startedAt: Long,
    val endedAt: Long? = null,
    val endReason: String? = null,
    val dockId: String? = null,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("startedAt", startedAt)
        endedAt?.let { put("endedAt", it) }
        endReason?.let { put("endReason", it) }
        // The API links the session to one of this account's docks by `deviceId`.
        dockId?.let { put("deviceId", it) }
    }

    companion object {
        fun from(o: JSONObject) = FocusSession(
            id = o.getString("id"),
            startedAt = o.getLong("startedAt"),
            endedAt = if (o.has("endedAt")) o.getLong("endedAt") else null,
            endReason = o.optString("endReason").ifEmpty { null },
            dockId = o.optString("deviceId").ifEmpty { o.optString("dockId") }.ifEmpty { null },
        )
    }
}

/** The running session (if any), sessions waiting to sync, and recent history on this phone. */
class SessionStore(context: Context) {
    private val prefs = context.getSharedPreferences("sessions", Context.MODE_PRIVATE)

    private val _active = MutableStateFlow(readActive())
    val active: StateFlow<ActiveSession?> = _active

    private val _history = MutableStateFlow(readList("history"))
    val history: StateFlow<List<FocusSession>> = _history

    @Synchronized
    fun setActive(active: ActiveSession?) {
        prefs.edit {
            if (active == null) remove("active")
            else putString(
                "active",
                active.session.toJson().put("lastSeenAt", active.lastSeenAt).put("dndWasOn", active.dndWasOn).toString(),
            )
        }
        _active.value = active
    }

    /** Remember that the dock still reported the phone at [at]; the backup end time if the link drops. */
    @Synchronized
    fun touch(at: Long) {
        _active.value?.let { setActive(it.copy(lastSeenAt = at)) }
    }

    /** Queue a start or an end for upload. The newest version of a session replaces the older one. */
    @Synchronized
    fun enqueue(session: FocusSession) {
        val pending = readList("pending").filterNot { it.id == session.id } + session
        writeList("pending", pending)
        if (session.endedAt != null) {
            val history = (listOf(session) + readList("history").filterNot { it.id == session.id }).take(HISTORY_SIZE)
            writeList("history", history)
            _history.value = history
        }
    }

    @Synchronized
    fun pending(): List<FocusSession> = readList("pending")

    /** Drop what was sent, unless it changed while the upload was in flight. */
    @Synchronized
    fun markSent(sent: List<FocusSession>) {
        writeList("pending", readList("pending").filterNot { it in sent })
    }

    @Synchronized
    fun clearAll() {
        prefs.edit { clear() }
        _active.value = null
        _history.value = emptyList()
    }

    private fun readActive(): ActiveSession? = prefs.getString("active", null)?.let {
        runCatching {
            val o = JSONObject(it)
            ActiveSession(FocusSession.from(o), o.getLong("lastSeenAt"), o.optBoolean("dndWasOn"))
        }.getOrNull()
    }

    private fun readList(key: String): List<FocusSession> = prefs.getString(key, null)?.let { raw ->
        runCatching {
            val a = JSONArray(raw)
            List(a.length()) { FocusSession.from(a.getJSONObject(it)) }
        }.getOrNull()
    } ?: emptyList()

    private fun writeList(key: String, list: List<FocusSession>) {
        prefs.edit { putString(key, JSONArray(list.map { it.toJson() }).toString()) }
    }

    private companion object {
        const val HISTORY_SIZE = 200
    }
}

data class ActiveSession(
    val session: FocusSession,
    /** Last time the dock confirmed the phone was on it. */
    val lastSeenAt: Long,
    /** Do Not Disturb was already on when the session started, so leave it on at the end. */
    val dndWasOn: Boolean,
)
