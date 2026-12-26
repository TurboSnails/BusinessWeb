"""Compact offline comparison across the fixed seven books."""

import json

from replay251 import HERE, prior


def read(name):
    return json.loads((HERE / name).read_text())


def main():
    books = prior.read(HERE / "books.json.gz")
    results = read("results.json")
    inc = read("increments.json")
    reduced = {}
    for case, group in books.items():
        data = {}
        for k, g in group.items():
            data[k] = [round(r[-1]) for r in g["nav"]]
        reduced[case] = {"days": [r[0] for r in group["NMR"]["nav"]], "nav": data}
    raw = json.dumps([results, reduced, inc], separators=(",", ":"))
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template").read_text().replace("__DATA__", raw)
    )
    lines = [
        "# L-251｜全部资金与成交情景",
        "",
        "各情景七本账均从相同本金独立起步。N 新券十日，M 月末五日，R 不赎回五日。金额为元。回撤为收盘最大回撤。同期差按实际投入和相同进出日期对比 511380 零费开盘价，小时情景也用开盘对照。两列去除只扣原成交贡献，不递补。",
    ]
    for case, group in results.items():
        mode, s, bp, cap, f = case.split("-")
        dates = {"all": "全期", "new": "近期", "hour": "近期晚一小时"}[mode]
        note = "原公告" if s == "normal" else "跳过标称日"
        title = f"{dates} · {note} · 单边 {bp} 基点 · {cap} 万"
        if f == "clean":
            title += " · 剔除缺报"
        lines.extend(
            [
                "",
                "## " + title,
                "",
                "|账户|成交|现金不足|同券占用|未成|剔除|净利|年化|回撤|最差12月|同期差|去前五日|去前十券|",
                "|---" + "|---:" * 12 + "|",
            ]
        )
        for k, t in group.items():
            n = t["counts"]
            vals = [
                k,
                *[
                    n.get(j, 0)
                    for j in ["fill", "cash", "occupied", "miss", "excluded"]
                ],
                round(t["pnl"]),
                f"{t['cagr']:.2%}",
                f"{t['dd']:.2%}",
                f"{t['worst'][0]:.2%}",
                *[round(t[j]) for j in ["excess", "trim_days", "trim_bonds"]],
            ]
            lines.append("|" + "|".join(map(str, vals)) + "|")
        lines.extend(
            [
                "",
                "|加入|自身净利|其他交易变化|总增量|月均|月均区间|扣同期后月均|扣同期后区间|",
                "|---" + "|---:" * 7 + "|",
            ]
        )
        for k, v in inc[case].items():
            cells = [k, *[round(v[j]) for j in ("self", "other", "diff")]]
            for m, c in zip(v["mean"], v["ci"], strict=True):
                cells.extend([round(m), f"{c[0]:.0f} 至 {c[1]:.0f}"])
            lines.append("|" + "|".join(map(str, cells)) + "|")
    (HERE / "TABLES.md").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
