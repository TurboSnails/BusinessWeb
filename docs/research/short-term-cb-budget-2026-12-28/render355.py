"""Render the offline comparison and report tables from the frozen run."""

import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def render():
    s = json.loads((HERE / "results.json").read_text())
    audit = json.loads((HERE / "audit.json").read_text())
    rows = pd.read_csv(HERE / "issues.csv", dtype={"code": str})
    data = dict(results=s, audit=audit, issues=rows.to_dict("records"))
    raw = json.dumps(
        data, ensure_ascii=False, allow_nan=False, separators=(",", ":")
    ).replace("<", "\\u003c")
    html = (HERE / "viewer.tpl").read_text().replace("__DATA__", raw)
    tables = {"BASE": [], "CASH": []}
    for w, m in s.items():
        for k, label in [("A", "全部"), ("B", "大额")]:
            r = m[k]
            name = f"{int(w) // 10} 万 · {label}"
            quant = " / ".join(f"{x:,.2f}" for x in r["q"])
            peak = " / ".join(f"{x:.3%}" for x in r["above"])
            tables["BASE"].append(
                f"|{name}|{r['hands']:.3f}|{r['before']:,.2f}|{r['net']:,.2f}|{r['noHit']:.4%}|{quant}|{r['loss']:.2%}|"
            )
            tables["CASH"].append(
                f"|{name}|{peak}|{audit[w][k]['reserve']:,.2f}|{r['reserveNet']:,.2f}|{r['reserveLoss']:.2%}|"
            )
    report = (HERE / "report.tpl").read_text()
    for tag, items in tables.items():
        report = report.replace("__" + tag + "__", "\n".join(items))
    return html, report


if __name__ == "__main__":
    for filename, body in zip(["viewer.html", "RESULTS.md"], render()):
        (HERE / filename).write_text(body)
