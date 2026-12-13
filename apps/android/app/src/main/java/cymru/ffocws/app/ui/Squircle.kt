package cymru.ffocws.app.ui

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.unit.Dp

/**
 * TODO: replace with a true G2 squircle shape (iOS-style continuous corners).
 * RoundedCornerShape is a circular-arc stand-in so the layout can be built now.
 */
fun squircle(radius: Dp) = RoundedCornerShape(radius)

fun squircleBottom(radius: Dp) = RoundedCornerShape(bottomStart = radius, bottomEnd = radius)
