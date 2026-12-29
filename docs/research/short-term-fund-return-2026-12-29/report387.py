"""Build the tables from the study output and dated examples."""

import json
from pathlib import Path

P = Path(__file__).resolve().parent


def read(f):
    return json.loads((P / (f + ".json")).read_text())


def generate():
    tests = read("results")["tests"]
    view = read("display")
    labels = [
        "有回访",
        "至少三家回访",
        "无匹配回访",
        "回访且偏强",
        "回访叠加形态",
        "无回访叠加形态",
    ]
    tables = {k: [] for k in ["PRIMARY", "RISK", "BOOK", "EXAMPLES"]}
    for (k, r), label in zip(tests.items(), labels, strict=True):
        d = view[k]["stats"]["全部"]
        a = r["account"]
        name = k + " " + label
        tables["PRIMARY"].append(
            f"|{name}|{r['n']:,}|{r['dates']}|{100 * d['overnight']:+.3f}|{100 * r['gross']:+.3f}|{100 * r['net']:+.3f}|{100 * r['late']:+.3f}|"
        )
        tests3 = [r[x] for x in ["style", "industry", "tape"]]
        diff = "|".join(f"{100 * v['mean']:+.3f} ({v['t_hac']:.2f})" for v in tests3)
        tables["RISK"].append(
            f"|{k}|{diff}|{100 * r['industry']['both']:+.3f}|{100 * r['audit']['mean']:+.3f}|{r['holm']:.3f}|"
        )
        tables["BOOK"].append(
            f"|{k}|{view[k]['full']:,}|{a['net_profit']:+,.0f}|{a['maxdd']:.2%}|{r['delay']['nav'] - 1e6:+,.0f}|{r['double']['nav'] - 1e6:+,.0f}|"
        )
    for t in view["R"]["examples"]:
        tables["EXAMPLES"].append(
            f"|{t['code']}|{t['revisits']} / {t['funds']}|{t['meeting']}|{t['publication']}|{t['buy']}|{t['sell']}|{t['pnl']:+,.0f}|"
        )
    text = (P / "report.tpl").read_text()
    for k, rows in tables.items():
        assert text.count("__" + k + "__") == 1
        text = text.replace("__" + k + "__", "\n".join(rows))
    return text


if __name__ == "__main__":
    (P / "RESULTS.md").write_text(generate())
