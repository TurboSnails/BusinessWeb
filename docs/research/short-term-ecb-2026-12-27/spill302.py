"""L-302: event response after a pre-open release or the full press conference."""

import gzip
import json
import sys
from datetime import date, timedelta
from statistics import fmean

import numpy as np

from dates302 import HERE

sys.path.insert(0, str(HERE.parent / "short-term-bls-2026-12-27"))
# isort: split
import run288 as us

RULES = {
    "SPY_up": ("SPY", ("++", "-+")),
    "SPY_both_up": ("SPY", ("++",)),
    "SPY_ease": ("SPY", ("-+",)),
    "TLT_down": ("TLT", ("--", "-+")),
    "TLT_both_down": ("TLT", ("--",)),
    "TLT_ease": ("TLT", ("-+",)),
}
LAST = "2025-10-31"
M = 274


def state(e):
    def direction(x):
        return "0" if x is None or round(x, 8) == 0 else "+" if x > 0 else "-"

    return direction(e["rate"]) + direction(e["stock"])


def panel():
    x = us.make_panel()
    return {k: v for k, v in x.items() if k <= LAST}


def excluded():
    cal = HERE.parent / "options-calendar-frontier-2026-12-06" / "fomc-dates.json"
    fed = set(json.loads(cal.read_text())["dates"]) - {"2003-09-15"}
    return set.union(fed, *us.releases()[0].values())


def obs(p, d, k, stage):
    x = p[d]
    y = x[k]
    if stage == "open":
        return y["gap"], y["day"], y["forward"]
    return y["closeChange"], y["forward"], p[x["next"]][k]["day"]


def clean_events(p, events):
    out = {}
    discard = {}
    for d, e in events.items():
        g = state(e)
        if d == "2008-10-08":
            reason = "joint"
        elif d not in p:
            reason = "holiday"
        elif not e["ready"]:
            reason = "clock"
        elif "0" in g:
            reason = "flat"
        else:
            out[d] = g
            continue
        discard[d] = reason
    return out, discard


def details(p, stage, events, macro):
    valid, discard = clean_events(p, events)
    records = []
    for d, g in valid.items():
        t = date.fromisoformat(d)
        candidates = [str(t + timedelta(weeks=n)) for n in range(-13, 14)]
        ctr = [
            q for q in candidates if q in p and q not in events and p[q]["next"] <= LAST
        ]
        for k in ["SPY", "TLT"]:
            pre, gross, late = obs(p, d, k, stage)
            v = {
                "d": d,
                "stage": stage,
                "asset": k,
                "state": g,
                "before": pre,
                "gross": gross,
                "net": us.net(gross),
                "sell": d if stage == "open" else p[d]["next"],
                "macro": d in macro,
                "delayNet": us.net(late),
            }
            prices = {q: obs(p, q, k, stage) for q in ctr}
            for tag, ref in [
                ("A", ctr),
                ("B", [q for q in ctr if (prices[q][0] > 0) == (pre > 0)]),
            ]:
                v[tag + "dates"] = ref
                if len(ref) < 3:
                    continue
                mu = fmean(prices[q][1] for q in ref)
                v[tag] = {
                    "diff": v["net"] - mu,
                    "double": us.net(gross, 10) - mu,
                    "delay": us.net(late) - fmean(prices[q][2] for q in ref),
                    "same": v["net"] - fmean(us.net(prices[q][1]) for q in ref),
                }
                quiet = [q for q in ref if q not in macro]
                if d not in macro and len(quiet) >= 3:
                    v[tag]["clean"] = v["net"] - fmean(prices[q][1] for q in quiet)
            records.append(v)
    return records, discard


def blocks():
    offsets = np.random.default_rng(302).integers(
        M, size=(19999, (M + 6) // 7), dtype=np.int32
    )
    return ((offsets[:, :, None] + np.arange(7, dtype=np.int32)) % M).reshape(
        len(offsets), -1
    )[:, :M]


def metric(part, key, idx):
    values = np.array([v[key]["diff"] for v in part])
    mu = values.mean()
    months = [(int(v["d"][:4]) - 2003) * 12 + int(v["d"][5:7]) - 1 for v in part]
    score = np.bincount(months, weights=values - mu, minlength=M)
    n = np.bincount(months, minlength=M)[idx].sum(axis=1)
    z = score @ score + 2 * sum(
        (1 - j / 7) * (score[j:] @ score[:-j]) for j in range(1, 7)
    )
    valid = n > 0
    null = score[idx].sum(axis=1)[valid] / n[valid]
    stats = {
        "mean": mu,
        "t": mu * len(values) / np.sqrt(z),
        "p": (1 + int(sum(null >= mu))) / (1 + len(null)),
        "replicates": len(null),
        "ci": (mu - np.quantile(null, [0.975, 0.025])).tolist(),
        "drop5": np.sort(values)[:-5].mean(),
    }
    for label in ("double", "delay", "same", "clean"):
        stats[label] = fmean(v[key][label] for v in part if label in v[key])
    for k in ["early", "late"]:
        subset = [v for v in part if (v["d"] < "2015") == (k == "early")]
        stats[k] = fmean(v[key]["diff"] for v in subset)
    return stats


def account(book):
    nav = peak = 100000.0
    draw = 0.0
    prev = ""
    for r in book:
        assert r["d"] > prev
        nav *= 1 + r["net"] / 10000
        peak = max(peak, nav)
        draw = min(draw, nav / peak - 1)
        prev = r["sell"]
    return {
        "profit": nav - 100000,
        "dd": draw,
        "win": fmean(r["net"] > 0 for r in book),
    }


def study(book, idx):
    part = [r for r in book if "A" in r and "B" in r]
    out = {s: fmean(v[s] for v in part) for s in ["before", "net", "gross"]}
    out.update(
        trades=len(book),
        matched=len(part),
        early=sum(v["d"] < "2015" for v in part),
        clean=sum("clean" in v["B"] for v in part),
        account=account(book),
    )
    for key in ["A", "B"]:
        out[key] = metric(part, key, idx)
    out["p"] = max(out[k]["p"] for k in ["A", "B"])
    out["gates"] = {
        "sample": len(part) >= 50
        and len(part) >= 0.9 * len(book)
        and min(out["early"], len(part) - out["early"]) >= 15,
        "profit": out["net"] > 0 and out["account"]["profit"] > 0,
        "strength": all(out[k]["mean"] >= 10 and out[k]["t"] >= 3 for k in ["A", "B"]),
        "robust": all(
            out[k][f] > 0
            for k in ["A", "B"]
            for f in ["early", "late", "clean", "delay", "double", "drop5"]
        ),
    }
    return out


def run():
    events = json.loads((HERE / "events.json").read_text())
    p = panel()
    macro = excluded()
    idx = blocks()
    stats, omit, raw, states = {}, {}, [], {}
    for stage, ev in events.items():
        rows, omit[stage] = details(p, stage, ev, macro)
        raw.extend(rows)
        states[stage] = {}
        for g in ("++", "+-", "-+", "--"):
            s = [v for v in rows if v["state"] == g]
            states[stage][g] = {
                "n": len(s) // 2,
                **{
                    k: {
                        f: fmean(v[f] for v in s if v["asset"] == k)
                        for f in ["before", "gross", "net"]
                    }
                    for k in ["SPY", "TLT"]
                },
            }
        for tag, (k, groups) in RULES.items():
            book = [v for v in rows if v["asset"] == k and v["state"] in groups]
            stats[stage + "_" + tag] = study(book, idx)
    for k, adj in us.holm({k: s["p"] for k, s in stats.items()}).items():
        stats[k].update(
            holm=adj, watch=bool(adj <= 0.05 and all(stats[k]["gates"].values()))
        )
    (HERE / "trades.json.gz").write_bytes(
        gzip.compress(
            json.dumps(raw, allow_nan=False, separators=(",", ":")).encode(), mtime=0
        )
    )
    (HERE / "results.json").write_text(
        json.dumps(
            {"omitted": omit, "states": states, "rules": stats},
            indent=2,
            allow_nan=False,
            default=lambda v: v.item(),
        )
        + "\n"
    )
    for k, x in stats.items():
        print(k, x["trades"], x["matched"], round(x["net"], 2), x["holm"], x["watch"])


if __name__ == "__main__":
    run()
