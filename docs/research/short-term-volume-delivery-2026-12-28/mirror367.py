"""Independent quote spot check on one overlapping instrument only."""

import gzip
import json

import pandas as pd
from panel367 import HERE, REFCAL, ROOT, shape


def run():
    q = json.loads(gzip.decompress(REFCAL.read_bytes()))["NIFTYBEES.NS"]["bars"]
    meta = json.loads((HERE / "sources.json").read_text())
    p = (
        pd.read_parquet(ROOT / "raw.parquet")
        .xs("NIFTYBEES", level=1)
        .reindex(meta["calendar"])
    )
    other = pd.DataFrame({d: q[d] for d in p.index if d in q}, index=None).T.reindex(
        p.index
    )
    usable = other[4].notna() & p.volume.notna()
    ratio = (other[4] / p.volume - 1).abs().where(usable)
    out = {
        "days": int(usable.sum()),
        "openMismatch": int(((other[0] - p.open).abs() > 0.005).sum()),
        "closeMismatch": int(((other[1] - p.close).abs() > 0.005).sum()),
        "volumeMismatch": int((ratio > 0).sum()),
        "maxPercent": float(ratio.max() * 100),
        "maxDate": ratio.idxmax(),
    }
    a = shape(p.open, p.close, p.volume)
    b = shape(p.open, p.close, other[4])
    for j, n in [(1, 3), (3, 11)]:
        complete = usable.rolling(n).sum() == n
        out["P" + str(j - 1)] = {
            "compared": int(complete.sum()),
            "count": int((complete & a[j]).sum()),
            "disagree": int((complete & (a[j] != b[j])).sum()),
        }
    print(out)
    (HERE / "mirror.json").write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    run()
