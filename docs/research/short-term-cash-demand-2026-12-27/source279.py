"""Construct the frozen pre-lockbox aggregate comparison and ETF distribution panel."""

import csv
import gzip
import hashlib
import json
import sys
import zipfile
from datetime import datetime
from decimal import Decimal
from itertools import groupby, pairwise
from pathlib import Path

from openpyxl import load_workbook

HERE = Path(__file__).resolve().parent
SYMS = ["XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY"]
CASH = "https://www.ssga.com/library-content/products/fund-data/etfs/us/spdr-etf-historical-distributions.xlsx"
KF = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/10_Portfolios_Prior_12_2_Daily_CSV.zip"


def iso(v):
    return datetime.strptime(v.strip(), "%m/%d/%Y").date().isoformat()


def daily(lines):
    ready = False
    for line in lines:
        if not ready:
            ready = b"Average Value Weighted Returns -- Daily" in line
            continue
        key = line[:8]
        if not key.isdigit():
            if line.startswith(b","):
                continue
            break
        if key > b"20231031":
            break
        if key < b"19800101":
            continue
        row = next(csv.reader([line.decode()]))
        bp = [int(Decimal(v.strip()) * 100) for v in row[1:]]
        assert len(bp) == 10 and min(bp) > -9999
        yield key.decode(), bp


def archive(file):
    with zipfile.ZipFile(file) as z, z.open(z.namelist()[0]) as f:
        values = list(daily(f))
    assert values[0][0] == "19800102" and values[-1][0] == "20231031"
    assert all(a[0] < b[0] for a, b in pairwise(values))
    by_month = [list(g) for m, g in groupby(values, lambda r: r[0][:6])]
    assert len(by_month) == 526
    rows = []
    for i, month in enumerate(by_month):
        assert len(month) >= 16 or month[0][0][:6] == "200109"
        for name, seq in [
            ("C", month[-16:-10]),
            ("P", month[-10:-4]),
            ("R", month[-4:] + (by_month[i + 1][:2] if i + 1 < len(by_month) else [])),
        ]:
            if len(seq) != 6:
                assert (name == "R" and i == 525) or (
                    name == "C" and month[0][0][:6] == "200109"
                )
                continue
            rows.append(
                [month[-1][0][:6], name, [d for d, _ in seq], [r for _, r in seq]]
            )
    return rows


def distributions(file):
    w = load_workbook(file, read_only=True, data_only=True)
    dist = {k: {} for k in SYMS}
    for row in w["dividend"].values:
        k = row[1]
        if k not in dist:
            continue
        ex = iso(row[3])
        if ex > "2026-11-25":
            continue
        pay = iso(row[5])
        if k == "XLE" and ex == "2002-12-20" and pay == "2002-01-31":
            pay = "2003-01-31"
        amount = sum(Decimal(str(v or "0").strip() or "0") for v in row[6:9])
        assert ex not in dist[k] and pay >= ex and amount >= 0
        dist[k][ex] = [float(amount), pay]
    return dist


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    files = [folder / "cash.xlsx", folder / "mom.zip"]
    cash = distributions(files[0])
    spy = json.loads(
        (HERE.parent / "short-term-mix-rebalance-2026-12-26/spy.json").read_text()
    )
    assert hashlib.sha256(files[0].read_bytes()).hexdigest() == spy["sha256"]
    pay = {
        iso(r[3]): iso(r[5])
        for r in load_workbook(files[0], read_only=True, data_only=True)[
            "dividend"
        ].values
        if r[1] == "SPY" and iso(r[3]) in spy["cash"]
    }
    assert set(pay) == set(spy["cash"])
    (HERE / "spy-pay.json").write_text(json.dumps(pay, indent=2, sort_keys=True) + "\n")
    french = archive(files[1])
    print([len(v) for v in cash.values()], len(french))
    data = {
        "source": [
            [url, hashlib.sha256(p.read_bytes()).hexdigest()]
            for url, p in zip([CASH, KF], files)
        ],
        "cash": cash,
        "french": french,
    }
    (HERE / "inputs.json.gz").write_bytes(
        gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0)
    )
