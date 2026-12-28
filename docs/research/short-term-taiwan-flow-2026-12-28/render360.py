"""Render both study views from checked statistics, preserving the original decision."""

import json

import pandas as pd
from study360 import HERE, RULES, SEGMENTS

PERIODS = {"H1": "2025 上半年", "H2": "2025 下半年", "Y26": "2026 年 1 至 5 月"}


def fmt(x, p=3):
    return "—" if x is None else f"{x:+.{p}f}".replace("-", "−")


def interval(v):
    return " 至 ".join(map(fmt, v))


def extract(r, checks, orders, days, seg, key):
    m = r[seg]["stats"][key]
    a = checks[seg]["stats"][key]
    out = {
        k: m[k]
        for k in [
            "main",
            "net",
            "equal",
            "lateDiff",
            "stressDiff",
            "signals",
            "pairs",
            "pairfurther",
            "cfurther",
            "covered",
            "ci",
        ]
    }
    out.update({k: a[k] for k in ["matchedNet", "baseline", "baselineNet"]})
    out.update(further=m["pairfurther"] - m["cfurther"], days=[], warning="")
    if a["failed"]:
        out["warning"] = "正常或延迟退出中有超期全损假设，详情见报告。"
        if all(v["code"] == 2327 for v in a["failed"]):
            out["warning"] = (
                "对照股 2327 停牌换股。表内按原规则将超期未卖出计为全损，实际复牌折算见报告。"
            )
    if a["failed"]:
        out["warning"] += (
            f" 对超期交易按后续开盘重估，常规净减毛为 {fmt(a['post']['main'])} 个百分点。"
        )
    x = orders[(orders.rule == key) & (orders.segment == seg)]
    dt = days[(days.rule == key) & (days.segment == seg)]
    for date in dt.date:
        entries = []
        for row in x[x.date == date].sort_values("rank").itertuples():
            notes = []
            match = pd.notna(row.control)
            for code, skip, wait, loss in [
                (row.code, row.skip, row.wait, row.loss),
                (row.control, row.cskip, row.cwait, row.closs),
            ]:
                if pd.isna(code):
                    continue
                if skip or wait or loss:
                    notes.append(
                        str(int(code))
                        + (
                            " 跳过买入"
                            if skip
                            else " 顺延卖出"
                            if wait
                            else " 超期按全损估算"
                        )
                    )
            entries.append(
                [
                    row.code,
                    round(row.net, 6),
                    int(row.control) if match else None,
                    round(row.cgross, 6) if match else None,
                    "，".join(notes),
                ]
            )
        out["days"].append([int(date), entries])
    return out


def chart(r, checks, orders, days):
    data = {
        "names": list(RULES.values()),
        "segments": [
            [extract(r, checks, orders, days, seg, key) for key in RULES]
            for seg in SEGMENTS
        ],
    }
    return (
        (HERE / "viewer.tpl")
        .read_text()
        .replace(
            "__DATA__",
            json.dumps(
                data, separators=(",", ":"), allow_nan=False, ensure_ascii=False
            ),
        )
    )


def overview(data, checks):
    tables = {
        key: []
        for key in [
            "RETURN",
            "ROBUST",
            "DIRECTION",
            "COVER",
            "AUDIT",
            "FAIL",
            "REVALUE",
            "GATE",
            "META",
        ]
    }

    def line(part, *columns):
        tables[part].append("| " + " | ".join(map(str, columns)) + " |")

    for seg, z in data.items():
        meta = z["meta"]
        label = PERIODS[seg]
        audit = checks[seg]["check"]
        line(
            "META",
            label,
            meta["dates"],
            f"{meta['total']:,}",
            f"{meta['absent']:,}",
            meta["events"],
            f"{meta['eligible']:,}",
            f"{audit['rows']:,}",
            f"{audit['paired']:,}",
        )
        for key, v in z["stats"].items():
            name = f"{label} · {key}"
            g = checks[seg]["stats"][key]
            line(
                "RETURN",
                name,
                f"{v['signals']} / {v['pairs']}",
                fmt(v["net"]),
                fmt(g["matchedNet"]),
                fmt(g["baseline"]),
                fmt(g["baselineNet"]),
                fmt(v["main"]),
                fmt(v["equal"]),
            )
            line(
                "ROBUST",
                name,
                fmt(v["gross"]),
                fmt(v["stress"]),
                fmt(v["stressDiff"]),
                fmt(v["latenet"]),
                fmt(v["lateDiff"]),
                f"{v['skip']} / {v['wait']} / {v['actions']}",
                v["loss"],
            )
            line(
                "DIRECTION",
                name,
                v["covered"],
                f"{v['pairfurther']:.2f} / {v['cfurther']:.2f}",
                fmt(g["continuation"]["diff"], 2),
                interval(g["continuation"]["ci"]),
                f"{fmt(v['pairshare'], 2)} / {fmt(v['cshare'], 2)}",
                f"{fmt(v['pairgap'], 2)} / {fmt(v['cgap'], 2)}",
            )
            line(
                "COVER",
                name,
                f"{v['active']} / {v['days']}",
                v["paired"],
                v["distinct"],
                g["repeats"],
                g["consecutive"],
                g["peak"],
                v["duplicates"],
                fmt(g["unmatchedNet"]),
            )
            line("AUDIT", name, fmt(v["trim"]), *(fmt(x) for x in v["staggered"]))
            if seg == "H1":
                line(
                    "GATE",
                    key,
                    interval(v["ci"]),
                    fmt(v["t"], 2),
                    f"{v['p']:.4f}",
                    f"{v['holm']:.4f}",
                    *(fmt(x) for x in v["quarters"]),
                    "观察" if v["watch"] else "未过线",
                )
            if g["failed"]:
                line(
                    "REVALUE",
                    name,
                    fmt(v["net"]),
                    fmt(g["post"]["net"]),
                    fmt(v["main"]),
                    fmt(g["post"]["main"]),
                    fmt(g["post"]["equal"]),
                    fmt(v["lateDiff"]),
                    fmt(g["post"]["lateDiff"]),
                )
            for fail in g["failed"]:
                line(
                    "FAIL",
                    name,
                    fail["signal"],
                    "对照" if fail["side"] == "control" else "入榜",
                    fail["code"],
                    "晚一天" if fail["lag"] == 2 else "正常",
                    fail["due"],
                    fail["last"],
                    fail["reason"],
                    fail["restart"],
                    fmt(fail["gross"]),
                )
    text = (HERE / "report.tpl").read_text()
    for key, lines in tables.items():
        assert "__" + key + "__" in text
        text = text.replace("__" + key + "__", "\n".join(lines))
    return text


def render():
    data, checks = [
        json.loads((HERE / name).read_text())
        for name in ("results.json", "checks.json")
    ]
    orders, days = [
        pd.read_csv(HERE / name) for name in ("orders.csv.gz", "days.csv.gz")
    ]
    return overview(data, checks), chart(data, checks, orders, days)


if __name__ == "__main__":
    for name, text in zip(("RESULTS.md", "viewer.html"), render(), strict=True):
        (HERE / name).write_text(text)
