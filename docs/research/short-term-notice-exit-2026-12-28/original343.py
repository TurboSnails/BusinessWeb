"""Reproduce all 14 original books (seven portfolios, two fee scenarios)."""

import gzip
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
S = HERE.parent / "short-term-shareholder-filter-2026-12-26"
B = HERE.parent / "short-term-seats-2026-12-27"
A = HERE.parent / "short-term-abnormal-2026-12-28"
sys.path.insert(0, str(S))
from book242 import account, lib
from run242 import quotes

BOOKS = ["G", "E", "U", "PP", "PN", "NP", "NN"]
RULES = [k + d for k in BOOKS for d in "PM"]
TRADES = ["signal", "code", "buy", "sold", "qty", "paid", "received"]


def save(name, frame):
    (HERE / (name + ".csv.gz")).write_bytes(
        gzip.compress(frame.to_csv(index=False).encode(), mtime=0)
    )


def read(name):
    return pd.read_csv(
        HERE / (name + ".csv.gz"),
        dtype={"code": str, "id": str},
        float_precision="round_trip",
    )


def load(path):
    return json.loads(path.read_text())


def write(name, obj):
    (HERE / (name + ".json")).write_text(
        json.dumps(obj, allow_nan=False, default=lambda v: v.item(), indent=2) + "\n"
    )


def original(m):
    z = pd.concat(
        [
            pd.read_csv(path, dtype={"code": str}).rename(columns={"rule": "book"})[
                ["day", "code", "book", "t", "j"]
            ]
            for path in [S / "roster.csv", B / "events.csv.gz"]
        ],
        ignore_index=True,
    )
    assert (m.days[z.t] == pd.to_datetime(z.day)).all() and (
        m.codes[z.j] == z.code
    ).all()
    assert not z.duplicated(["t", "j", "book"]).any()
    q = quotes(m, z)
    history = load(S / "results.json")["books"]
    others = load(B / "results.json")["results"]
    old = pd.read_csv(
        S / "fills.csv.gz", dtype={"code": str}, float_precision="round_trip"
    )
    archive = []
    curves = []
    info = {}
    for k in BOOKS:
        info[k] = {}
        for mode, slip in [("base", 1), ("stress", 2)]:
            r, d = account(m, z[z.book == k], q, slip=slip)
            b = pd.DataFrame(d["trades"], columns=TRADES)
            if k in history:
                before = history[k]["accounts"][mode]["original"]
                v = old[
                    (old.book == k) & (old["mode"] == mode) & (old.case == "original")
                ]
                pd.testing.assert_frame_equal(
                    v.rename(columns={"day": "signal"})[TRADES].reset_index(drop=True),
                    b,
                    check_exact=True,
                )
            else:
                before = others[k]["account" if slip == 1 else "doubleAccount"]
            assert r["counts"] == before["counts"] and r["open"] == 0
            assert abs(r["end"] - before.get("end", before.get("nav"))) < 1e-6
            assert abs(r["dd"] - before.get("dd", before.get("maxdd"))) < 1e-10
            print(k, mode, len(b), round(r["end"]), flush=True)
            info[k][mode] = r
            b["j"] = m.codes.get_indexer(b.code)
            b["i"] = m.days.get_indexer(pd.to_datetime(b.buy))
            b["o"] = m.days.get_indexer(pd.to_datetime(b.sold))
            assert (b.o == m.next_sell[b.i + 10, b.j]).all()
            b["units"] = (
                b.qty
                * np.array([q[i, j][0] for i, j in zip(b.i, b.j, strict=True)])
                / m.o[b.i, b.j]
            )
            archive.append(b.assign(book=k, mode=mode))
            curves.append(
                pd.DataFrame(
                    d["path"], columns=["day", "cash", "exposure", "nav"]
                ).assign(book=k, mode=mode)
            )
    save("inventory", pd.concat(archive, ignore_index=True))
    save("original", pd.concat(curves, ignore_index=True))
    write("baseline", info)


if __name__ == "__main__":
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    original(lib.Market())
