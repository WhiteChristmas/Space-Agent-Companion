<p align="center">
  <img src="docs/images/naiwa.png" width="112" alt="奶蛙戴着银黑色头显">
</p>
<h1 align="center">Space Agent Companion</h1>
<p align="center">
  在 PICO 里与奶蛙、大肥鱼、龙娘对话，让电脑上的 Codex 执行任务并实时查看进度。<br>
  Talk to your 3D companion in VR and supervise Codex tasks from your headset or Windows desktop.
</p>

<p align="center">
  <a href="#quick-start">🚀 快速开始</a> ·
  <a href="#features">✨ 核心能力</a> ·
  <a href="#architecture">🧩 架构</a> ·
  <a href="#windows-control-center">🖥️ 电脑端</a> ·
  <a href="#watching-codex">⌨️ Codex CLI</a> ·
  <a href="#voice-studio">🎙️ 语音工作室</a> ·
  <a href="#character-gallery">🎨 角色图鉴</a>
</p>
<p align="center">
  <a href="ROADMAP.md">路线图</a> ·
  <a href="TASKS.md">开发任务书</a> ·
  <a href="DEVELOPMENT.md">开发手册</a> ·
  <a href="docs/USABILITY.md">体验审查</a> ·
  <a href="CONTRIBUTING.md">协作</a> ·
  <a href="CHANGELOG.md">版本记录</a> ·
  <a href="SECURITY.md">安全边界</a> ·
  <a href="ASSETS.md">资源说明</a>
</p>

> **6.0.0 · 开发版**（构建号 `35`）：PICO 头显、Windows 控制中心与本地桥接已统一版本。当前进度与待验项目见 [ROADMAP.md](ROADMAP.md) 与 [TASKS.md](TASKS.md#trial-600)。

![Space Agent Companion 6.0.0 Windows 控制中心预览，显示已连接头显、下一步引导、TLS 地址与指纹、Codex 实时任务和服务组件](docs/images/overview-6.png)

*上图为 6.0.0 桌面界面演示：使用仓库公开原版 `whale.glb` 模型与 RFC-5737 文档示例地址（`192.0.2.10` / `192.0.2.20`），不包含任何私有形象、个人路径或真实任务记录。*

<a id="features"></a>
## 核心能力

| 领域 | 能力概览 |
| --- | --- |
| 🥽 **空间双窗口** | 透明 `Volumetric` 角色舞台（`540×680×400` dp，头顶字幕与底部 3 键 dock）+ 独立 `Planar` 控制台（`760×620` dp），全部基于 SpatialUI 与 `PicoTheme`。 |
| 🎙️ **低延迟双向语音** | `16 kHz` 采集（带 AEC）+ `24 kHz` 播放，支持随时打断；按连接隔离音频轮次避免重连丢音；三角色具备独立音色参数与参考音频配置。 |
| 🔐 **配对与逐次审批** | 局域网默认启用 TLS 1.2+（`wss://`），首次连接经 6 位配对码与证书指纹确认（DPAPI / Android Keystore 保存）；所有电脑工具仍须逐次审批。 |
| 💻 **Codex CLI 监控与接续** | 自动识别商店版 `OpenAI.Codex`、`PATH`、`npm` 与 `CODEX_PATH`；实时查看格式化输出、原始 JSONL 和 `stderr`；断线按任务 ID 恢复，重启区分已完成/运行中/无法核实且绝不自动复跑。 |
| 🧠 **分角色记忆与边界** | 按「工作区 × 已配对设备 × 角色」三轴隔离；跨角色分享须先预览脱敏摘要并支持撤销；「暂停记忆」同时屏蔽私有事实与收到的共享摘要；主动提醒默认关闭且遵守安静时段与每日上限。 |
| 🎭 **自动动作与空间照片** | 根据语气、活动和任务状态自动选择不重复动作，静态模型保留状态与字幕反馈；可选相册图片在端侧缩放分析亮度，不申请摄像头权限。 |

> [!IMPORTANT]
> 请仅在可信专用局域网中使用本服务。首次配对和工具审批必须在 Windows 控制中心完成；旧版匿名 SQLite 记忆不会自动归属给新配对头显，迁移前请保留原库备份。详情见 [SECURITY.md](SECURITY.md) 与 [TASKS.md](TASKS.md)。

<a id="architecture"></a>
## 架构

![PICO connects to the Windows agent over WebSocket. The desktop uses local IPC. The agent coordinates speech, models, SQLite memory and PC tools.](docs/images/architecture.svg)

- **PICO 头显端（`app/`）**：Kotlin + PICO Spatial SDK / SpatialUI，负责 3D 角色渲染、双向 PCM 音频、证书指纹校验、配对凭据存储（Android Keystore）与按需 CLI 查看。
- **PC 桥接层（`bridge/`）**：Python 3.11 + WebSocket（默认 `wss://`），协调本地 SenseVoice/Silero VAD、LLM 路由、角色音色合成、SQLite 隔离记忆、任务日志和受审批保护的电脑工具。
- **Windows 控制中心（`desktop/`）**：.NET Framework 4.8 + WebView2 托盘宿主与 React/Three.js 界面，通过私有进程管道管理服务、配对确认、逐次审批、记忆管理与实时 Codex CLI 监控。

<a id="quick-start"></a>
<a id="setup--run"></a>
## 快速开始

### 1. 准备并启动电脑端

安装 `uv`、Python 3.11、Node.js 22，以及（可选）本地语音识别模型：

```powershell
cd bridge
if (!(Test-Path .env)) { Copy-Item .env.example .env }
uv run python setup_models.py
```

构建并启动 **Windows 控制中心**（推荐，含配对与工具审批界面）：

```powershell
powershell -ExecutionPolicy Bypass -File desktop\build.ps1
.\desktop\build\VRCompanion.exe
```

> 控制中心默认在首选私有 IPv4 地址的 `8765` 端口监听，并经 mDNS 广播 `_vrcompanion._tcp.local.`（`VR_DISCOVERY=0` 可关闭）。请勿同时启动 `start-vr-agent.cmd`（无审批界面的命令行入口仅允许本机回环工具调用）。

### 2. 构建并安装 PICO 应用

设置 JDK 21 环境变量后编译测试并安装到头显（`--replace` 保留本地配置与数据）：

```powershell
.\gradlew.bat testDebugUnitTest assembleDebug
pico-cli app install app\build\outputs\apk\debug\app-debug.apk --replace
pico-cli app launch com.example.picospatialdemo.pa7f3c912
```

### 3. 首次连接与自检

1. 确认头显与电脑处于同一可信局域网；在头显连接设置中选择发现到的电脑或填入概览显示的 `wss://` 地址。
2. 首次连接时，在 Windows 顶部卡片核对 **6 位配对码** 与 **电脑指纹**，勾选核对后同意配对。
3. **连接自检**：先发「现在几点了？」验证基础连接（该指令仅测试本地时间工具，不创建 Codex 作业）。
4. **任务验证**：确认「设置 → Codex CLI」显示可用版本后，可试「只读 README，概括项目用途，不修改文件」，在 Windows 顶部卡片审批并在 **Codex CLI** 页查看实时输出。

> 排查 Codex 检测、干净检出完整检查、PICO 6.3.1 双显卡模拟器掉线（AMD 核显启动参数）以及真机验收表，请查看 [DEVELOPMENT.md](DEVELOPMENT.md)。

<a id="windows-control-center"></a>
## Windows 控制中心

<img align="right" src="docs/images/mini.png" width="160" alt="迷你窗口中的奶蛙和头显连接状态">

- **清晰的连接引导**：概览根据当前状态给出单一明确下一步（未启动、启动中、本机回环预览警示、待核对配对码、等待连接、待审批操作、已连接）。
- **逐次电脑操作审批**：所有文件读写、目录查看、命令、应用打开、扩展与 Codex 任务都须在顶部卡片核对来源设备、工作区和完整参数后「允许一次」；60 秒未确认或断线自动拒绝。
- **Codex CLI 自动检测**：统一查询 `CODEX_PATH`、`PATH`、微软商店 `OpenAI.Codex_*` 安装包可信子路径与全局 `npm`；仅执行 `--version` 并严格校验退出码与语义化版本号。显式 `CODEX_PATH` 无效时直接报错，不静默回退。
- **角色预览与头显分离**：在「角色」页切换仅改变**电脑本地预览**，不影响头显当前对话角色、音色或记忆；打开「迷你窗口」可置顶显示当前角色与任务摘要。
- **有边界的主动陪伴**：在「设置 → 主动陪伴边界」控制开关（默认关闭）、跨午夜安静时段、每日上限与 30 分钟/1 小时稍后提醒；专注、勿扰、通话、对话中或已拒绝时不插话。

<br clear="all">

<a id="watching-codex"></a>
## Codex CLI 监控

![Codex CLI 显示示例任务的 Git 状态、测试命令、五项测试结果和退出码](docs/images/cli.png)

*点击概览/任务中的 Codex 记录，或切到 **Codex CLI** 页即可实时跟随当前子进程。*

- **三种流视图**：默认格式化视图（命令、文件变更、退出码）、原始 JSONL 与 `stderr`，支持筛选、复制与暂停/跟随最新；单行超过 8 MiB 会跳过并提示。
- **可解释的任务状态**：统一区分 `awaiting_approval`（等待确认）、`running`（执行中）、`cancelling`（正在停止）、`cancelled`（已停止）、`denied`（已拒绝）、`expired`（审批超时）、`error`（执行失败）、`unknown` / `unverifiable`（无法核实）。
- **断线恢复与跨天接续**：临时断网时任务在原进程继续执行，头显重连并核验宿主身份后按任务 ID 取回日志与终态，绝不重发指令。服务重启后依据进程身份将失联任务标为 `unverifiable` 并保留最后证据；继续执行前必须在头显重新发起并重新审批。
- **离线调试夹具**：无需真实模型或 Codex 即可运行 `uv run --project bridge python bridge/console_fixture.py` 验证终端流与取消路径（见 [DEVELOPMENT.md](DEVELOPMENT.md#pico-emulator-trial)）。

<a id="voice-studio"></a>
## 语音工作室

在 **设置 → 语音工作室**（Agent 或 Local 模式）可试听并切换当前会话的合成引擎。

| 引擎 | 说明 |
| --- | --- |
| **Windows** | 使用系统语音并叠加各角色音高/共振峰效果，无需显卡。 |
| **Qwen3-TTS** | 0.6B CustomVoice 模型，支持预设音色，播放当前句时预合成下一句。 |
| **CosyVoice 3** | 基于本地参考音频流式生成；支持首句流式起播与启动静默预热（`NAIWA_KEEP_WARM=0` 可改按需加载）。 |

可选 GPU 引擎安装（Windows x64 + CUDA 12.8 兼容 NVIDIA 显卡）：

```powershell
uv run --project bridge python bridge/setup_models.py
uv run --project bridge python bridge/setup_voice.py qwen cosy
```

（可用 `--source modelscope` 切换镜像；`--check-only` 仅复验不下载。）

各角色参考音频位于被 Git 忽略的 `bridge/models/voices/`：

| 角色 | WAV | 逐字稿 | 缺少参考音频时 |
| --- | --- | --- | --- |
| 奶蛙 | `reference.wav` | `reference.txt` | 使用仓库自带合成口头禅 |
| DeepSeek 大肥鱼 | `reference-whale.wav` | `reference-whale.txt` | 回退至 Windows 大肥鱼音色参数 |
| GPT 龙娘 | `reference-dragon.wav` | `reference-dragon.txt` | 回退至 Windows 龙娘音色参数 |

参考实测（RTX 5070 Laptop GPU，单句本地合成，不含大模型/网络/头显播放）：

| 引擎 | 冷启动首音 | 热启动首音 | 热启动总耗时 | 音频时长 | 峰值显存 |
| --- | ---: | ---: | ---: | ---: | ---: |
| CosyVoice 3 | 35.97 s | 2.22 s | 4.39 s | 4.52 s | 4,955 MiB |
| Qwen3-TTS | 36.22 s | 11.56 s | 11.56 s | 5.04 s | 2,213 MiB |

> 端到端头显语音延迟（冷启动 / 热启动 / 打断恢复 20 句基准）的采集与报告方法见 [DEVELOPMENT.md](DEVELOPMENT.md#生成延迟报告)。

<a id="character-gallery"></a>
## 角色与空间体验

| 原装 · Classic | 绒帽 · Beanie | 耳机 · Headphones |
| :---: | :---: | :---: |
| ![奶蛙原装模型](docs/images/look-0.png) | ![奶蛙戴绒帽站在迷你工作室里](docs/images/look-4.png) | ![奶蛙戴耳机站在迷你工作室里](docs/images/look-5.png) |

- **三位角色**：默认 **奶蛙**（支持原装/绒帽/耳机装扮与迷你工作室开关），以及 **DeepSeek 大肥鱼**、**GPT 龙娘**。仓库内置全部原版可动模型（可用 `uv run --project bridge python tools/animate_naiwa.py whale` / `dragon` 重建）；可选本地肖像与署名要求见 [ASSETS.md](ASSETS.md)。
- **自动动作与静态保护**：有可用动作的角色按语气、活动与任务结果自动选择不连续重复的动作，打断时回到聆听。头显按实际加载片段上报能力；静态模型（如可选白龙娘）严格不调用动画，仍保留聆听/思考/回复状态与字幕，切换时清空历史不继承前角色动作。
- **空间互动与照片**：随 PICO 体容器视向调整朝向（无眼动追踪），支持拖拽定位、双击回中与长按抱抱；「空间」页支持手动选取相册图片并在端侧完成亮度分析（无摄像头权限），确认目的地后才发送至配置了视觉能力的模型。
- **语音与快捷指令**：可尝试「挥挥手」「跳个舞」「先敬礼，然后鼓掌两次，最后鞠躬」「查看记忆」「暂停记忆」「下次提醒我…」「先别打扰」（暂停主动提醒 1 小时）。可选本地唤醒词：`NAIWA_WAKE_WORD=奶蛙奶蛙`。

## 运行模式与常用命令

| `NAIWA_MODE` | 说明 |
| --- | --- |
| `agent`（默认） | SenseVoice + Silero VAD、Gemini 或 Chat Completions 接口、SQLite 隔离记忆与受审批工具。未配置模型时仍支持本地指令。 |
| `local` | 忽略云端密钥与模型地址，仅使用本地指令（Windows 语音或 `NAIWA_TTS=off`）。 |
| `live` | 可选 Gemini Live 模式（需 Gemini Key，绕过本地指令与记忆管线）。 |

```powershell
# 仓库一致性与私有资源检查
node --test tools/project.test.mjs
# 桥接全量单元测试
uv run --project bridge --frozen --python 3.11 python -m unittest discover -s bridge -q
# 桌面逻辑单测与 UI 打包
node --test desktop/cli.test.mjs
npm.cmd --prefix desktop run build
# Android 单测与调试包
.\gradlew.bat testDebugUnitTest assembleDebug
```

完整洁净检出检查、构建产物校验与历史变更记录见 [DEVELOPMENT.md](DEVELOPMENT.md)、[CHANGELOG.md](CHANGELOG.md) 与 [CONTRIBUTING.md](CONTRIBUTING.md)。
