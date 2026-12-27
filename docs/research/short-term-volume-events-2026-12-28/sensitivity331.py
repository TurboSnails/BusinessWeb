"""Post hoc leverage diagnostics. Do not use the random-label tail as a trading test."""

import json

import numpy as np
import pandas as pd
from events331 import HERE, METRICS
from study331 import describe, intervals


def draws(y, k, rng, n):
    # Sample the k smallest independent uniforms in each row, without replacement.
    if k == 1:
        picked = y[rng.integers(len(y), size=n)]
    else:
        ix = rng.random((n, len(y))).argpartition(k - 1, axis=1)[:, :k]
        picked = y[ix].sum(1)
    return picked / k - (y.sum() - picked) / (len(y) - k)


def shuffle(f, n=9999):
    rng = np.random.default_rng(331)
    parts = {}
    for i, block in f.groupby("study"):
        out = np.zeros(n)
        for _, cell in block.groupby("cell"):
            k = int(cell.V.sum())
            out += k * draws(cell.industry_both.to_numpy(), k, rng, n)
        parts[i] = out / block.V.sum()
    return pd.DataFrame(parts)


def weighted(f):
    k = f.groupby("study").V.transform("sum")
    w = f.w * k / f.V.sum()
    return {
        "diff": f[METRICS].mul(w, axis=0).sum().to_dict(),
        "hit": f[METRICS].mul(w.clip(lower=0), axis=0).sum().to_dict(),
        "other": f[METRICS].mul(-w.clip(upper=0), axis=0).sum().to_dict(),
    }


def run():
    a = pd.read_csv(HERE / "pairs.csv.gz", dtype={"code": str})
    f = a[a.family == "events"]
    cal = pd.read_csv(HERE / "calendar.csv").day
    x = f[f.study != 240]
    out = {
        "weighted": weighted(f),
        "exclude": describe(x),
        "excludeIntervals": intervals(x, cal),
    }
    y = shuffle(f)
    hit = f.groupby("study").V.sum()
    assert list(y.columns) == list(hit.index)
    for key, values, point in [
        ("main", y.mean(axis=1), describe(f)),
        ("exclude", y.drop(columns=240).mean(axis=1), out["exclude"]),
        ("weighted", y.mul(hit, axis=1).sum(axis=1) / hit.sum(), out["weighted"]),
    ]:
        obs = point["diff"]["industry_both"]
        out[key + "Shuffle"] = {
            "observed": obs,
            "range": np.quantile(values, [0.025, 0.975]).tolist(),
            "tail": (int((values >= obs).sum()) + 1) / (len(values) + 1),
        }
    (HERE / "sensitivity.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    )
    print(out)


if __name__ == "__main__":
    run()
