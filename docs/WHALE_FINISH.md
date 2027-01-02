# 大肥鱼 V34 材质对照

这轮只调材质。网格、骨骼、动作、发束轮廓和原贴图保持不变。先在纯色轮廓里找遮挡，再切换底色、原版和新着色，区分造型问题与反光问题。[精修计划](WHALE_PLAN.md) · [V35 头显验收](WHALE_ACCEPTANCE.md)

## 调整范围

[Blender 工序](../tools/whale_finish34.py)沿用 V29 的受光比例、粗糙度和织物法线强度。调参时在母版中编辑对应材质的自定义属性，再用项目导出流程重建候选。下面是默认值。

| 材质 | 主要调整 | 检查部位 |
|---|---|---|
| 长发 | 各向异性 0.34，粗糙度 0.77，镜面系数 0.24 | 眼前细束、刘海亮斑、水蓝卷发边缘 |
| 上衣、下裙 | 法线强度分别为 0.27、0.24，镜面系数 0.24 | 围裙明暗、暗处裙褶和远处金线 |
| 服装配饰 | 法线强度 0.30，镜面系数 0.32 | 蝴蝶结、花边 |
| 领针和袖口饰边 | 粗糙度 0.49，金属度 0.22 | 宝石与金边仍有区分 |
| 内衬 | 粗糙度 0.94 | 鞠躬、起身时的布料反光 |

四套有贴图的材质共享原有底色与自发光贴图。两项颜色系数相加仍是原来的颜色。镜面系数使用可选的 `KHR_materials_specular`，不支持该扩展的查看器仍可读取粗糙度、金属度和法线强度。头显实际支持情况需实测。

[桌面着色](../desktop/whaleLighting.mjs)只对标有 `whaleFinish = 34` 的六个指定材质启用。长发沿用 V30.5 发束边缘距离，按屏幕上的宽度衰减亮带。布料按底色分开处理金线、白色围裙和深蓝织物，领针按顶点色区分宝石和边框。眉睫、虹膜、面颊和口腔保持原有处理。

## 本地复查

在仓库根目录运行。需要本机 Edge、桌面项目依赖和装在 `build/portraits/node_modules` 内的 `playwright-core`。本机验证使用 1.66.1。检查工具在本地拦截浏览器请求，只读取私有 GLB。不要提交生成的图片、页面或模型。

```powershell
node --test desktop/whaleLighting.test.mjs
node tools/check_whale_finish34.mjs build/portraits/v34/desktop/whale-desktop.glb build/portraits/v33/desktop/whale-desktop.glb
node tools/check_whale_finish34.mjs build/portraits/v34/headset/whale-portrait.glb build/portraits/v33/headset/whale-portrait.glb
node tools/check_whale_finish34.mjs build/portraits/v35/desktop/whale-desktop.glb build/portraits/v33/desktop/whale-desktop.glb
node tools/check_whale_finish34.mjs build/portraits/v35/headset/whale-portrait.glb build/portraits/v33/headset/whale-portrait.glb
```

可选的第二个文件是同一导出类型、应用材质前的版本。工具逐字节核对 GLB 二进制段，另查受保护材质、节点、动画、贴图引用、底色总值、绘制次数和三角形数。跨模型、跨交付类型或改过几何的版本请分别运行。单文件检查没有对照差值。

在第一个 GLB 所在目录打开 `finish34/index.html`。可切换深浅背景，点击查看 720 × 720 原图。脸部、半身、全身、转身、鞠躬和起身使用相同动作帧与固定机位。底色与轮廓隐藏接触阴影。头显文件在电脑上按标准 glTF 加载，跳过桌面专用着色。

`finish34/review.json` 记录 GLB 字节数、各贴图尺寸、全身视角的三角形数和绘制次数。时间取深色全身画面预热 5 帧后连续 31 次渲染并读回单像素的中位数，包含同步开销，受机器负载影响。该结果仅供本机排查。动态穿肩、发梢回弹、双眼闪烁、实际帧时与内存仍按 V35 单独记录。
