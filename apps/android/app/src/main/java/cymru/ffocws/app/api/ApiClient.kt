package cymru.ffocws.app.api

import cymru.ffocws.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * The ffocws API (services/api). Sign-in uses the default `mode: "token"`, so every response that
 * signs in returns `token` (fss_…), sent afterwards as `Authorization: Bearer`.
 * Errors come back as `{ "error": "<code>" }`; the app maps codes to its own copy.
 */
class ApiClient(
    private val tokenProvider: () -> String?,
    private val baseUrl: String = BuildConfig.API_URL,
) {
    // ------------------------------------------------------------ sign-in

    /** 202: emails a sign-in link (or a welcome link for a new address). */
    suspend fun startEmailSignIn(email: String, language: String) {
        request("POST", "/auth/email/start", JSONObject().put("email", email).put("language", language), auth = false)
    }

    /** Exchanges the token from an emailed link for a session. */
    suspend fun verifyEmail(token: String): SignedIn =
        signedIn(request("POST", "/auth/email/verify", JSONObject().put("token", token).put("mode", "token"), auth = false))

    suspend fun signInWithPassword(email: String, password: String): SignedIn =
        signedIn(
            request(
                "POST", "/auth/password/sign-in",
                JSONObject().put("email", email).put("password", password).put("mode", "token"), auth = false,
            ),
        )

    suspend fun signOut() {
        request("POST", "/auth/sign-out", null)
    }

    // ------------------------------------------------------------ account

    suspend fun me(): Account = Account.from(request("GET", "/v1/me", null)!!.getJSONObject("user"))

    /** Set a first password, or change it (then [current] is required). Signs out other sessions. */
    suspend fun setPassword(newPassword: String, current: String?) {
        val body = JSONObject().put("newPassword", newPassword)
        if (!current.isNullOrEmpty()) body.put("currentPassword", current)
        request("PUT", "/v1/me/password", body)
    }

    suspend fun setLanguage(language: String): Account =
        Account.from(request("PATCH", "/v1/me", JSONObject().put("language", language))!!.getJSONObject("user"))

    // ------------------------------------------------------------ focus sessions

    /** Upserts by id, so sending the same session again (start, then end) never duplicates it. */
    suspend fun postSessions(sessions: List<JSONObject>) {
        request("POST", "/v1/sessions", JSONObject().put("sessions", JSONArray(sessions)))
    }

    // ------------------------------------------------------------ docks
    // services/api/src/routes/v1.ts and docs/ble-protocol.md. The API calls the dockId `deviceId`.

    /**
     * Claims the dock for this account if the setup code matches. A wrong code (or a dock admin
     * never registered) fails here as `invalid_setup_code`, before Bluetooth is touched.
     */
    suspend fun pairDock(dockId: String, setupCode: String): PairedDockInfo {
        val body = request("POST", "/v1/devices/pair", JSONObject().put("deviceId", dockId).put("setupCode", setupCode))
        val device = body?.optJSONObject("device") ?: JSONObject()
        return PairedDockInfo(
            id = device.optString("id").ifEmpty { dockId },
            dockId = device.optString("id").ifEmpty { dockId },
            model = device.optString("board").ifEmpty { null },
        )
    }

    /** Report what the app read from the dock's Info after each connection; also marks it seen. */
    suspend fun reportDock(id: String, firmwareVersion: String, feedback: String) {
        request("PATCH", "/v1/devices/$id", JSONObject().put("firmwareVersion", firmwareVersion).put("feedback", feedback))
    }

    suspend fun unpairDock(id: String) {
        request("DELETE", "/v1/devices/$id", null)
    }

    // ------------------------------------------------------------ plumbing

    private fun signedIn(body: JSONObject?): SignedIn {
        val b = body ?: throw ApiException(0, "bad_response")
        return SignedIn(token = b.getString("token"), account = b.optJSONObject("user")?.let(Account::from))
    }

    private suspend fun request(method: String, path: String, body: JSONObject?, auth: Boolean = true): JSONObject? =
        withContext(Dispatchers.IO) {
            val conn = (URL(baseUrl.trimEnd('/') + path).openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = 15_000
                readTimeout = 20_000
                setRequestProperty("Accept", "application/json")
                setRequestProperty("User-Agent", "ffocws-android/${BuildConfig.VERSION_NAME}")
                if (auth) tokenProvider()?.let { setRequestProperty("Authorization", "Bearer $it") }
                if (body != null) {
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                }
            }
            try {
                if (body != null) conn.outputStream.use { it.write(body.toString().toByteArray()) }
                val status = conn.responseCode
                val text = (if (status in 200..299) conn.inputStream else conn.errorStream)
                    ?.bufferedReader()?.use { it.readText() }.orEmpty()
                val json = text.takeIf { it.isNotBlank() }?.let { runCatching { JSONObject(it) }.getOrNull() }
                if (status !in 200..299) throw ApiException(status, json?.optString("error")?.ifEmpty { null } ?: "http_$status")
                json
            } catch (e: IOException) {
                throw ApiException(0, "network", e)
            } finally {
                conn.disconnect()
            }
        }
}

class ApiException(val status: Int, val code: String, cause: Throwable? = null) : Exception(code, cause) {
    val isNetwork get() = status == 0
    val isSignedOut get() = status == 401
}

data class SignedIn(val token: String, val account: Account?)

data class Account(
    val id: String,
    val email: String,
    val language: String,
    val status: String,
    val hasPassword: Boolean,
    val syncEnabled: Boolean,
    val dockEnabled: Boolean,
) {
    companion object {
        fun from(o: JSONObject): Account {
            val features = o.optJSONObject("features")
            return Account(
                id = o.getString("id"),
                email = o.getString("email"),
                language = o.optString("language", "en"),
                status = o.optString("status", "active"),
                hasPassword = o.optBoolean("hasPassword", false),
                syncEnabled = features?.optBoolean("sync", true) ?: true,
                dockEnabled = features?.optBoolean("dock", true) ?: true,
            )
        }
    }
}

data class PairedDockInfo(val id: String, val dockId: String, val model: String?)
