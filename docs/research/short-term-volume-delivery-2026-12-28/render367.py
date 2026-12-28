"""Compare the registered friction levels on equal terms in both groups."""

import json

import pandas as pd
from delivery367 import HERE, RULES, compare, prepare


def run():
    labels = json.loads((HERE / "sources.json").read_text())["calendar"]
    s = json.loads((HERE / "results.json").read_text())
    f = prepare(pd.read_parquet(HERE / "features.parquet"))
    out = {}
    for rule in RULES:
        _, m = compare(f, rule)
        r = s[rule]
        v = {k: r[k] for k in ("n", "days", "share", "b_share")}
        # Same matched controls. Recompute their doubled costs including non-fills.
        extra = f.copy()
        extra["net"] = extra["double"]
        _, double = compare(extra, rule)
        assert m.index.equals(double.index)
        m["b_double"] = double["b_net"]
        for k in ("net", "gross", "double"):
            d = m.groupby("i")[[k, "b_" + k]].mean()
            years = []
            for year, g in d.groupby(lambda i: labels[i][:4]):
                a, b = g.mean()
                assert max(abs(a), abs(b)) < 1
                years.append({"year": year, "n": len(g), "a": a, "b": b})
            v[k] = {"a": d[k].mean(), "b": d["b_" + k].mean(), "years": years}
        assert abs(v["net"]["a"] - s[rule]["net"]) < 1e-9
        out[rule] = v
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace("__DATA__", json.dumps(out, allow_nan=False, separators=(",", ":")))
    )


if __name__ == "__main__":
    run()
