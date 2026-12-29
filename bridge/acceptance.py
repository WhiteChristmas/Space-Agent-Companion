"""Build a local, structured Q1 checklist. No device, network or log access."""
import argparse
import json
import math
from pathlib import Path
import re
import subprocess

from voice_bench import BENCHMARK_SENTENCES, device_report

ROOT = Path(__file__).resolve().parents[1]
PENDING = "待验"
OPTIONS = {
    "设备型号": ("PICO Space Pro", "其他 PICO"),
    "网络": ("Wi-Fi 5", "Wi-Fi 6", "Wi-Fi 6E", "Wi-Fi 7", "其他局域网"),
    "测量角色": ("奶蛙", "大肥鱼", "GPT 龙娘"),
    "合成引擎": ("CosyVoice 3", "Qwen3-TTS", "Windows", "Gemini", "其他"),
    "预热": ("按场景区分", "全程预热", "未预热"),
    "发生回退": ("是", "否"),
}
CHECKS = (
    "已核对实机与构建版本", "Windows 托盘配对", "升级后保留配置", "Wi-Fi 重连且任务不重跑",
    "奶蛙音色与自动动作", "大肥鱼音色与自动动作", "GPT 龙娘音色与动作回退",
    "字幕同步", "静音与勿扰", "打断后无旧声音", "语音首尾无杂音", "迷你工作室可见",
    "拒绝工具后未执行", "任务终态与 CLI 一致",
)
METRICS = ("帧耗时 P95（ms）", "峰值内存（MiB）")
MODES = {"cold": "冷启动", "warm": "热启动", "barge_in": "打断恢复"}
REASONS = {
    "disconnected": "断线", "missing_ack": "缺少播放回执", "unsupported_source": "来源不支持",
    "missing_stage": "阶段缺失", "invalid_stage": "阶段数据异常", "invalid_offsets": "时间顺序异常",
}


def template():
    gradle = (ROOT / "app/build.gradle.kts").read_text(encoding="utf-8")
    return {
        "提交": subprocess.check_output(["git", "rev-parse", "--short=12", "HEAD"], cwd=ROOT, text=True).strip(),
        "版本": re.search(r'versionName = "([^"]+)"', gradle)[1],
        "构建号": int(re.search(r"versionCode = (\d+)", gradle)[1]),
        "系统版本": None,
        **dict.fromkeys(OPTIONS),
        **dict.fromkeys(METRICS),
        "体验": dict.fromkeys(CHECKS, PENDING),
        "填写选项": {**OPTIONS, "体验": [PENDING, "通过", "失败"]},
    }


def render(record: dict, events: list[dict]) -> str:
    # Only validated fields or numeric aggregates can reach the Markdown output.
    for field, pattern in (("提交", r"[0-9a-f]{7,40}"), ("版本", r"\d+\.\d+\.\d+"),
                           ("系统版本", r"[0-9]{1,5}(?:\.[0-9]{1,5}){0,4}")):
        value = record[field]
        if field == "系统版本" and value is None:
            continue
        if not isinstance(value, str) or not re.fullmatch(pattern, value):
            raise ValueError(field)
    if type(record["构建号"]) is not int or record["构建号"] <= 0:
        raise ValueError("构建号")
    lines = ["# Space Agent Companion · 设备验收记录", "",
             f'构建 {record["版本"]}（{record["构建号"]}） · 提交 `{record["提交"]}`', "",
             "## 环境与性能", "", "| 项目 | 记录 |", "| --- | --- |"]
    for field in ("系统版本", *OPTIONS, *METRICS):
        value = record.get(field)
        if value is not None:
            if field in OPTIONS and value not in OPTIONS[field]:
                raise ValueError(field)
            if field in METRICS and (type(value) not in (int, float) or not 0 < value < math.inf):
                raise ValueError(field)
        lines.append(f"| {field} | {value if value is not None else PENDING} |")

    if any(event.get(key) in ("synthetic", "local_synthesis")
           for event in events for key in ("source", "audioSource")):
        raise ValueError("模拟和本地合成数据不能用于设备验收")
    report = device_report(events)
    lines.extend(["", "## 语音延迟", "", "音轨进度估计，单位为毫秒。实际听感需单独核对。", "",
                  "| 场景 | 成功 | 漏测 | 失败 | 中位数 | P95 | 头显收包中位数 | 音轨播放中位数 |",
                  "| --- | --- | --- | --- | --- | --- | --- | --- |"])
    details = []
    for mode, label in MODES.items():
        row = report[mode]
        cells = [label, row["count"], row["missing"], len(row["failed_sentences"]),
                 row["median_ms"], row["p95_ms"], row["offsets"]["receive_ms"]["median_ms"],
                 row["stages"]["playback_ms"]["median_ms"]]
        lines.append("| " + " | ".join(PENDING if v is None else str(v) for v in cells) + " |")
        if row["missing"] == len(BENCHMARK_SENTENCES):
            details.append(f"- {label}尚未采集。")
        elif row["missing_sentences"]:
            details.append(f'- {label}漏测的句子编号为 ' + "、".join(map(str, row["missing_sentences"])))
        for number, reason in sorted(row["failed_sentences"].items()):
            details.append(f"- {label}第 {number} 句 · {REASONS[reason]}")
    target = PENDING
    confirmed = record.get("体验", {}).get("已核对实机与构建版本") == "通过"
    comparable = (confirmed and record.get("发生回退") == "否"
                  and record.get("预热") in ("按场景区分", "全程预热")
                  and record.get("系统版本") and all(record.get(key) for key in OPTIONS))
    if comparable and report["warm"]["count"] == len(BENCHMARK_SENTENCES):
        target = "达到" if report["warm_target_met"] else "未达到"
    lines.extend(["", f"热启动中位数 ≤ 3 秒 · {target}", "", *details, ""])
    if not comparable:
        lines.extend(["需核对实机和构建、补齐环境、确认已预热且没有引擎回退。", ""])
    if any(report[mode]["count"] for mode in MODES):
        lines.extend(["### 各阶段耗时", "",
                      "仅统计成功样本，单位为毫秒。每格依次列出中位数和 P95。头显收包与写入偏移已包含在音轨播放中。", "",
                      "| 场景 | 停顿检测 | 语音识别 | 模型首句 | 合成首包 | 发送 | 音轨播放 |",
                      "| --- | --- | --- | --- | --- | --- | --- |"])
        for mode, label in MODES.items():
            if report[mode]["count"]:
                cells = [f'{stage["median_ms"]} / {stage["p95_ms"]}'
                         for stage in report[mode]["stages"].values()]
                lines.append("| " + " | ".join([label, *cells]) + " |")
        lines.append("")
    lines.extend(["## 体验核对", ""])
    for item in CHECKS:
        state = record.get("体验", {}).get(item, PENDING)
        if state not in (PENDING, "通过", "失败"):
            raise ValueError(item)
        lines.append(f"- {state} · {item}")
    lines.extend(["", "此记录仅用于复核，不自动批准发布。", ""])
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description="生成本地验收表与脱敏摘要")
    parser.add_argument("action", choices=("init", "report"))
    parser.add_argument("--dir", type=Path, default=ROOT / "build" / "acceptance")
    parser.add_argument("--events", type=Path, help="带句子编号的设备计时 JSONL")
    args = parser.parse_args()
    form = args.dir / "record.json"
    try:
        if args.action == "init":
            args.dir.mkdir(parents=True, exist_ok=True)
            blank = template()
            with form.open("x", encoding="utf-8") as output:
                json.dump(blank, output, ensure_ascii=False, indent=2)
            print(form)
            for field, choices in OPTIONS.items():
                print(field, " / ".join(choices))
            return
        record = json.loads(form.read_text(encoding="utf-8-sig"))
        if args.events and args.events.resolve() == (args.dir / "report.md").resolve():
            parser.error("计时输入与报告不能使用同一路径")
        events = []
        if args.events:
            with args.events.open(encoding="utf-8-sig") as stream:
                events = [json.loads(line) for line in stream if line.strip()]
        text = render(record, events)
        output = args.dir / "report.md"
        output.write_text(text, encoding="utf-8")
        print(output)
    except FileExistsError:
        parser.error("验收表已存在，请保留原记录并用 --dir 指定新目录")
    except (OSError, ValueError, KeyError, TypeError, AttributeError, OverflowError):
        parser.error("请核对记录目录、表单选项和设备计时格式。未生成新报告。")


if __name__ == "__main__":
    main()
