"""Build the static research note and its self-contained interactive statement."""

import json
import math

from risk361 import GROUPS, HERE, MODES, SCALE

PLANS = {
    "full": "100 万元 · 全部",
    "half": "50 万元 · 全部",
    "small": "10 万元 · 全部",
    "large": "10 万元 · 仅发行 ≥ 10 亿元",
}


def pct(n):
    return f"{100 * n:.2f}%"


def interval(bounds):
    low, high = bounds[:2]
    if high == 0:
        return "0%"
    return f"{math.floor(low * 1e8) / 1e6:.6f}% 至 {math.ceil(high * 1e8) / 1e6:.6f}%"


def table(headers, rows):
    def line(row):
        return "| " + " | ".join(map(str, row)) + " |"

    return "\n".join(
        [line(headers), line(["---"] + ["---:"] * (len(headers) - 1)), *map(line, rows)]
    )


def ticket(row):
    a, b = row["days"]
    hits = {}
    for k, (width, _) in GROUPS.items():
        weights = row["masses"][str(width)]
        hits[k] = 1 - weights[0] / sum(weights)
    return {
        **{
            k: row[k] for k in ("code", "name", "large", "sub", "pay", "choose", "hour")
        },
        "a": a["date"],
        "b": b["date"],
        "p": [a["open"] / 1000, a["useLow"] / 1000, b["useLow"] / 1000],
        "g": [row["gain"][k] / SCALE for k in ("open", "low", "late")],
        "hit": hits,
    }


def render():
    result = json.loads((HERE / "results.json").read_text())
    rows = json.loads((HERE / "prices.json").read_text())
    groups = result["groups"]
    data = {
        "groups": groups,
        "rows": list(map(ticket, rows)),
        "plans": PLANS,
        "modes": MODES,
    }
    doc = (
        (HERE / "viewer.tpl")
        .read_text()
        .replace(
            "__DATA__",
            json.dumps(
                data, ensure_ascii=False, allow_nan=False, separators=(",", ":")
            ).replace("</", "<\\/"),
        )
    )
    md = (HERE / "report.tpl").read_text()
    scenarios = []
    for year, r in groups["full"].items():
        for mode, s in r["modes"].items():
            label = ("全段" if year == "all" else year) + f"（{r['n']} 次）"
            scenarios.append(
                [
                    label,
                    MODES[mode],
                    f"{s['net']:+.2f}",
                    f"{s['mean']:+.2f}",
                    pct(s["lossShare"]),
                    pct(s["hitLoss"]),
                    interval(s["loss"]["0"]),
                ]
            )
    md = md.replace(
        "__YEAR__",
        table(
            [
                "申购年",
                "情景",
                "期望合计",
                "每次期望",
                "亏损签占比",
                "曾中亏损券",
                "合计净亏概率",
            ],
            scenarios,
        ),
    )
    amounts = []
    for key, name in PLANS.items():
        r = groups[key]["all"]
        s = r["modes"]["worst"]
        for fee in (0, 1):
            cost = fee * r["n"]
            amounts.append(
                [
                    name,
                    r["n"],
                    fee,
                    f"{s['net'] - cost:+.2f}",
                    f"{s['q'][1] - cost:+.2f}",
                    interval(s["loss"][str(fee)]),
                ]
            )
    md = md.replace(
        "__AMOUNTS__",
        table(
            [
                "每券申购",
                "次数",
                "每次时间成本",
                "期望合计",
                "模拟中位数",
                "合计净亏概率",
            ],
            amounts,
        ),
    )
    buckets = []
    for k, title in [
        ("cap", "130 元开盘"),
        ("other", "其他开盘价"),
        ("hour", "可核对首小时"),
        ("missing", "缺首小时记录"),
        ("capMissing", "其中 130 元开盘"),
        ("floor", "次日低价触及下限"),
    ]:
        t = result["breakdown"][k]
        buckets.append([title, t["n"], *[f"{t[m]:+.2f}" for m in MODES]])
    md = md.replace("__BUCKETS__", table(["分组", "券数", *MODES.values()], buckets))
    md = md.replace(
        "__OUTAGE__",
        table(
            ["抹去售款的券", "少收期望", "剩余期望"],
            [
                [r["code"] + " " + r["name"], f"{r['loss']:.2f}", f"{r['net']:+.2f}"]
                for r in result["outage"]
            ],
        ),
    )
    return md, doc


if __name__ == "__main__":
    report, viewer = render()
    (HERE / "RESULTS.md").write_text(report)
    (HERE / "viewer.html").write_text(viewer)
