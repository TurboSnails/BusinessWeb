"""Post-result concentration measures, using fixed outcomes and dates."""

import gzip
import json

import pandas as pd

from run246 import HERE, save


def audit():
    x = pd.read_csv(
        HERE / "events.csv.gz",
        dtype={"id": str, "code": str},
        float_precision="round_trip",
    )
    z = pd.read_csv(HERE / "residual.csv", dtype=str, keep_default_na=False)
    a = x[x.type == "A"]
    r = x[x.type == "R"]
    q = (
        z[["id", "code", "anchor"]]
        .merge(r, on=["id", "code"])
        .merge(
            a,
            left_on=["anchor", "code"],
            right_on=["id", "code"],
            suffixes=("_r", "_a"),
        )
    )
    lag = q.t_r - q.t_a
    assert (lag >= 0).all()
    book = json.loads(gzip.decompress((HERE / "books.json.gz").read_bytes()))
    v = x[x.V].groupby("day").net.mean()
    p = sorted(
        [[b[0], b[1], b[2], b[5] - b[4]] for b in book["V"]["trades"]],
        key=lambda b: -b[-1],
    )
    top = sum(b[-1] for b in p[:5])
    out = {
        "paired": len(q),
        "same": int((lag == 0).sum()),
        "partial": int(lag.between(1, 4).sum()),
        "separate": int((lag >= 5).sum()),
        "day_median": v.median(),
        "best_days": v.nlargest(5).to_dict(),
        "skip_one": v.drop(v.idxmax()).mean(),
        "skip_five": v.drop(v.nlargest(5).index).mean(),
        "pnl5": top,
        "others": sum(b[-1] for b in p[5:]),
        "trades": p[:5],
    }
    save("audit.json", out)
    return out


if __name__ == "__main__":
    print(audit())
