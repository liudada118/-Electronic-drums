package expo.modules.beatlabdrum.usb

import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import expo.modules.beatlabdrum.DrumStream
import java.io.IOException

/**
 * A CH340 opened through Android USB Host: 8N1, receive only.
 * The control sequence is the one the iPad DriverKit driver sends (ShroomCH340Driver::Configure).
 */
class Ch340Serial(private val device: UsbDevice, private val connection: UsbDeviceConnection) : DrumStream {
  private var claimed: UsbInterface? = null
  private var input: UsbEndpoint? = null
  private val reply = ByteArray(2)

  /** Largest packet the chip sends at once; a read buffer should be a multiple of it. */
  override val packetSize: Int get() = input?.maxPacketSize ?: 32

  fun open(baudRate: Int) {
    search@ for (index in 0 until device.interfaceCount) {
      val candidate = device.getInterface(index)
      for (position in 0 until candidate.endpointCount) {
        val endpoint = candidate.getEndpoint(position)
        if (endpoint.type == UsbConstants.USB_ENDPOINT_XFER_BULK && endpoint.direction == UsbConstants.USB_DIR_IN) {
          claimed = candidate
          input = endpoint
          break@search
        }
      }
    }
    val usbInterface = claimed ?: throw IOException("这个 USB 设备没有 CH340 的数据接口")
    if (!connection.claimInterface(usbInterface, true)) throw IOException("无法占用 CH340 接口，可能正被其他应用使用")
    configure(baudRate)
  }

  private fun controlOut(request: Int, value: Int, index: Int) {
    if (connection.controlTransfer(0x40, request, value, index, null, 0, 1000) < 0) {
      throw IOException("CH340 初始化失败（请求 0x${request.toString(16)}）")
    }
  }

  private fun controlIn(request: Int, value: Int) {
    if (connection.controlTransfer(0xc0, request, value, 0, reply, 2, 1000) != 2) {
      throw IOException("CH340 没有应答（请求 0x${request.toString(16)}）")
    }
  }

  private fun setBaudRate(baudRate: Int) {
    val registers = Ch340Baud.registers(baudRate) ?: throw IOException("不支持的波特率 $baudRate")
    controlOut(0x9a, 0x1312, registers.register1312)
    controlOut(0x9a, 0x0f2c, registers.register0f2c)
  }

  private fun configure(baudRate: Int) {
    controlIn(0x5f, 0)
    controlOut(0xa1, 0, 0)
    setBaudRate(baudRate)
    controlIn(0x95, 0x2518)
    controlOut(0x9a, 0x2518, 0xc3)
    controlIn(0x95, 0x0706)
    controlOut(0xa1, 0x501f, 0xd90a)
    setBaudRate(baudRate)
    controlOut(0x9a, 0x2518, 0xc3)
    controlOut(0xa4, 0xff9f, 0)
  }

  /** Bytes read, or a negative value when nothing arrived in time or the transfer failed. */
  override fun read(buffer: ByteArray, timeoutMs: Int): Int {
    val endpoint = input ?: return -1
    return connection.bulkTransfer(endpoint, buffer, buffer.size, timeoutMs)
  }

  override fun close() {
    try {
      claimed?.let { connection.releaseInterface(it) }
    } catch (_: Exception) {
      // the device may already be gone
    }
    try {
      connection.close()
    } catch (_: Exception) {
      // closing twice is harmless
    }
    claimed = null
    input = null
  }
}
