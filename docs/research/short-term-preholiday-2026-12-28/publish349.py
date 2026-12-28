"""Generate the tables and cost explorer offline."""

import json
from pathlib import Path

P = Path(__file__).resolve().parent


def fmt(x):
    return f"{x:+.2f}".replace("-", "−")


def bp(x):
    return fmt(x * 1e4)


def pct(x):
    return fmt(x * 100) + "%"


def main():
    audit = json.loads((P / "audit.json").read_text())
    tests = json.loads((P / "results.json").read_text())["tests"]
    report = (P / "report.tpl").read_text()
    data = {}

    def table(key, header, rows):
        nonlocal report
        header = header.split()
        assert report.count("__" + key + "__") == 1
        lines = ["|基金|" + "|".join(header) + "|", "|---|" + "---:|" * len(header)]
        for k, v in tests.items():
            p = v["parts"]
            vals = rows(v, p, p["all"], p["full"], audit[k], v["account"])
            assert len(vals) == len(header)
            lines.append("|" + k + "|" + "|".join(map(str, vals)) + "|")
        report = report.replace("__" + key + "__", "\n".join(lines))

    def fields(d, names):
        return [bp(d[s]) for s in names.split()]

    table(
        "main",
        "毛均 净均 对照毛均 主差 95%区间 t 校正p",
        lambda v, p, m, f, a, b: (
            fields(m, "gross net ref diff")
            + [" 至 ".join(map(bp, v["ci"])), fmt(v["t"]), f"{v['holm']:.4f}"]
        ),
    )
    table(
        "split",
        "正常收市 提前收市 2014年前 2014年起 2020年起 排除月末及跨月 去最佳十次",
        lambda v, p, m, f, a, b: [
            bp(p[s]["diff"])
            for s in ["full", "short", "before", "post", "modern", "plain", "trim"]
        ],
    )
    table(
        "cost",
        "同费对照 只用前侧 双成本 开盘买 单边临界成本 单类假期剔除后最低",
        lambda v, p, m, f, a, b: (
            fields(m, "same oneSide stress late")
            + [f"{a['feeBreakEven']:.2f}", bp(min(v["without"].values()))]
        ),
    )
    table(
        "timing",
        "量比 相对量比差 隔夜差 盘中差 复市跳空差",
        lambda v, p, m, f, a, b: (
            [f"{f['volumeRatio']:.3f}", f"{f['volumeDiff']:+.3f}"]
            + fields(f, "gapDiff dayDiff backDiff")
        ),
    )
    table(
        "wallet",
        "成交 期末美元 分红美元 最大回撤 净胜率 最差单笔 可分份额累计",
        lambda v, p, m, f, a, b: [
            b["trades"],
            f"{b['end']:,.2f}",
            f"{b['distributions']:,.2f}",
            pct(b["dd"]),
            pct(v["win"]),
            pct(v["worst"]),
            pct(b["fraction"] - 1),
        ],
    )
    table(
        "audit",
        "复权主差 正常收市复权差 无除息次数 无除息主差 去2008年 逐年剔除最低 逐年剔除最高",
        lambda v, p, m, f, a, b: (
            fields(a, "adjusted fullAdjusted")
            + [
                a["cleanCount"],
                bp(a["cleanDiff"]),
                bp(a["omitYear"]["2008"]),
                bp(min(a["omitYear"].values())),
                bp(max(a["omitYear"].values())),
            ]
        ),
    )
    assert "__" not in report
    for k, v in tests.items():
        data[k] = {
            "parts": v["parts"],
            "end": v["account"]["end"],
            "dd": v["account"]["dd"],
        }
    (P / "RESULTS.md").write_text(report)
    (P / "viewer.html").write_text(
        (P / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(data, separators=(",", ":")))
    )


if __name__ == "__main__":
    main()
