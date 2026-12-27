"""Extract the exact order intervals, reconcile totals with the independent 5m tape."""

import hashlib
import json
import zipfile

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
from fetch335 import CACHE, HERE, OLD, fetch, orders, task

COLS = ["start", "o", "h", "l", "c", "v", "end", "q", "count", "b", "a", "ignore"]
VOL = ["v", "q", "b", "a"]
KINDS = ["spot", "perp", "mark"]
SCALE = 100000000


def times(r, lag=0):
    start = pd.Timestamp(r.day + " 17:05")
    end = pd.Timestamp(r.exit + " 17:20") + pd.offsets.Minute(lag)
    return pd.date_range(start, end, freq="min", inclusive="left")


def read(rec):
    p = CACHE / (rec["key"] + ".zip")
    assert hashlib.sha256(p.read_bytes()).hexdigest() == rec["sha256"]
    with zipfile.ZipFile(p) as z:
        assert len(z.namelist()) == 1
        header = not z.open(z.namelist()[0]).read(1).isdigit()
    df = pd.read_csv(p, skiprows=int(header), names=COLS)
    unit = 1000 if df.start.min() > 10**14 else 1
    assert (df.start % (60000 * unit) == 0).all()
    regular = (df.end + 1 - df.start) == 60000 * unit
    rec["incomplete"] = df.loc[~regular, ["start", "end"]].to_numpy().tolist()
    df = df[regular].copy()
    df.index = pd.to_datetime(df.start // unit, unit="ms")
    assert df.index.is_monotonic_increasing and df.index.is_unique
    assert (df.h >= df[["o", "c"]].max(axis=1)).all() and (
        df.l <= df[["o", "c"]].min(axis=1)
    ).all()
    assert (df.l > 0).all() and (df.v >= df.b).all() and (df.q >= df.a).all()
    return df[["h", "l", "c", *VOL]]


def recover(coin, k, df, ix, fixes):
    missing = ix.difference(df.index)
    for day in missing.normalize().unique():
        src = fetch(task(coin, k, str(day.date())))
        new = read(src)
        keep = missing.intersection(new.index)
        print(coin, k, day, len(keep), flush=True)
        fixes.append({**src, "recovered": len(keep)})
        df = pd.concat([df, new.loc[keep]]).sort_index()
    return df


def main():
    history = json.loads((OLD / "audit.json").read_text())
    sources = json.loads((HERE / "sources.json").read_text())
    tape = pd.read_csv(OLD / "tape.csv.gz")
    fixes = []
    qc = {}
    for c, g in orders().groupby("coin"):
        q = history[c]["orders"]
        ix = pd.DatetimeIndex(
            np.concatenate(
                [
                    times(r, order["closeExtra"])
                    for r, order in zip(g.itertuples(), q, strict=True)
                ]
            )
        )
        assert ix.is_unique and ix.is_monotonic_increasing
        output = pd.DataFrame(index=ix)
        qc[c] = {"minutes": len(ix)}
        for k in KINDS:
            raw = pd.concat(
                [read(rec) for rec in sources if rec["coin"] == c and rec["kind"] == k],
                verify_integrity=True,
            )
            raw = recover(c, k, raw, ix, fixes)
            df = raw.reindex(ix)
            missing = df.index[df.c.isna()]
            print(c, k, len(ix), "missing", len(missing), list(missing[:4]), flush=True)
            gaps = [
                {"start": str(t[0]), "end": str(t[-1]), "n": len(t)}
                for t in np.split(
                    missing,
                    np.flatnonzero(np.diff(missing) != np.timedelta64(1, "m")) + 1,
                )
                if len(t)
            ]
            qc[c][k] = {"missing": len(missing), "gaps": gaps}
            if k != "mark":
                use = tape[(tape.coin == c) & (tape.kind == k)].copy()
                use.index = pd.to_datetime(use.day) + pd.to_timedelta(
                    use.minute, unit="min"
                )
                calc = (
                    raw[VOL]
                    .groupby(raw.index.floor("5min"))
                    .sum(min_count=5)
                    .reindex(use.index)
                )
                dif = np.abs(
                    calc.to_numpy()
                    - use[["volume", "amount", "buyVolume", "buyAmount"]].to_numpy()
                )
                dead = df.v.eq(0)
                qc[c][k].update(
                    zero=int(dead.sum()),
                    compared=len(dif),
                    absMax=np.nanmax(dif, axis=0).tolist(),
                    mismatch=int((~(dif <= 1e-6).all(axis=1)).sum()),
                )
                print(qc[c][k], flush=True)
                output[k + "_zero"] = dead.astype("int64")
            for name in ["c"] if k == "perp" else ["c", "h", "l"]:
                values = df[name].fillna(0)
                output[k + "_" + name] = np.rint(values * SCALE).astype("int64")
                assert (np.abs(values - output[k + "_" + name] / SCALE) < 1e-8).all()
        output.insert(0, "minute", ix.asi8 // 60000000000)
        pq.write_table(
            pa.Table.from_pandas(output, preserve_index=False),
            HERE / (c + ".parquet"),
            compression="zstd",
            use_dictionary=False,
            column_encoding="DELTA_BINARY_PACKED",
        )
    (HERE / "quality.json").write_text(
        json.dumps(
            {
                "markets": qc,
                "fixes": fixes,
                "partial": {
                    r["key"]: r["incomplete"] for r in sources if r["incomplete"]
                },
            },
            indent=2,
        )
        + "\n"
    )


if __name__ == "__main__":
    main()
