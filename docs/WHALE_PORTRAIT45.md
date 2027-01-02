# 大肥鱼 V45 近景表情

## 从原画到 V45

参照本机 `build/portraits/v40/reference-face.png`，固定问候动作 `tailGreeting` 第 31 帧、水平转角 0.24 弧度。V40 瞳孔下方是一大片浅蓝，放大后上唇边缘有锯齿，舌面与口腔内壁颜色接近。V45 先修眼神与嘴形，再看颊颏和肤色。原画与模型的头部角度、发型覆盖范围仍有差异。

| 部位 | [制作工序](../tools/whale_portrait45.py) | 目测重点 |
|---|---|---|
| 虹膜 | 在现有 256 × 256 画布上重画上眼睑阴影、蓝紫过渡、下缘水蓝反光和三处大小不同的亮点 | 远处能看清视线，近处暗部和瞳孔可区分。高光随眼球转动，未做动态光源追踪 |
| 外眼睑与颊颏 | 轻抬外侧睫毛，放缓下巴两侧转折，描边随皮肤移动 | 闭眼、斜视、侧面微笑时眼尾完整，下颏没有双线 |
| 皮肤与口腔 | 沿用 512 × 512 脸部坐标，放宽腮红渐变，缩小鼻尖暗点。分开处理舌面亮部和口腔内壁阴影 | 看清嘴角与牙齿，避免嘴唇外圈出现过重色块 |
| 张口和微笑 | 只修正唇片 `EA_aa` 与 `EA_happy_mouth` 的竖向增量，逐渐衰减到嘴角和接缝 | 张口加笑时上唇保持弧线，讲话后能恢复自然闭合 |

## 独立回退

在 Blender 母版副本中修改下列控件后重新导出。颜色、上唇开关在导出时生效，检查最终 GLB 时要重新加载。保留 V39 的口腔深度和各项表情。

| 位置 | 操作 |
|---|---|
| 头部形态键 | 静音 `V45 Soft chin and lashes` 或将其权重设为 0 |
| 头部对象自定义属性 | 关闭 `V45 Upper lip`，用原版的张口和微笑增量 |
| `WhaleIris` 材质 | 关闭 `V45 Portrait paint`，恢复旧虹膜 |
| `WhaleFace` 材质 | 关闭同名开关，恢复脸部贴图和眼睑、嘴唇、口腔内壁、舌面的旧顶点色 |

旧画布保存在对应材质的 `V45 Previous paint`。在 V40 副本中关闭四项调整后，复核涉及的模型缓冲均与原版逐字节一致。导出记录中的版本和检查结果会随版本更新。

## 两类相交分开检查

制作管线回读 GLB 后，`review.json` 的 `contacts.v45.lipPairs` 记录唇片自身的非相邻三角面对数。先按静止位置把共享顶点的面排除，位置四舍五入到 1 微米，再对变形后的三角面做相交检查。下面是 V40 与 V45 的比较。V45 从 V44 继续制作，最终两档交付文件均用[同一脚本](../tools/check_whale_45.py)回读。

| 姿态 | V40 | V45 两端 |
|---|---:|---:|
| 静止 | 12 | 12 |
| 问候近似权重，张口 0.85、微笑 0.74 | 62 | 5 |
| 张口和微笑都为 1 | 65 | 12 |
| 两项分别从 0 到 1，步长 0.1，121 个组合中的峰值 | 71 | 14 |

**嘴角仍有局部自交。** 上表按面片对计数，不代表可见穿模帧数。另看 `contacts.v39.mouth`，其中 873 个样本检查唇片、下半脸分别与内壁、牙齿和舌面的交叉。两档文件该项均为零，也通过了各 99 组说话加眨眼的断面和描边检查。各 900 个睁眼采样未见虹膜或眼白越界。

V45 保留眼球网格、两根眼骨、23 个表情的名称与顺序、48 个唇边接缝顶点和动画采样。两项修正各涉及 824 个唇片顶点，包含拆点。脸部工序保留 V41 至 V44 的手、身体、裙摆与鲸尾调整。佩戴时还要验证双眼焦点、斜视、牙齿边缘和说话时的连续性。

在仓库根目录复查已导出的文件，`$blender` 指向本机 Blender 可执行文件。完整说明见[口腔检查](WHALE_FACE39.md)和[材质复看](WHALE_FINISH.md)。

```powershell
& $blender -b --factory-startup --python-exit-code 1 -P tools/check_whale_face39.py -- build/portraits/v45/desktop/whale-desktop.glb
& $blender -b --factory-startup --python-exit-code 1 -P tools/check_whale_face39.py -- build/portraits/v45/headset/whale-portrait.glb
node tools/check_whale_finish34.mjs build/portraits/v45/desktop/whale-desktop.glb
node tools/check_whale_finish34.mjs build/portraits/v45/headset/whale-portrait.glb
```
