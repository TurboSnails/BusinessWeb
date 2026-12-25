"""L-173, PLAN 9e8fed47a. Independent P0/P2 selection, before A/B/C coverage."""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "short-term-events-2026-12-25"))
from scan import CUT, Market, store


def patterns(o, c, v, suspended):
    """Eleven consecutive exchange sessions, oldest first, one column per code."""
    valid = ~suspended & (o > 0) & (c > 0) & (v > 0)
    valid &= np.isfinite(o) & np.isfinite(c) & np.isfinite(v)
    up, down = c[1:] > o[1:], c[1:] < o[1:]
    more, less = v[1:] > v[:-1], v[1:] < v[:-1]
    p0 = valid[-3:].all(0) & down[-2] & less[-2] & up[-1] & more[-1]
    nu, nd = up.sum(0), down.sum(0)
    vu = np.where(up, v[1:], 0).sum(0)
    vd = np.where(down, v[1:], 0).sum(0)
    p2 = (valid.all(0) & (nu >= 3) & (nd >= 3)
          & (3 * (up & more).sum(0) >= 2 * nu)
          & (3 * (down & less).sum(0) >= 2 * nd)
          & (10 * vu * nd >= 13 * vd * nu))
    return p0, p2


def summarize(m, t, j):
    assert len(t) and np.all((np.diff(t) > 0) | ((np.diff(t) == 0) & (np.diff(j) > 0)))
    dates = m.days.strftime("%Y-%m-%d")
    digest = hashlib.sha256()
    for i, k in zip(t, j):
        digest.update(f"{dates[i]},{m.codes[k]}\n".encode("utf-8"))
    gross, net, _, status = m.legs(t, j, t + 6)
    assert np.isin(status, [0, 1, 2]).all() and np.isfinite([gross, net]).all()
    assert (gross[status == 1] == 0).all() and (net[status == 1] == 0).all()
    return dict(signals=len(t), sha256=digest.hexdigest(),
                filled=int((status != 1).sum()), no_fill=int((status == 1).sum()),
                sold_on_plan=int(((status == 0) & (m.next_sell[t + 6, j] == t + 6)).sum()),
                sold_later=int(((status == 0) & (m.next_sell[t + 6, j] > t + 6)).sum()),
                stuck=int((status == 2).sum()),
                gross_mean=float(gross.mean()), net_mean=float(net.mean()))


def main():
    assert CUT <= pd.Timestamp("2023-11-01")
    m = Market()
    ts = np.flatnonzero(m.days.year == 2022)
    js = np.flatnonzero(m.codes.str.fullmatch(r"600[0-9]{3}"))
    days, codes = m.days[ts[0] - 10:ts[-1] + 1], m.codes[js]
    assert days[-1] < CUT and len(days) == len(ts) + 10 and len(js)
    raw = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["date", "code", "open", "close", "volume", "is_suspended"],
        filters=[("date", ">=", days[0]), ("date", "<=", days[-1]),
                 ("code", ">=", "600000"), ("code", "<", "601000")])
    assert raw.date.isin(days).all() and raw.code.isin(codes).all()
    # Include missing rows so a gap can never compress the lookback window.
    panel = raw.set_index(["date", "code"]).reindex(pd.MultiIndex.from_product([days, codes]))
    shape = len(days), len(codes)
    bars = [panel[name].to_numpy(float).reshape(shape) for name in ("open", "close", "volume")]
    bars.append(panel.is_suspended.to_numpy(bool, na_value=True).reshape(shape))
    hits = np.empty((2, len(ts), len(js)), dtype=bool)
    for i, t in enumerate(ts):
        hits[:, i] = patterns(*(a[i:i + 11] for a in bars))
        hits[:, i] &= m.pool[t, js]
    result = {"year": 2022, "prefix": "600", "sessions": len(ts), "hold_sessions": 5,
              "basis": "all pool signals before A/B/C, no-fill = 0, decimal returns"}
    for rule, mask in zip(("P0", "P2"), hits):
        row, col = np.nonzero(mask)
        result[rule] = summarize(m, ts[row], js[col])
    output = json.dumps(result, indent=2, allow_nan=False)
    HERE.joinpath("l173_600_2022.json").write_text(output + "\n", encoding="utf-8")
    print(output)


if __name__ == "__main__":
    main()
