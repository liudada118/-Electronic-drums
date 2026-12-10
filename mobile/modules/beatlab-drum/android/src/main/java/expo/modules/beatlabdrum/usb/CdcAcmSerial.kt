package expo.modules.beatlabdrum.usb

import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import expo.modules.beatlabdrum.DrumStream
import java.io.IOException

/**
 * A USB serial bridge that speaks standard CDC-ACM, opened through Android USB Host: 8N1, receive only.
 * The drum's own board uses a WCH CH343 (1A86:55D3), which is a CDC-ACM device: the CH340 vendor
 * requests in Ch340Serial get no answer from it, the class requests below do.
 */
class CdcAcmSerial(private val device: UsbDevice, private val connection: UsbDeviceConnection) : DrumStream {
  private var control: UsbInterface? = null
  private var data: UsbInterface? = null
  private var input: UsbEndpoint? = null

  override val packetSize: Int get() = input?.maxPacketSize ?: 64

  fun open(baudRate: Int) {
    var dataFound: UsbInterface? = null
    var inFound: UsbEndpoint? = null
    for (index in 0 until device.interfaceCount) {
      val candidate = device.getInterface(index)
      if (candidate.interfaceClass == UsbConstants.USB_CLASS_COMM && control == null) control = candidate
      for (position in 0 until candidate.endpointCount) {
        val endpoint = candidate.getEndpoint(position)
        if (endpoint.type != UsbConstants.USB_ENDPOINT_XFER_BULK || endpoint.direction != UsbConstants.USB_DIR_IN) continue
        // The CDC data interface first; any interface with a bulk IN otherwise.
        if (inFound == null || candidate.interfaceClass == UsbConstants.USB_CLASS_CDC_DATA) {
          dataFound = candidate
          inFound = endpoint
        }
      }
    }
    val dataInterface = dataFound ?: throw IOException("这个 USB 设备没有串口数据接口")
    data = dataInterface
    input = inFound
    control?.let { if (!connection.claimInterface(it, true)) throw IOException("无法占用 USB 串口的控制接口，可能正被其他应用使用") }
    if (!connection.claimInterface(dataInterface, true)) throw IOException("无法占用 USB 串口的数据接口，可能正被其他应用使用")
    configure(baudRate)
  }

  private fun configure(baudRate: Int) {
    val index = (control ?: data)?.id ?: 0
    // SET_LINE_CODING: baud (little endian), 1 stop bit, no parity, 8 data bits.
    val coding = byteArrayOf(
      (baudRate and 0xff).toByte(), (baudRate shr 8 and 0xff).toByte(),
      (baudRate shr 16 and 0xff).toByte(), (baudRate shr 24 and 0xff).toByte(),
      0, 0, 8
    )
    if (connection.controlTransfer(REQUEST_TYPE, SET_LINE_CODING, 0, index, coding, coding.size, 1000) < 0) {
      throw IOException("USB 串口不接受波特率 $baudRate")
    }
    // SET_CONTROL_LINE_STATE: DTR and RTS on. Some bridges only send while the host says it is there.
    connection.controlTransfer(REQUEST_TYPE, SET_CONTROL_LINE_STATE, 0x03, index, null, 0, 1000)
  }

  override fun read(buffer: ByteArray, timeoutMs: Int): Int {
    val endpoint = input ?: return -1
    return connection.bulkTransfer(endpoint, buffer, buffer.size, timeoutMs)
  }

  override fun close() {
    for (claimed in listOfNotNull(data, control)) {
      try {
        connection.releaseInterface(claimed)
      } catch (_: Exception) {
        // the device may already be gone
      }
    }
    try {
      connection.close()
    } catch (_: Exception) {
      // closing twice is harmless
    }
    data = null
    control = null
    input = null
  }

  companion object {
    private const val REQUEST_TYPE = 0x21
    private const val SET_LINE_CODING = 0x20
    private const val SET_CONTROL_LINE_STATE = 0x22
  }
}
