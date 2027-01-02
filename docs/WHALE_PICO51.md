# 大肥鱼 V51 · PICO 动画回读

应用 6.1.0（36），PICO Spatial SDK 6.3.4。沿用 [V50 的 Blender 母版](../CHARACTER_ART.md#whale-v50)。V51 只更改头显播放与交付方式。两档仍有 134,399 个三角形、48 段动作与 23 个面部形态。稳定模型保留 V19。

## 真机问题

V50 能加载，播放时手臂骨骼有变化。头显日志同时报告 `BlendWeights binding failed` 和找不到 `ContactShadow`。回读发现，跪坐时膝部、裙摆、围裙和鲸尾的形态权重都停在零，问候时脸部仅保留初始笑容。把播放目标改到模型根节点仍能复现。头显上挂好控制器后，逐项写入再读回能生效。测试没有推断 SDK 内部的节点查找规则。

## 处理方式

1. [头显交付](../tools/whale_pico_channels.mjs)保留所有骨骼通道，将 50 条形态曲线、14 条独立阴影曲线的通道描述放到对应动作的 `extras.picoChannels`。原始采样值、时间、网格和纹理不变，`picoIndices` 只供校验时恢复通道顺序。桌面版仍走标准 glTF。
2. [加载器](../app/src/main/java/com/example/picospatialdemo/pa7f3c912/ui/voice/components/WhaleTrackReader.kt)在后台映射 APK 内的 GLB，读取这些通道引用的浮点数据。早期未标记的模型沿用原播放路径。只支持当前导出使用的普通连续 FLOAT 与 LINEAR 插值。
3. [播放组件](../app/src/main/java/com/example/picospatialdemo/pa7f3c912/ui/voice/components/WhaleMeshPlayback.kt)在骨骼更新后用同一播放控制器的时间采样，支持倒放、起身中途打断和动作过渡。切换动作时从上一个形态过渡到新形态，缺失通道回到初始状态。实时语音优先控制元音，眨眼保留睡眠、眨单眼、哈欠及慢眨眼的原始眼睑动画。
4. [回读测试](../app/src/androidTest/java/com/example/picospatialdemo/pa7f3c912/MotionSmokeTest.kt)仅在显式启用的调试测试中读取 SDK 控制器。空闲、跪坐、打断、问候和复位按真实播放顺序验证。测试不播放录音，也不向控制器注入测试权重。

## 复测记录

两次真机回放分别采集 687 和 693 个更新样本，九个阶段均通过。第二轮另读笑容与阴影。下表为第二轮各阶段首次达到条件时的读数，形态权重取值为 0 至 1。这些读数不代表全程峰值或渲染帧率。

| 阶段 | 控制器与本地变换实测 |
|---|---|
| 初始站立 | 膝、裙、围裙、尾、提褶和张口均为 0 |
| 围裙展开 | 围裙先展开，裙摆仍接近 0 |
| 跪坐 | 膝 1，裙摆 0.961，围裙 1，鲸尾 1。阴影局部 Z 为 −0.21608 米，宽深缩放 1.43 和 1.72 |
| 中断起身 | 鲸尾降到 0.864，阴影局部 Z 回到 −0.136 米 |
| 挥手与恢复待机 | 坐姿各通道回到 0.04 以下，阴影恢复 |
| 问候 | 提褶 0.916，张口 0.832，笑容 0.724，坐姿各通道为 0 |
| 放手与闭口 | 先松开衣褶，再回到待机，衣褶和张口归零 |

两次测试均加载全部 64 条轨道和 28 个形态目标。检查本轮应用进程的日志，没有再发现原先的两类绑定报错。V51 头显文件还原标准通道后通过 5,398 个强制叠加姿态检查。V50 的几何局限仍在，包括指尖距离和 25 / 44 个提裙采样中的跨层交叠。

## 复现

仓库根目录已有私有 `build/portraits/v50/whale-v50.glb` 时执行以下操作。生成的头显文件须配套 V51 应用代码。直接用通用查看器打开该文件会缺少独立曲线，离线复查要先用 `reviewGlb` 恢复到单独文件。

```powershell
node tools/whale_delivery.mjs --v51
node tools/check_portraits.mjs --v51
node --test tools/whale_pico_channels.test.mjs tools/whale_acceptance.test.mjs
.\gradlew.bat testDebugUnitTest assembleDebug assembleDebugAndroidTest
$h = "build/portraits/v51/headset"
node --input-type=module -e "import {readFileSync,writeFileSync} from 'node:fs'; import {reviewGlb} from './tools/whale_pico_channels.mjs'; writeFileSync('$h/review-standard.glb',reviewGlb(readFileSync('$h/whale-portrait.glb')))"
blender -b --factory-startup --python-exit-code 1 -P tools/check_whale_50.py -- "$h/review-standard.glb" "build/portraits/v51/desktop/whale-desktop.glb"
python tools/whale_trial.py --version 51 --pair
```

使用同一试装目录中的 `app-debug.apk` 和 `app-debug-androidTest.apk`。授权试装后，用开发手册的替换安装步骤安装两包。头显需要保持唤醒，断开语音服务，停掉动作预览。仪表测试会重启应用，临时切换到大肥鱼的活泼模式，结束时恢复原角色和待机设置。

```powershell
$pkg = "com.example.picospatialdemo.pa7f3c912"
adb -s $serial shell am instrument -w -r -e class "$pkg.MotionSmokeTest#whaleMorphPlayback" -e whaleMorphs yes -e whaleVersion 51 "$pkg.test/androidx.test.runner.AndroidJUnitRunner"
```

确认返回 `OK (1 test)` 和 `whaleMorphMeasurement`，其中 `portraitSha256` 必须等于同次打包 `review.json` 里的 `headset.portrait`。漏测或跳过不计通过。测试后重新启动应用。实际双眼画面、语音与嘴形同步、连续触碰、真实帧时及峰值内存仍按[同机三轮手册](WHALE_ACCEPTANCE.md)验收。
