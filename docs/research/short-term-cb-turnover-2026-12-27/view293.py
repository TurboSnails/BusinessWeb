"""Build a standalone comparison from the audited totals and the paired bars."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def build():
    def load(name):
        return json.loads((HERE / name).read_text(encoding="utf-8"))

    audit, results, stress = map(load, ("audit.json", "results.json", "stress.json"))
    series = {}
    for k in "PDB":
        r = results[k]
        years = [audit[k]["years"].get(str(y), [0, 0, 0]) for y in range(2018, 2027)]
        assert sum(v[0] for v in years) == r["n"]
        assert abs(sum(v[1] for v in years) - r["value"]) < 0.01
        series[k] = {
            "years": years,
            "n": r["n"],
            "annual": r["annual"],
            "t": r["t"],
            "value": r["value"],
        }
    pair = {k: stress[k]["common"] for k in ("30", "60")}
    assert pair["30"]["n"] == pair["60"]["n"]
    assert abs(pair["30"]["base"] - pair["60"]["base"]) < 0.01
    data = json.dumps({"series": series, "pair": pair}, allow_nan=False)
    page = (HERE / "viewer.tpl").read_text(encoding="utf-8").replace("__DATA__", data)
    (HERE / "viewer.html").write_text(page, encoding="utf-8")


if __name__ == "__main__":
    build()
