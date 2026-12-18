import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Linking, PermissionsAndroid, Platform, StyleSheet, Text, View, useWindowDimensions, type Permission } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useKeepAwake } from 'expo-keep-awake';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';
import { adapterFromAndroid, describeError, drumBridge, type DrumSurface } from './src/drumBridge';
import { WebChannel, parseHostCommand, type HostCommand, type HostState } from './src/hostControl';

const colors = { background: '#111315', text: '#f4f4ee', muted: '#b0b3bc', error: '#ffb1a8' };

/** Android: asks for what a Bluetooth search needs ("附近的设备", before Android 12 the location), once. */
async function askBluetooth(): Promise<void> {
  if (Platform.OS !== 'android' || !drumBridge) return;
  if ((await drumBridge.bluetoothState?.()) === 'unsupported') return;
  const wanted: Permission[] = Number(Platform.Version) >= 31
    ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const missing: Permission[] = [];
  for (const permission of wanted) if (!(await PermissionsAndroid.check(permission))) missing.push(permission);
  if (missing.length) await PermissionsAndroid.requestMultiple(missing);
}
const idle: HostState = {
  available: !!drumBridge, status: 'idle', message: '', devices: [], deviceId: null, connectionId: null, baudRate: 1000000, nativeSound: false,
  // The iOS module reaches the drum over Bluetooth; the Android one over USB.
  transport: Platform.OS === 'ios' ? 'bluetooth' : 'usb',
};

/**
 * Hosts the BEATLAB pages and joins them to the native drum module.
 * The sound of a hit is made natively before this code hears about it; here the hit is only passed
 * on to the page for the on-screen feedback and scoring.
 */
function DrumWorkspace() {
  useKeepAwake();
  // An Android phone plays full screen, held sideways: the status bar would take a tenth of the height. It comes
  // back for a moment with a swipe from the top edge. A tablet keeps it, as does iOS (an iPhone held sideways
  // hides it by itself).
  const { width, height } = useWindowDimensions();
  const fullScreen = Platform.OS === 'android' && Math.min(width, height) < 600;
  const webView = useRef<WebView>(null);
  const channel = useMemo(() => new WebChannel((script) => webView.current?.injectJavaScript(script)), []);
  const host = useRef<HostState>(idle);
  const connectionId = useRef<string | null>(null);
  const attempt = useRef(0);
  /** The mat as the native module describes it; the device panel draws it. */
  const surface = useRef<DrumSurface | null>(null);
  /** The connection to restore when the app comes back to the foreground. */
  const wanted = useRef<{ deviceId?: string; baudRate: number; transport?: 'usb' | 'bluetooth' } | null>(null);
  const [pageUrl, setPageUrl] = useState<string | null>(null);
  const [failure, setFailure] = useState('');

  const publish = useCallback((patch: Partial<HostState>) => {
    host.current = { ...host.current, ...patch };
    channel.post({ type: 'host.state', version: 1, ...host.current });
  }, [channel]);

  const refresh = useCallback(async () => {
    if (!drumBridge) return;
    try {
      // Android: look for a Bluetooth drum too, so the list carries both a cable and a wireless one.
      const android = drumBridge.startBluetoothScan ? await drumBridge.startBluetoothScan().catch(() => undefined) : undefined;
      const devices = await drumBridge.listDevices();
      // Whether Bluetooth is on and allowed, so the panel can say what to do when no drum shows.
      const adapter = drumBridge.adapterState ? await drumBridge.adapterState() : adapterFromAndroid(android);
      publish(adapter ? { devices, adapter } : { devices });
    } catch (error) {
      publish({ message: describeError(error) });
    }
  }, [publish]);

  /** The page's list of Bluetooth drums is open: look for drums now, asking for Bluetooth first if need be. */
  const search = useCallback(async () => {
    if (!drumBridge) return;
    try {
      if (Platform.OS === 'android') await askBluetooth();
      else await drumBridge.searchBluetooth?.();
    } catch (error) {
      publish({ message: describeError(error) });
    }
    await refresh();
  }, [publish, refresh]);

  const connect = useCallback(async (target: { deviceId?: string; baudRate: number; transport?: 'usb' | 'bluetooth' }) => {
    if (!drumBridge) return;
    const id = `${Date.now().toString(36)}-${++attempt.current}`;
    connectionId.current = id;
    wanted.current = null;
    publish({ status: 'connecting', message: '', connectionId: id, baudRate: target.baudRate, nativeSound: false });
    try {
      const connection = await drumBridge.connect({ ...target, connectionId: id });
      if (connectionId.current !== id) return;
      wanted.current = { deviceId: connection.deviceId, baudRate: connection.baudRate, ...(target.transport ? { transport: target.transport } : {}) };
      publish({ status: 'connected', message: '', deviceId: connection.deviceId, nativeSound: connection.nativeSound, ...(connection.transport ? { transport: connection.transport } : {}) });
    } catch (error) {
      if (connectionId.current !== id) return;
      connectionId.current = null;
      publish({ status: 'error', message: describeError(error), connectionId: null, nativeSound: false });
    }
    void refresh();
  }, [publish, refresh]);

  /** Reopens the drum that was closed behind the user's back, once the app is in front again. */
  const restore = useCallback(() => {
    if (wanted.current && connectionId.current === null && AppState.currentState === 'active') void connect(wanted.current);
  }, [connect]);

  const disconnect = useCallback(async () => {
    if (!drumBridge) return;
    connectionId.current = null;
    wanted.current = null;
    publish({ status: 'idle', message: '', connectionId: null, nativeSound: false });
    try {
      await drumBridge.disconnect();
    } catch (error) {
      publish({ message: describeError(error) });
    }
  }, [publish]);

  const run = useCallback((command: HostCommand) => {
    if (command.action === 'exit') { BackHandler.exitApp(); return; }
    if (!drumBridge) return;
    if (command.action === 'refresh') void refresh();
    else if (command.action === 'search') void search();
    else if (command.action === 'connect') void connect(command);
    else if (command.action === 'disconnect') void disconnect();
    else if (command.action === 'configure') drumBridge.configure(command.settings).catch((error) => publish({ message: describeError(error) }));
    else if (command.action === 'test') drumBridge.testSound().catch((error) => publish({ message: describeError(error) }));
  }, [connect, disconnect, publish, refresh, search]);

  useEffect(() => {
    if (!drumBridge) {
      setFailure(Platform.OS === 'ios'
        ? '这个安装包不含鼓模块（例如 Expo Go）。请用 Xcode 编译安装。'
        : '这个安装包不含鼓模块（例如 Expo Go）。请安装用 npm run apk 打出的安卓包。');
      return;
    }
    let active = true;
    drumBridge.startWebServer()
      .then((url) => { if (active) setPageUrl(url); })
      .catch((error) => { if (active) setFailure(describeError(error)); });
    drumBridge.describeSurface()
      .then((described) => {
        if (!active) return;
        surface.current = described;
        channel.post({ type: 'host.surface', version: 1, ...described });
      })
      .catch(() => undefined);   // without it the panel still works, it just has no picture of the mat

    const subscriptions = [
      drumBridge.addListener('onHit', (hit) => {
        // A hit from the drum (USB or Bluetooth) must belong to the connection in use; the sound test has none.
        if (hit.source !== 'test' && hit.connectionId !== connectionId.current) return;
        channel.post({ type: 'drum.hit', version: 1, ...hit });
      }),
      drumBridge.addListener('onStats', (stats) => {
        if (stats.connectionId !== null && stats.connectionId !== connectionId.current) return;
        channel.post({ type: 'host.stats', version: 1, ...stats });
      }),
      drumBridge.addListener('onMonitor', (monitor) => {
        if (monitor.connectionId === connectionId.current) channel.post({ type: 'drum.monitor', version: 1, ...monitor });
      }),
      drumBridge.addListener('onState', (state) => {
        if (state.status === 'devices') { void refresh(); return; }
        if (state.connectionId === null || state.connectionId !== connectionId.current) return;
        // The drum went away by itself (unplugged, read failure, app sent to the background).
        connectionId.current = null;
        // After an error the page decides: it connects again when the drum comes back, which it
        // does under a new id. The same id is not tried again, so a drum that fails does not loop.
        if (state.status === 'error') wanted.current = null;
        publish({ status: state.status === 'error' ? 'error' : 'idle', message: state.message ?? '', connectionId: null, nativeSound: false });
        void refresh();
        // Closed for the background, but the app is already in front again.
        restore();
      }),
    ];
    const appState = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      void refresh();
      restore();
    });
    const back = BackHandler.addEventListener('hardwareBackPress', () => channel.post({ type: 'host.back', version: 1 }));
    // After a hot reload of this file the drum that was open before is opened again.
    restore();
    return () => {
      active = false;
      subscriptions.forEach((subscription) => subscription.remove());
      appState.remove();
      back.remove();
      // The drum is closed with the listeners; say so, or the page would go on showing "connected".
      if (connectionId.current !== null) {
        connectionId.current = null;
        publish({ status: 'idle', message: '', connectionId: null, nativeSound: false });
      }
      drumBridge?.disconnect().catch(() => undefined);
    };
  }, [channel, connect, publish, refresh, restore]);

  const handleMessage = useCallback((event: WebViewMessageEvent) => {
    try {
      const raw = event.nativeEvent.data;
      if (raw.length > 2048) throw new Error('页面消息过长');
      const message = JSON.parse(raw);
      if (message?.type === 'web.ready' && message.version === 1) {
        channel.setReady(true);
        if (surface.current) channel.post({ type: 'host.surface', version: 1, ...surface.current });
        publish({});
        void refresh();
      } else {
        run(parseHostCommand(raw));
      }
    } catch (error) {
      publish({ message: describeError(error) });
    }
  }, [channel, publish, refresh, run]);

  /** The app pages stay inside; any other address the pages link to opens in the browser. */
  const allowNavigation = useCallback((request: WebViewNavigation & { isTopFrame?: boolean }) => {
    if (request.isTopFrame === false) return true;
    const origin = pageUrl ? pageUrl.slice(0, pageUrl.indexOf('/', 8) + 1) : '';
    if (request.url === 'about:blank' || (origin && request.url.startsWith(origin))) return true;
    if (/^https?:\/\//i.test(request.url)) Linking.openURL(request.url).catch(() => undefined);
    return false;
  }, [pageUrl]);

  if (failure) {
    return <View style={styles.notice}>
      <StatusBar style="light" />
      <Text style={styles.title}>BEATLAB</Text>
      <Text accessibilityRole="alert" style={styles.error}>{failure}</Text>
    </View>;
  }
  // Until the page server is up: only the background. The pages' own loading screen follows moments later.
  if (!pageUrl) {
    return <View style={styles.blank} accessible accessibilityLabel="正在打开">
      <StatusBar style="light" />
    </View>;
  }

  // No onLoadStart here. On Android it also fires when the page only changes its address
  // (history.replaceState, as the library tabs do), and treating that as "the page is loading again"
  // cut the page off from every hit and every state change until the app was restarted. A page
  // that really loads again says so itself with web.ready; a message that reaches a page that is
  // still loading finds no BeatLabHost and does nothing.
  return <SafeAreaView style={styles.workspace} edges={['top', 'right', 'bottom', 'left']}>
    <StatusBar style="light" hidden={fullScreen} />
    <WebView ref={webView} style={styles.web} source={{ uri: pageUrl }}
      javaScriptEnabled domStorageEnabled cacheEnabled
      mediaPlaybackRequiresUserAction={false} allowsInlineMediaPlayback
      overScrollMode="never" textZoom={100} setBuiltInZoomControls={false}
      webviewDebuggingEnabled={__DEV__}
      onMessage={handleMessage}
      onShouldStartLoadWithRequest={allowNavigation}
      onRenderProcessGone={() => { channel.setReady(false); webView.current?.reload(); }}
      // iOS: the page process can be ended while the app is in the background; load the page again.
      onContentProcessDidTerminate={() => { channel.setReady(false); webView.current?.reload(); }}
      // iOS: no rubber-band scrolling, no swipe-back through page history, no link previews, and the
      // page lays itself out inside the safe area this view already keeps.
      bounces={false} allowsBackForwardNavigationGestures={false} allowsLinkPreview={false}
      contentInsetAdjustmentBehavior="never"
      onError={(event) => { channel.setReady(false); setFailure(`界面加载失败：${event.nativeEvent.description}`); }} />
  </SafeAreaView>;
}

export default function App() { return <SafeAreaProvider><DrumWorkspace /></SafeAreaProvider>; }

const styles = StyleSheet.create({
  // The page's own background (stage-theme.css --bg), so the strip beside a camera cutout reads as part of it.
  workspace: { flex: 1, backgroundColor: '#0b0a14' },
  web: { flex: 1, backgroundColor: colors.background },
  blank: { flex: 1, backgroundColor: colors.background },
  notice: { flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  title: { color: colors.text, fontSize: 24, fontWeight: '700', letterSpacing: 2 },
  error: { color: colors.error, fontSize: 15, lineHeight: 22, textAlign: 'center' },
});
