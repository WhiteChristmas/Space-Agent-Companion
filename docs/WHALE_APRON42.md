# V42 围裙与内衬

V40 沿用的站姿围裙比完全展开时短 63 毫米。正面的花边与布片分别蒙皮，在起坐期间会挤到一起。[V42 修形](../tools/whale_apron42.py)只编辑 V41 母版中 `Outer skirt` 的 `V31 Standing apron` 形态键，保留原有裙长、内衬、权重、骨骼、动画和手指握姿。

## 制作方法

1. 在 Blender 5.3.1 回读上版 GLB。以半帧为步长，检查 `sitSeiza` 第 0–44、196–240 帧。每个姿态都比较实际围裙和同姿态下完全展开的围裙，后者把 `ApronEase` 权重设为 1。
2. 排除共用边角的三角面，按面编号匹配相交对。V40 直接回读时，有 61 组不同的面配对新增相交。按每次采样分别计数，合计 257 对次。同一组面在两个姿态相交会计为两次。
3. 沿相交面的分离方向求出位移，通过各姿态的蒙皮矩阵反推站姿修正量。相同位置的 UV 切缝一同移动。最终保存 187 个顶点的局部位移，最大 1.089 毫米。表中单位为微米，顶点编号对应 V23 外裙的 8,589 个点。更换拓扑时需要重新拟合。
4. [服装导出流程](../tools/whale_wardrobe.py)读取母版上的修形，[裙摆导出](../tools/whale_drape.py)把反向位移和法线差写入 `ApronEase`。围裙展开后恢复原有布片，落座仍由 `SeatedDrape` 控制。保留原来的两个形态键和两层网格。

## 复测

按[角色制作手册](../CHARACTER_ART.md)准备本机母版。已有 V42 母版时跳过创建，避免覆盖人工编辑。

```powershell
$blender = "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe"
if (-not (Test-Path "art-local/whale/v42/whale-v42.blend")) {
    & $blender -b --factory-startup --python-exit-code 1 -P tools/whale_wardrobe.py -- --v42 create
}
& $blender -b --factory-startup --python-exit-code 1 -P tools/whale_wardrobe.py -- --v42 candidate
$model = "build/portraits/v42/whale-v42.glb"
& $blender -b --factory-startup --python-exit-code 1 -P tools/check_whale_silhouette.py -- $model
node tools/check_whale_exit.mjs $model
```

## 离线结果

用 V41 的隔离母版执行创建和导出，再独立导入生成的 GLB。对照 `review.json` 中的 `contacts.v42` 和 `silhouette-review.json` 中的 `apron`。两条路径都应通过，动作切换后未绑定动画曲线的骨骼可能出现微小数值差异。第 16、40、200、224 帧的缝边对此尤其敏感。

| 检查项 | V42 |
| --- | --- |
| 178 个姿态的围裙内部新增相交 / 跨层新增相交 | 0 / 0 |
| 站立 / 完全展开的围裙最低点 | 638.55 / 575.55 毫米 |
| 481 个起坐姿态的外裙主片 / 内衬主片自相交 | 0 / 0 |
| 481 个起坐姿态的鞋与裙面 / 鲸尾与下裙相交 | 0 / 0 |
| 跪坐第 173 帧围裙侧缘未命中射线 | 0 / 2,112 |
| 第 120 帧掌面至布料距离，左 / 右 | 7.43 / 5.95 毫米 |
| V41 右手靠近侧裙的问候的 63 个姿态中，手或前臂穿裙 | 0 |
| 打断起身各 11 个起点，裙摆单帧最大位移，30 / 72 Hz | 177.58 / 77.01 毫米 |

第 44 帧展开后，裙面与 V41 的顶点位置一致。第 64、120、173 帧的最大偏差小于 0.000002 毫米。后摆维持 [V38](WHALE_DRAPE38.md) 的水平，第 173 帧背后 10,268 条射线仍有 291 条未命中，其中 162 条距地至少 25 毫米。

**适用范围**　新增相交以同姿态下完全展开的围裙为基准。原有的花边叠合和尾根与上裙的相交仍然存在。本轮覆盖本机 Blender 回读和桌面离线起身测试。后续调整动画、精简模型或量化顶点后，应重新核查两份报告，并在头显中观察花边闪烁与遮挡。
