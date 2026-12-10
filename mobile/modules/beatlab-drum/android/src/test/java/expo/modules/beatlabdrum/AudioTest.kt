package expo.modules.beatlabdrum

import expo.modules.beatlabdrum.audio.DrumSounds
import expo.modules.beatlabdrum.audio.DrumVoices
import expo.modules.beatlabdrum.audio.Resampler
import expo.modules.beatlabdrum.audio.VoiceBank
import expo.modules.beatlabdrum.audio.VoiceMixer
import expo.modules.beatlabdrum.audio.WavReader
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin

class AudioTest {
  companion object {
    private const val rate = 48000

    /** The recordings that go into the app, read from the module's resources. */
    private val raw: File = listOf("src/main/res/raw", "modules/beatlab-drum/android/src/main/res/raw", "android/src/main/res/raw")
      .map { File(it) }
      .firstOrNull { it.isDirectory }
      ?: throw IllegalStateException("res/raw not found from ${File(".").absolutePath}")

    private fun file(pad: Int) = File(raw, DrumVoices.STUDIO_FILES[pad] + ".wav").readBytes()

    /** Prepared once for all tests; nothing in it is changed by playing. */
    private val bank: VoiceBank by lazy { DrumVoices.render(rate) { file(it) } }
  }

  private fun peak(samples: FloatArray, from: Int = 0, to: Int = samples.size): Float {
    var highest = 0f
    for (index in from until to) highest = maxOf(highest, abs(samples[index]))
    return highest
  }

  /** A 16-bit PCM file with the given format header and interleaved samples. */
  private fun wav(channels: Int, sampleRate: Int, samples: ShortArray, format: Int = 1, bits: Int = 16, extra: ByteArray = ByteArray(0)): ByteArray {
    fun le16(value: Int) = byteArrayOf(value.toByte(), (value shr 8).toByte())
    fun le32(value: Int) = le16(value) + le16(value shr 16)
    val data = ByteArray(samples.size * 2) { (samples[it / 2].toInt() shr (8 * (it % 2))).toByte() }
    val blockAlign = channels * bits / 8
    val fmt = le16(format) + le16(channels) + le32(sampleRate) + le32(sampleRate * blockAlign) + le16(blockAlign) + le16(bits)
    val body = "WAVE".toByteArray() + "fmt ".toByteArray() + le32(fmt.size) + fmt + extra + "data".toByteArray() + le32(data.size) + data
    return "RIFF".toByteArray() + le32(body.size) + body
  }

  // region recordings

  @Test
  fun bundledRecordingsAreReadAsTheyAre() {
    // frames as counted from the files' own headers with a separate tool
    val frames = listOf(52125, 43335, 96177, 22219, 43335, 16894, 16606, 43335)
    assertEquals(DrumVoices.PADS, DrumVoices.STUDIO_FILES.size)
    assertEquals(8, raw.listFiles { item -> item.name.endsWith(".wav") }!!.size)
    for (pad in 0 until DrumVoices.PADS) {
      val pcm = WavReader.read(file(pad))
      val name = DrumVoices.STUDIO_FILES[pad]
      assertEquals(name, 44100, pcm.sampleRate)
      assertEquals(name, 2, pcm.channels.size)
      assertEquals(name, frames[pad], pcm.frames)
      assertEquals(name, pcm.channels[0].size, pcm.channels[1].size)
      val highest = maxOf(peak(pcm.channels[0]), peak(pcm.channels[1]))
      assertTrue("$name peak $highest", highest in 0.75f..1.0f)
      assertFalse("$name has two different channels", pcm.channels[0].contentEquals(pcm.channels[1]))
    }
  }

  @Test
  fun wavReaderDecodesSamplesAndSkipsOtherChunks() {
    val stereo = WavReader.read(wav(2, 44100, shortArrayOf(0, 16384, -32768, 32767, 1, -1)))
    assertEquals(3, stereo.frames)
    assertEquals(listOf(0f, -1f, 1 / 32768f), stereo.channels[0].toList())
    assertEquals(listOf(0.5f, 32767 / 32768f, -1 / 32768f), stereo.channels[1].toList())

    // a chunk of odd length before the data, followed by its padding byte
    val list = "LIST".toByteArray() + byteArrayOf(3, 0, 0, 0) + byteArrayOf(9, 9, 9, 0)
    val mono = WavReader.read(wav(1, 22050, shortArrayOf(100, 200, 300), extra = list))
    assertEquals(22050, mono.sampleRate)
    assertEquals(1, mono.channels.size)
    assertEquals(listOf(100 / 32768f, 200 / 32768f, 300 / 32768f), mono.channels[0].toList())

    // a file cut off in the middle of its data still gives the whole frames that are there
    val whole = wav(2, 44100, ShortArray(40) { (it * 100).toShort() })
    val cut = WavReader.read(whole.copyOf(whole.size - 6))
    assertEquals(18, cut.frames)
  }

  @Test
  fun wavReaderRefusesWhatItCannotPlay() {
    val good = wav(2, 44100, ShortArray(8))
    val cases = mapOf(
      "empty" to ByteArray(0),
      "not riff" to "OggS".toByteArray() + ByteArray(40),
      "float" to wav(2, 44100, ShortArray(8), format = 3),
      "8 bit" to wav(1, 44100, ShortArray(8), bits = 8),
      "24 bit" to wav(2, 44100, ShortArray(9), bits = 24),
      "six channels" to wav(6, 44100, ShortArray(12)),
      "no data" to good.copyOf(36),
      "empty data" to wav(2, 44100, ShortArray(0)),
      "rate" to wav(2, 100, ShortArray(8))
    )
    for ((name, bytes) in cases) {
      try {
        WavReader.read(bytes)
        fail("$name was accepted")
      } catch (_: IllegalArgumentException) {
        // expected
      }
    }
  }

  // endregion

  // region sample rate

  @Test
  fun resamplingKeepsLengthLevelAndPitch() {
    assertEquals(48000, Resampler.outputLength(44100, 44100, 48000))
    assertEquals(44100, Resampler.outputLength(48000, 48000, 44100))
    assertEquals(2, Resampler.outputLength(1, 44100, 48000))
    assertEquals(0, Resampler.outputLength(0, 44100, 48000))

    for ((from, to) in listOf(44100 to 48000, 48000 to 44100, 44100 to 96000)) {
      val seconds = 0.2
      val tone = FloatArray((from * seconds).toInt()) { (0.8 * sin(2 * PI * 1000 * it / from)).toFloat() }
      val steady = FloatArray(tone.size) { 0.5f }
      val out = Resampler.resample(arrayOf(tone, steady), from, to)
      assertEquals(Resampler.outputLength(tone.size, from, to), out[0].size)
      assertEquals(out[0].size, out[1].size)
      // away from the two ends, where the recording is cut off
      val margin = to / 100
      for (index in margin until out[0].size - margin) {
        val expected = 0.8 * sin(2 * PI * 1000 * index / to)
        assertEquals("$from to $to, sample $index", expected, out[0][index].toDouble(), 0.002)
        assertEquals(0.5, out[1][index].toDouble(), 0.0005)
      }
    }
  }

  @Test
  fun sameRateIsAnExactCopy() {
    val input = arrayOf(FloatArray(500) { it / 500f }, FloatArray(500) { -it / 500f })
    val out = Resampler.resample(input, 44100, 44100)
    assertTrue(out[0].contentEquals(input[0]) && out[1].contentEquals(input[1]))
    assertNotSame(input[0], out[0])
  }

  @Test
  fun resampledRecordingsKeepTheirLengthAndLevel() {
    for (pad in 0 until DrumVoices.PADS) {
      val pcm = WavReader.read(file(pad))
      val out = Resampler.resample(pcm.channels, pcm.sampleRate, rate)
      val name = DrumVoices.STUDIO_FILES[pad]
      assertEquals(name, Resampler.outputLength(pcm.frames, 44100, rate), out[0].size)
      assertEquals(name, 2, out.size)
      assertTrue(name, out.all { channel -> channel.all { it.isFinite() } })
      for (channel in 0..1) {
        val before = peak(pcm.channels[channel])
        val after = peak(out[channel])
        // the highest point of the waveform may lie between two of the original samples
        assertTrue("$name channel $channel: $before became $after", after in before * 0.8f..before * 1.25f)
      }
    }
  }

  // endregion

  // region voices

  @Test
  fun padsAndKitsFollowTheWorkbench() {
    assertEquals(8, DrumVoices.PADS)
    assertEquals(listOf("crash", "tomHi", "ride", "snare", "tomMid", "hat", "kick", "tomLo"), DrumVoices.PAD_NAMES)
    assertEquals(listOf(0, 1, 2, 3, 4, 5, 6, 7), DrumVoices.PAD_NAMES.map { DrumVoices.padIndex(it) })
    assertEquals(listOf(DrumVoices.CRASH, DrumVoices.TOM_HI, DrumVoices.RIDE, DrumVoices.SNARE, DrumVoices.TOM_MID, DrumVoices.HAT, DrumVoices.KICK, DrumVoices.TOM_LO), (0..7).toList())
    assertEquals(listOf(-1, -1, -1), listOf("tom", "off", null).map { DrumVoices.padIndex(it) })
    assertEquals(DrumVoices.ELECTRONIC, DrumVoices.kitIndex("electronic"))
    assertEquals(DrumVoices.STUDIO, DrumVoices.kitIndex("studio"))
    assertEquals(DrumVoices.STUDIO, DrumVoices.kitIndex("anything"))
    assertEquals(listOf("crash", "tom-hi", "ride", "snare", "tom-mid", "hihat-closed", "kick", "tom-lo"), DrumVoices.STUDIO_SOUNDS)
    assertEquals(listOf("808-crash", "808-tom", "808-ride", "808-snare", "808-tom", "808-hihat", "808-kick", "808-clap"), DrumVoices.ELECTRONIC_SOUNDS)
    assertEquals(listOf("crash_01", "tom_01", "ride_01", "snare_01", "tom_02", "hihat_closed", "kick_01", "tom_03"), DrumVoices.STUDIO_FILES)
    // the balance between the sounds, as listed in the workbench
    val gains = mapOf(
      "kick" to 1.0, "snare" to 0.9, "hihat-closed" to 0.7, "tom-hi" to 0.85, "tom-mid" to 0.875, "tom-lo" to 0.9, "crash" to 0.75, "ride" to 0.65,
      "808-kick" to 1.0, "808-snare" to 0.85, "808-hihat" to 0.7, "808-clap" to 0.8, "808-tom" to 0.85, "808-crash" to 0.75, "808-ride" to 0.65
    )
    assertEquals(gains, DrumSounds.ALL.associate { it.id to it.masterGain })
    (DrumVoices.STUDIO_SOUNDS + DrumVoices.ELECTRONIC_SOUNDS).forEach { DrumSounds.sound(it) }
  }

  @Test
  fun everyPadOfBothKitsIsAudibleFiniteAndStartsAtOnce() {
    assertEquals(DrumVoices.KITS, bank.voices.size)
    for (kit in 0 until DrumVoices.KITS) {
      assertEquals(DrumVoices.PADS, bank.voices[kit].size)
      for (pad in 0 until DrumVoices.PADS) {
        val voice = bank.voices[kit][pad]
        val name = "kit $kit ${DrumVoices.PAD_NAMES[pad]}"
        assertEquals(name, voice.left.size, voice.right.size)
        for (channel in listOf(voice.left, voice.right)) {
          assertTrue(name, channel.all { it.isFinite() })
          assertTrue("$name length ${channel.size}", channel.size in rate / 50..rate * 5 / 2)
          assertTrue("$name peak ${peak(channel)}", peak(channel) in 0.05f..1.3f)
          // sound within the first 5 ms, silence at the very end
          assertTrue("$name start ${peak(channel, 0, rate / 200)}", peak(channel, 0, rate / 200) > 0.01f)
          assertTrue("$name end", abs(channel.last()) < 0.001f)
        }
      }
    }
  }

  @Test
  fun studioKitPlaysTheRecordingsInStereo() {
    assertEquals(8, bank.samplePads)
    assertTrue(bank.sampled.all { it })
    for (pad in 0 until DrumVoices.PADS) {
      val voice = bank.voices[DrumVoices.STUDIO][pad]
      val pcm = WavReader.read(file(pad))
      val gain = DrumSounds.sound(DrumVoices.STUDIO_SOUNDS[pad]).masterGain.toFloat() * DrumVoices.LEVEL
      val name = DrumVoices.PAD_NAMES[pad]
      assertNotSame(name, voice.left, voice.right)
      assertFalse(name, voice.left.contentEquals(voice.right))
      // nothing but leading silence is removed: at most the first 100 ms minus 1 ms
      val full = Resampler.outputLength(pcm.frames, pcm.sampleRate, rate)
      assertTrue("$name length ${voice.size} of $full", voice.size in full - rate / 10..full)
      // the level is the recording's, times the sound's share of the mix and the common headroom
      val recorded = maxOf(peak(pcm.channels[0]), peak(pcm.channels[1])) * gain
      val prepared = maxOf(peak(voice.left), peak(voice.right))
      assertTrue("$name level $prepared for $recorded", prepared in recorded * 0.8f..recorded * 1.25f)
    }
  }

  @Test
  fun atTheFilesOwnRateTheSamplesAreUntouchedBetweenTheFades() {
    val kick = DrumVoices.render(44100) { file(it) }.voices[DrumVoices.STUDIO][DrumVoices.KICK]
    val pcm = WavReader.read(file(DrumVoices.KICK))
    val gain = 1.0f * DrumVoices.LEVEL
    // this file starts within 1 ms, so nothing is cut from its beginning
    assertEquals(pcm.frames, kick.size)
    for (index in listOf(40, 500, 4000, 12000, pcm.frames - 200)) {
      assertEquals("left $index", pcm.channels[0][index] * gain, kick.left[index], 1e-6f)
      assertEquals("right $index", pcm.channels[1][index] * gain, kick.right[index], 1e-6f)
    }
    // 0.5 ms fade-in, 3 ms fade-out
    assertEquals(0f, kick.left[0], 0f)
    assertTrue(abs(kick.left[11]) <= abs(pcm.channels[0][11] * gain) * 0.51f + 1e-7f)
    assertEquals(0f, kick.left[pcm.frames - 1], 1e-3f)
  }

  @Test
  fun leadingSilenceIsSkippedButQuietStartsAreKept() {
    val quiet = ShortArray(44100) { index -> if (index < 2000) 0 else 8000 }
    val trimmed = DrumVoices.fromRecording(WavReader.read(wav(1, 44100, quiet)), 44100, 1f)
    // 2000 silent samples, of which 1 ms (44 samples) is kept in front of the sound
    assertEquals(44100 - 2000 + 44, trimmed.size)
    assertSame(trimmed.left, trimmed.right)
    assertEquals(8000 / 32768f, trimmed.left[100], 1e-6f)

    // silence longer than 100 ms is taken to be intended
    val late = ShortArray(44100) { index -> if (index < 6000) 0 else 8000 }
    assertEquals(44100, DrumVoices.fromRecording(WavReader.read(wav(1, 44100, late)), 44100, 1f).size)
  }

  @Test
  fun aPadWithoutItsRecordingPlaysTheSynthesisedDrumInstead() {
    val none = DrumVoices.render(rate) { null }
    assertEquals(0, none.samplePads)
    for (pad in 0 until DrumVoices.PADS) {
      val voice = none.voices[DrumVoices.STUDIO][pad]
      assertSame(voice.left, voice.right)
      assertTrue(DrumVoices.PAD_NAMES[pad], peak(voice.left) > 0.1f)
      assertTrue(DrumVoices.PAD_NAMES[pad], peak(voice.left, 0, rate / 200) > 0.01f)
    }
    // one damaged file and one that cannot be opened: only those two pads fall back
    val partly = DrumVoices.render(rate) { pad ->
      when (pad) {
        DrumVoices.SNARE -> "not a wav file".toByteArray()
        DrumVoices.KICK -> throw java.io.IOException("gone")
        else -> file(pad)
      }
    }
    assertEquals(6, partly.samplePads)
    assertEquals(listOf(true, true, true, false, true, true, false, true), partly.sampled.toList())
    assertTrue(peak(partly.voices[DrumVoices.STUDIO][DrumVoices.SNARE].left) > 0.1f)
    assertTrue(peak(partly.voices[DrumVoices.STUDIO][DrumVoices.KICK].left) > 0.1f)
  }

  @Test
  fun electronicKitIsSynthesisedWithTheLengthsOfTheWorkbench() {
    val electronic = bank.voices[DrumVoices.ELECTRONIC]
    for (pad in 0 until DrumVoices.PADS) assertSame(electronic[pad].left, electronic[pad].right)
    // the three tom zones share the one 808 tom; the last zone is the clap
    assertSame(electronic[DrumVoices.TOM_HI], electronic[DrumVoices.TOM_MID])
    assertNotSame(electronic[DrumVoices.TOM_HI], electronic[DrumVoices.TOM_LO])
    // longest layer (attack + decay) plus the 6 ms after which the browser stops the source
    val seconds = mapOf(
      DrumVoices.KICK to 0.601 + 0.006, DrumVoices.SNARE to 0.201 + 0.006, DrumVoices.HAT to 0.051 + 0.006,
      DrumVoices.CRASH to 0.601 + 0.006, DrumVoices.RIDE to 0.401 + 0.006, DrumVoices.TOM_HI to 0.402 + 0.006, DrumVoices.TOM_LO to 0.17 + 0.006
    )
    for ((pad, length) in seconds) {
      assertEquals(DrumVoices.PAD_NAMES[pad], length * rate, electronic[pad].size.toDouble(), 1.5)
    }
    // the level never exceeds what the layers can add up to
    for (pad in 0 until DrumVoices.PADS) {
      val sound = DrumSounds.sound(DrumVoices.ELECTRONIC_SOUNDS[pad])
      val ceiling = (sound.osc.sumOf { it.gain * 1.2 } + sound.noise.sumOf { it.gain * 3 }) * sound.masterGain * DrumVoices.LEVEL
      assertTrue(DrumVoices.PAD_NAMES[pad], peak(electronic[pad].left) <= ceiling)
    }
  }

  @Test
  fun envelopeRisesInAStraightLineThenFallsToSilence() {
    assertEquals(0.0, DrumSounds.envelope(0.0, 0.5, 0.002, 0.1), 0.0)
    assertEquals(0.25, DrumSounds.envelope(0.001, 0.5, 0.002, 0.1), 1e-12)
    assertEquals(0.5, DrumSounds.envelope(0.002, 0.5, 0.002, 0.1), 1e-12)
    // half-way through an exponential fall from 0.5 to 0.00001
    assertEquals(Math.sqrt(0.5 * 0.00001), DrumSounds.envelope(0.052, 0.5, 0.002, 0.1), 1e-9)
    assertEquals(0.00001, DrumSounds.envelope(0.102, 0.5, 0.002, 0.1), 1e-9)
    assertEquals(0.0, DrumSounds.envelope(0.1071, 0.5, 0.002, 0.1), 0.0)
    assertEquals(0.0, DrumSounds.envelope(1.0, 0.5, 0.002, 0.1), 0.0)
  }

  @Test
  fun renderingIsRepeatable() {
    val again = DrumVoices.render(rate) { file(it) }
    for (kit in 0 until DrumVoices.KITS) for (pad in 0 until DrumVoices.PADS) {
      assertTrue(bank.voices[kit][pad].left.contentEquals(again.voices[kit][pad].left))
      assertTrue(bank.voices[kit][pad].right.contentEquals(again.voices[kit][pad].right))
    }
  }

  // endregion

  // region mixing

  private fun left(block: FloatArray) = FloatArray(block.size / 2) { block[it * 2] }

  private fun right(block: FloatArray) = FloatArray(block.size / 2) { block[it * 2 + 1] }

  @Test
  fun aHitStartsInTheNextBlockAndHarderIsLouder() {
    val block = FloatArray(240 * 2)
    val soft = VoiceMixer(bank.voices).also { it.start(DrumVoices.KICK, 0.2f) }
    val hard = VoiceMixer(bank.voices).also { it.start(DrumVoices.KICK, 1f) }
    soft.mix(block, 240)
    val quiet = peak(block)
    hard.mix(block, 240)
    val loud = peak(block)
    assertTrue(quiet > 0.005f)
    assertTrue(loud > quiet)
  }

  @Test
  fun mixIsInterleavedStereo() {
    val frames = 2400
    val block = FloatArray(frames * 2)
    val mixer = VoiceMixer(bank.voices)
    mixer.volume = 0.3f
    mixer.start(DrumVoices.CRASH, 0.5f)
    mixer.mix(block, frames)
    val crash = bank.voices[DrumVoices.STUDIO][DrumVoices.CRASH]
    val level = (0.12f + Math.pow(0.5, 1.25).toFloat() * 0.88f) * 0.3f * VoiceMixer.MAKE_UP
    // below the soft ceiling the output is the voice times the hit's strength and the volume
    for (index in listOf(30, 400, 1500, 2399)) {
      assertEquals("left $index", VoiceMixer.shape(crash.left[index] * level), block[index * 2], 1e-5f)
      assertEquals("right $index", VoiceMixer.shape(crash.right[index] * level), block[index * 2 + 1], 1e-5f)
    }
    assertFalse(left(block).contentEquals(right(block)))

    // a synthesised voice is the same on both sides
    mixer.stopAll()
    mixer.kit = DrumVoices.ELECTRONIC
    mixer.start(DrumVoices.KICK, 0.8f)
    mixer.mix(block, frames)
    assertTrue(peak(block) > 0.05f)
    assertTrue(left(block).contentEquals(right(block)))
  }

  @Test
  fun onlyTheRequestedFramesAreWritten() {
    val block = FloatArray(1000) { 7f }
    val mixer = VoiceMixer(bank.voices)
    mixer.start(DrumVoices.SNARE, 1f)
    mixer.mix(block, 100)
    assertTrue(peak(block, 0, 200) < 1f)
    assertTrue((200 until 1000).all { block[it] == 7f })
  }

  @Test
  fun outputNeverLeavesTheRangeEvenWithManyHits() {
    for (kit in 0 until DrumVoices.KITS) {
      val mixer = VoiceMixer(bank.voices, voices = 8)
      mixer.kit = kit
      mixer.volume = 1f
      val block = FloatArray(480 * 2)
      repeat(40) { mixer.start(it % DrumVoices.PADS, 1f) }
      assertEquals(8, mixer.activeVoices)
      repeat(30) {
        mixer.mix(block, 480)
        assertTrue(peak(block) <= 0.98f)
      }
    }
  }

  @Test
  fun voicesEndAndSilenceFollows() {
    val mixer = VoiceMixer(bank.voices)
    mixer.start(DrumVoices.HAT, 0.8f)
    val block = FloatArray(rate * 2)
    mixer.mix(block, rate)
    assertEquals(0, mixer.activeVoices)
    mixer.mix(block, rate)
    assertEquals(0f, peak(block), 0f)
  }

  @Test
  fun kitVolumeAndBadInputAreHandled() {
    val mixer = VoiceMixer(bank.voices)
    val block = FloatArray(2400 * 2)
    mixer.kit = DrumVoices.ELECTRONIC
    mixer.volume = 0f
    mixer.start(DrumVoices.SNARE, 0.9f)
    mixer.start(8, 0.9f)
    mixer.start(-1, 0.9f)
    mixer.start(DrumVoices.TOM_LO, 0f)
    assertEquals(1, mixer.activeVoices)
    mixer.mix(block, 2400)
    assertEquals(0f, peak(block), 0f)
    mixer.stopAll()
    assertEquals(0, mixer.activeVoices)
  }

  @Test
  fun softCeilingLeavesNormalLevelsAlone() {
    assertEquals(0.3f, VoiceMixer.shape(0.3f), 0f)
    assertEquals(-0.6f, VoiceMixer.shape(-0.6f), 0f)
    assertTrue(VoiceMixer.shape(5f) < 0.981f)
    assertTrue(VoiceMixer.shape(-5f) > -0.981f)
    assertTrue(VoiceMixer.shape(0.9f) < 0.9f && VoiceMixer.shape(0.9f) > 0.6f)
  }

  // endregion
}
