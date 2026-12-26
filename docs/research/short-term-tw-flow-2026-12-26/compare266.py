"""Compare P membership with identical fund flows, only changing the quotes."""

import json

import numpy as np
import pandas as pd
from flow266 import ROOT, load, panel


def keys(df):
    return set(zip(df.date, df.code))


def main():
    days, codes, a = load()
    changes = pd.read_csv(ROOT / "differences.csv")
    final = pd.read_csv(ROOT / "signals.csv.gz")
    result = {}
    for name, delta in [
        ("initial", changes[changes.reason == "full"]),
        ("allAvailable", changes),
    ]:
        alt = {k: v.copy() for k, v in a.items()}
        i, j = np.searchsorted(days, delta.date), np.searchsorted(codes, delta.code)
        for k in ("o", "h", "l", "c", "vol", "amt"):
            alt[k][i, j] = delta[k]
        prev = panel(days, codes, alt)
        hit = keys(final[final.P])
        older = keys(prev[prev.P])
        result[name] = {
            "dates": int(delta.date.nunique()),
            "changedRows": len(delta),
            "before": len(older),
            "after": len(hit),
            "added": len(hit - older),
            "lost": len(older - hit),
            "eligibleBefore": len(prev),
            "eligibleAfter": len(final),
        }
    (ROOT / "comparison.json").write_text(json.dumps(result, indent=2) + "\n")
    print(result)


if __name__ == "__main__":
    main()
