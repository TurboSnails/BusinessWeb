"""Signal-day and control-day statistics, preserving the exchange calendar."""

from statistics import mean

import numpy as np
import pandas as pd

from intraday200 import ALL, HERE, RULES, START_INDEX, inputs, leg, read, write


def rows(ds, q, signals, pos):
    out = []
    for i, x in signals.items():
        if ALL not in x["picks"]:
            continue
        vals = {
            k: leg(q[k], i, t["buy"])
            | {"late_" + h: u for h, u in leg(q[k], i, t["late"]).items()}
            for k, t in pos[i].items()
        }
        for name, codes in x["picks"].items():
            rec = {k: mean(vals[c][k] for c in codes) for k in vals[codes[0]]}
            rec.update(
                rule=name,
                date=ds[i],
                picks=",".join(codes),
                m=x["m"],
                v=x["v"],
                spread=x["spread"],
            )
            for pre in ("", "late_"):
                rec[pre + "siblings"] = mean(
                    u[pre + "gross"]
                    for k, u in vals.items()
                    if len(codes) > 1 or k not in codes
                )
                rec[pre + "market"] = vals["510300"][pre + "gross"]
            out.append(rec)
    return pd.DataFrame(out)


def contrast(table, k, which, mode="net"):
    a = table[table.rule == k].set_index("date")
    this = "late_" if mode == "late_net" else ""
    if k in ("W", "L"):
        ctrl = a[this + ("siblings" if which == "A" else "market")]
    else:
        tag = ALL if which == "A" else k[0] + ("-" if k[1] == "+" else "+")
        b = table[table.rule == tag].set_index("date")
        ctrl = b.loc[~b.index.isin(a.index), this + "gross"]
    return a[mode], ctrl


def hac(a, b, ds):
    ua = (a - a.mean()).reindex(ds, fill_value=0).to_numpy() / len(a)
    ub = (b - b.mean()).reindex(ds, fill_value=0).to_numpy() / len(b)
    v = ua - ub
    variance = v @ v + 2 * sum((1 - i / 11) * (v[i:] @ v[:-i]) for i in range(1, 11))
    return (a.mean() - b.mean()) / np.sqrt(variance)


def resample(a, b, ds):
    n = len(ds)
    j = np.random.default_rng(200).integers(0, n, (9999, (n + 10) // 11))
    e = j + 11
    e[:, -1] = j[:, -1] + (n - 1) % 11 + 1

    def total(x):
        v = np.cumsum(np.r_[0.0, x, x[:10]])
        return (v[e] - v[j]).sum(axis=1)

    def simulated(s):
        series = s.reindex(ds)
        count = total(series.notna().to_numpy(dtype=int))
        diff = total((series - s.mean()).fillna(0.0).to_numpy())
        return diff / np.where(count > 0, count, np.nan)

    values = simulated(a) - simulated(b)
    values = values[np.isfinite(values)]
    delta = a.mean() - b.mean()
    return (1 + int((values >= delta).sum())) / (1 + len(values)), (
        delta + np.quantile(values, [0.025, 0.975])
    ).tolist()


def stats(table, ds, k, which):
    a, b = contrast(table, k, which)
    assert a.index.isin(ds).all() and b.index.isin(ds).all()
    same = k in ("W", "L")
    assert a.index.equals(b.index) if same else not set(a.index).intersection(b.index)
    p, ci = resample(a, b, ds)

    def difference(mode):
        u, v = contrast(table, k, which, mode)
        return u.mean() - v.mean()

    return {
        "n": len(a),
        "controls": len(b),
        "ctrl_mean": b.mean(),
        "diff": a.mean() - b.mean(),
        "p": p,
        "t": hac(a, b, ds),
        "ci": ci,
        "early": a[a.index < "2025"].mean() - b[b.index < "2025"].mean(),
        "later": a[a.index >= "2025"].mean() - b[b.index >= "2025"].mean(),
        "trim": (a - b).nsmallest(len(a) - 10).mean()
        if same
        else a.nsmallest(len(a) - 10).mean() - b.mean(),
        "double": difference("double"),
        "late_buy": difference("late_net"),
    }


def passes(row):
    return bool(
        row["n"] >= 80
        and row["avg"]["fill"] >= 0.95
        and row["avg"]["net"] > 0
        and row["account"]["after_carry"] > 0
        and not row["account"]["failed"]
        and not row["avg"]["failed"]
        and row["holm"] <= 0.05
        and all(
            row[c]["controls"] >= 60
            and row[c]["diff"] >= 0.001
            and row[c]["t"] >= 3
            and min(
                row[c][field]
                for field in ["early", "later", "trim", "double", "late_buy"]
            )
            > 0
            for c in ["A", "B"]
        )
    )


def analyze(table, ds, books):
    d = {}
    for k in RULES:
        a = table[table.rule == k]
        obj = {
            "n": len(a),
            "avg": a.mean(numeric_only=True).to_dict(),
            "positive": float((a.net > 0).mean()),
            "account": books[k]["summary"],
            "A": stats(table, ds, k, "A"),
            "B": stats(table, ds, k, "B"),
        }
        obj["p"] = max(obj["A"]["p"], obj["B"]["p"])
        d[k] = obj
    high = 0.0
    for j, r in enumerate(sorted(d.values(), key=lambda x: x["p"])):
        high = max(high, min(1.0, r["p"] * (len(d) - j)))
        r["holm"] = high
        r["watch"] = passes(r)
    return d


def main():
    archive = read(HERE / "signals.json.gz")
    ds, q, _ = inputs()
    assert ds == archive["days"]
    signals = {int(k): v for k, v in archive["signals"].items()}
    pos = {int(k): v for k, v in archive["positions"].items()}
    table = rows(ds, q, signals, pos)
    table.to_csv(HERE / "events.csv", index=False)
    books = read(HERE / "books.json.gz")
    d = analyze(table, ds[START_INDEX:-1], books)
    write(HERE / "results.json", d)
    for k, r in d.items():
        print(
            k,
            r["n"],
            *[
                round(1e4 * r["avg"][v], 3)
                for v in (
                    "afternoon",
                    "overnight",
                    "morning",
                    "gross",
                    "net",
                    "late_net",
                )
            ],
            round(r["positive"], 4),
            r["holm"],
        )
        for h in ("A", "B"):
            print(
                h,
                r[h]["controls"],
                *[
                    round(1e4 * r[h][v], 3)
                    for v in ("diff", "early", "later", "trim", "double", "late_buy")
                ],
                round(r[h]["t"], 3),
                r[h]["p"],
            )


if __name__ == "__main__":
    main()
