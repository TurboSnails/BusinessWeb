"""Walk-forward tender crowding forecast. Keep decisions separate from outcomes."""

import json
import sys
from statistics import median

import pandas as pd

from fetch237 import HERE, OLD, read

sys.path.insert(0, str(OLD))
from run236 import base


def table(name, cols=None):
    return pd.read_csv(OLD / name, dtype={"code": str, "id": str}, usecols=cols)


def save(name, obj):
    (HERE / name).write_text(
        json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    )


def acceptance(load):
    return 1 / max(1, load)


def forecast(hist, day, early):
    prior = [b for b in hist if b["end"] < day]
    rec = {
        "n_prior": len(prior),
        "latest_prior": max((b["end"] for b in prior), default=None),
        "spot": acceptance(early),
    }
    if len(prior) < 3:
        return rec
    add = median(b["late"] for b in prior)
    return rec | {
        "extra": add,
        "predicted": acceptance(max(0, early + add)),
        "baseline": acceptance(median(b["load"] for b in prior)),
    }


def select(q, offer, close):
    if q is None or not close > 0:
        return None, False
    margin = q * (offer / close - 1) - (1 - q) * 0.10
    return margin, margin > 0


def predict(records, terms, dates):
    forecasts = []
    hist = []
    for r in sorted(records, key=lambda z: z["end"]):
        t = terms.loc[r["id"]]
        assert r["code"] == t.code and r["oid"].startswith(t.code)
        e = dates.index(r["end"])
        assert t.day == dates[e - 5] and t.updated <= t.day
        key = dates[e - 6]
        obs = {v["aoDate"]: v["allShares"] for v in r["daily"] if v["aoDate"] <= key}
        assert key in obs and t.cap > 0
        early = obs[key] / t.cap
        f = forecast(hist, t.day, early)
        margin, take = select(f.get("predicted"), t.offer, t.close)
        forecasts.append(
            {
                "id": r["id"],
                "code": t.code,
                "end": r["end"],
                "asof": key,
                "day": t.day,
                "cap": int(t.cap),
                "offer": t.offer,
                "close": t.close,
                "early": early,
                **f,
                "margin": margin,
                "take": take,
            }
        )
        # Append only for later decisions. forecast() excludes end >= day.
        (last,) = [v["allShares"] for v in r["daily"] if v["aoDate"] == r["end"]]
        hist.append(
            {"end": r["end"], "load": last / t.cap, "late": (last - obs[key]) / t.cap}
        )
    return pd.DataFrame(forecasts)


def audit(records, terms, dates):
    outcomes = table("outcomes.csv").set_index("id")
    stats = []
    daily = []
    for r in records:
        uid = r["id"]
        cap = int(terms.loc[uid, "cap"])
        seq = sorted(r["daily"], key=lambda a: a["aoDate"])
        expected = [d for d in dates if r["start"] <= d <= r["end"]]
        if uid == "1204088797":
            assert (
                expected.pop(0) == "2017-11-01"
            )  # No exchange row, outside all measured windows.
        assert [a["aoDate"] for a in seq] == expected
        total = 0
        for j, a in enumerate(seq):
            assert a["aoClass"] == 0
            total += a["todayShareTotal"] - a["todayWithdrawShare"]
            assert total == a["allShares"] and total >= 0
            daily.append(
                dict(id=uid, code=r["code"], remaining=len(seq) - j - 1, cap=cap, **a)
            )
        reported = int(outcomes.loc[uid, "tendered_partial"])
        assert outcomes.loc[uid, "effective"] == 1
        assert total == reported or (uid, total, reported) == (
            "1205834663",
            80284346,
            217172074,
        )
        # Preserve the original archive as the training source. For scoring and
        # actual receipts use the issuer's explicit CSDC proration denominator.
        stats.append(
            {
                "id": uid,
                "exchange": total,
                "shares": reported,
                "last1_raw": (total - seq[-2]["allShares"]) / total,
                "last3_raw": (total - seq[-4]["allShares"]) / total,
                "last6_raw": (total - seq[-7]["allShares"]) / total,
                "actual": acceptance(reported / cap),
                "last1": (reported - seq[-2]["allShares"]) / reported,
                "last3": (reported - seq[-4]["allShares"]) / reported,
                "last6": (reported - seq[-7]["allShares"]) / reported,
                "final_load": reported / cap,
            }
        )
    pd.DataFrame(daily).to_csv(HERE / "daily.csv", index=False)
    return pd.DataFrame(stats)


def errors(a):
    v = a.dropna(subset=["predicted"])
    out = {
        "n": len(a),
        "scored": len(v),
        "median1": float(a.last1.median()),
        "median3": float(a.last3.median()),
        "median6": float(a.last6.median()),
        "exchange_medians": {
            k: float(a[k].median()) for k in ("last1_raw", "last3_raw", "last6_raw")
        },
        "oversubscribed": int((a.actual < 1).sum()),
        "early_below_final_above": int(((a.spot == 1) & (a.actual < 1)).sum()),
        "early_above": int((a.spot < 1).sum()),
    }
    for col in ["spot", "baseline", "predicted"]:
        gap = v[col] - v.actual
        out[col] = {
            "mae": float(gap.abs().mean()),
            "bias": float(gap.mean()),
            "false_full": int(((v[col] == 1) & (v.actual < 1)).sum()),
            "false_partial": int(((v[col] < 1) & (v.actual == 1)).sum()),
        }
    return out


def summary(trades, dates):
    a = trades[trades["take"]]
    x = trades.assign(b=trades.net.where(trades["take"], 0))
    v = x.groupby("day")[["b", "net"]].mean()
    diff = v.b - v.net
    diff.index = pd.to_datetime(diff.index)
    test = base.boot(
        diff, pd.Series(1.0, index=diff.index), pd.DatetimeIndex(dates), 10
    )
    d = a.groupby("day").net.mean()
    return {
        "n": len(trades),
        "dates": len(v),
        "selected": len(a),
        "filled": int((a.qty > 0).sum()),
        "wins": int((a.net > 0).sum()),
        "net": float(v.b.mean()),
        "always": float(v.net.mean()),
        "on_trades": float(d.mean()) if len(d) else None,
        "median": float(d.median()) if len(d) else None,
        "drop_best": float(d.sort_values().iloc[:-1].mean()) if len(d) > 1 else None,
        "drop_best_delta": float(diff.sort_values().iloc[:-1].mean()),
        "p": test["p_boot"] if len(v) >= 11 and test["p_boot"] is not None else 1.0,
        "test": test,
        "pnl": float(a.pnl.sum()),
        "base_pnl": float(trades.pnl.sum()),
    }


def simulate(codes, dates):
    s = table("settled.csv.gz")
    s = s[s.rule == "T"].merge(
        codes[["id", "take", "day"]], on="id", validate="many_to_one"
    )
    assert len(s) == 3 * len(codes)
    s.to_csv(HERE / "trades.csv", index=False)
    results = {}
    curves = []
    for scenario, x in s.groupby("scenario"):
        out = summary(x, dates)
        for group, f in [("always", x), ("selected", x[x["take"]])]:
            cash = 1e6
            reserved = 0
            for date in dates:
                buys = f.loc[f.entry == date, "paid"].sum()
                sell = f[f.exit == date]
                cash -= buys
                assert cash >= 0
                reserved += buys - sell.paid.sum()
                cash += sell.market.sum() + sell.tender_cash.sum()
                curves.append((scenario, group, date, cash, reserved))
            assert abs(reserved) < 1e-6 and abs(cash - 1e6 - f.pnl.sum()) < 1e-6
            out[group + "_cash"] = float(cash)
        results[scenario] = out
    pd.DataFrame(
        curves, columns=["scenario", "rule", "day", "cash", "unsettled_cost"]
    ).to_csv(
        HERE / "cash.csv.gz", compression={"method": "gzip", "mtime": 0}, index=False
    )
    return results


def main():
    records = read()["records"]
    dates = sorted(table("curves.csv.gz", ["date"]).date.unique())
    assert dates[-1] < "2023-11-01"
    terms = table("calendar.csv.gz").set_index("id")
    assert set(
        terms[(terms.scope == "partial") & terms.code.str.startswith("6")].index
    ) == {r["id"] for r in records}
    assert len(records) == 29
    f = predict(records, terms, dates)
    f.to_csv(HERE / "predictions.csv", index=False)
    s = table("signals.csv.gz", ["id", "group", "eligible"])
    elig = set(s.loc[(s.group == "deadline") & s.eligible, "id"])
    f["eligible"] = f.id.isin(elig)
    f.to_csv(HERE / "decisions.csv", index=False)
    a = f.merge(audit(records, terms, dates), on="id", validate="one_to_one")
    a.to_csv(HERE / "forecast_audit.csv", index=False)
    traded = a[a.eligible]
    report = {
        "all": errors(a),
        "eligible": errors(traded),
        "scenarios": simulate(traded, dates),
        "watch": False,
    }
    save("results.json", report)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
