"""Joint tests for eight prespecified option ratio combinations."""

import gzip
import json

import numpy as np

from trades250 import CODES, HERE, RULES, account, market, match, panel, trade

STRESS = {
    "base": {},
    "double": {"fee": 0.001},
    "delay": {"lag": 1},
    "tick": {"tick": 0.001},
    "gross": {"fee": 0.0},
}


def estimate(idx, x, y, z, starts):
    # Reused controls are accumulated on their actual signal dates.
    score = np.zeros(len(y))
    np.add.at(score, idx, (y[idx] - y[idx].mean()) / len(idx))
    np.add.at(score, x.ravel(), -(z[x] - z[x].mean()).ravel() / x.size)
    assert abs(score.sum()) < 1e-12
    diff = y[idx].mean() - z[x].mean()
    v = score @ score + 2 * sum(
        (1 - j / 21) * (score[j:] @ score[:-j]) for j in range(1, 21)
    )
    c = np.r_[0.0, np.cumsum(np.r_[score, score[:20]])]
    sims = c[starts + 21] - c[starts]
    w = len(y) % 21 or 21
    sims[:, -1] = c[starts[:, -1] + w] - c[starts[:, -1]]
    delta = sims.sum(axis=1)
    return {
        "diff": diff,
        "t": diff / np.sqrt(v),
        "p": (1 + int((delta >= diff).sum())) / (len(delta) + 1),
        "ci": (diff - np.quantile(delta, [0.975, 0.025])).tolist(),
        "unique": len(np.unique(x)),
    }


def correct(results):
    p = 0.0
    for j, r in enumerate(sorted(results.values(), key=lambda x: x["p"])):
        p = min(1.0, max(p, (len(results) - j) * r["p"]))
        r["holm"] = p
        r["watch"] = bool(
            p <= 0.05
            and r["n"] >= 100
            and r["n"] >= 0.90 * r["signals"]
            and r["net"] > 0
            and r["accounts"]["base"]["profit"] > 0
            and all(
                r[a]["diff"] >= 0.0015
                and r[a]["t"] >= 3
                and min(
                    r[a][x]
                    for x in ("early", "late", "trim", "double", "delay", "tick")
                )
                > 0
                for a in ("A", "B")
            )
        )


def evaluate(k, rows, bars, y, starts, books):
    ids = [i for i, r in rows.items() if r["group"] == k[2:]]
    idx = np.array([i for i in ids if min(len(rows[i][a]) for a in ("A", "B")) == 5])
    split = "2024" if k[:2] == "IO" else "2025"
    n = y["base"]
    g = y["gross"]
    early = [i for i in idx if rows[i]["day"] < split]
    late = [i for i in idx if rows[i]["day"] >= split]
    trimmed = sorted(idx, key=lambda i: (-n[i], i))[10:]
    assert early and late and trimmed
    r = {
        "signals": len(ids),
        "n": len(idx),
        "early_n": len(early),
        "late_n": len(late),
        "gross": g[idx].mean(),
        "net": n[idx].mean(),
        "win": (n[idx] > 0).mean(),
        "median": np.median(n[idx]),
        "worst": n[idx].min(),
        "all_net": n[ids].mean(),
        "eligible": n[list(rows)].mean(),
        "accounts": {},
    }
    for j, kwargs in STRESS.items():
        if j == "gross":
            continue
        r["accounts"][j], b = account(bars, ids, **kwargs)
        books[k][j] = b
        if j != "base":
            r[j] = y[j][idx].mean()
    for a in ("A", "B"):

        def control(keys, a=a):
            return np.array([rows[i][a] for i in keys])

        x = control(idx)
        t = estimate(idx, x, n, g, starts)
        t["gross"] = g[x].mean()
        t["same"] = n[idx].mean() - n[x].mean()
        for j, sub in [("early", early), ("late", late), ("trim", trimmed)]:
            t[j] = n[sub].mean() - g[control(sub)].mean()
        for j in ("double", "tick", "delay"):
            ref = y["delayed_gross"] if j == "delay" else g
            t[j] = y[j][idx].mean() - ref[x].mean()
        r[a] = t
    r["p"] = max(r["A"]["p"], r["B"]["p"])
    return r


def save(name, data):
    raw = (
        json.dumps(
            data,
            ensure_ascii=False,
            allow_nan=False,
            indent=None if name.endswith(".gz") else 2,
        )
        + "\n"
    ).encode()
    (HERE / name).write_bytes(
        gzip.compress(raw, mtime=0) if name.endswith(".gz") else raw
    )


def main():
    results = {}
    books = {}
    facts = {}
    rng = np.random.default_rng(250)
    for k in CODES:
        bars = market(k)
        starts = rng.integers(0, len(bars), (19999, (len(bars) + 20) // 21))
        rows = panel(k, bars)
        match(rows)
        y = {}
        for j, kw in (STRESS | {"delayed_gross": {"fee": 0.0, "lag": 1}}).items():
            y[j] = np.full(len(bars), np.nan)
            for i, r in rows.items():
                r[j if j != "base" else "net"] = y[j][i] = trade(bars, i, **kw)
        for name in RULES:
            if name.startswith(k):
                books[name] = {}
                results[name] = evaluate(name, rows, bars, y, starts, books)
        facts[k] = {"bars": bars, "events": rows}
    correct(results)
    save("audit.json.gz", facts)
    save("accounts.json.gz", books)
    save("results.json", results)
    for k, r in results.items():
        print(
            k,
            r["signals"],
            r["n"],
            *[round(1e4 * r[a], 2) for a in ("gross", "net", "eligible")],
            *[
                tuple(round(r[a][b] * s, 3) for b, s in [("diff", 1e4), ("t", 1)])
                for a in ("A", "B")
            ],
            r["holm"],
            round(r["accounts"]["base"]["profit"]),
            r["watch"],
        )


if __name__ == "__main__":
    main()
