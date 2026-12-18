import { requireOptionalNativeModule } from 'expo';

/** The eight zones of the drum mat, in the order the native module numbers them (zone 0 … 7). */
export type Pad = 'crash' | 'tomHi' | 'ride' | 'snare' | 'tomMid' | 'hat' | 'kick' | 'tomLo';
/** What a zone plays: one of the pads, or nothing. */
export type ZonePad = Pad | 'off';
/** The side of the mat being played: the eight drum zones, or the eight piano keys on the other side. */
export type Instrument = 'drum' | 'piano';
/** The eight keys of the piano side, in the order the native module numbers them (key 0 … 7): Do up to the high Do. */
export type PianoKey = 'do' | 're' | 'mi' | 'fa' | 'sol' | 'la' | 'si' | 'doHi';
export type Kit = 'studio' | 'electronic';
/** Where the AA 55 03 99 marker sits: before the 1024 pressure bytes, after them, or found out from the stream. */
export type FrameMode = 'auto' | 'prefix' | 'suffix';

export type DrumDevice = { id: string; name: string; vendorId?: number; productId?: number; rssi?: number; hasPermission: boolean; transport?: 'usb' | 'bluetooth' };

export type DrumNativeState = {
  status: 'disconnected' | 'error' | 'devices';
  connectionId: string | null;
  deviceId: string | null;
  message: string | null;
};

export type DrumHit = {
  /** 'usb' on Android, 'bluetooth' on iOS, 'test' for the sound test. */
  source: 'usb' | 'bluetooth' | 'test';
  connectionId: string | null;
  /** A drum pad, or a piano key when the piano side is read. A key has not been played natively. */
  pad: Pad | PianoKey;
  /** 0 – 7 for a hit on the mat (the zone, or the key on the piano side), -1 for the sound test. */
  zone: number;
  velocity: number;
  rise: number;
  /**
   * Milliseconds on the phone's monotonic clock when the frame the hit began on was read. A drum hit is recognised
   * about 30 ms later (HITLAB looks for the peak first); a key, and the sound test, on the frame itself.
   */
  time: number;
  /** Milliseconds on the same clock when the hit was recognised and handed to the sound. */
  reportedAt?: number;
  sequence: number;
};

export type DrumStats = {
  nativeNow: number;
  connectionId: string | null;
  framesPerSecond: number;
  bytesPerSecond: number;
  frames: number;
  /** Times a frame boundary was not where it had to be. */
  rejected: number;
  droppedBytes: number;
  /** The framing in effect; null while `auto` has not decided yet. */
  frameMode: 'prefix' | 'suffix' | null;
  hits: number;
  audio: {
    running: boolean;
    sampleRate: number;
    blockFrames: number;
    bufferFrames: number;
    lowLatency: boolean;
    underruns: number;
    outputLatencyMs: number;
    handOverMs: number;
    handOverMaxMs: number;
    /** Pads of the studio kit that play their recording (8 is normal); the others use the synthesized voice. -1 before the sounds are prepared. */
    samplePads: number;
  };
};

/** `frame` is the 1024 raw bytes as base64, in the order they came from the drum; `levels` has one entry per zone (per key on the piano side). */
export type DrumMonitor = { connectionId: string; frame: string; levels: number[]; threshold: number; fullScale: number };

/**
 * The sensing surface as the native module sees it. A cell is `row * cols + col`, seen from the
 * front of the sensor; the drum side of the mat is its mirror image, left to right.
 */
export type DrumSurface = {
  rows: number;
  cols: number;
  pads: Pad[];
  /** Pad of each zone when nothing has been changed. */
  zonePads: Pad[];
  /** Zone (0 – 7) of each cell, -1 where the cell belongs to no zone. */
  zoneOfCell: number[];
  /** Offset of each cell inside the 1024-byte frame. */
  rawIndex: number[];
};

export type DrumSettings = {
  kit?: Kit;
  volume?: number;
  zonePads?: ZonePad[];
  sensitivity?: number;
  retriggerMs?: number;
  /** 0 – 255, taken off every reading of the mat before hits are looked for. */
  noiseFloor?: number;
  frameMode?: FrameMode;
  monitor?: boolean;
  /** The side of the mat the pages play; the native module reads that side. Piano keys sound from the page. */
  instrument?: Instrument;
};

export type DrumConnection = { connectionId: string; deviceId: string; baudRate: number; nativeSound: boolean; transport?: 'usb' | 'bluetooth' };

/** Whether Bluetooth is on and allowed (iOS only; the Android module connects over USB). */
export type BluetoothAdapter = 'unknown' | 'ready' | 'poweredOff' | 'unauthorized' | 'unsupported' | 'location';

/** The Android module's words for the same states. */
export function adapterFromAndroid(state: string | undefined): BluetoothAdapter | undefined {
  switch (state) {
    case 'ready': return 'ready';
    case 'off': return 'poweredOff';
    case 'permission': return 'unauthorized';
    case 'location': return 'location';
    case 'unsupported': return 'unsupported';
    default: return undefined;
  }
}

type Subscription = { remove(): void };

type DrumModule = {
  startWebServer(): Promise<string>;
  describeSurface(): Promise<DrumSurface>;
  listDevices(): Promise<DrumDevice[]>;
  /** iOS only. */
  adapterState?(): Promise<BluetoothAdapter>;
  /** Android: "ready" | "off" | "permission" | "location" | "unsupported". */
  bluetoothState?(): Promise<string>;
  /** Android: starts looking for Bluetooth drums when allowed; answers with the same state. */
  startBluetoothScan?(): Promise<string>;
  /** iOS: starts looking for Bluetooth drums now. The first time, this is what asks for Bluetooth. */
  searchBluetooth?(): Promise<void>;
  stopBluetoothScan?(): Promise<void>;
  connect(options: { deviceId?: string; baudRate: number; connectionId: string; transport?: 'usb' | 'bluetooth' }): Promise<DrumConnection>;
  disconnect(): Promise<void>;
  configure(settings: DrumSettings): Promise<void>;
  testSound(): Promise<void>;
  addListener(event: 'onHit', listener: (hit: DrumHit) => void): Subscription;
  addListener(event: 'onState', listener: (state: DrumNativeState) => void): Subscription;
  addListener(event: 'onStats', listener: (stats: DrumStats) => void): Subscription;
  addListener(event: 'onMonitor', listener: (monitor: DrumMonitor) => void): Subscription;
};

/** Present in the installed app (USB on Android, Bluetooth on iOS); null in Expo Go, which has no native drum or sound. */
export const drumBridge = requireOptionalNativeModule<DrumModule>('BeatlabDrum');

/** Native errors as text for the device panel. */
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error ?? '操作失败');
}
