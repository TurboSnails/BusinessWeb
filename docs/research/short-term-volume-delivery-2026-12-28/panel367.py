"""Build an unbalanced market panel by the report's internal trade date."""

import csv
import gzip
import hashlib
import io
import json
from datetime import date
from pathlib import Path

import numpy as np
import openpyxl
import pandas as pd
from download367 import ROOT, index

HERE = Path(__file__).resolve().parent
REFCAL = HERE.parent / "short-term-world-turn-2026-12-27/markets.json.gz"
COLS = ["open", "high", "low", "last", "close", "volume", "turnover", "delivery"]


def load():
    known = json.loads(gzip.decompress(REFCAL.read_bytes()))["^NSEI"]["bars"]
    refs = {d for d in known if "2020-01-01" <= d < "2023-11-01"}
    by_date = {}
    for item in index():
        p = ROOT / "raw" / Path(item["path"]).name
        b = p.read_bytes()
        assert (
            hashlib.sha1(b"blob " + str(len(b)).encode() + b"\0" + b).hexdigest()
            == item["sha"]
        )
        if b.startswith(b"PK"):
            book = openpyxl.load_workbook(
                io.BytesIO(b.decode().encode("latin-1")), read_only=True, data_only=True
            )
            p = ROOT / p.name
            with p.open("w") as dest:
                csv.writer(dest).writerows(book.active.values)
            book.close()
            b = p.read_bytes()
        first = b.split(b"\n", 2)[1].decode().split(",")[2].strip()
        dd, mm, yyyy = first.title().split("-")
        d = date(
            int(yyyy),
            1 + "JanFebMarAprMayJunJulAugSepOctNovDec".index(mm) // 3,
            int(dd),
        ).isoformat()
        assert "2020-01-01" <= d < "2023-11-01" and d not in by_date, d
        by_date[d] = (p, first, item["sha"])
    dates = sorted(refs | set(by_date))
    meta = {
        "missing": sorted(refs - by_date.keys()),
        "extra": sorted(by_date.keys() - refs),
        "calendar": dates,
        "files": {},
        "index_sha256": hashlib.sha256(REFCAL.read_bytes()).hexdigest(),
    }
    print(
        "days",
        len(dates),
        "missing",
        meta["missing"],
        "extra",
        meta["extra"],
        flush=True,
    )
    frames = []
    for d, (p, first, sha) in sorted(by_date.items()):
        rows = []
        with p.open() as src:
            reader = csv.reader(src, skipinitialspace=True)
            header = next(reader)
            assert [
                header[i].strip() for i in (0, 1, 2, 4, 5, 6, 7, 8, 10, 11, 13)
            ] == [
                "SYMBOL",
                "SERIES",
                "DATE1",
                "OPEN_PRICE",
                "HIGH_PRICE",
                "LOW_PRICE",
                "LAST_PRICE",
                "CLOSE_PRICE",
                "TTL_TRD_QNTY",
                "TURNOVER_LACS",
                "DELIV_QTY",
            ]
            for row in reader:
                if not row:
                    continue
                assert row[2].strip() == first
                if row[1].strip() != "EQ":
                    continue
                rows.append(
                    [row[0].strip()]
                    + [
                        float(row[i]) if row[i].strip() not in ("", "-") else np.nan
                        for i in [4, 5, 6, 7, 8, 10, 11, 13]
                    ]
                )
        frame = pd.DataFrame(rows, columns=["code", *COLS]).set_index("code")
        assert frame.index.is_unique and len(frame) > 800, (d, len(frame))
        frames.append(frame)
        meta["files"][d] = [p.name, sha, len(frame)]
    data = pd.concat(frames, keys=sorted(by_date))
    meta["records"] = len(data)
    (HERE / "sources.json").write_text(json.dumps(meta, separators=(",", ":")) + "\n")
    data.to_parquet(ROOT / "raw.parquet", compression="zstd")
    print("records", len(data), flush=True)
    return data, dates


def shape(o, c, v):
    up = c > o
    down = c < o
    more = v > v.shift(1)
    less = v < v.shift(1)
    p0 = up & down.shift(1, fill_value=False)
    q0 = p0 & more & less.shift(1, fill_value=False)

    def ten(x):
        return x.rolling(10).sum()

    u = ten(up)
    d = ten(down)
    p2 = (u >= 3) & (d >= 3)
    q2 = (
        p2
        & (3 * ten(up & more) >= 2 * u)
        & (3 * ten(down & less) >= 2 * d)
        & (10 * ten(v.where(up, 0)) * d >= 13 * ten(v.where(down, 0)) * u)
    )
    return p0, q0, p2, q2


def build(data, days):
    def wide(k):
        return data[k].unstack().reindex(days).sort_index(axis=1)

    o, h, l, last, c, v, m, d = map(wide, COLS)
    # Integer paise and hundredths of a lakh avoid float ties at the ranking boundaries.
    o, h, l, last, c, m = [(a * 100).round() for a in [o, h, l, last, c, m]]
    ok = (
        (o > 0)
        & (l > 0)
        & (h >= o)
        & (h >= c)
        & (l <= o)
        & (l <= c)
        & (v > 0)
        & (m > 0)
    )
    valid = ok & (d >= 0) & (d <= v)
    jump = (o * 10 > c.shift(1) * 8) & (o * 10 < c.shift(1) * 12)
    eligible = (valid.rolling(21).sum() == 21) & (jump.rolling(20).sum() == 20)
    ranks = (
        m.shift()
        .rolling(20)
        .median()
        .where(eligible)
        .rank(axis=1, method="first", ascending=False)
    )
    selected = ranks <= 300
    daily = (c / o - 1).where(selected)
    thirds = np.floor(
        (daily.rank(axis=1, method="first") - 1).div(selected.sum(axis=1), axis=0) * 3
    )
    ratio = d / v
    past = ratio.shift().rolling(20).median()
    p0, q0, p2, q2 = shape(o, c, v)
    index_has = np.array([d in data.index.levels[0] for d in days])
    complete = np.zeros(len(days), dtype=bool)
    complete[:-2] = index_has[1:-1] & index_has[2:]
    x, y = np.where(selected.to_numpy() & complete[:, None])
    frame = pd.DataFrame({"i": x.astype("int16"), "code": o.columns.to_numpy()[y]})

    def at(f, lag=0):
        return f.to_numpy()[x + lag, y]

    for key, f in [
        ("p0", p0),
        ("q0", q0),
        ("p2", p2),
        ("q2", q2),
        ("strong", ratio > past),
    ]:
        frame[key] = at(f)
    frame["third"] = at(thirds).astype("int8")
    frame["share"] = at(ratio)
    for lag in (1, 2):
        live = ok & (h > l)
        frame[f"live{lag}"] = at(live, lag)
        frame[f"open{lag}"] = at(o.where(live, 0), lag)
        frame[f"close{lag}"] = at(c.where(live, 0), lag)
    frame["last"] = at(last.where(live & (last > 0), 0), 1)
    frame["edge"] = at((o == h) | (o == l), 1)
    for label, price, lag in [
        ("gross", "close1", 1),
        ("lastGross", "last", 1),
        ("lateGross", "close2", 2),
    ]:
        op = frame[f"open{lag}"]
        frame[label] = (frame[price] / op - 1).where(frame[price] > 0, 0.0)
    frame["lastLive"] = frame["last"] > 0
    frame.drop(columns=["open1", "close1", "open2", "close2", "last"], inplace=True)
    frame.to_parquet(
        HERE / "features.parquet", index=False, compression="zstd", compression_level=8
    )
    print(
        "universe",
        frame.shape,
        "days",
        frame.i.nunique(),
        "excluded due to missing future reports",
        int((selected.any(axis=1).to_numpy()[:-2] & ~complete[:-2]).sum()),
        flush=True,
    )
    return frame


if __name__ == "__main__":
    build(*load())
