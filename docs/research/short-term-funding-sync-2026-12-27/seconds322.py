"""Build per-second directional trade totals, using 1e-8 coin as the volume unit."""

import gzip
import hashlib
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import pandas as pd
from fetch322 import HERE, tasks

SCALE = 100_000_000


def parse(cache, key, action, raw=False):
    file = cache / (key + ".zip")
    with file.open("rb") as fh:
        digest = hashlib.file_digest(fh, "sha256").hexdigest()
    out = cache / (key + ".seconds")
    meta = cache / (key + ".json")
    if (
        meta.exists()
        and out.exists()
        and json.loads(meta.read_text())["sha256"] == digest
    ):
        return json.loads(meta.read_text())
    day = key[4:14]
    unit = 1_000_000 if key.endswith("-s") and day >= "2025" else 1000
    start = int(pd.Timestamp(day, tz="UTC").timestamp()) + 17 * 3600
    stop = 300 if action == "date" else 7200
    qty = np.zeros(2 * stop, dtype="int64")
    value = np.zeros(2 * stop)
    previous = last_id = -1
    n = back = nonconsecutive = in_window = 0
    with ZipFile(file) as z:
        (name,) = z.namelist()
        with z.open(name) as f:
            header = not f.read(1).isdigit()
        with z.open(name) as f:
            chunks = pd.read_csv(
                f,
                skiprows=int(header),
                header=None,
                usecols=[0, 1, 2, 4, 5] if raw else [0, 1, 2, 5, 6],
                chunksize=200000,
            )
            for df in chunks:
                if raw:
                    df.columns = [0, 1, 2, 5, 6]
                ids, ts = df[0].to_numpy(), df[5].to_numpy()
                if (
                    df[6].dtype != bool
                    or df.isna().any().any()
                    or (df[[1, 2]] <= 0).any().any()
                ):
                    raise ValueError(key)
                if n == 0:
                    previous, last_id = ts[0], ids[0] - 1
                back += int(np.sum(np.diff(ts, prepend=previous) < 0))
                nonconsecutive += int(np.sum(np.diff(ids, prepend=last_id) != 1))
                previous, last_id = ts[-1], ids[-1]
                n += len(df)
                secs = ts // unit - start
                assert secs.min() >= -17 * 3600 and secs.max() < 7 * 3600, key
                mask = (secs >= 0) & (secs < stop)
                if not mask.any():
                    continue
                in_window += int(mask.sum())
                # buyer maker = true indicates a sell initiated by the taker
                ix = secs[mask] * 2 + df[6].to_numpy()[mask]
                exact = df[2].to_numpy()[mask] * SCALE
                assert np.max(np.abs(exact - np.rint(exact))) < 0.01, key
                np.add.at(qty, ix, np.rint(exact).astype("int64"))
                np.add.at(value, ix, (df[1] * df[2]).to_numpy()[mask])
    with out.open("w") as f:
        for i in np.flatnonzero(qty[::2] + qty[1::2]):
            f.write(
                f"{key},{i},{qty[i * 2]},{value[i * 2]:.12f},{qty[2 * i + 1]},{value[2 * i + 1]:.12f}\n"
            )
    facts = {
        "key": key,
        "sha256": digest,
        "rows": n,
        "inWindow": in_window,
        "timeBackwards": back,
        "idDiscontinuities": nonconsecutive,
    }
    meta.write_text(json.dumps(facts))
    return facts


def process(args):
    result = parse(*args)
    print(result["key"], flush=True)
    return result


def main(cache, partial=False):
    entries = [
        (cache, k, a)
        for k, _, a in tasks()
        if not partial or (cache / (k + ".zip")).exists()
    ]
    with ProcessPoolExecutor(3) as pool:
        results = list(pool.map(process, entries))
    if partial:
        return
    expected = json.loads((HERE / "sources.json").read_text())
    assert len(results) == len(expected) and all(
        expected[r["key"]]["sha256"] == r["sha256"] for r in results
    )
    with gzip.GzipFile(filename=str(HERE / "seconds.csv.gz"), mode="wb", mtime=0) as f:
        f.write(b"key,second,buyAtoms,buyQuote,sellAtoms,sellQuote\n")
        for _, key, _ in entries:
            f.write((cache / (key + ".seconds")).read_bytes())
    (HERE / "counts.json").write_text(json.dumps(results, indent=2) + "\n")


if __name__ == "__main__":
    main(Path(sys.argv[1]), len(sys.argv) > 2)
