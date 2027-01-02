# 大肥鱼连续动作复看

对应[角色计划 V32](WHALE_PLAN.md#acting)及 V36 起身调整。[离线检查](../tools/check_whale_interruptions.mjs)用 Three.js 加载本地交付 GLB，分别测「招手中转倾听再回答」和「跪坐时被触碰再起身」。桌面档和头显档都走桌面动作逻辑，结果可以比较两份模型。头显上的触碰命中、播放延迟、真实帧时和双眼观感仍需单独验收。

## 运行与保存

在仓库根目录运行。使用已安装的 `desktop/node_modules` 中的 Three.js，生成复看页还会使用同目录的 esbuild。输入必须是本机已有的私有交付档。脚本无需启动客户端、联网、连接设备或录音。

```powershell
node tools/check_whale_interruptions.mjs build/portraits/v35/desktop/whale-desktop.glb
node tools/check_whale_interruptions.mjs build/portraits/v35/headset/whale-portrait.glb
node tools/check_whale_exit.mjs build/portraits/v35/desktop/whale-desktop.glb
node tools/check_whale_exit.mjs build/portraits/v35/headset/whale-portrait.glb
```

若需要留档，在同一版本的私有目录中分别生成 JSON 和可直接打开的离线页面。切换版本时修改第一行。PowerShell 7 可直接使用以下命令。

```powershell
$dir = "build/portraits/v35"
foreach ($asset in "desktop/whale-desktop", "headset/whale-portrait") {
    $out = "$dir/$asset-interruptions"
    node tools/check_whale_interruptions.mjs "$dir/$asset.glb" --html "$out.html" --json > "$out.json"
    if ($LASTEXITCODE -ne 0) { throw "请检查 $out.json 和终端错误" }
}
```

**离线页内含完整私有模型。** 输出路径限于现有 `build/portraits/` 子目录，禁止上传、提交或公开分享。双击打开后无需本地服务器。修改 GLB 或桌面动作实现后应重新生成。若只需数值，省略 `--html` 即可。

## 如何复看

1. 用默认组合和 1× 速度看完整动作。招手开始后约 0.4、1.2、2.0 秒分别打断，对应抬手、停留、收手。倾听 0.8 秒后回答。检查肩膀先放松，手腕跟着落下，倾听及时开始。
2. 先看跪坐 3、5、7 秒，再看刚坐稳和即将离开坐姿时的 2.5、2.55、7.45、7.5 秒。待机 2.2 秒后角色自动跪坐。轻触经过 `WhaleTouches` 判定，沿坐姿片段回到站立后才挥手。检查手先离开围裙，再起身，双脚回到原位。
3. 切到 0.25×，从「打断首帧」逐帧前后看。切换正面、斜侧和侧面，留意袖口、发梢、掌根、肩膀和脚踝。时间条以打断第一帧为 0。切换过渡方式保留当前帧，方便比较。
4. 记录模型版本、档位、情境、机位、帧号和看到的问题。优先复看 `peakFrame` 和 `reverseFrame` 前后两三帧。页面固定每秒 30 个动作采样，四分之一速只改变播放速度。72 Hz 报告的偏移帧号乘以 30/72 后再对照页面，细微差异来自采样步长。

## 报告与失败条件

每档 3 个招手阶段和 11 个坐姿时点，按 30、72 Hz 和 3 种过渡回放，共 84 行。坐姿打断点为 2.5、2.55、2.75、3、4、5、6、7、7.25、7.45、7.5 秒。遇到 2.55 秒等非整帧时点，播放器在坐姿片段开头提前调整第一步的长度，确保触碰前后连续等间隔采样。

JSON 中 `profile` 和 `remaster` 来自 GLB，`rows` 为各次回放，`issues` 为组合模式的超限项。动作缺失、提前结束、顺序错误、接手首帧权重为零、起身超时或指标越界均返回非零。加载或播放失败可能无法生成完整 JSON，这种情况应查终端错误并标记待验。

| 模式 | 实际处理 |
|---|---|
| `combined` | 使用[桌面切换时长](../desktop/whaleBehavior.mjs)及[上身惯性](../desktop/dynamics.mjs)，执行回归门槛 |
| `fade` | 关闭上身惯性，保留淡入淡出 |
| `inertia` | 直接切换动画，保留上身惯性 |

三种模式都保留头发与衣摆响应。检查器按照 [Avatar.jsx](../desktop/Avatar.jsx) 的还原、起身、混合、叠加和惯性顺序播放。场景使用正前方视线，无拖拽。只模拟一次按下和松开，未覆盖浏览器事件分发和真实用户操作。

数值使用模型原始米制世界坐标，不施加窗口缩放。肩、腕、踝分别采样双侧 `shoulder`、`hand`、`foot` 骨骼，报告每项最坏值。下表给出 V36 的回归预算，双值依次对应 30 和 72 Hz。这些预算用于发现既有动作退化，不能单独证明动作自然。

| 指标 | 招手中转倾听再回答 | 跪坐时被触碰再起身 |
|---|---|---|
| `shoulderDegS`、`wristDegS` · 打断后世界转角峰值，度/秒 | 肩 ≤ 70，腕 ≤ 700 | 肩 ≤ 70，腕 ≤ 1675 / 1810 |
| `stepMm` · 打断后肩腕单帧最大位移 | ≤ 120 / 55 mm | ≤ 194 / 93 mm |
| `requestMm` · 收到请求后第一帧的最大位移 | 计入首帧检查 | ≤ 5 mm |
| `firstMm` · 请求和每次后续交接首帧的最大位移 | ≤ 55 / 20 mm | ≤ 24 / 12 mm |
| `residualMm` · 交接首帧相对上一帧的位移向量变化量 | ≤ 38 / 10 mm | ≤ 40 / 11 mm |
| `shoulderDropMm` · 肩部单帧最大下降量 | 记录 | ≤ 19 / 10 mm |
| `shoulderTurnMm` · 肩部由升转降时两帧中较短的竖直位移 | 记录 | ≤ 4 / 2 mm |
| `reverseMm` · 肩、腕、踝全段反向运动 | 记录 | ≤ 7 / 2 mm |
| `ankleStepMm` · 脚踝单帧最大位移 | 记录 | ≤ 60 / 45 mm |
| `ankleMm` · 相对待机落点的三维踝偏移 | 从招手开始 ≤ 4 mm | 起身结束至挥手期间 ≤ 1 mm |
| `liftMmS` 或 `exitMs` | 打断前右腕竖直速度，抬手 > 300、停留绝对值 < 300、收手 < −300 mm/s | 起身需多于 1 帧，在 350 ms 向上取整至整帧内完成 |

相邻两帧位移向量夹角大于 135° 时，取两段中较短的距离，再汇总最大值为 `reverseMm`。`reverseJoint` 和 `reverseFrame` 给出复看位置。肩在前移时也可能突然下落，因此同时检查竖直方向的转折和下降量。

## V36 起身复测

V36 调整了桌面与头显共用的起身节奏，保留原骨骼轨迹。起步速度按时间的三次方增加。手腕翻转时减速，肩部在接近站直时放缓回落。总起身时间小于 345 毫秒。按帧检查时，30 Hz 和 72 Hz 的结束时点分别向上取整到第 11 和第 25 个采样。

对同一批 V35 桌面档与头显档，在相同 11 个坐姿时点比较新旧曲线。下表记录组合模式的最差值，两档四舍五入后相同。

| 指标 | 30 Hz 旧 → 新 | 72 Hz 旧 → 新 |
|---|---|---|
| 肩部由升转降的竖直位移 | 14.45 → 2.31 mm | 5.19 → 1.25 mm |
| 肩部单帧下降 | 20.54 → 17.32 mm | 11.77 → 8.35 mm |
| 手腕角速度 | 1901 → 1608 °/s | 2084 → 1741 °/s |
| 肩腕单帧位移 | 224.31 → 190.51 mm | 104.29 → 87.17 mm |
| 交接首帧位移 | 48.31 → 19.10 mm | 12.98 → 8.81 mm |

仍要目测原动作中肩部越过站姿高度再落回的幅度。加速其他阶段会增加裙尾位移，需配合[起身检查](../tools/check_whale_exit.mjs)。V35 两档的裙摆峰值为 177.58 / 75.76 mm，尾部为 175.21 / 75.00 mm，均低于原 180 / 78 mm 上限。2.5、2.55、7.45、7.5 秒的首帧额外要求裙摆低于 2 mm、尾部低于 1 mm。鞋底与布料接触仍按[角色计划](WHALE_PLAN.md)另验。
