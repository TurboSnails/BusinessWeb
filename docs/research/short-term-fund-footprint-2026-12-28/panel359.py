"""The trade slice is produced before, and without, any ownership information."""

import sys

import numpy as np
import pandas as pd

from fetch359 import DATES, HERE

sys.path.insert(0, str(HERE.parent / "short-term-volume-2026-12-25"))
import l173 as old


def panel():
    assert old.CUT <= pd.Timestamp("2023-11-01")
    m = old.Market()
    v, sign = old.raw_tape(m)
    times = m.days.searchsorted(pd.to_datetime(DATES), side="right") - 1
    assert m.days[-1] < old.CUT and times[-1] + 26 <= m.last
    raw = pd.read_parquet(
        old.store.market_dir("cn") / "prices.parquet",
        columns=["date", "code", "close"],
        filters=[("date", "in", m.days[times]), ("date", "<", old.CUT)],
    )
    quotes = raw.set_index(["date", "code"]).close
    samples = []
    for i, t in enumerate(times[1:], 1):
        idx = np.flatnonzero(
            m.pool[t]
            & np.isfinite(v[t - 1])
            & np.isfinite(v[t])
            & m.codes.str.startswith(("00", "30", "60", "68"))
        )
        masks, bases = old.patterns(
            v[t - 10 : t + 1, idx], sign[t - 10 : t + 1, idx], m.c[t - 59 : t + 1, idx]
        )
        ids = idx[bases[2]]
        gross, net, stress, status = m.legs(t, ids, t + 6)
        assert np.isfinite(gross + net + stress).all() and not (status == 3).any()
        codes = m.codes[ids]
        before = m.c[times[i - 1], ids]
        before = np.where(before > 0, before, np.nan)
        part = pd.DataFrame(
            {
                "period": DATES[i],
                "day": m.days[t],
                "code": codes,
                "hit": masks[2][bases[2]],
                "pos": (sign[t - 9 : t + 1, ids] > 0).sum(axis=0),
                "neg": (sign[t - 9 : t + 1, ids] < 0).sum(axis=0),
                "industry": m.ind[t, ids],
                "cap": m.cap[t, ids],
                "raw": quotes.loc[m.days[t]].reindex(codes).to_numpy(),
                "early": m.c[t - 10, ids] / before - 1,
                "recent": m.c[t, ids] / m.c[t - 10, ids] - 1,
                "gross": gross,
                "net": net,
                "stress": stress,
                "status": status,
            }
        )
        assert part.hit.any() and (~part.hit).any() and part.raw.gt(0).all()
        samples.append(part)
        print(DATES[i], len(part), flush=True)
    sec = pd.read_parquet(
        old.store.market_dir("cn") / "securities.parquet",
        columns=["code", "exchange", "delist_date"],
        filters=[
            ("delist_date", ">=", pd.Timestamp(DATES[0])),
            ("delist_date", "<=", pd.Timestamp(DATES[-1])),
        ],
    )
    active = m.codes[(m.c[times[0] : times[-1] + 1] > 0).any(axis=0)]
    gone = sec.loc[
        sec.exchange.isin(["SSE", "SZSE"]) & sec.code.isin(active), "code"
    ].sort_values()
    gone.to_csv(HERE / "delisted.csv", index=False)
    pd.concat(samples, ignore_index=True).to_csv(
        HERE / "trades.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )


if __name__ == "__main__":
    panel()
