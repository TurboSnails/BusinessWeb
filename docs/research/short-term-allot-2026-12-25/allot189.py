"""L-189. Per-issue cash flows. First stage doesn't need the sampled prospectuses."""

import math
import sys
from decimal import Decimal as D

import numpy as np
import pandas as pd

from fetch189 import HERE, chosen, gzip, json, write

ROOT = HERE.parents[2]
sys.path[:0] = [str(ROOT / "research-py"), str(HERE.parent / "short-term-theme-2026-12-23")]
from engine import limit_ratio
from factorlab import store
from factorlab.backtest import cost_model, slippage_model

TICKET = 100000
START = "2017-09-08"
END = "2023-09-28"
RULES = ["A", "H", "C", "L", "HC"]
FEE = cost_model("cn")


def read(name):
    return json.loads(gzip.decompress((HERE / (name + ".json.gz")).read_bytes()))


def save(name, z):
    (HERE / (name + ".json")).write_text(
        json.dumps(z, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
    )


def bonds(issues):
    snap = json.loads(
        gzip.decompress((HERE.parent / "cbond-double-low-2026-11-30/inputs.json.gz").read_bytes())
    )
    calendar = [x for x in snap["dates"] if x <= END]
    listed = {r["SECURITY_CODE"]: r for r in snap["cb_list"]}
    quotes = {}
    for x in issues:
        code = x["SECURITY_CODE"]
        assert x["LISTING_DATE"][:10] == listed[code]["LISTING_DATE"][:10]
        col = snap["cb_daily_cols"][code]
        idx = 0
        v = 0
        rows = []
        start = calendar.index(x["LISTING_DATE"][:10])
        for diff, c in zip(col["d"], col["c"]):
            idx += diff
            if idx > start + 5:
                break
            if c is not None:
                v += c
                if idx >= start and v > 0:
                    rows.append([calendar[idx], v / 1000])
        assert rows and rows[0][0] == calendar[start] and len(rows) >= 2
        quotes[code] = rows[:2]
    return quotes


def stock_inputs(issues):
    codes = sorted({x["CONVERT_STOCK_CODE"] for x in issues})
    cutoff = pd.Timestamp(END)
    assert cutoff < store.lockbox_start("cn")
    assert cutoff == pd.Timestamp(END) < pd.Timestamp("2023-11-01")
    df = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=[
            "date",
            "code",
            "open",
            "close",
            "close_adj",
            "open_adj",
            "volume",
            "amount",
            "mcap_float",
            "is_st",
            "is_suspended",
            "ref_close",
        ],
        filters=[
            ("date", ">=", pd.Timestamp("2015-01-01")),
            ("date", "<=", cutoff),
            ("code", "in", codes),
        ],
    )
    assert df.date.max() <= cutoff and not df.duplicated(["date", "code"]).any()
    cal = pd.DatetimeIndex(sorted(df.date.unique()))
    raw = json.loads(
        gzip.decompress((HERE.parent / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz").read_bytes())
    )
    e = {d: o for d, o, *_ in raw["kline"]["510300_fqt0"] if "2015-01-01" <= d <= END}
    assert list(e) == list(cal.strftime("%Y-%m-%d"))
    div = {a["ex"]: a["per10"] / 10 for a in raw["fhsp"]["510300"]["dividends"] if a["ex"] <= END}
    found = {}
    for k, g in df.groupby("code"):
        a = g.set_index("date").reindex(cal)
        x = {
            c: a[c].to_numpy(dtype=float, na_value=np.nan)
            for c in ["open", "close", "open_adj", "close_adj", "mcap_float", "ref_close"]
        }
        live = a.is_suspended.eq(False).fillna(False) & (a.volume > 0) & (a.close > 0) & (a.open > 0)
        st = a.is_st.ne(False).fillna(True).to_numpy(dtype=bool)
        x.update(live=live.to_numpy(dtype=bool), st=st, sessions=live.cumsum().to_numpy())
        x["adv"] = a.amount.where(live).rolling(20, min_periods=10).median().shift().to_numpy()
        x["slip"] = slippage_model("cn").rate(x["adv"])
        ratio = limit_ratio([k], cal, st[:, None]).ravel()
        for side, field in [(1, "ceiling"), (-1, "floor")]:
            x[field] = np.floor(x["ref_close"] * (1 + side * ratio) * 100 + 0.500001) / 100
        found[k] = x
    return cal, found, e, div


def size(limit, amount, star):
    # Board-lot sizing using only the limit price, in integer ten-thousandths of CNY.
    lot = int(D(str(limit)) * 100) * 10100
    quota = int(D(str(amount)) * 10000)
    assert lot > 0 and quota > 0 and D(str(amount)) * 10000 == quota
    n = 10**9 // lot
    while n:
        face = (n * 100 * quota // 10000000) * 1000
        if n * lot + face * 10000 <= 10**9:
            break
        n -= 1
    if n == 0 or face <= 0 or (star and n < 2):
        return 0, 0
    return n * 100, face


def charges(amount, d, sell):
    r = FEE.rates(d)[int(sell)]
    return max(5, amount * FEE.commission) + amount * (r - FEE.commission)


def flags(rate, r5, cap):
    return {
        "A": True,
        "H": rate >= 0.15,
        "C": r5 <= 0.05,
        "L": cap >= 5e9,
        "HC": rate >= 0.15 and r5 <= 0.05,
    }


def one(row, ctx, quotes):
    cal, stk, index, div = ctx
    k = row["SECURITY_CODE"]
    c = row["CONVERT_STOCK_CODE"]
    d = row["SECURITY_START_DATE"][:10]
    s = row["PUBLIC_START_DATE"][:10]
    i = cal.get_loc(d)
    sub = cal.get_loc(s)
    assert sub == i + 1 and row["ISSUE_PRICE"] == row["PAR_VALUE"] == 100
    a = row["FIRST_PER_PREPLACING"]
    z = {
        "bond": k,
        "stock": c,
        "date": d,
        "subscribe": s,
        "amount": a,
        "sample": chosen(d),
        "status": "excluded",
        "rules": [],
    }
    if c not in stk:
        return dict(z, reason="no_stock")
    x = stk[c]
    if not x["live"][i - 1] or x["st"][i - 1] or x["sessions"][i - 1] < 120:
        return dict(z, reason="ineligible")
    adv = x["adv"][i]
    cap = x["mcap_float"][i - 1]
    if not adv >= 3e6 or not cap > 0 or not x["close_adj"][i - 6] > 0:
        return dict(z, reason="missing_or_thin")
    prev = x["close"][i - 1]
    r5 = x["close_adj"][i - 1] / x["close_adj"][i - 6] - 1
    z.update(
        adv=adv,
        cap=cap,
        r5=r5,
        prev=prev,
        weight=a / prev,
        rules=[v for v, ok in flags(a / prev, r5, cap).items() if ok],
        status="unfilled",
        cash=0.0,
        market=0.0,
        stock_pnl=0.0,
        bond_pnl=0.0,
        cost=0.0,
        carry=0.0,
        next=0.0,
        stress=0.0,
        cut=0.0,
        paid=0.0,
        face=0,
        raw_net=0.0,
        stuck=False,
    )
    if not x["live"][i] or not x["ref_close"][i] > 0 or x["open"][i] >= x["ceiling"][i] - 0.00499:
        return dict(z, reason="unavailable")
    limit = math.floor(x["ref_close"][i] * 105 + 1e-6) / 100
    qty, face = size(limit, a, c.startswith("688"))
    if not qty:
        return dict(z, reason="no_lot")
    if x["open"][i] > limit:
        return dict(z, reason="over_limit")
    j = sub
    while j <= sub + 20 and (not x["live"][j] or not x["open"][j] > x["floor"][j] + 0.00499):
        j += 1
    stuck = j > sub + 20
    if stuck:
        j = sub + 20
    sell = cal[j].date().isoformat()
    stock_days = (cal[j] - cal[i]).days
    buy = qty * x["open"][i]
    out = 0 if stuck else buy * x["open_adj"][j] / x["open_adj"][i]
    sb = buy * x["slip"][i]
    ss = out * x["slip"][j]
    paid = buy + sb + charges(buy, d, False)
    assert paid + face <= TICKET
    received = out - ss - (0 if stuck else charges(out, sell, True))
    stock = received - paid
    (day, px), (day2, px2) = quotes[k]
    days = (pd.Timestamp(day) - cal[i]).days
    assert days > 0 and day2 > day and day2 <= END
    debt = face * px / 100
    pnl = debt * 0.998 - face
    fee = (paid - buy) + (out - received) + debt * 0.002
    mkt = (index[sell] + sum(v for dt, v in div.items() if d < dt <= sell)) / index[d] - 1
    carry = 0.02 / 365 * (paid * stock_days + face * days)
    raw = stock + pnl
    cash = raw - carry
    market = raw - mkt * paid - 0.02 / 365 * face * days
    stress = cash - sb - ss - 0.008 * debt - 0.02 / 365 * sb * stock_days
    later = (
        cash
        + face * (px2 - px) / 100 * 0.998
        - 0.02 / 365 * face * (pd.Timestamp(day2) - pd.Timestamp(day)).days
    )
    # Split/dividend adjusted marks; bond held at cost through listing.
    marks = [
        buy * t / x["open_adj"][i] if np.isfinite(t) and t > 0 else None for t in x["close_adj"][i:j]
    ]
    return dict(
        z,
        status="filled",
        stuck=stuck,
        limit=limit,
        qty=qty,
        open=x["open"][i],
        sell=sell,
        sell_delay=j - sub,
        stock_in=buy,
        stock_out=out,
        paid=paid,
        received=received,
        stock_pnl=stock,
        face=face,
        list_day=day,
        list_price=px,
        later_day=day2,
        later_price=px2,
        days=days,
        bond_pnl=pnl,
        carry=carry,
        cost=fee,
        raw_net=raw / TICKET,
        cash=cash / TICKET,
        market=market / TICKET,
        benchmark=mkt,
        stress=stress / TICKET,
        cut=(cash - 0.05 * debt * 0.998) / TICKET,
        next=later / TICKET,
        stock_marks=marks,
        stock_intraday=x["close_adj"][i] / x["open_adj"][i] - 1,
        stock_after=out / (buy * x["close_adj"][i] / x["open_adj"][i]) - 1,
    )


def build():
    issues = [x for x in read("issues")["rows"] if not x["SECURITY_CODE"].startswith("404")]
    assert len(issues) == len({(r["CONVERT_STOCK_CODE"], r["PUBLIC_START_DATE"]) for r in issues}) == 765
    quotes = bonds(issues)
    ctx = stock_inputs(issues)
    assert all(ctx[0].get_loc(t) == ctx[0].get_loc(d) + 1 for (d, _), (t, _) in quotes.values())
    q = [one(x, ctx, quotes) for x in issues]
    days = [a for a in ctx[2] if a >= START]
    write("events", {"days": days, "rows": q})
    from collections import Counter

    print(Counter(r.get("reason", r["status"]) for r in q))
    for k in RULES:
        s = pd.DataFrame([r for r in q if k in r["rules"]])
        print(
            k,
            len(s),
            s.date.nunique(),
            s.status.value_counts().to_dict(),
            s.groupby("date")[["cash", "market", "next", "stress", "cut"]]
            .mean()
            .mean()
            .round(6)
            .tolist(),
        )


if __name__ == "__main__":
    build()
