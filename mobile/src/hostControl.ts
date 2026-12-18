import type { BluetoothAdapter, DrumDevice, DrumSettings, DrumSurface, FrameMode, Instrument, Kit, ZonePad } from './drumBridge.ts';

/** What a zone of the mat may be set to: one of the eight pads, or nothing. */
const ZONE_PADS: readonly ZonePad[] = ['crash', 'tomHi', 'ride', 'snare', 'tomMid', 'hat', 'kick', 'tomLo', 'off'];
const ZONES = 8;
const KITS: readonly Kit[] = ['studio', 'electronic'];
const FRAME_MODES: readonly FrameMode[] = ['auto', 'prefix', 'suffix'];
const INSTRUMENTS: readonly Instrument[] = ['drum', 'piano'];
const MAX_COMMAND_LENGTH = 2048;
// The two Unicode line separators end a line of JavaScript source, so they must not reach the
// injected script as they are. Built from their code points to keep this file plain ASCII.
const LINE_SEPARATORS = new RegExp(`[${String.fromCharCode(0x2028)}${String.fromCharCode(0x2029)}]`, 'g');

type CommandHeader = { type: 'host.command'; version: 1; requestId: string };
export type HostCommand = CommandHeader & (
  { action: 'refresh' | 'search' | 'disconnect' | 'test' | 'exit' } |
  { action: 'connect'; deviceId?: string; baudRate: number; transport?: 'usb' | 'bluetooth' } |
  { action: 'configure'; settings: DrumSettings }
);

/** What the page shows about the drum. `status` is the app's view, not a raw native value. */
export type HostState = {
  /** false when the app was built without the native module (Expo Go). */
  available: boolean;
  status: 'idle' | 'connecting' | 'connected' | 'error';
  message: string;
  devices: DrumDevice[];
  deviceId: string | null;
  connectionId: string | null;
  baudRate: number;
  /** Hits already sound from the native output, so the page must not play them again. */
  nativeSound: boolean;
  /** How the drum is reached: USB on Android, Bluetooth on iOS. The panel words itself by it. */
  transport: 'usb' | 'bluetooth';
  /** Bluetooth only: whether it is on and allowed. */
  adapter?: BluetoothAdapter;
};

export type HostMessage =
  | ({ type: 'host.state'; version: 1 } & HostState)
  | ({ type: 'host.surface'; version: 1 } & DrumSurface)
  | { type: 'host.back'; version: 1 }
  | { type: 'drum.hit' | 'host.stats' | 'drum.monitor'; version: 1; [key: string]: unknown };

function isNumber(value: unknown, low: number, high: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
}

function parseSettings(value: unknown): DrumSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('鼓设置格式无效');
  const raw = value as Record<string, unknown>;
  const settings: DrumSettings = {};
  if (raw.kit !== undefined) {
    if (!KITS.includes(raw.kit as Kit)) throw new Error('不支持此音色');
    settings.kit = raw.kit as Kit;
  }
  if (raw.volume !== undefined) {
    if (!isNumber(raw.volume, 0, 1)) throw new Error('音量应在 0–1 之间');
    settings.volume = raw.volume;
  }
  if (raw.zonePads !== undefined) {
    const pads = raw.zonePads;
    if (!Array.isArray(pads) || pads.length !== ZONES || !pads.every((pad) => ZONE_PADS.includes(pad as ZonePad))) {
      throw new Error('鼓区对应应为八项，每项是一个鼓名或“off”');
    }
    settings.zonePads = pads as ZonePad[];
  }
  if (raw.frameMode !== undefined) {
    if (!FRAME_MODES.includes(raw.frameMode as FrameMode)) throw new Error('不支持此分帧方式');
    settings.frameMode = raw.frameMode as FrameMode;
  }
  if (raw.sensitivity !== undefined) {
    if (!isNumber(raw.sensitivity, 0, 1)) throw new Error('灵敏度应在 0–1 之间');
    settings.sensitivity = raw.sensitivity;
  }
  if (raw.retriggerMs !== undefined) {
    if (!isNumber(raw.retriggerMs, 20, 200)) throw new Error('连击间隔应在 20–200 毫秒之间');
    settings.retriggerMs = raw.retriggerMs;
  }
  if (raw.noiseFloor !== undefined) {
    if (!Number.isInteger(raw.noiseFloor) || !isNumber(raw.noiseFloor, 0, 255)) throw new Error('底噪扣除应为 0–255 的整数');
    settings.noiseFloor = raw.noiseFloor;
  }
  if (raw.monitor !== undefined) {
    if (typeof raw.monitor !== 'boolean') throw new Error('监视开关无效');
    settings.monitor = raw.monitor;
  }
  if (raw.instrument !== undefined) {
    if (!INSTRUMENTS.includes(raw.instrument as Instrument)) throw new Error('乐器应为架子鼓（drum）或钢琴（piano）');
    settings.instrument = raw.instrument as Instrument;
  }
  return settings;
}

/** Checks a message from the page before anything native is done with it. Throws on anything unexpected. */
export function parseHostCommand(raw: string): HostCommand {
  if (raw.length > MAX_COMMAND_LENGTH) throw new Error('页面命令过长');
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('页面命令格式无效');
  const message = value as Record<string, unknown>;
  if (message.type !== 'host.command' || message.version !== 1) throw new Error('不支持此页面命令');
  if (typeof message.requestId !== 'string' || !message.requestId.trim() || message.requestId.length > 80) {
    throw new Error('页面命令缺少有效请求标识');
  }
  const header: CommandHeader = { type: 'host.command', version: 1, requestId: message.requestId };
  switch (message.action) {
    case 'refresh':
    case 'search':
    case 'disconnect':
    case 'test':
    case 'exit':
      return { ...header, action: message.action };
    case 'connect': {
      if (message.deviceId !== undefined && (typeof message.deviceId !== 'string' || !message.deviceId.trim() || message.deviceId.length > 256)) {
        throw new Error('USB 设备标识无效');
      }
      if (!Number.isSafeInteger(message.baudRate) || !isNumber(message.baudRate, 115200, 1000000)) {
        throw new Error('波特率应为 115200–1000000 的整数');
      }
      const transport = message.transport === 'bluetooth' ? 'bluetooth' as const : message.transport === 'usb' ? 'usb' as const : undefined;
      return { ...header, action: 'connect', baudRate: message.baudRate, ...(message.deviceId === undefined ? {} : { deviceId: message.deviceId }), ...(transport === undefined ? {} : { transport }) };
    }
    case 'configure':
      return { ...header, action: 'configure', settings: parseSettings(message.settings) };
    default:
      throw new Error('不支持此操作');
  }
}

/** A call to the page's single entry point; the message travels as JSON data, never as code. */
export function hostScript(message: HostMessage): string {
  const json = JSON.stringify(message)
    .replace(/</g, '\\u003c')
    .replace(LINE_SEPARATORS, (separator) => `\\u${separator.charCodeAt(0).toString(16)}`);
  return `window.BeatLabHost&&window.BeatLabHost.receive(${json});true;`;
}

/**
 * Messages to the page. Nothing is queued: a page that is not ready misses hits and readings
 * instead of getting them late, and gets the current state again when it reports ready.
 */
export class WebChannel {
  private ready = false;
  private readonly inject: (script: string) => void;

  constructor(inject: (script: string) => void) { this.inject = inject; }

  get isReady(): boolean { return this.ready; }

  setReady(ready: boolean): void { this.ready = ready; }

  post(message: HostMessage): boolean {
    if (!this.ready) return false;
    this.inject(hostScript(message));
    return true;
  }
}
