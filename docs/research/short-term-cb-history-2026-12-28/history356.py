"""L-356. Reapply the full L-354 subscription to the non-overlapping earlier regime."""

import json
from datetime import date
from decimal import Decimal

import numpy as np
import pandas as pd
from fetch356 import ROOT, read, universe
from proof356 import BASE, DAYS


def per_lot(price, days, cost=0.0015, interest=0.02):
    return price * 10 * (1 - cost) - 1000 - 1000 * interest * days / 365


def make():
    raw = read(ROOT / "register.json.gz")["items"]
    quotes = read(BASE / "quotes.json.gz")
    bars = read(ROOT / "bars.json.gz")
    proof = json.loads((ROOT / "proof.json").read_text())
    z = universe()
    assert raw.keys() == bars.keys() == proof.keys() == z.keys() and len(z) == 482
    rows = []
    for k, r in sorted(z.items(), key=lambda item: (item[1]["start"], item[0])):
        p = proof[k]
        a = raw[k]
        sub, day = r["start"], r["day"]
        assert sub == a["PUBLIC_START_DATE"][:10] and day == a["LISTING_DATE"][:10]
        assert a["ISSUE_PRICE"] == 100 and a["ONLINE_GENERAL_AAU"] == 1000
        assert p["pay"] == DAYS[DAYS.index(sub) + 2] and sub < p["pay"] < day
        assert all(
            p[name]
            for name in (
                "stock",
                "stockRate",
                "offerHash",
                "rateHash",
                "date",
                "sub",
                "cap",
            )
        ), k
        (rate,) = p["values"]
        rate = float(Decimal(rate))
        assert 0 < rate < 100
        hands = rate * 10
        days = (date.fromisoformat(day) - date.fromisoformat(p["pay"])).days
        ((_, o, c, v),) = [b for b in quotes[k] if b[0] == day]
        qq = bars[k][1][0]
        assert (
            qq[0] == day and max(abs(o - float(qq[1])), abs(c - float(qq[2]))) <= 0.001
        )
        assert min(o, c, v) > 0
        gain = per_lot(o, days)
        rows.append(
            dict(
                code=k,
                name=a["SECURITY_NAME_ABBR"],
                market="SH" if k.startswith("11") else "SZ",
                sub=sub,
                pay=p["pay"],
                listing=day,
                days=days,
                rate=rate,
                em=a["ONLINE_GENERAL_LWR"],
                hands=hands,
                opening=o,
                close=c,
                volume=v,
                gain=gain,
                expected=hands * gain,
                fee=hands * per_lot(o, days, cost=0.0065),
                carry=hands * per_lot(o, days, interest=0.04),
                end=hands * per_lot(c, days),
                offer=p["offer"],
                notice=p["rateDoc"],
            )
        )
    return pd.DataFrame(rows)


def stats(z):
    idx = pd.period_range("2019-01", "2022-05", freq="M").astype(str)
    m = (
        z.groupby(z["sub"].str[:7])
        .expected.agg(["sum", "size"])
        .reindex(idx, fill_value=0)
    )
    x, n = m["sum"].to_numpy(), m["size"].to_numpy()
    mu = x.sum() / n.sum()
    s = x - mu * n
    var = s @ s + 2 * sum((1 - i / 3) * (s[i:] @ s[:-i]) for i in [1, 2])
    j = np.random.default_rng(356).integers(len(n), size=(49999, (len(n) + 2) // 3))
    ix = (j[:, :, None] + np.arange(3)).reshape(len(j), -1)[:, : len(n)] % len(n)
    den = n[ix].sum(axis=1)
    assert min(den) > 0
    boots = s[ix].sum(axis=1) / den
    return dict(
        t=x.sum() / np.sqrt(var),
        months=int((n > 0).sum()),
        p=(1 + int((boots >= mu).sum())) / 50000,
        ci=(mu - np.quantile(boots, [0.975, 0.025])).tolist(),
    )


def describe(g):
    loss = g.opening < 100
    return dict(
        n=len(g),
        hands=g.hands.sum(),
        below=int(loss.sum()),
        belowLots=g.loc[loss, "hands"].sum(),
        belowNet=g.loc[loss, "expected"].sum(),
        neg=int((g.gain < 0).sum()),
        net=g.expected.sum(),
        mean=g.expected.mean(),
        time=g.expected.mean() - 1,
        close=g.end.mean(),
        high=g.hands.max(),
        top=g.expected.nlargest(5).sum(),
        bottom=g.expected.nsmallest(5).sum(),
        fee=g.fee.mean(),
        carry=g.carry.mean(),
        trim=g.expected.sort_values().iloc[:-10].mean(),
        lot=g.expected.sum() / g.hands.sum(),
    )


def run():
    z = make()
    years = z["sub"].str[:4]
    parts = {
        k: describe(g)
        for k, g in [
            ("all", z),
            *z.groupby(years),
            *z.groupby("market"),
            ("later", z[years > "2019"]),
        ]
    }
    test = stats(z)
    checks = {
        **{k: parts[k]["mean"] for k in ("2019", "later", "SH", "SZ")},
        **{k: parts["all"][k] for k in ("close", "time", "trim", "fee", "carry")},
        **{
            "omit" + year: z[years != year].expected.mean()
            for year in sorted(set(years))
        },
    }
    support = bool(
        test["months"] >= 36
        and parts["all"]["mean"] >= 1
        and test["t"] >= 3
        and test["p"] <= 0.05
        and min(checks.values()) > 0
    )
    out = dict(
        parts=parts,
        stats=test,
        checks=checks,
        support=support,
        emNet=(z.em * 10 * z.gain).sum(),
        differences=int((z.em != z.rate).sum()),
    )
    z.to_csv(ROOT / "issues.csv", index=False)
    (ROOT / "results.json").write_text(
        json.dumps(out, allow_nan=False, indent=2) + "\n"
    )
    print(parts["all"], test, checks, support)


if __name__ == "__main__":
    run()
