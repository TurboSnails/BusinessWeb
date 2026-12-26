"""Align the largest P2 winner's disclosed August sale table with its candles."""

import hashlib
import re
from collections import Counter

import pandas as pd

from fetch233 import CACHE, HERE, f
from replay233 import p2
from run233 import lib
from source233 import read


def main():
    from pypdf import PdfReader

    k = "1210865893"
    doc = next(r for r in read(HERE / "extra.json.gz") if r["id"] == k)
    path = CACHE / (k + ".pdf")
    if not path.is_file():
        path = f.load(f.PDF + doc["path"])
    assert hashlib.sha256(path.read_bytes()).hexdigest() == doc["sha256"]
    pdf = PdfReader(path)
    sales = Counter()
    for page in pdf.pages[2:4]:
        for line in page.extract_text().splitlines():
            if line.startswith("2021/8/"):
                row = re.fullmatch(
                    r"(2021/8/\d+)\s+\d+\.\d+\s+([0-9,]+)\s+[\d.]+%", line.strip()
                )
                assert row
                sales[pd.Timestamp(row[1])] += int(row[2].replace(",", ""))
    assert len(sales) == 10 and sum(sales.values()) == 1500000
    d = pd.read_parquet(
        lib.store.market_dir("cn") / "prices.parquet",
        columns=["date", "code", "open", "close", "volume"],
        filters=[
            ("code", "==", "300032"),
            ("date", ">=", pd.Timestamp("2021-08-11")),
            ("date", "<", pd.Timestamp("2021-08-27")),
        ],
    ).sort_values("date")
    d["disclosed"] = d.date.map(sales).where(d.date.isin(sales))
    d["candle"] = (d.close > d.open).astype(int) - (d.close < d.open).astype(int)
    d["change"] = d.volume.pct_change(fill_method=None)
    d["pattern"] = d.date > pd.Timestamp("2021-08-12")
    assert len(d) == 12 and p2(d.volume.values[-11:], d.candle.values[-10:])
    d.to_csv(HERE / "pattern_case.csv", index=False)
    print(d.to_string(index=False))
    x = d[d.pattern]
    print(x.groupby("candle")[["volume", "disclosed"]].agg(["sum", "mean", "count"]))
    print(x[x.change * x.candle > 0].groupby("candle").disclosed.agg(["sum", "count"]))


if __name__ == "__main__":
    main()
