# Space Agent Companion 开发任务书

[路线图](ROADMAP.md) · [开发手册](DEVELOPMENT.md) · [版本记录](CHANGELOG.md) · [安全边界](SECURITY.md)

<a id="presence"></a>
## 头显互动验收

开发版已实现前三项的代码和离线测试。以下勾选仅代表实际头显验收。此前的整身跟随方案已撤下。

- [ ] 01 检查视点变化只作用于头部和可用眼部骨骼，缺少骨骼或视点数据时身体保持原朝向。验证侧视、背后、低头、关闭和唤醒。
- [ ] 02 拖动角色时不需要点底栏。核对按下反馈、拖动边界、松手落位、取消回退、双击复位与重启恢复。确认不误触对话和工具。
- [ ] 03 用现有动画按角色组织多轮待机。检查没有动作的旧资源、安静模式和对话中断。保留自动选择，不增加手动编排。
- [ ] 04 真机分别检查原版与本地肖像，核对眼睛是否确实可动、头发穿模、脚底滑动、触碰命中和播放流畅度。离线测试不代替真机结论。

- [x] 大肥鱼权重撕裂全修（39 骨骼含 `Spine`/后发/手指/3D 上眼睑、37 段动画、4 材质）、拓扑修补与永久门禁（`floorMin=0.0000`、0 碰撞、`shake 2.14×`、`sitSeiza 3.07×`）两档校验与离屏渲染目视通过。
- [x] 补查膝、腿脚与后裙相交，头显和桌面各 535 个离线采样通过。坐稳时手部最近间距为身高的 1.04%。
- [ ] 在下蹲、坐稳、起身时分别触碰或说话，检查快速复位是否跳变，连续触发时应执行最新动作。
- [ ] 佩戴时从正侧面、背面和斜下方看起身顺序、手部姿态、完整白丝双腿与 `WhaleCloth` 布料光泽，留意动作打断后腿部与裙摆复位。

<a id="portrait-qa"></a>
## 6.0.0 本地形象验收

- [x] 2026-12-29 · B3110 亮屏通过三角色切换。安装含本地形象的调试包和测试包后运行 `adb -s $device shell am instrument -w -e class "$pkg.MotionSmokeTest#offlineRoleHandoff" -e handoff yes "$pkg.test/androidx.test.runner.AndroidJUnitRunner"`。核对离线字幕状态、停止动作、忽略旧角色事件、草稿保留和奶蛙恢复待机。事件由测试注入，仍需手动点按。
- [x] 大肥鱼挥手和白龙娘展翅各采样约 12 秒，亮屏应用刷新回调 P95 均约 11.11 毫秒。中途熄屏的采样已剔除。白龙娘合成音频口型、停顿与打断通过。奶蛙工作室两套装扮状态、模拟 CLI 格式化输出、原始输出、错误输出与取消通过。未调用实际 Codex 任务。
- [ ] 大肥鱼挥手时呆毛曾进入字幕卡。模型下移 24 dp 后脚与底栏仍有空隙，复拍时头顶在视野之外。需平视复核头顶间距与长字幕。

- [ ] 头显断开电脑后点按白龙娘，依次检查展翅、害羞和思考字幕。动作中再次点按应停止并清除字幕。切换大肥鱼后确认没有旧台词和动作，草稿仍在；切回奶蛙确认原有音频正常。

- [x] 模拟器熄屏约 40 秒无新动作指令，亮屏后同一进程恢复待机。新版在休眠真机启动后加载大肥鱼，未开始轮播。新版动作预览需亮屏。
- [ ] 佩戴真机复查休眠后恢复，对照任务继续执行时的角色状态、首帧显示和功耗。

- [x] 6.0.0（35）构建 `67fd9a6` 真机离线检查。两次加载白龙娘均识别 34 段动画，分别通过挥手、展翅指令检查。已恢复大肥鱼待机。休眠期间系统记录 0 帧，不计入画面或帧率验收。

- [x] 白龙娘通过 PICO 6.3.1 模拟器合成音频测试。确认播放器口型层接收非零值和停顿回零，打断后播放聆听动作。60、72、90、120 Hz 的回落速度另由单元测试覆盖。
- [x] 白龙娘两档均有 15 个关节和 34 段动画。校验权重归一化、同位置接缝、循环首尾与口型层。PICO 6.3.1 模拟器中核对 `Playing wave (34 clips)`、`Playing fly (34 clips)` 及返回 `idle`，连续截图检查手指、裙摆、翼尖。
- [ ] 真机连续说话和打断时检查口型回落。侧面观察抬臂时袖口与衣摆、展翅时发束与翼根是否相互穿透。
- [x] 原版青绿龙娘已通过关节绑定和 41 段身体动作的新增旋转轨道首尾连续性检查。模拟器验证展翅循环后回到待机。两端均可单独构建原版，不覆盖白龙娘源文件。
- [x] 白龙娘在同一模拟器正视场景复测。1280×720 截图中裙摆区域（x 545–602，y 388–497）的亮度第 10 至第 90 百分位由 139–201 变为 107–196。按 8 位 RGB 加权计算，仅用于同机位对照，不能推算头显实际亮度。
- [x] 按[资源说明](ASSETS.md)生成并检查双端文件。PICO 6.3.1 模拟器分别加载两个角色，1280×720 正视截图中字幕、头顶和底栏分离。大肥鱼日志确认播放 wave。此处为白龙娘绑骨前的布局记录。
- [ ] 真机在浅色和深色背景下近看眼睛、发丝和白色裙褶，侧看边缘。检查长字幕、转身和大肥鱼挥手时是否遮挡，记录设备、刷新率、帧时间 P95 与旧版差异。

复测时在独立模拟器安装本地 Debug APK 和测试 APK。将下方 `whale` 换为 `dragon` 可检查白龙娘挥手，另加 `-e move fly` 可检查展翅。新版测试等待实际的播放器日志，旧静态资源不适用。观察日志 `PortraitPreview: Capture`，在随后的 12 秒内从另一个终端截取空间画面。不要上传本地截图。

```powershell
$pkg = "com.example.picospatialdemo.pa7f3c912"
adb -s emulator-5554 shell am instrument -w -e class "$pkg.MotionSmokeTest#portraitPreview" -e portrait whale "$pkg.test/androidx.test.runner.AndroidJUnitRunner"
```

## 6.0.0 体验改进队列

依据[体验审查](docs/USABILITY.md)逐项验收，完成后附测试证据。保留原 01–08c 发布检查的独立编号。

- [x] 体验 01–03 · 修正 Windows CLI 检测、无效候选与重新检测后的状态冲突。（只读 `HKCU` AppModel 注册表定位 `OpenAI.Codex_*` 可信子路径；拒绝非零退出/超时/权限错误/空输出/无版本号；无效 `CODEX_PATH` 不静默回退；桌面以 `reduceCodexState` 统一状态并丢弃停止后或乱序回包；本机实测命中 `store` 版 `0.180.0-alpha.5.1`。已重建并重启 Windows 客户端 `VRCompanion.exe`（6.0.0.0），待通过桌面快捷方式复验。）
- [x] 体验 04–05 · 区分基础工具自检和 Codex 作业，核对审批、断线与最终结果。（桌面任务页区分“连接自检”与“只读 Codex 示例”，CLI 缺失时提供前往设置检测入口；`cli.mjs` 新增 `cancelling` 状态与 `taskActionHint` 明确操作方，已在 `cli.test.mjs` 覆盖。真实 Codex CLI 审批/断线/长静默体验仍待授权后联调。）
- [x] 体验 06–08 · 说明预览范围、静态角色反馈和首次连接的下一步。（桌面角色页拆分“电脑本地预览”与“头显当前对话角色”并保留署名与说明；静态龙娘补充无动作仍保留状态/字幕说明，单测验证从可动大肥鱼切换不继承动作；概览接入 `connectionSummary` 统一单一步骤指引并警示回环预览地址。）
- [ ] 体验 09 · 与 08c 共用真机语音记录。已通过[标记与暂停测试](bridge/test_timing_export.py)和[双连接乱序回执测试](bridge/test_desktop.py)。待按三个场景分别测量首声、打断残音与句尾杂音。
- [x] 08c 离线准备 · [三角色各 20 句](DEVELOPMENT.md#cosyvoice-3-本机复测)已测。奶蛙与大肥鱼使用 CosyVoice，GPT 龙娘回退到 Windows。模拟打断已改用真实任务取消路径，验收表按阶段列出中位数和 P95。
- [x] 08c 离线加速对照 · 奶蛙、大肥鱼各 20 句，常规解码与加速解码的自动识别匹配数分别保持在 15/20、16/20。[复测命令](DEVELOPMENT.md#cosyvoice-3-本机复测)支持按句核对。
- [x] 08c 三角色 CosyVoice 全量加速复测（2026-12-30） · 扩容 `CosyDecodeGraph.capacity=1536` 并优化后段分句（`16` 字），本机生成 `reference-dragon.wav`（8.00 s，Qwen3-TTS `sohee`，SenseVoice 98%）。21 组跨句对照等待 `0.02–0.08 ms`、零缺口；三角色各 20 句零回退（奶蛙 `1003 ms` 15/20、大肥鱼 `926 ms` 16/20、龙娘 `814 ms` 18/20）。
- [x] 6.1 声码器底噪裁剪与环境噪声防误打断（2026-12-30） · `trim_quiet_lead` 长首块改用 20 ms 窗 RMS `≥ 60.0`（保留 `60 ms` 起音、至少 `1 s` 缓冲、上限 `600 ms`），`trim_reference_pcm` 默认留白 `100/120 ms`（新增 `--trim-reference`）。重生成本机参考音（`reference-whale.wav` `10.18 s` 100%、`reference-dragon.wav` `5.72 s` 96%）后复测：奶蛙前导 `74.2 ms`（`15/20`）、大肥鱼 **`60.0 ms`** / P95 `73.0 ms`（**`19/20`**）、龙娘 **`103.0 ms`** / P95 `335.0 ms`（`17/20`），零缺口、18 组跨句等待 `0.02–0.10 ms`；`Endpoint` 新增 `NAIWA_BARGE_IN_MS=240` / `NAIWA_BARGE_IN_RMS=0.015` / `idle_onset_ms=120`，`AgentSession` 补齐纯标点 ASR 过滤与弃听状态恢复（`bridge` 235/235、`desktop` 17/17、`tools` 6/6、`build_checks` 3/3）。
- [x] 6.3 视线与眨眼联动（2026-12-30） · 原版 `whale.glb`/`dragon.glb` 及本地 `naiwa-animated*.glb` 虹膜高光拆至 `pupilL`/`pupilR` 并新增 `blinkLevel`（`blendLayer 2`）与 `gazeLevel`（`blendLayer 3`）控制层（44 段）；头显上线 `EyeGazeMotion`（30 Hz、自然眨眼 + 偶发双眨眼 + 视线跳转反射眨眼、基础片段抑制保护）与悬停视线目标，缺层精绘肖像优雅降级头部跟随；桌面 `Avatar.jsx` 接入悬停跟随并重建重启 `VRCompanion.exe`。Android 单测 `78/78`、`desktop` `17/17`、`tools` `6/6`、`check_portraits.mjs` 通过，真机 `PB3110MGL9260015B` 已原地升级并启动（PID `3873`），待佩戴真机复核视觉观感。
- [x] 跟随实验记录（2026-12-30，旧版整身转向已撤下） · `AvatarPanel` 升级为 `SpatialView` + `Entity.load` + `LookAtComponent.setViewerAsTarget()` + `SkeletonPoseComponent`（`PostSystemUpdate`），新增 `UserHeadFollow.kt`、`RigPlayer` 与「眼神头部跟随」开关（默认开启）。真机 `PB3110MGL9260015B` 亮屏实测确认 OS 6.3.3 不向客户端回传 `LookAt` 四元数，已移除冗余探针、将 `baseYaw` 移至内部 `holderEntity` 并首帧启用实体级 `LookAtComponent` + `Head` 骨微调。Android 单测 `84/84` 通过；真机 PID `13911` 正常输出 `Playing idle (33 clips)` 与 `Viewer LookAt active (headJoint=Head, baseYaw=0.0)`，零错误。
- [ ] 08c 音色核对 · 人工复听“大忙”等识别有偏差的词、句首句尾与环境噪声防误打断体感。

<a id="trial-600"></a>
## 2026-12-27 · 6.0.0 试用

**本次直接运行 Windows 客户端。** 概览同时显示“服务运行中”和“等待头显连接”。语音识别显示 SenseVoice，设置中合成引擎为 CosyVoice 3，语言模型为 `gemini-3.1-flash-lite`。本次只核对配置，未实听语音。

- 从概览进入角色页，依次切换大肥鱼、龙娘、奶蛙并恢复大肥鱼。当前本地模型中大肥鱼标注自动动作，龙娘标注静态展示。桌面预览切换不代表头显对话角色已改变。
- 从角色页进入迷你窗口，确认显示角色名和服务状态。点击“控制台”返回角色页。任务页显示“0 个执行中”，未发起真实电脑任务。
- **已修复并重建 EXE（待快捷方式复验）：桌面版无法识别本机 Codex。** 已新增只读 `HKCU` MSIX 注册表定位（仅查可信子路径 `app/resources/codex.exe` 等），严格校验 `--version` 退出码与版本号，并统一桌面检测状态；本机实测 `detect_codex()` 返回 `source: "store"`、`version: "0.180.0-alpha.5.1"`。已重建并重启 `VRCompanion.exe`（6.0.0.0），待通过桌面快捷方式复验与真实只读任务。
- **真机覆盖升级与启动核验（2026-12-27，未完成交互验收）：** `B3110`（Android 16 / OS `6.3.3`，USB）保留数据从 `5.3.0 (34)` 原地升级至 `6.0.0 (35)`（`e1f5723` Debug 包），`firstInstallTime`（`2026-12-12 14:16:11`）与 `RECORD_AUDIO` 授权保留，`lastUpdateTime` 更新为 `2026-12-27 16:20:11`；头显 Wi-Fi IP 为 `192.168.31.146`（与 PC 桥接 `192.168.31.114:8765` 同网段）。启动后 PID `10110` 加载 21 个动作片段并切换 `idle → cheer → idle`，无崩溃；`TOTAL PSS` `215,108 KB`（`TOTAL RSS` `471,866 KB`、`Graphics` `32,086 KB`）。静置桌面 15 秒 Spatial FPS 建议采样由初始 `90` 降至 `2`（`appFps` 为空，且工具缺摘要模板，结论 `SKIPPED`）；透视截图 `2560×1440` 有效非黑（头显朝向墙面/桌面，未看到前景应用窗口）。随后完成 **DeepSeek 大肥鱼** 升级并再次覆盖安装（`bd6eb2f`），真机 PID `10111` 正常加载 **33 个动作片段**（`NaiwaRig: Playing idle (33 clips)`），本机生成 `reference-whale.wav`（9.20 秒，SenseVoice 校验 100%）。Windows 控制中心同时已重建并支持三档电脑操作权限（`strict`/`workspace`/`full`，默认 `workspace`）。交互式 Q1 与 08c 语音验收仍待佩戴头显完成。
- **模拟器复测通过，默认显卡仍有兼容问题。** 本机改用 AMD 核显后，6.0.0 两次冷启动均返回 `COLD`，分别耗时 3348 和 1976 毫秒。空间截图确认奶蛙及“开始听指令”“打开面板”“退出”按钮可见。未验证按钮点击与双窗口联动。详见[复测步骤](DEVELOPMENT.md#pico-emulator-trial)。
- **模拟器仪器测试 3 项通过。** 动作状态和模拟任务联测用时 11.46 秒，验证中文格式化输出、原始输出、诊断流和取消状态。另两项验证本地合成图的缩放编码与动画资源时长。使用本地测试模型资源，未启动真实 Codex 任务。

| 场景 | 本次结果 | 下一次真机操作与通过条件 |
| --- | --- | --- |
| 升级与连接 | PICO 模拟器 6.3.1 新实例安装主包及测试包成功，系统读回 6.0.0（35），麦克风未授权。原 4.2.4 实例未覆盖。 | 保留旧数据覆盖安装，在同一局域网选择电脑。新设备在 Windows 核对指纹和六位配对码，勾选核对项并同意。确认两端显示已连接。 |
| 角色记忆 | G1 模拟设备验证了隔离、摘要分享与撤销。 | 用测试工作区给龙娘留一条虚构偏好，换大肥鱼确认不可见。分享摘要后只看到摘要，撤销后再次核对。 |
| 任务反馈 | G1 用模拟执行器验证审批、重连与防重复执行。 | 发起一次只读任务，在 Windows 审批。断开再连接，核对同一任务的进度和结果，确认没有重复执行。 |
| 对话体验 | 自动测试覆盖静默策略，听感与动作待验。 | 按 08c 分角色记录首声、打断和句尾杂音。开启免打扰后检查主动消息是否停止。 |

## 2026-12-26 · Neon 交付验收

**结论为部分通过，暂缓发布。** 本次检查 [12 个提交](https://github.com/WhiteChristmas/Space-Agent-Companion/compare/a18276f...018ad5a)，基线为 `018ad5a`。当时 5.4 至 6.0 为规划里程碑，当时构建标识为 5.3.0（34）。本记录只描述该提交，后续修复需附独立证据。

| 验收层次 | 结果 | 范围 |
| --- | --- | --- |
| [GitHub CI](https://github.com/WhiteChristmas/Space-Agent-Companion/actions/runs/51928287659) | 通过 | 原提交的 Windows 工作流 |
| 独立检出 | 212 项通过 | 桥接 142、Android 53、桌面 12、仓库 5。Windows EXE 和 Android Debug APK 构建成功 |
| 补充验证 | 3 组未通过 | 临时 Kotlin 测试、模拟桌面消息与匿名 SQLite、模拟拒绝审批。复现方式见下方，未计入 212 项 |
| 实机与发布 | 未验收 | 未连接头显、启用麦克风、调用付费模型、迁移用户库或替换运行中的程序 |

[现有 G1 测试](bridge/test_release_gate_g1.py)分开验证了本机 TLS 服务、记忆、任务日志、迁移和提醒策略。其中记忆测试直接传设备 ID，任务测试手工写入 PID 和批准记录。它们没有串起 Windows 页面、Android 客户端、审批和实际执行回执。

## 第一批 · 发布前必须修复

复验记录（2026-12-26）。01 见 `d9c7d4a`，02 见 `f442168`，03 见同次提交的 [任务日志测试](bridge/test_task_journal.py)。以下复现描述均针对原始基线。旧版任务表升级、拒绝后重连、首行输出保护、进程号复用、撤销最后一台设备后拒绝接续均已补测。真机验证仍未完成。

按下列顺序交付。每项先把复现步骤写成回归测试，再修复，实现与测试一起提交。只用模拟设备、临时目录和匿名数据。

### 01 · 重连后恢复语音（V1）

- [x] 在 [BridgeVoiceRepository.kt](app/src/main/java/com/example/picospatialdemo/pa7f3c912/data/repository/BridgeVoiceRepository.kt) 隔离每次连接的音频轮次。旧连接的迟到帧和关闭事件不得影响新连接。（已加 `AudioTurnGuard.reset()` 并按连接实例新建 `turnGuard`；`VoiceViewModelTest` 与 `BridgeHandshakeTest` 覆盖同连接拦截、手动重连、换电脑与旧连接迟到帧/关闭。）
- 复现时对同一个 `AudioTurnGuard` 依次调用 `onTurnStart(4, 1000000)`、`onInterrupt(4)`、`onTurnStart(1, 2000000)` 和 `acceptAudioChunk(3000000)`。实测返回 -1（丢弃）。[新会话](bridge/agent.py)从 1 重新编号，仓库对象却一直复用旧的拦截状态。
- 验收要求旧连接的第 4 轮被丢弃，新连接第 1 轮首帧返回 1 毫秒且只确认一次。同一连接内仍要拒绝旧轮次。覆盖手动断开、自动重连和换电脑。

### 02 · 桌面记忆与头显使用同一设备（M1、M2）

- [x] [记忆页](desktop/src.jsx)明确选择已配对设备，查询、编辑、暂停、分享预览、确认和撤销均携带相同设备与角色。[桌面桥接](bridge/desktop_host.py)校验归属，回包携带上下文。切换设备时清空旧预览并丢弃迟到回包。（已补 `test_desktop_memory_device.py` 与 `cli.test.mjs` 的 `matchesMemoryContext` 回归测试；暂停记忆同时屏蔽私有事实与收到的共享摘要。）
- 复现时用临时库调用 `Desktop.command`，按页面当前请求发送 `remember` 给 whale，再发 `share_confirm` 从 whale 到 dragon，不附 `deviceId`。桌面可见一条事实和一条摘要，指定已配对设备读取两者均为空。原因是默认写入空设备分区。
- 验收要求设备 A 的修改和分享下一轮生效，B 与另一个工作区始终不可见。撤销后目标角色下一轮读不到摘要。无设备时明确显示本机分区或禁用操作，不得自动合并历史数据。确认“暂停记忆”对收到的共享摘要是否生效，并用界面文案和测试固定语义。

### 03 · 审批记录与任务接续（C2、T1）

- [x] [任务执行](bridge/agent.py)按真实审批事件更新[日志](bridge/task_journal.py)。分别记录请求、批准和开始执行时间，拒绝、过期、审批前取消均不得留下批准时间。摘要只保存必要信息，避免直接持久化文件内容或命令输出。（`guarded_executor` 新增 `on_audit`，`task_journal` 新增 `requested_at` 与 `sanitize_journal_summary`。）
- 复现时用空临时库创建 AgentSession，让 `guarded_executor` 的审批回调返回拒绝，调用 `_tool("list_workspace_files", {})`。执行器调用次数为 0，日志状态为 error，但 `approvedAt` 和 `startedAt` 都有值。
- [x] 实际任务接入可核验的进程信息和继续入口。Windows 仅在进程号和创建时间都匹配时保留运行中状态。没有证据时显示无法核实。（`run_streaming_subprocess` / `execute_tool` 转发 `on_pid` 落库；桌面任务页接入 `continue_task` 仅准备需重新审批的继续上下文。）
- 验收覆盖允许、拒绝、超时、取消、断线、重启。一个任务一条记录，旧任务不得自动复跑，继续需新审批，拒绝后执行器调用次数为 0。

## 第二批 · 补齐接入与测量

| 顺序 | 工作项 | 完成条件 |
| --- | --- | --- |
| 04 | P1、P2 可信重连 | [x] 头显和服务限制明文连接，未保存凭据的新地址需重新配对。按电脑 ID 和证书指纹共同校验历史任务。见 [Android 回归](app/src/test/java/com/example/picospatialdemo/pa7f3c912/VoiceViewModelTest.kt) 和 [桥接测试](bridge/test_trusted_reconnect.py)。换网、指纹展示和单设备撤销仍需真机验收。 |
| 05 | A1 主动提醒 | [x] [会话](bridge/agent.py)接入静默文字提醒和一小时暂停。显式预约与本地伸展独立。已补[双设备、跨午夜、重启和静默测试](bridge/test_proactive.py)。待真机检查 PICO 窗口焦点、勿扰、通话与 25 分钟计时。 |
| 06 | A2 动作能力 | [x] 新头显按实际加载的片段上报能力，旧客户端保留原有默认行为。已测[角色切换与字幕](bridge/test_agent.py)、[打断与任务结果](bridge/test_auto_behavior.py)、空列表到可动模型的恢复及过期回报。未真机注入模型加载失败或验证播放效果。 |
| 07 | V2 角色音色 | [x] [三角色测试](bridge/test_character_voices.py)覆盖夸奖、挫折、闲聊、工具失败各三轮，同一会话交替核对模拟语音、图片多句朗读和失败提示。已验证角色参数、口头禅隔离、[常驻进程请求](bridge/test_local_voice.py)和缺失参考音频时的本地回退。未实测 GPU 音色或真人听感。 |
| 08 | V1 延迟 | [离线基准](bridge/voice_bench.py)使用模拟数据。已接入音轨进度，扬声器出声时间仍需实测。用同一组 20 句分别报告冷启动、热启动和打断恢复的中位数与 P95。热启动端到端中位数目标 ≤3 秒。 |

### 08 的交付顺序

- [x] **08a 记录播放起点**（软件估计，见[采集口径](DEVELOPMENT.md#头显播放计时)）。在 [VoiceAudioEngine.kt](app/src/main/java/com/example/picospatialdemo/pa7f3c912/platform/VoiceAudioEngine.kt) 区分收到音频、写入成功和播放进度。首段静音不计作有效语音。每轮最多确认一次，旧连接、打断和清空缓冲后的回调不能算入新轮次。
- [x] **08b 验证统计**。[设备报告](DEVELOPMENT.md#生成延迟报告)按连接与轮次合并计时，分列未登记句子和失败原因。[桥接测试](bridge/test_voice_bench.py)覆盖缺失、断线重连、重复回执和来源隔离。首段静音、分段写入与回绕见 08a。已用模拟事件验证导入，尚无真机报告。
- [ ] **08c 设备测量**。按[路线图](ROADMAP.md)的口径跑三组固定句集，记录设备、网络、引擎、角色、预热状态及是否回退。对照首包与播放起点，定位主要耗时。等待设备时可继续 G1。

## 第三批 · G1 与 Q1 签收

- [x] **G1a 配对与记忆**。[回环联调](bridge/test_release_gate_g1.py)覆盖两台模拟头显、三个角色、两个工作区。已复现并修复撤销后历史回复仍带入摘要的问题。验证预览、确认、暂停、恢复、遗忘和单设备撤销。桌面命令直接进入消息处理器，未测界面。
- [x] **G1b 任务审批与断线接续**。[双设备回环测试](bridge/test_release_gate_g1.py)验证首条状态为等待确认，拒绝后执行 0 次，批准后断线重连、重复恢复仍只执行 1 次。另一设备无法接管、取消或读取日志。使用模拟执行器，未启动真实 Codex CLI。
- [x] **G1c 静默与恢复**。[双设备模拟](bridge/test_release_gate_g1.py)已串联匿名库迁移、默认静默、暂停后重启、恢复后仅一次文字提醒和回滚。[备份测试](bridge/test_memory_migration.py)覆盖重复迁移与无效备份。未操作用户数据库或真机。
- [x] **Q1 本地检查**。[干净构建核对](ASSETS.md#干净构建核对)通过。已将[版本和资源检查](tools/check_build_outputs.py)接入 CI，覆盖本地肖像改名、额外参考音频、配置和数据库文件。仅核对调试构建，分发条件待确认。
- [x] **08c 与 Q1 验收准备**。[本地验收工具](bridge/acceptance.py)生成环境、性能、语音与体验记录。[用例](bridge/test_acceptance.py)核对缺失样本、回退、无效输入及敏感字段排除。见[填写步骤](DEVELOPMENT.md#生成设备验收记录)。尚未采集真机数据。
- [x] **08c 计时采集简化**。提供默认关闭的本地计时导出（`bridge/timing_export.py` 与设置页「08c 语音计时导出」），按场景和句子编号关联计时，使用临时代号（`c1`、`c2`），严格排除设备标识、地址、文本与音频。[test_timing_export.py](bridge/test_timing_export.py) 覆盖断线、回退、取消与重复事件，导出 JSONL 可直接用于 `voice_bench.device_report()` 与 `acceptance.render()`。
- [ ] **Q1 真机验收**。安排设备窗口后验证 Windows 托盘配对、PICO 升级保留配置、Wi-Fi 切换、三角色、字幕、静音、打断、迷你工作室和工具拒绝。记录设备型号、系统、提交、构建号、帧耗时、峰值内存与脱敏结果。检查可分发资源和版本号。
- [ ] 每项完成时在此勾选并附提交、测试及剩余限制，同步路线图和版本记录。模拟结果不得代替真机记录。
