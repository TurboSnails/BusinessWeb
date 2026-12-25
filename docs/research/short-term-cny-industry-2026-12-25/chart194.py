"""Render precomputed yearly spreads. No data-dependent sorting."""

import csv
import xml.etree.ElementTree as ET
from pathlib import Path

HOME = Path(__file__).resolve().parent


def main():
    with (HOME / "years.csv").open() as stream:
        rows = {(int(r["year"]), r["holiday"]): r for r in csv.DictReader(stream)}
    svg = ET.Element(
        "svg",
        xmlns="http://www.w3.org/2000/svg",
        viewBox="0 0 1000 858",
        width="1000",
        height="858",
        role="img",
    )
    ET.SubElement(svg, "title").text = "中盘相对大盘毛收益，2006 至 2023 年春节与国庆"

    def rect(x, y, w, h, color, r=0):
        ET.SubElement(
            svg, "rect", x=str(x), y=str(y), width=str(w), height=str(h), fill=color, rx=str(r)
        )

    def label(x, y, s, sz=15, color="#1a3048", align="start", weight="400"):
        attrs = {
            "font-family": "PingFang SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif",
            "font-size": str(sz),
            "font-weight": weight,
            "fill": color,
            "text-anchor": align,
            "style": "font-variant-numeric:tabular-nums",
        }
        ET.SubElement(svg, "text", x=str(x), y=str(y), attrib=attrs).text = s

    rect(0, 0, 1000, 858, "#ffffff")
    label(30, 43, "行业权重相同后，中盘股在 18 个春节里有 14 次领先", 26, weight="700")
    label(30, 76, "中盘减大盘的毛收益差（百分点）   ·   同一行对应同一年   ·   竖线为零", 16, "#536479")
    cols = [
        ("cny", "neutral_six", "春节六日"),
        ("oct", "neutral_six", "国庆六日"),
        ("cny", "neutral_post", "春节复市后三日"),
        ("cny", "etf", "春节六日 ETF"),
    ]
    for i, (_, _, s) in enumerate(cols):
        label(190 + 221 * i, 119, s, 16, align="middle", weight="600")
    label(31, 119, "年份", 15, weight="600")
    total = [[] for _ in cols]
    for n, year in enumerate(range(2006, 2024)):
        y = 148 + n * 34
        if n % 2 == 0:
            rect(18, y - 16, 964, 33, "#f3f6f9")
        label(30, y + 5, str(year), 15)
        for i, (h, key, _) in enumerate(cols):
            raw = rows[year, h][key]
            axis = 137 + 221 * i
            if not raw:
                label(axis + 53, y + 5, "—", 15, "#8996a3", "middle")
                continue
            v = float(raw) * 100
            total[i].append(v)
            assert -2.1 < v < 5.5
            c = "#077668" if v >= 0 else "#bc482c"
            width = max(abs(v) * 17, 0.9)
            rect(axis if v >= 0 else axis - width, y - 7, width, 14, c, 1.5)
            rect(axis - 0.5, y - 12, 1, 24, "#8396a4")
            label(axis + 145, y + 5, f"{v:+.2f}", 15, c, "end", "600")
    rect(18, 748, 964, 40, "#e2edf1", 3)
    label(30, 774, "均值", 15, weight="600")
    for i, a in enumerate(total):
        label(
            190 + i * 221,
            774,
            f"{sum(a) / len(a):+.2f}（{len(a)} 年）",
            15,
            align="middle",
            weight="600",
        )
    label(
        30,
        816,
        "前三列用节前流通市值分组并统一行业权重。第三列从复市开盘算到第三日收盘。",
        14,
        "#536479",
    )
    label(
        30,
        839,
        "末列为 510500 减 510300 的实际基金行情差，仅覆盖 2014 至 2023 年。全部未扣交易成本。",
        14,
        "#536479",
    )
    (HOME / "years.svg").write_bytes(ET.tostring(svg, encoding="utf-8"))


if __name__ == "__main__":
    main()
