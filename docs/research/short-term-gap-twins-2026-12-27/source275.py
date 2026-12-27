"""Build compact pre-lockbox quotes for the L-192 universe without loading filing amounts."""

import gzip
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
BASE = ROOT.parent / "short-term-gap-calendar-2026-12-25"
OLD = ROOT.parent / "short-term-gap-audit-2026-12-25"


def save(name, data):
    (ROOT / name).write_bytes(
        gzip.compress(
            json.dumps(data, separators=(",", ":"), allow_nan=False).encode(), mtime=0
        )
    )


def read(name):
    return json.loads(
        (ROOT / name).read_bytes()
        if not name.endswith(".gz")
        else gzip.decompress((ROOT / name).read_bytes())
    )


def main():
    sys.path.insert(0, str(BASE))
    from calendar192 import CUT, Market, prices

    assert CUT <= pd.Timestamp("2023-11-01")
    cols = ["code", "day", "t", "j"]
    w = pd.read_csv(BASE / "events.csv", usecols=cols, dtype={"code": str})
    s = pd.read_csv(OLD / "events.csv", usecols=cols + ["dated"], dtype={"code": str})
    s = s[s.dated]
    w = w.merge(s, how="left", on=cols, validate="one_to_one")
    assert w.dated.count() == len(s) == 982 and len(w) == 2116
    market = Market()
    assert (
        market.days[-1] < CUT and str(market.days[market.last].date()) == "2023-09-28"
    )
    start = market.days.searchsorted("2010-01-04")
    days = [str(d.date()) for d in market.days[start : market.last + 1]]
    raw = prices(market)
    assert raw.date.max() < CUT
    f = raw[
        raw.code.isin(w.code.unique()) & raw.date.isin(market.days[w.t + 1])
    ].set_index(["date", "code"])
    del raw
    w["adv"] = market.adv[w.t.to_numpy(), w.j.to_numpy()]
    assert np.isfinite(w.adv).all()
    out = []
    for r in w.sort_values(
        ["t", "adv", "j"], ascending=[True, False, True]
    ).itertuples():
        j = r.j
        i = r.t + 1
        assert market.codes[j] == r.code and str(market.days[i - 1].date()) == r.day
        live = bool(market.buy[i, j])
        sell = min(int(market.next_sell[i + 10, j]), market.last + 1)
        record = {
            "code": r.code,
            "signal": r.day,
            "strict": bool(pd.notna(r.dated)),
            "adv": r.adv,
            "buy": int(i - start),
            "live": live,
        }
        if live:
            quote = f.loc[(market.days[i], r.code)]
            settled = sell <= market.last
            record.update(
                op=float(quote.open),
                ref=float(quote.ref_close),
                adj=market.o[i, j],
                mark=market.close_ff[i:sell, j].tolist(),
                sell=int(sell - start),
                exit=market.o[sell, j] if settled else None,
                bfee=market.rb[i],
                sfee=market.rs[sell] if settled else None,
                bslip=market.slip[i, j],
                sslip=market.slip[sell, j] if settled else None,
            )
        out.append(record)
    print(
        len(days),
        len(out),
        sum(not r["live"] for r in out),
        max(len(r.get("mark", [])) for r in out),
    )
    save("panel.json.gz", {"days": days, "orders": out})


if __name__ == "__main__":
    main()
