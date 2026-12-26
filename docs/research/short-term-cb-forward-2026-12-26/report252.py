"""Generate an offline schedule and side-by-side, security-level execution audit."""

import json
from statistics import mean

from forward252 import HERE, schedule


def main():
    hist = json.loads((HERE / "history.json").read_text())
    score = json.loads((HERE / "scores.json").read_text())
    data = []
    for mo, g in hist.items():
        rows = score[mo]["records"]
        for k, peers in sorted(
            g["pairs"].items(), key=lambda p, g=g: (-g["size"][p[0]], p[0])
        ):
            r = rows[k]
            item = {
                "month": mo,
                "code": k,
                "exit": g["target"],
                "entry": g["entry"],
                "controls": peers,
                "cap": r["open"]["cap"],
            }
            for mode in ["open", "five"]:
                x = r[mode]
                item[mode] = [
                    x.get("buy"),
                    x.get("sell"),
                    x.get("net"),
                    mean(rows[c][mode]["gross"] for c in peers) if "net" in x else None,
                ]
            data.append(item)
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template").read_text().replace("__DATA__", json.dumps(data))
    )
    lines = [
        "# L-252｜事前名单登记日历",
        "",
        "北京时间，信号日 15:00 至入场日 09:15 之前可记录。2026 年 12 月入场记录已知，单独留存。2027 年 12 月退出日尚待下一年日历，不在本期范围。",
        "",
        "|入场月|信号日|买入日|正常退出|延期第十日|",
        "|---|---|---|---|---|",
    ]
    for mo, row in schedule().items():
        lines.append(
            "|"
            + "|".join(
                [mo, row["signal"], row["entry"], row["target"], row["exits"][-1]]
            )
            + "|"
        )
    (HERE / "DATES.md").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
