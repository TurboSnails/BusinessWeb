"""Publish report and interactive chart from the same period results."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def signed(x):
    return f"{x:+.3f}".replace("-", "−")


def render():
    data = json.loads((HERE / "results.json").read_text())
    check = json.loads((HERE / "check.json").read_text())
    totals = data["totals"]
    assert not data["consistent"]
    table = []
    for k, label in [
        ("current", "同期，两端均有数据"),
        ("early", "2011 年至 2017 年"),
        ("later", "2018 年起"),
        ("stable", "反推股本变动不超过 1%"),
        ("zero", "未列示按零估算"),
        ("next", "随后半年"),
    ]:
        t = totals[k]
        table.append(
            f"| {label} | {t['hits']:,} / {t['n']:,} | {t['yes']:.2f}% | {t['no']:.2f}% | {signed(t['raw'])} | {signed(t['increase'])} | {signed(t['low'])} 至 {signed(t['high'])} | {t['positive']}/{t['periods']} |"
        )
    steps = [
        "未调整",
        "行业",
        "流通市值、期初持股占比",
        "半年前段涨幅",
        "末十日涨幅",
        "阴阳线根数",
    ]
    stages = [
        f"| {label} | {signed(x)} |"
        for label, x in zip(steps, check["steps"], strict=True)
    ]
    report = (
        (HERE / "report.tpl")
        .read_text()
        .replace("__TABLE__", "\n".join(table))
        .replace("__STEPS__", "\n".join(stages))
    )
    html = (
        (HERE / "viewer.tpl")
        .read_text()
        .replace(
            "__DATA__",
            json.dumps({k: data[k] for k in ("rows", "totals")}, separators=(",", ":")),
        )
    )
    return report, html


if __name__ == "__main__":
    for name, text in zip(("RESULTS.md", "viewer.html"), render(), strict=True):
        (HERE / name).write_text(text)
