"""Calendar inference over event-date means. Match by known information only."""

import json

import pandas as pd

from retest190 import HERE, RULES, save

# isort: split
from scan import boot, holm


def summarize(f, acct, cal):
    dates = pd.DatetimeIndex(f.date.unique()).sort_values()
    avg = f.groupby("date")[["gross", "net", "late", "stress"]].mean()
    trimmed = avg.net.sort_values().iloc[:-10].mean()
    comparison = {}
    for k in ("A", "B", "C", "C_net"):
        used = f[f[k].notna()]
        diff = (used.net - used[k]).groupby(used.date).mean()
        if not len(diff):
            comparison[k] = {
                "n": 0,
                "n_days": 0,
                "coverage": 0,
                "p_boot": None,
                "t_hac": None,
                "mean": None,
            }
            continue
        r = boot(diff, pd.Series(1.0, index=diff.index), cal, 5)
        r.update(
            n=len(used),
            coverage=len(used) / len(f),
            pre=diff[diff.index.year < 2017].mean(),
            post=diff[diff.index.year >= 2017].mean(),
            year_wins=int((diff.groupby(diff.index.year).mean() > 0).sum()),
            matched_net=used.groupby("date").net.mean().mean(),
            control=used.groupby("date")[k].mean().mean(),
        )
        comparison[k] = r
    tests = [comparison[k] for k in "ABC"]
    p = max(v["p_boot"] if v["p_boot"] is not None else 1.0 for v in tests)
    screen = (
        all(
            v["n_days"] >= 200
            and v["mean"] >= 0.0025
            and v["t_hac"] >= 3
            and min(v["pre"], v["post"]) > 0
            for v in tests
        )
        and comparison["C"]["coverage"] >= 0.5
        and min(trimmed, avg.net.mean(), avg.late.mean(), avg.stress.mean()) > 0
        and acct["nav"] > 1e6
        and not acct["open"]
    )
    return dict(
        n=len(f),
        dates=len(dates),
        **avg.mean().to_dict(),
        win=float((f.loc[f.status != 1, "net"] > 0).mean()),
        trimmed=trimmed,
        p=p,
        screen=bool(screen),
        tests=comparison,
        annual=avg.net.groupby(avg.index.year).mean().to_dict(),
        status={str(k): int(v) for k, v in f.status.value_counts().items()},
        late_status={str(k): int(v) for k, v in f.late_status.value_counts().items()},
    )


def main():
    import gzip

    f = pd.read_csv(
        HERE / "events.csv.gz", dtype={"code": str}, parse_dates=["date"], float_precision="round_trip"
    )
    paths = json.loads(gzip.decompress((HERE / "paths.json.gz").read_bytes()))
    cal = pd.DatetimeIndex([x[0] for x in paths["HQ"]["path"]])
    accounts = json.loads((HERE / "accounts.json").read_text())
    out = {k: summarize(f[f.rule == k], accounts[k], cal) for k in RULES}
    adj = holm({k: r["p"] for k, r in out.items()})
    for k, r in out.items():
        r.update(holm=float(adj[k]), watch=bool(adj[k] <= 0.05 and r["screen"]))
        print(k, r["n"], r["dates"], r["net"], r["tests"]["C"], r["holm"], r["watch"])
    save("results.json", out)


if __name__ == "__main__":
    main()
