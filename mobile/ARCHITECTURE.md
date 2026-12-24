# BEATLAB 安卓应用架构

最后更新于：2026-11-27

## 1. 项目概述

本工程把 BEATLAB 浏览器原型（`F:\电子鼓\app-prototype`）装进安卓应用，并接入 USB 串口的传感器鼓。结构借鉴 shroom 的 iPad 应用（`C:\code\shroom1.0\mobile`）：React Native 管理连接与生命周期，离线 WebView 显示界面，原生模块读串口。与 shroom 不同的是，这里的数据不能丢、不能等：敲击声由原生层直接发出，JavaScript 和网页只在事后收到同一次击打，用于画面和判定。

鼓的协议、传感器点位、八个鼓区和鼓声以传感器鼓工作台的源码为准（`织物电子鼓_完整源码_4a04fbb\fabricdrum-source`，提交 `4a04fbbb0f1ac929c9aaaf1cf906d3e6d65a8b63`，一个 React / Web Serial 的浏览器工作台）。它放在本工程目录里作只读参照，不参与构建。击打识别是例外：没有采用工作台的算法，2026-12-17 起鼓用 HITLAB 的算法（原型 `app-prototype/hitlab-algorithm.js`，2026-12-08 敏感优先版），原生层是它的逐行移植。

逻辑有自动测试，安装包可以构建；真机和真鼓上的表现尚未验证，见第 9 节。

## 2. 技术栈

| 分类 | 技术 | 版本 / 说明 |
| :--- | :--- | :--- |
| 应用框架 | Expo + React Native | Expo SDK 57.0.27、React Native 0.86.3、React 19.2.3，与 shroom 移动端相同；新架构、Hermes |
| 界面 | react-native-webview 13.16.1 | 承载原型页面；页面本身是无框架的 HTML / CSS / JavaScript |
| 原生模块 | Kotlin 2.1.20，Expo Modules API | 本地模块 `modules/beatlab-drum`，仅 Android |
| USB | Android USB Host API | 自带 CH340 初始化与读取，不依赖第三方串口库 |
| 音频 | `android.media.AudioTrack` | 16 位立体声、低延迟模式、流式写入 |
| 鼓采样 | 8 个 WAV（44.1 kHz、16 位、立体声） | Pearl Master Studio Pack 1，enoe，CC BY 3.0；放在模块的 `res/raw` |
| 构建 | Gradle 9.3.1、AGP 8.12.0、NDK 27.1.12297006 | compileSdk / targetSdk 36，minSdk 24，仅 arm64-v8a |
| 编程语言 | TypeScript 6.0、Kotlin、JavaScript | |
| 包管理器 | npm | `package-lock.json` 取自 shroom 移动端，保证依赖版本一致 |
| 测试 | `node --test`、JUnit 4、Playwright + Edge | 见第 9 节 |

## 3. 目录结构

```text
beatlab-mobile/
├── App.tsx                          RN 宿主：WebView、消息转发、前后台、返回键
├── index.ts                         入口
├── app.json                         应用名、包名 com.beatlab.drum、图标、配置插件
├── src/
│   ├── drumBridge.ts                原生模块的类型与获取
│   ├── hostControl.ts               页面命令校验、发往页面的消息、WebChannel
│   └── hostControl.test.ts
├── web-host/
│   ├── mobile-host.js               注入页面：设备面板、击打转发、时钟换算、返回键
│   └── mobile-host.css
├── plugins/
│   ├── withBeatlabAndroid.cjs       Expo 配置插件：清单与 gradle.properties
│   └── withBeatlabAndroid.test.cjs
├── scripts/
│   ├── build-web.mjs                复制原型页面与鼓采样并注入宿主脚本
│   ├── build-web.test.mjs
│   ├── dev.mjs                      真机热启动：Metro、端口转发、打开调试版（npm start）
│   ├── dev.test.mjs
│   ├── gradle.mjs                   调用 android/ 里的 Gradle
│   └── central-mirror.init.gradle   可选：本次构建从镜像读取 Maven Central
├── tests/web-host.browser.cjs       浏览器里的面板与接口检查
├── assets/                          应用图标
├── modules/beatlab-drum/
│   ├── expo-module.config.json
│   ├── SAMPLES-ATTRIBUTION.txt      鼓采样的署名与改名对照
│   └── android/
│       ├── build.gradle
│       └── src/
│           ├── main/java/expo/modules/beatlabdrum/
│           │   ├── BeatlabDrumModule.kt      模块入口：设备、连接、设置、事件
│           │   ├── DrumSession.kt            一次连接：读线程、分帧、识别
│           │   ├── usb/Ch340Serial.kt        CH340 初始化与读取
│           │   ├── usb/Ch340Baud.kt          波特率寄存器
│           │   ├── protocol/PressureFrameParser.kt   定长分帧：前置 / 后置 / 自动
│           │   ├── detect/SensorMap.kt       22×32 点位、帧内位置、八个鼓区
│           │   ├── detect/HitDetector.kt     八个鼓区上的击打识别（鼓交给 HITLAB，琴键用原规则）
│           │   ├── detect/HitlabAlgorithm.kt HITLAB 鼓击打算法的移植（敏感优先版）
│           │   ├── audio/DrumSounds.kt       十五种合成鼓声的参数与渲染
│           │   ├── audio/DrumVoices.kt       八个鼓、两套鼓组：采样或合成
│           │   ├── audio/WavReader.kt        读 16 位 PCM 的 WAV
│           │   ├── audio/Resampler.kt        换算到设备采样率
│           │   ├── audio/VoiceMixer.kt       立体声混音与限幅
│           │   ├── audio/DrumMixer.kt        AudioTrack 输出线程
│           │   ├── web/AssetHttpServer.kt    本机页面服务
│           │   └── web/AndroidAssetSource.kt 从安装包读取页面
│           ├── main/res/raw/                 八个鼓采样（文件名改为下划线，内容未改）
│           ├── main/res/xml/                 USB 设备过滤表、网络安全配置
│           ├── main/assets/beatlab-web/      打包的页面（生成，不入库）
│           └── test/java/…                   JUnit 测试
├── android/                         生成的安卓工程（不入库，不手工修改）
├── dist/                            打好的测试安装包
├── backup/                          修改前的文件副本，按日期分目录（不入库）
└── 织物电子鼓_完整源码_4a04fbb/        传感器鼓工作台源码，只读参照，不参与构建
```

## 4. 核心模块与数据流

### 4.1 模块关系

```mermaid
flowchart LR
    Drum[鼓 · CH340] --> Serial[Ch340Serial]
    Serial --> Parser[PressureFrameParser]
    Parser --> Detector[HitDetector]
    Map[SensorMap · 点位与鼓区] --> Detector
    Detector --> Mixer[DrumMixer · AudioTrack]
    Voices[DrumVoices · 采样与合成] --> Mixer
    Detector --> Module[BeatlabDrumModule]
    Module -- onHit / onState / onStats / onMonitor --> App[App.tsx]
    Map -- describeSurface --> App
    App -- injectJavaScript --> Host[mobile-host.js]
    Host -- BeatLab.receiveHit / pause --> Pages[原型页面 app.js]
    Host -- postMessage 命令 --> App
    App -- connect / configure / testSound --> Module
    Server[AssetHttpServer] -- http://127.0.0.1:38765 --> Pages
    Mixer --> Speaker[扬声器]
    Pages -- Web Audio：伴奏、整曲、示范、触控鼓声 --> Speaker
```

### 4.2 一次击打的路径

1. **读**：`DrumSession` 的读线程（音频优先级）循环调用 `bulkTransfer`，每次 128 字节（4 个 USB 包，1 Mbaud 下约 1.3 毫秒的数据）。
2. **分帧**：`PressureFrameParser` 是工作台 `protocol.ts` 中 `FrameParser` 的移植。一帧固定为 1024 个压力字节加 4 字节分隔符 `AA 55 03 99`，不在数据里搜索分隔符，所以数据中恰好出现同样的四个字节不会切错帧。三种方式：帧头在前（分隔符后的 1024 字节一到齐就交出）、帧尾在后（1024 字节后必须跟着分隔符）、自动（第一个分隔符之前已有 1024 字节以上按帧尾，否则按帧头）。边界不在应有位置时记一次坏帧并重新找分隔符，丢掉的字节另行计数。连续数据流里两种方式切出的是同样的 1024 字节。
3. **点位**：`SensorMap` 按工作台的 `mapping.ts` 取出有效点。第 r 行（上起 0–21）第 c 列（左起 0–31，传感器正面）在帧里的位置是 `c×32+21−r`，即硬件通道号 `c×32+22−r` 减一；四角为 CH22、CH1014、CH1、CH993。每 32 个字节里位置 22–31 的那 10 个（共 320 个）没有交叉点，不读。
4. **鼓区**：2026-12-22（鼓面改造）起是八条竖条，像琴面的八个键：第 z 区是传感器第 4z–4z+3 列、全部 22 行，同原型 `drum-sensor.js` 的 `ZONE_COLUMNS`；一个点的中心落在轮廓内就属于该区（与工作台的 `shapeCells` 同一算法，`SensorMapTest` 逐点比对）。每区 88 个点，704 个点全部有归属。
5. **识别**：`HitDetector` 先把每个点的读数减去底噪（`DetectorConfig.noiseFloor`，默认 8，由面板的“底噪扣除”设定），鼓交给 `HitlabAlgorithm`——原型 `hitlab-algorithm.js`（HITLAB 2026-12-08 敏感优先版）的逐行移植，八个区的点取自 `SensorMap`，所以它报出的区号就是本工程的鼓区号。它逐点看压力的快速上升，在 30 毫秒内找峰，单点也能触发；一直压着的东西算背景，不触发。所以一次击打在起点之后约 30 毫秒才发声。力度为 HITLAB 的 1–127 除以 127（不低于 0.05）。灵敏度换算成量化步长（`stepsFor`：0→5、0.2→4、0.4→3、0.6→2、0.8 以上→1），连击间隔即 `minRetriggerMs`（默认 30 毫秒）。读线程一次交来好几帧时，帧的时刻先经 `FrameClock` 按平均帧间隔排开。与原型逐位一致：`Math.hypot`、`Math.exp`、`Math.round` 都按 JavaScript 的算法实现，`HitlabParityTest` 用三段随机数据（483 次击打）与原型 JS 的输出逐项比对。设为“关闭”的区不产生击打。琴键仍用原来的规则（压力和相对前两帧突然升高超过门槛），同一个键 55 毫秒内不重复。
6. **发声**：读线程直接把击打放进 `DrumMixer` 的队列。输出线程（紧急音频优先级）每个音频块（不超过 5 毫秒）取一次队列，从该块的第一个采样开始混入。八个鼓的声音在模块创建时按设备采样率准备好，击打时只做混音。
7. **通知页面**：同一线程发出 `onHit` 事件，`time` 是这次击打起点那一帧的 `System.nanoTime()`（毫秒），`reportedAt` 是识别出来、交给发声的时刻。`App.tsx` 丢弃不属于当前连接的事件，其余通过 `injectJavaScript` 交给 `BeatLabHost.receive`。页面未就绪时事件直接丢弃，不排队、不补发。
8. **判定**：`mobile-host.js` 把原生时间戳换算成页面的 `performance.now()` 时刻，调用 `BeatLab.receiveHit({ pad, velocity, at, silent })`。原生已发声时 `silent` 为真，页面只闪动鼓面并判定。

### 4.3 八个鼓

原生模块、页面和原型使用同一组标识。鼓区编号按传感器正面从左到右（01–08）；架子鼓面是传感器的背面，所以玩家看到的是左右镜像，走线带在左，从左到右正好是 08 → 01，也就是跟练轨道和键盘 A S D F H J K L 的顺序。

| 鼓区 | 标识 | 名称 | 玩家看到的位置 | Studio 采样（`res/raw`） | Electric 合成音 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 01 | `ride` | 叮叮镲 | 最右，远处 | ride_01 | 808-ride |
| 02 | `tomLo` | 低音通鼓（落地） | 右下 | tom_03 | 808-clap |
| 03 | `tomMid` | 中音通鼓 | 中间偏右，远处 | tom_02 | 808-tom |
| 04 | `kick` | 底鼓 | 正中，最近 | kick_01 | 808-kick |
| 05 | `tomHi` | 高音通鼓 | 中间偏左，远处 | tom_01 | 808-tom |
| 06 | `snare` | 军鼓 | 左下，靠近玩家 | snare_01 | 808-snare |
| 07 | `crash` | 碎音镲 | 左上，最远 | crash_01 | 808-crash |
| 08 | `hat` | 踩镲 | 最左 | hihat_closed | 808-hihat |

对应关系取自工作台 `mapping.ts` 的 `KIT_DEFAULTS`。每个区敲出哪个鼓可以在面板里改，也可以关闭；两个区可以敲出同一个鼓。

### 4.4 鼓声

- **Studio**：`WavReader` 读出 `res/raw` 里的采样，`Resampler`（加窗 sinc）换算到设备采样率；按工作台 `audio.ts` 的做法跳过开头低于 −80 dB 的部分（最多 100 毫秒，保留 1 毫秒），加 0.5 毫秒淡入和 3 毫秒淡出。采样读不出时该鼓改用同名的合成音，`onStats.audio.samplePads` 报告有几个鼓在用采样。
- **Electric**：`DrumSounds` 按工作台 `sounds.ts` 的参数离线渲染（振荡器带指数滑音和音分偏移，白噪声经高通 / 带通滤波，包络为线性起音加指数衰减）。十五种声音的 267 个参数与 `sounds.ts` 逐项相同。方波和三角波用奈奎斯特频率以下的谐波叠加，噪声每层取固定的一段，所以与浏览器的输出不是逐采样相同。
- **音量**：每种声音乘以工作台给它的固定比例，再整体乘 0.8；击打力度按 `0.12 + 力度^1.25 × 0.88` 作用一次；`VoiceMixer` 以固定增益 1.7 加软限幅近似页面的压缩器。页面的 `audio.js` 用同样的比例和力度曲线。
- 输出为立体声；采样保留原有的左右声道，合成音左右相同。

### 4.5 时钟换算

原生的 `System.nanoTime()` 与页面的 `performance.now()` 都取自系统单调时钟，只差一个零点。每条统计消息和击打消息都带原生时刻，页面记录"到达时刻 − 原生时刻"的最小值（保留最近 240 个样本），它等于零点差加上最快的一次传递时间。换算结果因此最多偏晚一次最快传递时间。换算出的时刻晚于当前时刻时取当前时刻；早于当前 250 毫秒以上视为时钟不一致，清空样本并取当前时刻。这个假设在安卓 WebView 上尚未实测。

`at` 目前只在整曲跟练里参与判定；示范短曲和闯关按消息到达页面时的音频时钟判定，多出传递时间。

### 4.6 设备面板

`mobile-host.js` 在页面里搭出「鼓设备」面板：

- **鼓面图**：`describeSurface()` 给出每个点属于哪个区、在帧里的位置；面板按玩家看到的方向（左右镜像，走线带在左）画出八个区的轮廓，并把监视数据里的 1024 个原始字节按位置填成实时压力。收到的描述不是 22×32 时忽略。
- **鼓区格子**：八个格子按玩家看到的顺序从左到右排成两行、每行四个，每格选择该区敲出的鼓或"关闭"，显示该区的能量（鼓没有固定门槛，不画门槛线）；可一键恢复默认对应。
- **底噪扣除**：滑动条 0–100，默认 8。数值经 `configure({ noiseFloor })` 成为原生的 `DetectorConfig.noiseFloor`：每个点的读数先减去它，不足 0 按 0，再求各区能量。面板的压力图用同一个数值减过再画（减完大于 0 的点才亮），滑动条下方显示当前帧 704 个点里未扣除的最大读数。监视数据里的原始字节不变，所以改滑动条时图立即重画，不用等下一帧。
- 连接、波特率、分帧方式、灵敏度、连击间隔、自动连接、试听鼓声、实测数据。状态行区分“没有发现鼓”（并提示打开手机的 OTG 开关）和“已发现但未授权”。
- **蓝牙鼓由玩家自己选**：点“蓝牙”弹出「选择蓝牙鼓」，列出附近听到的鼓（名字、信号强弱、上次用的那台），点哪台连哪台，不再自动挑最近的。打开时发一次 `search`（第一次会请求蓝牙权限），之后每 2 秒 `refresh` 一次，列表随之更新；没有权限、蓝牙关着、要开定位时在列表上方说明，安卓另有“允许并搜索”按钮。选中的鼓记在 `beatlab-host` 的 `lastBluetooth`：自动连接只连插着的鼓和这台鼓，别的蓝牙鼓都要在列表里选。高级设置里的“设备”只列插着的鼓（iOS 没有这一组）。连接中的胶囊只显示“已连接”。
- 设置存在页面的 `localStorage`（键 `beatlab-host`）。四块版本留下的"布局"设置不再使用，灵敏度、波特率和自动连接照常读取；没有存过底噪扣除时取默认值 8。连击间隔只读带 `retriggerVersion: 2` 的存档（默认 30 毫秒，滑动条 20–150），旧算法时存下的 55 毫秒等数值不再沿用。

### 4.7 连接与生命周期

- 所有连接状态只在原生的 `beatlab-control` 线程上修改。`connect` 先查权限，没有权限时发起系统授权并挂起，60 秒无结果则失败。
- 每次连接由 `App.tsx` 生成连接标识；击打、统计、监视和状态事件都带标识，旧连接的迟到事件不会生效。
- 插入鼓时系统会询问是否用本应用打开（清单里的 `USB_DEVICE_ATTACHED` 过滤），同意后即获得权限。页面在"只有一个已授权设备、当前未连接、用户没有手动断开"时自动连接。
- **掉线后重连**：鼓从总线上掉下再回来时设备名会变（`/dev/bus/usb/001/034` 变成 `…/037`）。USB 拔出或连续读取失败时原生层报告错误，`App.tsx` 重新查询设备。页面记着上一次连上或试过的设备名：列表里唯一的已授权设备换了名字，就自动连接一次；名字没变不再尝试，所以打不开或不出数据的鼓不会被反复连接；列表空过之后同一个名字再出现也算新的一次。`connect` 收到的设备名已经不存在而只插着一台鼓时，就连这一台。
- **前后台**：应用暂停后原生层等 5 秒才断开鼓并停止音频，期间回到前台就取消。安卓在交付插入的鼓或询问 USB 权限时会让界面暂停一两秒，以前每次都会因此断开。超过 5 秒被断开后，`App.tsx` 在应用回到前台时重新连接；断开的通知到达时应用已经在前台的，立即重连。
- **页面就绪**：`WebChannel` 在页面发来 `web.ready` 之后才向页面转发消息，只有渲染进程丢失或页面加载失败时才重新置为未就绪。不用 `onLoadStart` 判断：安卓上 react-native-webview 在页面只改地址时（`doUpdateVisitedHistory`，例如切换曲库标签时的 `history.replaceState`）也会触发它，把它当成“页面重新加载”会让页面从此收不到击打、统计和状态，直到应用重启。页面真的重新加载时会自己再发 `web.ready`；消息到达一个还在加载的页面时找不到 `BeatLabHost`，什么也不做。
- 失去鼓时页面暂停正在进行的跟练并提示。
- 安卓返回键交给页面：先关闭打开的面板或弹窗，演奏中先暂停再询问是否离开，其他页面回到曲库，曲库页再按才退出应用。
- 分帧方式在连接中修改时，分帧器和识别器的历史在当前这次 USB 读取返回后清空（没有数据时最多等 200 毫秒）；帧数、坏帧和丢弃字节的计数按连接累计，不因此清零。

### 4.8 页面的来源

`scripts/build-web.mjs` 从原型目录复制 `index.html` 同级的 html / js / css 和 `assets` 下的图片、音乐、鼓采样及其署名文件（不含测试、文档、截图、授权凭证扫描件），加入 `web-host` 的两个文件，并在 `index.html` 里把宿主样式排在最后一个样式表之后、宿主脚本排在 `app.js` 之前。以下情况拒绝打包：原型缺少 `receiveHit` 的 `silent`、`pause` 接口或不是八鼓版本；`audio.js` 列出的鼓采样有缺；采样目录里没有 `ATTRIBUTION.txt`。宿主脚本在没有 `window.ReactNativeWebView` 的普通浏览器里不做任何事。

## 5. 接口

### 5.1 原生模块 `BeatlabDrum`

| 方法 | 说明 |
| :--- | :--- |
| `startWebServer(): Promise<string>` | 启动本机页面服务，返回页面地址 |
| `describeSurface(): Promise<DrumSurface>` | `{ rows: 22, cols: 32, pads, zonePads, zoneOfCell, rawIndex }`：八个鼓的标识、默认对应、704 个点各属哪个区（−1 为不属于任何区）、各点在帧里的位置。点的编号为 `行×32+列`，传感器正面视角 |
| `listDevices(): Promise<DrumDevice[]>` | 已插入的 CH340 设备及是否已授权；附近的蓝牙鼓带 `rssi`（平滑后的信号，dBm，iOS 收到第一次读数之后才有） |
| `searchBluetooth()`（iOS） | 立即开始找蓝牙鼓；第一次调用时系统弹出蓝牙授权 |
| `connect({ deviceId?, baudRate, connectionId })` | 授权、打开、初始化、开始读取并启动音频；`deviceId` 找不到而只插着一台鼓时连这一台；返回 `{ connectionId, deviceId, baudRate, nativeSound }`。蓝牙带了 `deviceId`（玩家选的那台）时只连这一台，它不是鼓或不出数据就失败并说明原因，不再换连别的 |
| `disconnect()` | 关闭鼓和音频输出 |
| `configure({ kit?, volume?, zonePads?, sensitivity?, retriggerMs?, noiseFloor?, frameMode?, monitor? })` | 音色、音量、八个区各敲出哪个鼓（鼓的标识或 `"off"`，必须正好八项）、灵敏度、连击间隔、底噪扣除（0–255 的整数，从每个点的读数里减去）、分帧方式（`auto` / `prefix` / `suffix`）、是否发送监视数据；可在连接中修改 |
| `testSound()` | 依次播放八个鼓的原生声音（间隔 240 毫秒）并发出 `source: 'test'` 的击打事件 |

| 事件 | 内容 |
| :--- | :--- |
| `onHit` | `{ source, connectionId, pad, zone, velocity, rise, time, reportedAt, sequence }`；`zone` 为 0–7，试听时为 −1；`time` 为击打起点，`reportedAt` 为识别出来的时刻 |
| `onState` | `{ status: 'disconnected' \| 'error' \| 'devices', connectionId, deviceId, message }` |
| `onStats` | 每 0.5 秒：`nativeNow`、帧率、字节率、帧数、坏帧数 `rejected`、丢弃字节数 `droppedBytes`、实际分帧方式 `frameMode`（自动尚未判定时为 null）、击打数，以及音频的采样率、块与缓冲帧数、是否低延迟、断流次数、输出延迟估计、击打交给系统的耗时、在用采样的鼓数 `samplePads` |
| `onMonitor` | 面板打开时每 80 毫秒：一帧压力数据（1024 个原始字节的 base64，顺序与线上相同）、八个区的能量、阈值、满量程（鼓的阈值为 0，即不画门槛线，满量程 450；钢琴照旧） |

### 5.2 页面与宿主的消息

页面 → 宿主（`ReactNativeWebView.postMessage`，JSON，长度不超过 2048）：`{ type: 'web.ready', version: 1 }`，以及 `{ type: 'host.command', version: 1, requestId, action }`，`action` 为 `refresh`、`search`（开始找蓝牙鼓：安卓先用 `PermissionsAndroid` 请求“附近的设备”，Android 11 及以下为定位；iOS 调 `searchBluetooth()`，第一次即弹出蓝牙授权；之后同 `refresh`）、`connect`（带 `deviceId?`、`baudRate`）、`disconnect`、`configure`（带 `settings`）、`test`、`exit`。`parseHostCommand` 逐项校验类型和取值范围，未知字段丢弃（包括四块版本的 `layout`），其余一律拒绝。

宿主 → 页面（`window.BeatLabHost.receive(message)`）：`host.state`（是否可用、状态、提示、设备列表、当前设备与连接、波特率、原生是否发声）、`host.surface`（`describeSurface()` 的结果，页面就绪时发送）、`drum.hit`、`host.stats`、`drum.monitor`、`host.back`。消息以 JSON 数据形式拼入脚本，`<` 和两个 Unicode 行分隔符被转义。

### 5.3 本机页面服务

| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `GET` / `HEAD` | `/`、`/<文件>` | 安装包内 `beatlab-web` 下的文件；`/` 为 `index.html` |

只监听 `127.0.0.1`，端口依次尝试 38765–38769。支持单段 `Range`（206）、越界返回 416、多段或不认识的写法返回整文件；其他方法返回 405；路径含 `..`、反斜杠、冒号或控制字符返回 404；每个响应后关闭连接，带 `Cache-Control: no-cache`。

### 5.4 原型页面接口

`BeatLab.receiveHit({ pad, velocity, at?, silent? })`、`BeatLab.pause()`、`BeatLab.getState()`、`BeatLab.pads`、`BeatLab.matRows`，定义在原型的 `app.js`，说明见原型的 ARCHITECTURE 第 5 节。面板用 `BeatLab.pads` 取八个鼓的名称和颜色。

## 6. 外部依赖与集成

| 对象 | 用途 | 方式 |
| :--- | :--- | :--- |
| BEATLAB 原型 | 全部界面、谱面、判定、页面音频 | 构建时复制；运行时通过 5.4 的接口 |
| 传感器鼓工作台源码（4a04fbb） | 分帧、点位、鼓区、鼓声参数、鼓采样的依据 | 移植为 Kotlin / 原型的 JavaScript，不引用其代码；采样文件原样复制 |
| shroom 移动端 | 架构参照；CH340 初始化序列、波特率算法 | 按其已在真机收数的实现移植为 Kotlin，不引用其代码 |
| Pearl Master Studio Pack 1 | 原声鼓组的八个采样 | CC BY 3.0，署名随模块和页面分发 |
| Apple Music 嵌入播放器 | 华语歌曲官方试听 | 页面内 iframe，需要联网 |
| HIFIVE 签名服务 | 在线曲库 | 应用内不可用，入口已隐藏 |

## 7. 环境变量

| 变量名 | 描述 | 示例值 |
| :--- | :--- | :--- |
| `BEATLAB_WEB_DIR` | 原型页面所在目录，默认 `..\电子鼓\app-prototype` | `F:\电子鼓\app-prototype` |
| `BEATLAB_GRADLE_HOME` | 仅本次构建使用的 Gradle 缓存位置 | `F:\beatlab-mobile\android\gradle-home` |
| `BEATLAB_CENTRAL_MIRROR` | 仅本次构建把 Maven Central 改为从该镜像读取（`scripts/central-mirror.init.gradle`） | `https://maven.aliyun.com/repository/central` |
| `PLAYWRIGHT_DIR` | 浏览器检查使用的 Playwright 所在目录 | `C:\Users\…\codex-primary-runtime\dependencies\node` |
| `BROWSER_PATH` | 浏览器检查使用的浏览器 | Edge 的默认安装位置 |

## 8. 项目进度

| 完成日期 | 已实现工作 | 说明 |
| :--- | :--- | :--- |
| 2026-11-13 | 工程骨架 | Expo 57 / RN 0.86 安卓工程、本地原生模块、配置插件、图标 |
| 2026-11-13 | USB 串口输入 | CH340 初始化与读取、standard-1024 分帧、设备列表、系统授权、插拔处理 |
| 2026-11-13 | 击打识别 | 三种鼓区布局、鼓区与鼓的对应、阈值与力度、连击间隔、串扰抑制 |
| 2026-11-13 | 原生鼓声 | 四鼓两套音色的合成、混音限幅、AudioTrack 低延迟输出、延迟数据 |
| 2026-11-13 | 页面承载 | 本机页面服务、原型页面打包与宿主脚本注入、击打转发与时钟换算 |
| 2026-11-13 | 设备面板 | 连接、布局与对应、灵敏度、实时压力图与电平、实测数据、试听鼓声、自动连接 |
| 2026-11-13 | 生命周期 | 前后台断开与重连、断开时暂停跟练、返回键、无原生模块时退回触控 |
| 2026-11-16 | 按工作台源码对齐协议 | 定长分帧（前置 / 后置 / 自动），坏帧与丢弃字节计数 |
| 2026-11-16 | 传感器点位与八个鼓区 | 22×32 有效点、帧内位置、八个区的轮廓；击打识别改在八个真实鼓区上进行，取代把 32×32 切成四块的三种布局 |
| 2026-11-16 | 八个鼓的原生鼓声 | Studio 用八个采样（立体声、换算到设备采样率），Electric 为 808 合成；采样缺失时退回合成音 |
| 2026-11-16 | 八鼓设备面板 | 按玩家视角的鼓面图与实时压力、八个鼓区格子（可改对应、可关闭、可恢复默认）、分帧方式、采样状态 |
| 2026-11-16 | 八鼓原型联动 | 原型的谱面、界面、键位和页面鼓声同步改为八个鼓；打包时带上鼓采样并校验 |
| 2026-11-16 | 连接恢复 | 页面改地址后宿主照常向页面发消息（此前切一次曲库标签就断了）；鼓掉线后以新设备名回来时自动连回；后台 5 秒宽限 |
| 2026-11-16 | 底噪扣除 | 面板滑动条，数值从每个点的读数里减去，同时作用于击打识别和压力图 |

## 9. 验证记录

| 日期 | 内容 | 结果 |
| :--- | :--- | :--- |
| 2026-11-13 | `npm test`：命令校验、消息转义、清单插件、页面打包 | 13 项通过 |
| 2026-11-13 | `npm run typecheck` | 通过 |
| 2026-11-13 | `npm run test:web`：Edge 无界面模式，手机竖屏与横屏尺寸，模拟宿主 | 20 项通过；时间戳换算一项实测偏晚 4.4 毫秒（消息传递 41 毫秒） |
| 2026-11-13 | `npm run test:native`：JUnit，在电脑的 JVM 上运行，不含任何安卓设备行为 | 32 项通过（分帧与波特率 6、击打识别 11、鼓声与混音 8、页面服务 7）。首次运行查出并修正：起点在文件末尾之后的范围请求被当成整文件返回 |
| 2026-11-13 | 原型回归：引擎测试与浏览器检查（改动 `app.js` 之后） | 21 项、31 项通过 |
| 2026-11-13 | `npm run apk`（assembleRelease） | 构建成功，`app-release.apk` 41.2 MB，SHA-256 `4508674d…dd4f8de0` |
| 2026-11-13 | 安装包静态核对（aapt2、apksigner、解包） | 包名 `com.beatlab.drum`，版本 0.1.0，minSdk 24 / targetSdk 36，仅 arm64-v8a；权限只有 INTERNET；USB 主机为非必需；含 USB 插入过滤（三个 CH340 型号）和仅回环地址可明文访问的网络规则；调试密钥签名；25 个页面文件与浏览器检查所用的副本逐字节相同，两首 MP3 未压缩存放；原生模块的类和 JS 包都在包内，模块已登记在 Expo 模块清单 |
| 2026-11-16 | `npm test` | 14 项通过（新增：八项鼓区对应与 `off`、分帧方式的校验，鼓面描述消息，鼓采样与署名的打包检查） |
| 2026-11-16 | `npm run typecheck` | 通过 |
| 2026-11-16 | `npm run test:web`：手机竖屏 412×915、横屏 915×412、小屏 360×740，模拟宿主 | 22 项通过：八个鼓区格子的位置与玩家视角一致；压力图左右镜像且为 32:22；八个鼓的击打各自到达页面上对应的鼓；改对应 / 关闭 / 恢复默认 / 分帧方式送达并保存；四块版本的旧设置不影响八区；360 宽度下面板无横向溢出。时间戳换算一项实测偏晚 4.1 毫秒（消息传递 43 毫秒） |
| 2026-11-16 | `npm run test:native` | 76 项通过，0 失败：分帧 27（前置 / 后置 / 自动、分块到达、数据中含分隔符、边界损坏后重新同步）、鼓声 22（读取 `res/raw` 的真实采样、换算采样率、两套鼓组八个鼓都有声、立体声混音与限幅范围）、击打识别 14（八个区各自触发、关闭的区、串扰、静止负载）、页面服务 7、点位 6（四角通道、704 / 320 划分、704 个点的分区与另一份独立的 JavaScript 计算逐点相同） |
| 2026-11-16 | 原型（改动之后）：引擎与谱面测试、浏览器检查、预览服务检查 | 27 项、33 项通过，预览服务检查全部通过。浏览器检查中途有一轮在 1024×768 下报"八个鼓面都不在视野内"，随后这项检查又跑了 6 次、同一场景另外重复了 14 次，都没有再出现，最终完整一轮 33 项通过；原因没有查明 |
| 2026-11-16 | `npm run apk`（assembleRelease） | 构建成功，44.0 MB（43 950 713 字节），SHA-256 `144f7474…57e5453b`；复制为 `dist\BEATLAB-0.1.0-8pads-test.apk` |
| 2026-11-16 | 安装包解包核对 | 34 个页面文件与打包目录逐字节相同；页面用的八个 WAV 和两首 MP3 未压缩存放；`res/raw` 的八个采样都在包内且内容与源文件相同；仅 arm64-v8a；dex 里有 `SensorMap`，没有已删除的 `ZoneLayout` |
| 2026-11-16 | 鼓采样来源核对 | 八个文件与 oramics.github.io 上公布的文件逐字节相同；该页写明 CC BY 3.0 |
| 2026-11-16 | 第一次真机运行（下午）：调试版装到 vivo V2454A（安卓 16，无线调试），经 Metro 启动 | 应用启动，曲库页面显示；从 WebView 调试口读到：页面的八个鼓采样已解码、原生模块可用、鼓面点位已传到页面。`npm start` 试运行一次：自动设置转发并打开应用，手机加载了脚本。没有做的：原生鼓声（没有点「试听鼓声」）、插鼓、改代码后自动刷新这一步本身 |
| 2026-11-16 | 真机上接鼓后的只读检查（vivo V2454A，17:49–17:55，修改之前的版本）：`dumpsys usb`、应用线程、WebView 调试口 | 鼓报告 `1A86:7523`"USB Serial"，批量输入端点 0x82、每包 32 字节，经一个 Type-C 转接器接入。USB 连接记录里这台设备反复断开又出现，设备号从 004 一路换到 037，单次在线 0.7–294 秒。应用停在"已连接"、设备名还是 `…/034`，统计数字 6 秒不变，而进程里已经没有读线程和音频线程。连着的一次读数：每秒 90 880 字节、53.8 个完整帧，坏帧累计 896，自动分帧判为帧头在前，原生识别到 149 次击打。音频：低延迟通道、48 kHz、八个采样就绪、输出延迟估计 29.8 毫秒、交给系统最长 1.9 毫秒、无断流 |
| 2026-11-16 | 傍晚修改之后：`npm test`、`npm run typecheck` | 17 项通过（新增：底噪扣除的取值校验；`App.tsx` 不再对 WebView 的“开始加载”作出反应的检查，用修改前的文件验证过它会报错）；类型检查通过 |
| 2026-11-16 | 傍晚修改之后：`npm run test:web` | 25 项通过。新增三项：底噪滑动条（默认 8、数值送达并保存、压力图按减过的数值画、最大读数显示未扣除的值）；鼓掉线后以新设备名回来会连回，打不开或不出数据时不反复尝试，手动断开和后台断开不由页面重连；跟练中由宿主送来的 8 个击打全部命中（8 个 PERFECT，3 种鼓），页面没有重复发声，失去鼓时暂停。时间戳换算一项实测偏晚 5.0 毫秒（消息传递 39 毫秒） |
| 2026-11-16 | 傍晚修改之后：`npm run test:native` | 78 项通过，0 失败；击打识别 16 项，新增两项：底噪从每个读数里减去（各区能量按点数核对、闪烁的底噪在门槛抬高后不再触发、击打从底噪往上量、取值限制在 0–255），连接中修改底噪不误触发 |
| 2026-11-16 | 傍晚修改之后：`assembleDebug` | 构建成功，75 669 184 字节，SHA-256 `c533385a…8fbe363d`；包内的 `mobile-host.js` 与 `web-host` 下的文件逐字节相同。一加平板上装的是 18:55 打的上一版调试包（SHA-256 `0e9ec6cc…c650262e`），与这一版只差一个已删除、没有任何地方调用的原生方法；脚本由 Metro 提供，是最新的 |
| 2026-11-16 | 傍晚修改之后：`npm run apk`（assembleRelease） | 构建成功，52 188 403 字节，SHA-256 `c45e99ce…2966b006`；包内的 `mobile-host.js` 与 `web-host` 下的文件逐字节相同。包里带着原型的内部演示曲目《天外来物》，只能内部使用，没有复制到 `dist`（那里仍是 15:06 的旧包，不含当晚的修复）。没有在任何设备上安装运行 |
| 2026-11-16 | 真机复现（一加平板 OPD2413，安卓 15，鼓接在平板上，修正之前的脚本）：WebView 调试口 | 鼓已连接、数据在流动时，原生层累计 422 次击打，页面在《天外来物》跟练中收到 0 次，14 个音符全部漏判。在页面里执行一次 `history.replaceState` 之后，“刷新”命令不再有任何回音；手动让页面重发 `web.ready`，2.5 秒内收到 9 次击打和 5 次统计。原因见 4.7「页面就绪」 |
| 2026-11-16 | 真机验证（同一台平板，修正之后的脚本经 Metro 加载）：WebView 调试口 | 点曲库的「免费整曲」标签（地址变为 `?source=full`）之后 5 秒内统计消息从 36 条增加到 46 条，来自鼓的击打照常到达页面；原生「试听鼓声」的八个击打按顺序全部到达页面的 `receiveHit`（试听时原生音量临时设为 0，之后恢复）。没有做：用真鼓打一首跟练并核对判定 |
| 2026-11-16 | 真机验证：前后台（同一台平板，`adb` 发送主页键再打开应用） | 离开 2 秒后回来：连接标识不变，仍在收数据。离开 9 秒后回来：页面先收到“应用进入后台，鼓已断开”，随后自动重新连接，连接标识换新，帧率恢复 |
| 2026-11-16 | 真机上的静止读数（同一台平板，没有人敲鼓，面板的监视数据 54 帧 / 4.3 秒，底噪扣除 38，灵敏度 65%） | 704 个点里 668 个的平均读数为 0，25 个为 1–7；有读数的集中在几个点：第 14 列第 10 行约 166，另有三个点 72–90（鼓面上压着东西，或织物本身的预压）。同一批点在部分帧里读数为 0、而相邻列读到同样的数值，没有交叉点的位置上出现 170（分隔符的第一个字节 `AA`）：这些帧缺了字节，后面的数据整体错位。结果是 04、05、07 区的能量在相邻两帧之间从 0 跳到 221–294，超过门槛 214，被识别为击打 |
| 2026-11-16 | 真机上的分帧统计（同一台平板，没有人敲鼓，各 10 秒，面板关闭） | 自动（帧头在前）：每秒交出 82.3 帧、16.4 次边界错误、收到 99.3 KB，10 秒内 5 次不存在的击打。改为帧尾在后：每秒 73.6 帧、23.2 次边界错误、97.3 KB，7 次。面板打开时（多了监视数据的编码与发送）为每秒 64–68 帧。vivo 上此前是每秒 53.8 帧、90.9 KB |
| 2026-11-17 | 鼓接在电脑上只读抓取 6 秒原始串口数据（CH340，COM15，1000000 波特率，pyserial），没有人敲鼓 | 598 881 字节、583 个分隔符，相邻两个之间全部正好 1028 字节：582 帧里没有一帧缺字节。所以鼓发出的数据流是完整的，平板和手机上看到的缺字节发生在安卓读 USB 这一侧。静止读数与平板上看到的同类：704 个点里 637 个为 0，另有两处 40–163 的读数缓慢变化。详见原型的 QA.md |
| 2026-11-17 | 原型新增三个文件后重新打包并回归 | `npm run build:web` 打包 38 个文件（多出 `drum-sensor.js`、`drum-input.js`、`drum-input.css`，在应用里不运行）；`npm test` 17 项、`npm run test:web` 25 项通过。没有重新打安装包 |
| 2026-11-17 | 原型的传感器面板改为带数据监视之后再次打包并回归 | `npm run build:web` 38 个文件；`npm test` 17 项、`npm run test:web` 25 项通过。没有重新打安装包 |
| 2026-11-17 | 电脑上的设备列表 | 当天稍晚电脑上插着的是另一块板子：USB-Enhanced-SERIAL CH343（`1A86:55D3`，COM12），串口正被别的程序占用，没有抓数据。本应用的设备过滤和初始化序列只针对 CH340（`1A86:7523` 等），这块板子接到手机上不会被认出来 |
| 2026-11-17 | 原型修复页面卡死之后再次打包并回归 | `npm run build:web` 38 个文件；`npm test` 17 项、`npm run test:web` 25 项通过。没有重新打安装包：出问题的是浏览器里读串口的那个文件（`drum-input.js`），它在本应用里不运行 |

尚未验证：

- 真机上只确认了调试版能启动、页面能加载、页面能读到并解码鼓采样（见上表最后一行）。发布版安装包没有在手机上启动过；原生层能否读到 `res/raw` 并打开立体声低延迟通道、原生鼓声是否正常，都没有运行过。
- 2026-11-16 傍晚的修改里，页面改地址后的消息转发已在真机上确认；后台 5 秒宽限和回到前台后的重连也已在真机上确认；鼓从 USB 上掉线后换名回来的自动重连没有等到掉线，只有页面一侧的自动测试，`App.tsx` 和原生模块里对应的逻辑只通过了类型检查和编译；底噪扣除滑动条只有自动测试。
- 鼓的击打在跟练里的判定：判定本身只在浏览器里用模拟的宿主消息验证过；真机上确认到的是击打到达页面的 `receiveHit`，没有用真鼓打过一首并核对分数。
- 帧缺字节的解决办法。两台安卓设备上都有：每秒约 97 帧里 16 帧以上缺字节，收到的字节数只比满速少 1–3%，所以是每次丢一小段。2026-11-17 把同一面鼓接到电脑上抓数据，582 帧没有一帧缺字节，所以字节是在安卓读 USB 这一侧丢的，不是鼓或线的问题；最可能的原因是 CH340 的缓冲很小、同步的 `bulkTransfer` 两次调用之间来不及取走数据，这一点没有做实验证实。“帧头在前”方式下缺字节的帧照样交给识别（分帧器的说明里写明了这一点），这是不存在的击打和压力图闪动的来源；“帧尾在后”在连续两帧都损坏时同样会交出错位的帧，实测没有改善。可行的做法有两个，安卓端都还没有做：一是只接受前后两个分隔符之间正好 1024 字节的帧——这条规则已经先在原型的 `drum-sensor.js` 里实现，并用真鼓的数据验证过（人为删掉字节后 0 次假击打），确认后移植到 `PressureFrameParser`；二是改用排队的异步 USB 请求读取，从源头上减少丢字节。
- 击打识别在读取卡顿时会把一次击打算成两次：2026-12-17 换成 HITLAB 后不再按“前两帧”比较，帧的时刻也经 `FrameClock` 排开，单元测试里成批到达的帧只算一次；真机上没有专门复现过卡顿。
- 鼓反复掉线的原因。应用只能在它回来后重新连接；线、转接头、供电哪一个有问题没有查。
- 点位与方向。通道表、八个区的位置和"鼓面是传感器背面"都取自工作台源码，工作台自己也注明没有接实物验收。接上鼓后要在面板里敲每个区核对。
- 击打识别的效果。HITLAB 的参数（量化步长、30 毫秒找峰、满量程 450、力度曲线 0.7）是它自己的工程初值，底噪扣除的默认值 8 是本工程的估计，都没有在真鼓上标定；自动测试用的是合成帧和随机帧。约 30 毫秒的识别等待会加在击打到声音的延迟上。敲在区与区之间不出声。
- 延迟。面板显示的是手机内部的估计；PRD 7.8 要求的"击打到声音" P95 需要外部设备测量。压力帧率决定识别的最小等待：1 Mbaud 下整帧约 10 毫秒一帧。
- 页面在安卓 WebView 中的音画同步。原型的同步常数是在桌面 Edge 上量的。
- 原生鼓声与页面鼓声的听感一致性。两者用同一批采样和同样的参数，原生侧用固定增益加软限幅近似页面的压缩器；合成方波的幅度系数（1/1.179）凭记忆取自 Chromium 的归一化，未与浏览器实测比对。
- 采样在手机上的准备时间。电脑的 JVM 上 48 kHz 时约 25 毫秒，手机上没有量过。
- 手机横屏时的跟练界面。判定线和屏幕鼓面在首屏之外，需要向下滚动；这一点在四鼓版本里就是这样，没有改。

已知的听感问题：Electric 鼓组里低音通鼓位置的拍手声明显比其他鼓小（浏览器里量到的峰值约为底鼓的八分之一），叮叮镲和踩镲也偏小。这是工作台参数本身的比例，没有调整。

## 10. 更新日志

| 日期 | 变更类型 | 描述 |
| :--- | :--- | :--- |
| 2026-11-13 | 初始化 | 创建工程与本文档 |
| 2026-11-16 | 新增功能 | 按传感器鼓工作台源码（4a04fbb）对齐：`PressureFrameParser` 改为定长分帧并支持三种方式；新增 `SensorMap`（22×32 点位与八个鼓区）；`HitDetector` 改为八个区，删除 `ZoneLayout`；新增 `describeSurface()`，`configure` 的 `layout` 改为八项 `zonePads`（可为 `off`）并增加 `frameMode`，`onStats` 增加 `frameMode`、`droppedBytes`、`audio.samplePads` |
| 2026-11-16 | 新增功能 | 原生鼓声改为八个鼓、立体声：新增 `WavReader`、`Resampler`、`DrumSounds`，`res/raw` 加入八个采样及 `SAMPLES-ATTRIBUTION.txt` |
| 2026-11-16 | 新增功能 | `mobile-host.js` / `.css` 重做设备面板：鼓面图、八个鼓区格子、分帧方式、恢复默认、采样状态；`drumBridge.ts`、`hostControl.ts`、`App.tsx` 同步新接口并转发 `host.surface` |
| 2026-11-16 | 配置变更 | `build-web.mjs` 复制 WAV 与署名文件并校验八鼓接口和采样；`tsconfig.json` 排除源码参照目录 |
| 2026-11-16 | 文档更新 | README 与本文档改写为八鼓版本；修改前的文件备份在 `backup\beatlab-mobile-before-2026-11-16` 与 `backup\app-prototype-before-2026-11-16` |
| 2026-11-16 | 新增功能 | `npm start` 改为 `scripts/dev.mjs`：Metro 监听 IPv4 本机地址、自动设置 `adb reverse` 并打开手机上的调试版；README 增加「真机热启动」 |
| 2026-11-16 | 问题修复 | 页面改地址后宿主不再停止向页面发消息：去掉 `App.tsx` 里 WebView 的 `onLoadStart` 处理（安卓上切换曲库标签也会触发它）。这是“鼓的击打不进判定”和“面板里搜不到串口、点了没反应”的共同原因 |
| 2026-11-16 | 问题修复 | 鼓掉线后的恢复：`connect` 在设备名失效时改连唯一的那台鼓；应用暂停改为 5 秒后才断开；页面对换了名字的已授权鼓自动连接一次 |
| 2026-11-16 | 新增功能 | 底噪扣除：`DetectorConfig.withNoiseFloor`、`configure` 的 `noiseFloor`、`hostControl.ts` 的校验、面板滑动条与按扣除后数值绘制的压力图 |
| 2026-11-16 | 文档更新 | README 与本文档补充连接恢复、底噪扣除、真机上看到的掉线与丢帧；修改前的文件备份在 `backup\beatlab-mobile-before-2026-11-16-usb-fixes` |
| 2026-11-17 | 文档更新 | 记录电脑端抓到的数据流完整（缺字节发生在安卓读 USB 一侧）；数据处理的调整改为先在原型里做（`架子鼓\app-prototype` 的 `drum-sensor.js`），定下来之后再移植到本工程。本工程的代码没有改动 |
| 2026-11-27 | 配置变更 | 工程从 `D:\pm-skill\beatlab-mobile` 迁到 `F:\beatlab-mobile`，原型迁到 `F:\电子鼓\app-prototype`；`scripts/build-web.mjs` 的默认页面目录改为 `..\电子鼓\app-prototype`，README 与本文档的路径同步。在新位置验证：`npm test` 17 项、`tsc`、原生单元测试 78 项、`assembleDebug`（离线，缓存用随工程迁来的 `android\gradle-home`，并设置 `BEATLAB_CENTRAL_MIRROR`）均通过 |
| 2026-12-17 | 功能调整 | 鼓的击打识别换成 HITLAB 的算法：新增 `HitlabAlgorithm.kt` / `HitlabAlgorithm.swift`（原型 `hitlab-algorithm.js` 的移植）和 `FrameClock`；`HitDetector` 的鼓改由它识别（`DetectorConfig.steps`，连击间隔默认 30 毫秒，去掉串扰），琴键保留原规则；`onHit` 的 `time` 改为起点并新增 `reportedAt`，`onMonitor` 鼓的阈值为 0、满量程 450。新增 `HitlabParityTest` / `HitlabParityTests` 与金样本 `hitlab-golden.txt`，`HitDetectorTest` 改写。`scripts/build-web.mjs` 把 `.woff2` 字体也打进应用 |
| 2026-12-18 | 功能调整 | 蓝牙鼓改为玩家在「选择蓝牙鼓」列表里自己选（`mobile-host.js/css`），自动连接只连上次选的那台；新增页面命令 `search`（`App.tsx` 安卓请求权限、iOS `searchBluetooth()`）；iOS 设备列表带 `rssi`；指定了鼓时安卓和 iOS 都只连这一台。连接胶囊连上后只显示“已连接” |
| 2026-12-22 | 功能调整 | 鼓面改造：鼓垫换成像琴面一样的八条竖鼓区，每条 4 列（原型 `drum-sensor.js` 的 `ZONE_COLUMNS`）。`SensorMap.kt` / `SensorMap.swift` 改为按列生成鼓区轮廓，`DetectorConfig` 的默认对应改为 叮叮镲、低音通鼓、中音通鼓、底鼓、高音通鼓、军鼓、碎音镲、踩镲（01–08）；`mobile-host.js` 的 `ZONE_PADS` 同步，鼓区格子改为两行四个，保存的设置加 `zoneVersion: 3`，之前保存的鼓区对应（指的是旧鼓垫上的位置）丢弃、回到新默认；`build-web.mjs` 要求原型带 `MAT_ZONES`。`SensorMapTest`、`HitDetectorTest(s)`、`HitlabParityTest(s)` 和 `hitlab-golden.txt` 按新鼓区更新（金样本由原型 `hitlab-algorithm.js` 重新生成，击打落点也换到新鼓区里）；`tests/web-host.browser.cjs` 同步 |
