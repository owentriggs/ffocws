package cymru.ffocws.app

import android.app.Application
import cymru.ffocws.app.api.ApiClient
import cymru.ffocws.app.data.AuthStore
import cymru.ffocws.app.data.DockStore
import cymru.ffocws.app.data.SessionStore
import cymru.ffocws.app.dnd.DndController
import cymru.ffocws.app.focus.FocusController
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/** App-wide objects. Small enough that a DI library isn't worth it yet. */
class FfocwsApp : Application() {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    lateinit var auth: AuthStore private set
    lateinit var api: ApiClient private set
    lateinit var dockStore: DockStore private set
    lateinit var sessions: SessionStore private set
    lateinit var dnd: DndController private set
    lateinit var focus: FocusController private set

    override fun onCreate() {
        super.onCreate()
        auth = AuthStore(this)
        api = ApiClient(tokenProvider = { auth.token })
        dockStore = DockStore(this)
        sessions = SessionStore(this)
        dnd = DndController(this)
        focus = FocusController(sessions, dnd, auth, api, scope)
    }
}
