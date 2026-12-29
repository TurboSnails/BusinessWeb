"""Optional rebuild of the compact historical execution inputs (research-py environment)."""
import gzip
import hashlib
import json
import os
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
LAB = HERE.parents[2] / "research-py"
FILE = HERE.parent / "short-term-dividend-clock-2026-12-29/lots.csv.gz"


def main():
    cutoff = json.loads((LAB / "factorlab/lockbox.json").read_text())["markets"]["cn"]["start"]
    end = "2023-08-15"
    if cutoff <= end:
        raise ValueError("date range is no longer available")
    lots = pd.read_csv(FILE, dtype={"code": str}, parse_dates=["buy", "date", "ex"])
    lots = lots[lots.high]
    fields = ["code", "date", "open", "close", "ref_close", "is_suspended", "is_st", "volume", "amount"]
    path = Path(os.environ.get("FACTORLAB_DATA", LAB / "factor-data")) / "cn/prices.parquet"
    bars = pd.read_parquet(path, columns=fields,
        filters=[("date", ">=", pd.Timestamp("2015-09-01")), ("date", "<=", pd.Timestamp(end))])
    days = pd.DatetimeIndex(bars.date.unique()).sort_values()
    if days[-1] > pd.Timestamp(end):
        raise ValueError("invalid calendar")
    names = pd.Index(sorted(lots.code.unique()))
    bars = bars[bars.code.isin(names)]
    assert not bars.duplicated(["date", "code"]).any()
    i = days.get_indexer(bars.date)
    j = names.get_indexer(bars.code)
    shape = (len(days), len(names))
    take = np.zeros(shape, dtype=bool)
    codes = names.get_indexer(lots.code)
    for field, offsets in (("buy", [0]), ("ex", [-1, 0]), ("date", range(-1, 11))):
        ix = days.get_indexer(lots[field])
        assert ix.min() > 0 and ix.max() + max(offsets) < len(days)
        for offset in offsets:
            take[ix+offset, codes] = True

    def matrix(x):
        dest = np.full(shape, np.nan)
        dest[i, j] = x
        return dest

    op = matrix(bars.open)
    close = matrix(bars.close)
    ref = matrix(bars.ref_close)
    live = matrix((bars.volume > 0) & ~bars.is_suspended.fillna(True))
    st = matrix(bars.is_st.fillna(False))
    adv = pd.DataFrame(matrix(bars.amount)).rolling(20, min_periods=10).median().shift(1).to_numpy()
    tiers = np.select([adv >= 1e9, adv >= 2e8, adv >= 5e7], [5, 10, 20], 40)
    calendar = days.strftime("%Y-%m-%d").tolist()
    lines = ["code,date,open,close,ref,live,st,slipBp"]
    for stock, k in zip(*np.where(take.T)):
        lines.append(f"{names[stock]},{calendar[k]},{op[k,stock]},{close[k,stock]},{ref[k,stock]},"
                     f"{int(live[k,stock]==1)},{int(st[k,stock]==1)},{tiers[k,stock]}")
    payload = ("\n".join(lines)+"\n").encode()
    (HERE / "bars.csv.gz").write_bytes(gzip.compress(payload, mtime=0))
    (HERE / "calendar.json").write_text(json.dumps(calendar, indent=1)+"\n")
    print(len(lines)-1, "rows", hashlib.sha256(payload).hexdigest())


if __name__ == "__main__":
    main()
