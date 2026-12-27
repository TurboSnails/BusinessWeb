"""Pack daily-weighted yearly means and the baseline portfolio separately."""

import json
from pathlib import Path

import pandas as pd

here = Path(__file__).resolve().parent
events = pd.read_csv(here / "events.csv.gz")
r = json.loads((here / "results.json").read_text())
out = {}
for k, t in r["results"].items():
    a = r["accounts"][k + "1"]
    out[k] = {"nav": round(a["nav"]), "fills": a["counts"]["filled"]}
    for mode in ["net0", "main", "both", "double", "delay"]:
        s = events[events[k]].groupby("day")[mode].mean().dropna()
        assert abs(s.mean() - (t["full"] if mode == "net0" else t["avg"])[mode]) < 1e-12
        out[k][mode] = {
            "avg": s.mean(),
            "days": len(s),
            "years": s.groupby(s.index.str[:4]).mean().to_dict(),
        }
(here / "viewer.html").write_text(
    (here / "viewer.tpl")
    .read_text()
    .replace("__ROWS__", json.dumps(out, allow_nan=False))
)
