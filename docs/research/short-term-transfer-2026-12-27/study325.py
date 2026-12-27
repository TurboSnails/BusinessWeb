"""Short term block transfer study, holding ten sessions after a title event."""

import json
from hashlib import sha256

import numpy as np
import pandas as pd
from eligible325 import HERE, base, lib, prepare

TESTS = ["S", "C", "H", "M", "L", "SV", "CV"]


def digest():
    files = [
        HERE / f
        for f in [
            "PLAN.md",
            "CHECK.md",
            "source325.py",
            "fetch325.py",
            "docs325.py",
            "eligible325.py",
            "study325.py",
            "transfer.json.gz",
            "docs.json",
        ]
    ]
    files += [
        lib.HERE / "preview295.py",
        lib.PRIOR / "study218.py",
        HERE.parent / "short-term-stake-block-2026-12-25/study216.py",
        base.HERE / "l185.py",
        base.EARLIER / "scan.py",
        base.EARLIER / "account.py",
        base.VOL / "l173.py",
        base.OLD / "engine.py",
    ]
    return sha256(b"".join(f.read_bytes() for f in files)).hexdigest()


def classify(price, close):
    # Files allow at most five decimals. Integer comparison handles exact 90/110% ties.
    if not np.isfinite(price):
        return "N"
    p = round(price * 1e5) * 10
    c = round(close * 1e5)
    return "H" if p >= 11 * c else "L" if p <= 9 * c else "M"


def assign(e, m, op):
    eligible = pd.read_csv(HERE / "eligible.csv.gz", dtype=str)
    assert set(e.id) == set(eligible.id)
    docs = {x["id"]: x for x in json.loads((HERE / "docs.json").read_text())}
    e["S"] = e.kind.eq("S")
    e["C"] = e.kind.eq("C")
    for k in "SC":
        e[k + "V"] = e[k] & e.V
    e["qcount"] = [
        len(docs[i]["quotes"]) if s else -1 for i, s in zip(e.id, e.S, strict=True)
    ]
    e["quote"] = [
        docs[i]["quotes"][0] if n == 1 else np.nan
        for i, n in zip(e.id, e.qcount, strict=True)
    ]
    t, j = e.t.to_numpy(), e.j.to_numpy()
    close = lib.l182.matrix(m, "close")
    e["closing"] = close[t, j]
    e["opening"] = op[t + 1, j]
    e["premium"] = e.quote / e.closing - 1
    e["group"] = [
        classify(p, c) if s else "C"
        for p, c, s in zip(e.quote, e.closing, e.S, strict=True)
    ]
    for k in "HML":
        e[k] = e.group.eq(k)
    e["change"] = e.title.str.contains(
        "控制权.{0,10}(?:变更|变化|转移)|(?:控股股东|实际控制人).{0,12}(?:变更|变化)|变更.{0,5}(?:实际控制人|控股股东)"
    ) & ~e.title.str.contains("不变|不会|不发生|未发生|不导致|不涉及")
    e["exitPrice"] = op[t + 11, j]
    e["ontime"] = e.status.eq(0) & (m.next_sell[t + 11, j] == t + 11)
    e["stable"] = np.isclose(
        m.c[t, j] / close[t, j], m.o[t + 11, j] / op[t + 11, j], rtol=1e-6, atol=1e-9
    )
    return e


def describe(e, key):
    x = e[e[key]].dropna(subset=base.REFS)
    y = x[x.quote.notna() & (x.opening > 0) & x.overnight.notna()]
    f = y[y.status.eq(0)]
    z = f[f.ontime & f.stable]
    return {
        "change": int(x.change.sum()),
        "priceN": int(x.quote.count()),
        "median": float(x.premium.median()) if x.premium.notna().any() else None,
        "opens": len(y),
        "above": int((y.quote > y.opening).sum()),
        "above10": int((y.quote >= 1.10 * y.opening - 1e-8).sum()),
        "usable": len(z),
        "reached": int((z.exitPrice >= z.quote).sum()),
        "filled": int(x.status.ne(1).sum()),
        "byGroup": x.group.value_counts().to_dict(),
        "t0": base.avg(x.groupby("day").ret.mean()),
        "nextGap": base.avg(x.groupby("day").overnight.mean().dropna()),
    }


def inspect(e):
    z = e.copy()
    z["digest"] = z.id.map(lambda i: sha256(i.encode()).hexdigest())
    a = z.sort_values("digest").groupby("group").head(15)
    b = z[z.H].nlargest(5, "premium")
    s = pd.concat([a, b]).drop_duplicates("id").sort_values(["group", "digest"])
    s["sample"] = s.id.isin(a.id)
    s["largest"] = s.id.isin(b.id)
    s[
        [
            "group",
            "id",
            "code",
            "date",
            "quote",
            "closing",
            "premium",
            "path",
            "sample",
            "largest",
        ]
    ].to_csv(HERE / "sample.csv", index=False)


def csv(df, name):
    df.to_csv(
        HERE / (name + ".csv.gz"),
        index=False,
        compression={"method": "gzip", "mtime": 0},
    )


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01") and lib.H == 10
    m = lib.Market()
    assert m.days[-1] < lib.CUT
    z, stats = prepare(m)
    print(stats, flush=True)
    csv(z, "selection")
    v, s = base.raw_tape(m)
    e, ctrl = lib.prior.extra(m, base.price(m, z, v, s), z, v, s)
    stats["mixedPool"] = int(e.mixed.sum())
    e = e[~e.mixed].drop(columns=["other", *lib.prior.RULES]).copy()
    del v, s
    ref = lib.l182.matrix(m, "ref_close")
    op = lib.l182.matrix(m, "open")
    e = assign(e, m, op)
    csv(e, "events")
    inspect(e)
    csv(ctrl[ctrl.id.isin(e.id)], "peers")
    print(e[TESTS].sum(), flush=True)
    results = {k: base.evaluate(m, e[e[k]]) for k in TESTS}
    orders, curves = {}, {}
    for k, p in lib.holm({k: r["p"] for k, r in results.items()}).items():
        x = e[e[k]]
        r = results[k]
        r.update(holm=p, checks=describe(e, k), audit=lib.describe(x, m))
        orders[k], curves[k], r["account"] = lib.account(m, x, ref, op)
        for name, delay, slip in [("base", 0, 1), ("delay", 1, 1), ("double", 0, 2)]:
            sim = lib.simulate(m, x, ref, op, delay, slip)
            if name == "base":
                assert (
                    abs(sim["nav"] - r["account"]["nav"]) < 1e-6
                    and sim["counts"] == r["account"]["counts"]
                )
            else:
                r[name] = sim
        r["watch"] = bool(
            r["screen"]
            and p <= 0.05
            and all(
                r[a]["nav"] > 1e6 and not r[a]["end_positions"]
                for a in ["account", "delay"]
            )
        )
        print(
            k,
            r["matched"],
            r["dates"],
            r["net"],
            r["account"]["net_profit"],
            r["watch"],
            flush=True,
        )
    csv(pd.concat(orders, names=["rule", "no"]).reset_index(), "orders")
    csv(pd.concat(curves, names=["rule", "date"]).reset_index(), "curves")
    (HERE / "results.json").write_text(
        json.dumps(
            {
                "hash": digest(),
                "stats": stats,
                "last": str(m.days[m.last].date()),
                "tests": results,
            },
            allow_nan=False,
            default=float,
            indent=2,
        )
        + "\n"
    )


if __name__ == "__main__":
    main()
