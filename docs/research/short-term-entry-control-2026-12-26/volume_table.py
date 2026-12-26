"""Print all L-173 comparable results directly from JSON and verify published fields."""

import json
from pathlib import Path

SRC = Path(__file__).resolve().parents[1] / "short-term-volume-2026-12-25"


def rows():
    data = json.loads((SRC / "results.json").read_text())["rules"]
    lines = [
        line.split("|")[1:-1]
        for line in (SRC / "RESULTS.md").read_text().splitlines()
        if line.startswith("|P") and " " in line.split("|")[1]
    ]
    assert len(lines) == len(data) == 8
    result = []
    for line in lines:
        k = line[0].split()[0]
        d = data[k]
        c = d["C_equal_cost"]
        values = [
            f"{d['n']:,}",
            str(d["days"]),
            f"{100 * d['gross']:.3f}",
            f"{100 * d['net']:.3f}",
            f"{100 * d['win']:.2f}",
            f"{100 * c['mean']:.3f}",
            f"{c['t_hac']:.2f}",
        ]
        assert line[1:] == values, (line, values)
        result.append([line[0], *values])
    assert set(data) == {r[0].split()[0] for r in result}
    return result


if __name__ == "__main__":
    print("|规则|可比信号|天数|毛均 %|净均 %|净胜率 %|相对 C 的百分点|t 值|")
    print("|---|---:|---:|---:|---:|---:|---:|---:|")
    for row in rows():
        print("|" + "|".join(row) + "|")
