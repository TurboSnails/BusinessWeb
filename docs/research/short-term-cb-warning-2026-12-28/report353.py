"""Build the published tables and link every quoted tail trade to its source."""

import pandas as pd
from audit353 import HERE, read, table


def generate():
    results = read(HERE / "results.json")
    audit = read(HERE / "audit.json")
    tables = {k: [] for k in ["mean", "check", "parts", "tails", "year", "stress"]}
    for k, r in results.items():
        a = audit["scenarios"][k]
        label = {"W": "全部", "H": "溢价 ≥5%", "L": "溢价 <5%"}[k]
        tables["mean"].append(
            f"|{k} {label}|{r['n']}|{r['days']}|{r['win']:.1%}|{100 * r['gross']:+.3f}|{100 * r['net']:+.3f}|{r['profit']:+,.0f}|"
        )
        comp = "|".join(
            f"{100 * r[g]['diff']:+.3f} ({r[g]['t']:.2f})" for g in ["hold", "A", "B"]
        )
        tables["check"].append(f"|{k}|{comp}|{100 * a['lastB']:+.3f}|{r['holm']:.3f}|")
        parts = "|".join(
            f"{100 * r['split'][g]:+.3f}"
            for g in ["parity", "premiumPart", "openDiff", "cost", "net"]
        )
        tables["parts"].append(f"|{k}|{r['splitN']}|{parts}|")
        stress = "|".join(
            f"{100 * r['hold']['checks'][g]:+.3f}"
            for g in ["before", "after", "sh", "sz", "late", "double", "drop10"]
        )
        tables["stress"].append(f"|{k}|{stress}|")
        yearly = "|".join(f"{100 * v:+.3f}" for v in a["byYear"].values())
        tables["year"].append(f"|{k}|{yearly}|")
    vendor = pd.read_csv(HERE / "check.csv", dtype={"id": str, "code": str})
    selected = vendor[["id"]].merge(table("events"), validate="one_to_one")
    for r in selected.itertuples():
        tables["tails"].append(
            f"|[{r.name}](https://static.cninfo.com.cn/{r.path})|{r.entry}|{r.sell:.3f}|{r.buyDay}|{r.buy:.3f}|{r.lateDays}|{r.pnl:+,.0f}|"
        )
    text = (HERE / "report.tpl").read_text()
    for name, rows in tables.items():
        tag = "__" + name + "__"
        assert text.count(tag) == 1
        text = text.replace(tag, "\n".join(rows))
    return text


if __name__ == "__main__":
    (HERE / "RESULTS.md").write_text(generate())
