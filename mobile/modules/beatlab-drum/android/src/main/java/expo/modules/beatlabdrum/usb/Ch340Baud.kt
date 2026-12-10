package expo.modules.beatlabdrum.usb

/**
 * CH340 UART divisor registers. Same arithmetic as the DriverKit driver of the iPad app
 * (Ch340Baud.h), which has received frames from the real sensor at 1 000 000 baud.
 */
object Ch340Baud {
  const val MIN = 115200
  const val MAX = 1000000

  data class Registers(val register1312: Int, val register0f2c: Int)

  /** Returns null for a rate the chip cannot produce or that is outside the supported range. */
  fun registers(baudRate: Int): Registers? {
    if (baudRate < MIN || baudRate > MAX) return null
    var divisor = 3L
    var factor: Long
    if (baudRate == 921600) {
      divisor = 7
      factor = 0xf300
    } else {
      factor = 1532620800L / baudRate
      while (factor > 0xfff0 && divisor > 0) {
        factor = factor shr 3
        divisor--
      }
      if (factor > 0xfff0) return null
      factor = 0x10000 - factor
    }
    // Bit 7 makes the chip forward bytes as they arrive instead of waiting for a full packet.
    return Registers(((factor and 0xff00) or divisor or 0x80).toInt(), (factor and 0xff).toInt())
  }
}
