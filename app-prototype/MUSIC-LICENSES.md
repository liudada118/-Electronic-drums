# 音乐与鼓采样的来源与署名

完整歌曲核验日期：2026-11-12；鼓采样见下方「鼓采样」一节。另有一首**没有授权、只供内部演示**的歌曲，单独记在文末「内部演示曲目」一节，本文其余部分说的"两首"不包括它。

## 曲目

| 作品 | 作者 | 出版方标示时长 / BPM | 本地文件 | 官方曲目页 |
|---|---|---|---|---|
| Funkorama | Kevin MacLeod | 3:21 / 101 | assets/music/funkorama.mp3 | [USUAN1100474](https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100474) |
| Carefree | Kevin MacLeod | 3:25 / 96 | assets/music/carefree.mp3 | [USUAN1400037](https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1400037) |

两首均按作者提供的 **Creative Commons Attribution 4.0 International（CC BY 4.0）** 使用。音频文件是官方 MP3 原文件，没有剪辑、转码或混录；2026-11-12 重新下载官方地址比对，与随原型保存的文件逐字节一致。封面为本项目原有插画，不是原专辑封面。

App 对音乐做的事只有播放：自由跟打时原样播放；整曲鼓点跟练时，音乐与屏幕上的鼓点提示同步播放，可以选 0.75× 或 1.25× 的速度（浏览器实时变速、音高不变，文件本身不动）。这些都在界面上写明。

曲库卡片和自由演奏播放器显示下面的署名文字，并附作品来源与许可链接；跟练设置弹窗和跟练界面也显示署名文字，跟练界面附许可链接。

必需署名：

> “Funkorama” — Kevin MacLeod (incompetech.com)  
> Licensed under Creative Commons: By Attribution 4.0  
> https://creativecommons.org/licenses/by/4.0/

> “Carefree” — Kevin MacLeod (incompetech.com)  
> Licensed under Creative Commons: By Attribution 4.0  
> https://creativecommons.org/licenses/by/4.0/

## 鼓采样

核验日期：2026-11-16。

原声鼓组（Studio）的八个鼓声是录音采样，取自 **Pearl Master Studio Pack 1**，作者 **enoe**，按 **Creative Commons Attribution 3.0（CC BY 3.0）** 使用。

- 来源：<https://oramics.github.io/sampled/DRUMS/pearl-master-studio/>（该页写明 "Pearl Master Studio Pack 1 by enoe"、"license: Creative Commons Attribution 3.0"）
- 许可：<https://creativecommons.org/licenses/by/3.0/>
- 文件在 `assets/drums/pearl-master-studio/`，同目录的 `ATTRIBUTION.txt` 随文件一起分发；安卓应用里另有一份同样的采样，署名在该工程的 `modules/beatlab-drum/SAMPLES-ATTRIBUTION.txt`。

| 文件 | 用作 | 字节数 | SHA-256 |
|---|---|---|---|
| crash-01.wav | 碎音镲 | 208544 | `73aec2e19ba383985cfbeda3a4b28f541eff77f43b59f8520e7af52e66745842` |
| hihat-closed.wav | 踩镲 | 67620 | `c53bcfd850ca482e875ab56be09fd70fdf4920b940d51ade9ac693efcbce1f94` |
| kick-01.wav | 底鼓 | 66468 | `e54ea4119d09ce8852586a71d58700c94794c325d3dce95563dab1497f30d287` |
| ride-01.wav | 叮叮镲 | 384752 | `8a7a44b464337b0a95d37ba70c3a071f98017c02fe65e1666fb4692a3ee860c8` |
| snare-01.wav | 军鼓 | 88920 | `e28d45680072aec35265548e769b112d9cabcfb52b254a86ba19c3d7bb76986c` |
| tom-01.wav | 高音通鼓 | 173384 | `10205353b3c97e0509ffb6fd54841b89e96fa24370dae74527dadf2e4ec38edb` |
| tom-02.wav | 中音通鼓 | 173384 | `de465701c656ca0cfdb7699f5557f723644531f8c8baf2befb581b3efe92dccb` |
| tom-03.wav | 低音通鼓 | 173384 | `c864b97913676d8bf862c60c572bb48272a9038b97947755f417fd6a43ccd7ec` |

八个文件是原包十五个 WAV 中的八个，没有剪辑、转码或改动内容。2026-11-16 从上面的来源地址重新下载这八个文件比对，与随原型保存的逐字节一致。文件经由传感器鼓工作台的源码包（织物电子鼓 4a04fbb）取得，该源码包自带的校验清单与此相同。

App 对采样做的事只有播放：按击打力度调整音量；文件开头若有静音，从声音开始前 1 毫秒处播放。安卓应用为了匹配手机的输出采样率，会在内存里对采样重新取样，文件本身不动。

必需署名（自由演奏页和安卓应用的「鼓设备」面板里都有显示）：

> Pearl Master Studio Pack 1 — enoe  
> Licensed under Creative Commons Attribution 3.0  
> https://creativecommons.org/licenses/by/3.0/

这是通用的原声鼓录音，不是任何电子鼓产品的原厂音色。电子鼓组（Electric）全部由 App 合成，不含录音。

对外发行时与上面两首音乐相同的注意点同样适用：保留署名和许可链接，不给文件加 DRM，不暗示作者为产品背书。原包作者只留有署名 "enoe"，没有查到其个人主页或原始发布页；这次核验依据的是 oramics/sampled 仓库页面上的许可声明，正式上架前建议再确认一次原始出处。

## 哪部分是谁的

录音由 Kevin MacLeod 创作。鼓点提示、示范鼓声和用户敲出的鼓声由 BEATLAB 制作，是录音之外的独立部分：鼓点提示是按录音实测的拍子编配的练习内容，不是歌曲的官方鼓谱，界面上标为"鼓点提示与鼓声由 BEATLAB 制作"。录制功能只保存用户击打事件，不导出混合音频。

## 许可要求与后续发行

CC BY 4.0 允许复制、分发和改编，包括商业用途，条件是保留适当署名、许可链接和修改说明，并且不暗示作者为产品背书。以下几点在后续做成正式产品或对外分享时需要注意：

- **不加限制。** 不得对这两个 MP3 加密、加 DRM 或附加其他使用条款（许可第 2(a)(5)(B) 条）。
- **同步即改编。** 许可第 1(a) 条规定，音乐与动态画面按时间同步即构成改编。整曲鼓点跟练属于这种情况，所以署名里同时说明了 BEATLAB 做了什么；今后若剪辑、混录或导出含音乐的录音，要相应更新说明。
- **截图、录屏、视频。** 只要内容里带有这两首音乐，就要附上完整的文字署名，并说明哪部分是 BEATLAB 的鼓声。作者的音乐已在 YouTube Content ID 登记，发到视频平台时署名要写在文字简介里。
- **不便署名时。** 作者另有付费的 Standard License 可选，见下方许可页面。

## 依据与下载记录

- [作者的免费许可选项](https://incompetech.com/music/royalty-free/licenses/)
- [作者 FAQ：署名格式、署名位置及添加乐器](https://incompetech.com/music/royalty-free/faq.html)
- [CC BY 4.0 许可摘要](https://creativecommons.org/licenses/by/4.0/)：产品和商业用途的依据（"for any purpose, even commercially"）
- [CC BY 4.0 完整条款](https://creativecommons.org/licenses/by/4.0/legalcode.en)
- [官方曲目元数据](https://incompetech.com/music/royalty-free/pieces.json)
- 下载来源、文件大小、SHA-256 与原文件保留说明：[assets/music/sources.json](assets/music/sources.json)。
- 2026-11-12 留存的作者页面与许可文本（带网址和日期的 PDF）：[assets/music/license-evidence/](assets/music/license-evidence/)。作者在 FAQ 里建议这样留证。

元数据中的时长来自出版方（3:21 / 3:25）；实际可播放时长为 201.39 秒和 205.08 秒。出版方标注的 101 和 96 BPM 与从录音实测的速度一致，两首全曲速度恒定。

## 内部演示曲目（未获授权）

记录日期：2026-11-16。

| 作品 | 演唱 | 本地文件 | 时长 / 速度 |
|---|---|---|---|
| 天外来物 | 薛之谦 | assets/music/tianwailaiwu.mp3（不入库） | 4:17 / 主歌 68 BPM，副歌 67.7 BPM |
| 我真的受伤了 | 王冕 | assets/music/tme-wozhende.mp3（不入库） | 3:51 / 78 BPM |
| 男孩 | 宇西 | assets/music/tme-nanhai.mp3（不入库） | 5:21 / 约 69 BPM，分段微调 |

2026-12-10 加入的《我真的受伤了》《男孩》来自 TME 测试环境的 128 kbps 试听文件，同样用 Demucs 去掉鼓声后重新编码为 192 kbps MP3，界面标注与下文《天外来物》相同。TME 测试环境的接入许可是否允许改动录音（去鼓）和团队内部以外的使用，没有核验；下面各条对这两首同样适用。

**这首歌没有取得任何授权**，词曲和录音两方面都没有。它只用来在团队内部体验"热门歌曲配鼓点提示"是什么效果，界面上标为"内部演示 · 未获版权方授权，不得对外分发"。

不得对外分发的意思是：含有这首歌的安装包、网页、演示视频、录屏都不能发给团队以外的人。

- **来源。** 使用者提供的音频文件 `beatlab-mobile/music/天外来物-薛之谦#2lbPMo.mp3`（320 kbps MP3，10,291,327 字节，SHA-256 `63a8df0f…83e9c02f`）。这个文件从哪里取得、提供者对它有什么使用权，这里没有核验。同一文件夹里另有一个 QQ 音乐的加密文件（`.mflac0`），没有使用，也没有解密。
- **处理。** 用 Demucs（htdemucs 模型，在本机运行）把鼓声从录音里分离出去，余下的人声和伴奏重新编码为 256 kbps MP3（8,233,106 字节，SHA-256 `24ac3427…9adfa723`）。这是对录音的改动，界面上写明"伴奏由原曲去除鼓声后重新编码"。分离工具和脚本在 `F:\电子鼓\beatlab-stems`。
- **鼓点提示。** 按分离出来的原鼓轨实测编配：底鼓、军鼓跟原曲的鼓走；进阶谱在原曲没有镲的段落加了踩镲和叮叮镲；桥段原曲没有鼓，提示保留第 1、3 拍的底鼓。这是 BEATLAB 的练习编配，不是官方鼓谱。
- **git。** `assets/music/.gitignore` 排除了这个 MP3，`beatlab-mobile/.gitignore` 排除了 `music/` 文件夹。曲目信息（`full-tracks-data.js` 里 `internal:true` 的条目）和鼓点编排（`full-track-charts.js`）在代码里；没有这个 MP3 的电脑上卡片仍会显示，点开后提示音乐没有加载成功。
- **安卓安装包。** `beatlab-mobile` 的 `npm run build:web` 会把 `assets/music` 下的 MP3 一起打进安装包，目前没有开关把它排除。所以加入这首歌之后打出的安装包只能内部使用；要对外发包，先删掉这个 MP3 以及上面两个文件里的对应条目，再重新打包。
- **正式使用需要什么。** 词曲著作权人的许可（复制、改编、信息网络传播）和录音制作者的许可；去鼓伴奏属于对录音的改动，还需要对方同意这种用法或直接提供分轨 / 伴奏。供应商询价材料见 [华语曲库正式接入与供应商询价](../调研/华语曲库正式接入与供应商询价-2026-11-12.md)。
