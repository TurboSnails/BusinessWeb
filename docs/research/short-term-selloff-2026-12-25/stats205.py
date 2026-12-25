"""Paired peers, alternative days and net value of waiting on a common denominator."""

import pandas as pd

from data205 import HERE, RULES, daily, read, stats204, write


def inputs():
    events = pd.read_csv(
        HERE / "events.csv.gz", dtype={"asset": str}, float_precision="round_trip"
    )
    signals = read(HERE / "signals.json.gz")
    samples = {}
    peers = {}
    for flag in RULES:
        early = flag == "E"
        t = events[events.moment.eq("early" if early else "wait")]
        days = [d for d, r in signals.items() if r["shock"] and flag in r["flags"]]
        a = t[t.chosen].set_index("date").loc[days].copy()
        b = t[~t.chosen].groupby("date").mean(numeric_only=True)
        a["excess"] = a.net - b.net
        samples[flag] = a
        peers[flag] = b
        if flag in ["E", "W"]:
            samples["ordinary_" + flag] = t[t.chosen & ~t.shock].set_index("date")
    return samples, peers


def means(t):
    return {
        "n": len(t),
        "net": t.net.mean() if len(t) else None,
        "peer_n": int(t.excess.count()),
        "excess": t.excess.mean() if t.excess.count() else None,
    }


def breakdown(samples):
    w = samples["W"]
    rf = samples["RF"]
    groups = {"RF": rf}
    for key in "RF":
        t = samples[key]
        groups[key + "_only"] = t[~t.index.isin(rf.index)]
    out = {}
    for flag, t in groups.items():
        out[flag] = {
            "overall": means(t),
            "by_asset": {k: means(t[t.asset == k]) for k in sorted(w.asset.unique())},
            "by_year": {
                y: means(t[t.index.str.startswith(y)])
                for y in sorted(set(w.index.str[:4]))
            },
        }
    for flag in ["R_only", "F_only"]:
        out[flag]["rf_minus"] = {
            k: out["RF"]["overall"][k] - out[flag]["overall"][k]
            for k in ["net", "excess"]
        }
    return out


def main():
    samples, peers = inputs()
    ds = daily()[0][:-5]
    accounts = read(HERE / "accounts.json.gz")
    out = {}
    w = samples["W"]
    e = samples["E"]
    common = e.loc[w.index]
    for flag in RULES:
        a = samples[flag]
        alt = (
            samples["ordinary_" + flag]
            if flag in ("E", "W")
            else w[~w.index.isin(a.index)]
        )
        r = {
            "n": len(a),
            "avg": a.mean(numeric_only=True).to_dict(),
            "clear": True,
            "median": a.net.median(),
            "wins": a.net.gt(0).mean(),
            "empty": int(a["empty"].sum()),
            "delayed": int(a.delayed.sum()),
            "account": accounts[flag]["summary"],
            "A": stats204.compare(a, peers[flag], ds, True),
            "B": stats204.compare(a, alt, ds, False),
            "opportunity": a.net.sum() / len(e),
            "filter_delta": (a.net.sum() - w.net.sum()) / len(e)
            if flag != "E"
            else None,
            "by_asset": {k: means(g) for k, g in a.groupby("asset")},
            "by_year": {k: means(g) for k, g in a.groupby(a.index.str[:4])},
        }
        r["p"] = max(r["A"]["p"], r["B"]["p"])
        out[flag] = r
    stats204.adjust(out)
    write(HERE / "results.json", out)
    diff = w.net - common.net
    cost = {
        "early": common.net.mean(),
        "wait": w.net.mean(),
        "common_change": diff.mean(),
        "all_change": out["W"]["opportunity"] - out["E"]["opportunity"],
        "price": (w.gross - common.gross).mean(),
        "fees": (common.fees - w.fees).mean(),
        "improved": int((diff > 0).sum()),
        "by_year": {y: float(g.mean()) for y, g in diff.groupby(diff.index.str[:4])},
    }
    write(HERE / "attribution.json", {"waiting": cost, "confirm": breakdown(samples)})
    print(cost)
    for k, r in out.items():
        print(
            k,
            r["n"],
            r["A"]["n"],
            *[
                round(x * 1e4, 2)
                for x in [
                    r["avg"]["gross"],
                    r["avg"]["net"],
                    r["A"]["diff"],
                    r["A"]["same"],
                    r["B"]["diff"],
                    r["opportunity"],
                ]
            ],
            r["holm"],
            r["watch"],
        )


if __name__ == "__main__":
    main()
