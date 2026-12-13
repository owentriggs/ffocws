package cymru.ffocws.app.ui

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

/** ffocws design tokens. Mirrors packages/tokens/src/index.ts; keep the two in step. */
object FfColor {
    val Chalk100 = Color(0xFFF2EFE9) // page
    val Chalk200 = Color(0xFFE4E0D8) // cards, secondary buttons
    val Chalk300 = Color(0xFFD9D4CA) // inside a card
    val Chalk400 = Color(0xFFCBC5B9) // chart bars, switch off
    val Ink = Color(0xFF1E1E1E) // primary text, main buttons
    val InkMuted = Color(0xFF5F594F) // secondary text (keep off Chalk400)
    val Orange = Color(0xFFFF570A) // the one accent; never a button fill
}

object FfRadius {
    val Panel = 36.dp
    val Card = 32.dp
    val ButtonXl = 30.dp
    val Button = 26.dp
    val ButtonSecondary = 24.dp
    val Control = 16.dp
}

object FfSpace {
    val TextGutter = 40.dp
    val PageGutter = 28.dp
    val CardGap = 12.dp
    val ButtonGap = 10.dp
}

object FfSize {
    val HeaderTab = 88.dp
    val ButtonXl = 76.dp
    val Button = 64.dp
    val ButtonSecondary = 56.dp
    val Touch = 44.dp
}
