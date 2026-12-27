"""Build a portable viewer of the saved conditional simulations."""

import json

import numpy as np
from source275 import ROOT, read


def main():
    db = read("accounts.json.gz")
    r = read("results.json")
    checks = read("audit.json")["assignment"]
    out = {}
    for metric in ["end", *[str(y) for y in range(2013, 2024)]]:
        actual = r["actual"]["strict"][metric] - (1e6 if metric == "end" else 0)
        values = {
            k: np.array(v[metric]) - (1e6 if metric == "end" else 0)
            for k, v in db.items()
        }
        x = np.append(np.concatenate(list(values.values())), actual)
        edges = np.linspace(x.min() - 1, x.max() + 1, 37)
        entry = {"actual": actual, "min": edges[0], "max": edges[-1]}
        for key, a in values.items():
            bins = np.histogram(a, bins=edges)[0]
            assert bins.sum() == 4999
            entry[key] = {
                "bins": bins.tolist(),
                "difference": actual - a.mean(),
                "avg": a.mean(),
                "range": np.quantile(a, [0.025, 0.975]).tolist(),
                "atLeast": int(sum(a >= actual - 1e-7)),
            }
        out[metric] = entry
    data = json.dumps([out, checks], separators=(",", ":"), allow_nan=False)
    (ROOT / "viewer.html").write_text(
        (ROOT / "viewer.tpl").read_text().replace("__DATA__", data)
    )


if __name__ == "__main__":
    main()
