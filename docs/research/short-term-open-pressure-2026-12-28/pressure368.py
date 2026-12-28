"""L-368: preplanned passive orders. Monetary inputs in paise. Gains in basis points."""

import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
KEYS = ["A买", "A卖", "B买", "B卖"]


def limits(y, buy):
    return (y * 985 // 5000 if buy else (y * 1015 + 4999) // 5000) * 5


def match(f, buy, touch=False):
    limit = limits(f.prev, buy)
    live = (f.low > 0) & (f.high > f.low) & (f.open > 0) & (f.close > 0)
    sign = 1 if buy else -1
    boundary = 0 if touch else 1
    early = live & ((limit - f.open) * sign >= boundary)
    hit = live & ((limit - (f.low if buy else f.high)) * sign >= boundary)
    assert not (early & ~hit).any()
    price = f.open.where(early, limit)
    return limit, price, early, hit


def profit(price, end, buy, fee=15):
    sold, bought = (end, price) if buy else (price, end)
    return sold * (10000 - fee) - bought * (10000 + fee)


def stats(f, buy, name):
    f = f.reset_index(drop=True)
    limit, price, early, hit = match(f, buy)
    denom = limit * 10015 if buy else f.prev * 10000
    base_qty = 100000 * 100 * 10000 // (denom * f.groupby("day").code.transform("size"))
    if not buy:
        first = f[f.day == f.day.iloc[0]]
        fixed = f.code.map(
            dict(zip(first.code, base_qty.loc[first.index], strict=True))
        ).fillna(0)
    else:
        fixed = base_qty
    diff = profit(price, f.close, buy).where(hit, 0)
    bp = 1e4 * diff / denom

    def gain(px, end, fee=15, filled=hit):
        cash = limit * (10000 + fee) if buy else denom
        return profit(px, end, buy, fee).where(filled, 0) * 1e4 / cash

    _, alt, _, inclusive = match(f, buy, True)
    large = (f.open > 0) & (5 * (f.open - f.prev).abs() >= f.prev)
    intraday = hit & ~early
    g = pd.DataFrame(
        {
            "day": f.day,
            "code": f.code,
            "posted": 1,
            "early": early,
            "later": intraday,
            "bp": bp,
            "atOpen": bp.where(early, 0),
            "afterOpen": bp.where(intraday, 0),
            "zero": gain(price, f.close, 0),
            "double": gain(price, f.close, 30),
            "last": gain(price, f["last"]),
            "touch": gain(alt, f.close, filled=inclusive),
            "noImprove": gain(limit, f.close),
            "noLarge": bp.where(~large, 0),
            "adverse": gain(price, f.close * (0.995 if buy else 1.005)),
            "half": bp.where(bp <= 0, bp * 0.5),
            "cash": diff * base_qty / 1e6,
            "fixed": diff * fixed / 1e6,
            "filledLots": (base_qty > 0) & hit,
            "held": fixed > 0,
            "fixedHit": hit & (fixed > 0),
        }
    )
    sum_cols = [
        "posted",
        "early",
        "later",
        "cash",
        "fixed",
        "filledLots",
        "held",
        "fixedHit",
    ]
    means = [k for k in g.columns if k not in ["day", "code", *sum_cols]]
    grouped = g.groupby("day")
    day = grouped[means].mean().join(grouped[sum_cols].sum())
    day["cum"] = day.cash.cumsum()
    y = day.bp.to_numpy()
    n = len(y)
    u = y - y.mean()
    var = u @ u + 2 * sum((1 - h / 11) * (u[h:] @ u[:-h]) for h in range(1, 11))
    rng = np.random.default_rng(368 + KEYS.index(name))
    offset = rng.integers(0, n, size=(9999, (n + 10) // 11))
    total = np.r_[0, np.cumsum(np.r_[u, u[:10]])]
    lens = np.minimum(11, n - 11 * np.arange(offset.shape[1]))
    draws = (total[offset + lens] - total[offset]).sum(axis=1) / n
    r = {k: float(day[k].mean()) for k in means}
    r.update({k: float(day[k].sum()) for k in sum_cols})
    r.update(
        days=n,
        active=int(((day.early + day.later) > 0).sum()),
        before=float(day.loc[day.index < "2022", "bp"].mean()),
        after=float(day.loc[day.index >= "2022", "bp"].mean()),
        trim=float(np.sort(y)[:-10].mean()),
        t=float(y.sum() / np.sqrt(var)) if var > 0 else None,
        p=(1 + int((draws >= y.mean()).sum())) / 10000 if var > 0 else 1.0,
        openMean=float(bp[early].mean()),
        laterMean=float(bp[intraday].mean()),
        filledMean=float(bp[hit].mean()),
        large=int((large & hit).sum()),
        extra=int((inclusive & ~hit).sum()),
        fixedNames=int(f.loc[fixed > 0, "code"].nunique()),
        maxDrop=float((day["cum"] - day["cum"].cummax().clip(lower=0)).min()),
        minDay=float(min(day.cash.min(), 0)),
        minDate=day.cash.idxmin(),
        years={
            year: float(part.bp.mean()) for year, part in day.groupby(day.index.str[:4])
        },
    )
    day.insert(0, "key", name)
    return r, day.reset_index()


def judge(res):
    p = 0
    for i, r in enumerate(sorted(res.values(), key=lambda x: x["p"])):
        p = min(1, max(p, r["p"] * (len(res) - i)))
        r["holm"] = p
        r["watch"] = bool(
            r["active"] >= 200
            and min(r["early"], r["later"]) >= 100
            and (r["t"] or 0) >= 2.5
            and p <= 0.05
            and min(
                r[k]
                for k in (
                    "bp",
                    "before",
                    "after",
                    "trim",
                    "double",
                    "last",
                    "noImprove",
                    "noLarge",
                    "adverse",
                    "half",
                    "cash",
                    "fixed",
                )
            )
            > 0
        )


def run():
    f = pd.read_parquet(HERE / "orders.parquet")
    assert not ((f.open > 0) & (f["last"] <= 0)).any()
    out = {}
    days = []
    for key in KEYS:
        s, d = stats(
            f[(f["rank"] <= 30) == key.startswith("A")], key.endswith("买"), key
        )
        out[key] = s
        days.append(d)
    judge(out)
    (HERE / "results.json").write_text(
        json.dumps(out, indent=2, ensure_ascii=False, allow_nan=False) + "\n"
    )
    pd.concat(days).to_csv(HERE / "daily.csv", index=False, float_format="%.9f")
    for key, r in out.items():
        print(
            key,
            " ".join(
                f"{k}={v:.4f}" if isinstance(v, float) else f"{k}={v}"
                for k, v in r.items()
            ),
        )


if __name__ == "__main__":
    run()
