package cymru.ffocws.app.ble

import java.util.UUID

/**
 * Must match firmware/FfocwsB-1/include/config.h and docs/ble-protocol.md
 * (dockId = public BLE address as 12 lowercase hex, setup code = static BLE passkey,
 * State/Info/Config need an encrypted link once a code is set, `forget` over Config).
 */
object DockProtocol {
    const val NAME_PREFIX = "ffocws-"
    val SERVICE: UUID = UUID.fromString("6c439e11-e436-4b4d-894d-e6616bc3a921")
    val STATE: UUID = UUID.fromString("d2691195-bafe-4e47-806f-3ba2b4737e7b") // read/notify, 0 empty (lifted), 1 occupied (placed)
    val CONFIG: UUID = UUID.fromString("3fd6fadc-2934-4c92-bcf8-f409c7c5625c") // write a line, as over serial
    val INFO: UUID = UUID.fromString("7f242452-7b0b-4a19-8bc0-7fbf725d8a8d") // read "FfocwsB-1 <version> <feedback> id=<dockId> paired=<0|1>"

    /** Client Characteristic Configuration descriptor, to turn notifications on. */
    val CCCD: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")

    const val STATE_EMPTY: Byte = 0
    const val STATE_OCCUPIED: Byte = 1

    /** Config line: clear this dock's bonds, sent before unpairing in the app. */
    const val CMD_FORGET = "forget"

    /** Info line fields: version, feedback and id, e.g. "FfocwsB-1 0.1.0 buzzer id=a1b2c3d4e5f6 paired=1". */
    data class Info(val board: String, val version: String, val feedback: String, val id: String?)

    fun parseInfo(line: String): Info? {
        val parts = line.trim().split(' ')
        if (parts.size < 3) return null
        val id = parts.firstOrNull { it.startsWith("id=") }?.removePrefix("id=")
        return Info(parts[0], parts[1], parts[2], id)
    }

    /** "AA:BB:CC:DD:EE:FF" -> "aabbccddeeff", the dockId the API and firmware use. */
    fun dockIdFromAddress(address: String): String = address.replace(":", "").lowercase()
}
