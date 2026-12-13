package cymru.ffocws.app.ble

/** How a dock model proves it belongs to the person pairing it. */
sealed interface PairingMethod {
    /** A printed code (sticker on the dock), typed into the app; also the BLE passkey. FfocwsB-1. */
    data class SetupCode(val digits: Int) : PairingMethod

    /** A code the dock shows on its own screen. For a future model with a display. */
    data class DisplayedCode(val digits: Int) : PairingMethod
}

data class DockModel(val id: String, val pairing: PairingMethod)

/**
 * The app is model-aware so pairing can differ per board. Today every dock advertising the ffocws
 * service is a FfocwsB-1 (it has no display, so it uses the setup code from its sticker).
 * Later models can be told apart by name or by the Info characteristic.
 */
object DockModels {
    val FfocwsB1 = DockModel("FfocwsB-1", PairingMethod.SetupCode(digits = 6))

    private val all = listOf(FfocwsB1)

    fun byId(id: String?): DockModel = all.firstOrNull { it.id == id } ?: FfocwsB1

    @Suppress("UNUSED_PARAMETER")
    fun forAdvertisedName(name: String): DockModel = FfocwsB1
}
