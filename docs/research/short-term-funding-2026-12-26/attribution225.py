"""Post-replay attribution; no selection or new signals."""

import pandas as pd

from events225 import HERE, read, save, tapes

HOUR = HERE.parent / "short-term-haven-2026-12-25/assets.json.gz"


def data():
    return [
        pd.read_csv(
            HERE / (k + ".csv.gz"), dtype={"code": str}, float_precision="round_trip"
        )
        for k in ("orders", "daily")
    ]


def decompose(f, d):
    v = d.set_index("day")
    result = pd.DataFrame(index=v.index)
    for field, gov in [("gov", True), ("cb", False)]:
        trades = f[(f.leg.eq("G") == gov) & f.status.eq("fill")]
        cost = trades.groupby("entry").paid.sum().reindex(v.index, fill_value=0)
        proceeds = (
            trades.assign(amount=trades.paid + trades.pnl)
            .groupby("end")
            .amount.sum()
            .reindex(v.index, fill_value=0)
        )
        result[field] = v[field].diff().fillna(v[field].iloc[0]) + proceeds - cost
        assert abs(result[field].sum() - trades.pnl.sum()) < 1e-5
    result["repo"] = v.income
    result["pnl"] = result.sum(axis=1)
    assert (result.pnl.cumsum() + 1e6 - v.nav).abs().max() < 1e-5
    return result


def diff_orders(orig, new):
    def get(f):
        return f[f.leg.ne("G")].set_index(["entry", "leg", "code"])[["pnl", "status"]]

    z = get(orig).join(get(new), how="outer", lsuffix="_base", rsuffix="_fund")
    assert z.status_base.notna().all() and z.status_fund.notna().all()
    z = z[z.status_base.eq("fill") != z.status_fund.eq("fill")].copy()
    z["delta"] = z.pnl_fund.fillna(0) - z.pnl_base.fillna(0)
    return z.reset_index()


def hour_check(f, bars):
    q, div = tapes("511260")
    rows = []
    for x in f.query(
        "leg=='G' and status=='fill' and code=='511260' and entry>='2022-09-05'"
    ).itertuples():
        a, b = x.entry, x.end
        ref = q[a][0]
        prev = max(d for d in q if d < a)
        cap = int((q[prev][1] - div.get(a, 0)) * 1020 + 1e-7) / 1000
        assert ref <= cap
        d = {
            "book": x.book,
            "entry": a,
            "end": b,
            "qty": x.qty,
            "original": x.pnl,
            "cap": cap,
            "valid": False,
        }
        rows.append(d)
        if any(
            k + " 11:30" not in bars
            or k + " 10:30" not in bars
            or abs(q[k][0] - bars[k + " 10:30"][0]) > 0.00100001
            for k in [a, b]
        ):
            continue
        buy, sell = bars[a + " 11:30"][0], bars[b + " 11:30"][0]
        late = (
            x.qty * (sell * 0.9997 - buy * 1.0003) + x.dividend if buy <= cap else 0.0
        )
        d.update(valid=True, buy=buy, sell=sell, filled=buy <= cap, late=late)
    return pd.DataFrame(rows)


def main():
    orders, daily = data()
    report = {}
    changed = []
    monthly = []
    base = orders[orders.book == "joint"]
    b = daily[daily.book == "joint"]
    ref = decompose(base, b)
    original = ref.pnl.groupby(ref.index.str[:7]).sum()
    trough = (b.nav / b.nav.cummax() - 1).idxmin()
    start = b.day[b.loc[:trough].nav.idxmax()]
    stop = b.day[trough]
    bars = {k: v for k, *v in read(HOUR)["511260"]["60"]}
    h = hour_check(
        orders[
            orders.book.str.startswith("joint_") & orders.book.str.endswith("_base")
        ],
        bars,
    )
    h.to_csv(HERE / "hours.csv", index=False)
    for name, g in daily.groupby("book"):
        if not name.startswith("joint_") or not name.endswith("_base"):
            continue
        f = orders[orders.book == name]
        parts = decompose(f, g) - ref
        m = parts.groupby(parts.index.str[:7]).sum()
        m["original"] = original
        monthly.append(m.reset_index(names="month").assign(book=name))
        z = diff_orders(base, f)
        changed.append(z.assign(book=name))
        assert abs(z.delta.sum() - parts.cb.sum()) < 1e-6
        r = report[name] = {
            "loss": m[m.original < 0].sum().to_dict(),
            "other": m[m.original >= 0].sum().to_dict(),
            "during": parts[(parts.index > start) & (parts.index <= stop)]
            .sum()
            .to_dict(),
            "after": m[m.index >= "2024"].sum().to_dict(),
            "altered_after": int((z.entry >= "2024").sum()),
            "added": int(z.status_fund.eq("fill").sum()),
            "lost": int(z.status_base.eq("fill").sum()),
            "trim": parts.pnl.sum() - z.delta.nlargest(3).sum(),
            "direct": (m.gov + m.repo).sum(),
        }
        p = h[h.book == name]
        if len(p):
            valid = p[p.valid]
            r["hour"] = {
                "n": len(p),
                "valid": len(valid),
                "match": valid.original.sum(),
                "late": valid.late.sum(),
                "filled": valid.filled.sum(),
            }
        print(name, r)
    pd.concat(changed).to_csv(HERE / "changes.csv", index=False)
    pd.concat(monthly).to_csv(HERE / "parts.csv", index=False)
    save("attribution.json", report)


if __name__ == "__main__":
    main()
