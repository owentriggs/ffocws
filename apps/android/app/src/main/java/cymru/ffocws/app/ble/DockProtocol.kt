package cymru.ffocws.app.ble

import java.util.UUID

/** Must match firmware/FfocwsB-1/include/config.h and docs/ble-protocol.md. */
object DockProtocol {
    const val NAME_PREFIX = "ffocws-"
    val SERVICE: UUID = UUID.fromString("6c439e11-e436-4b4d-894d-e6616bc3a921")
    val STATE: UUID = UUID.fromString("d2691195-bafe-4e47-806f-3ba2b4737e7b") // read/notify, 0 empty, 1 occupied
    val CONFIG: UUID = UUID.fromString("3fd6fadc-2934-4c92-bcf8-f409c7c5625c") // write "feedback=buzzer|led|both"
    val INFO: UUID = UUID.fromString("7f242452-7b0b-4a19-8bc0-7fbf725d8a8d") // read "FfocwsB-1 <version> <feedback>"
}
