"""Use identical sales, guards and costs on early and delayed purchases."""

import numpy as np
import pandas as pd

from data205 import CODES, EARLY, HERE, RULES, daily, data204, read, trade204, write


def account(events, ds, px):
    marks = {}
    current = None
    exit_day = -1
    for i, d in enumerate(ds):
        if i >= exit_day and i in events:
            k, t = events[i]
            if t["lots"]:
                current = k
                exit_day = t["end"]
        if current and d in px[current]:
            marks[d] = px[current][d]
    summary, log = trade204.book(
        "multi", {i: t for i, (_, t) in events.items()}, ds, marks
    )
    assert summary["cash_skips"] == 0 and summary["held"] == 0
    return dict(summary=summary, **log)


def main():
    ds, px, div = daily()
    signals = read(HERE / "signals.json.gz")
    orders = {k: {} for k in RULES}
    entries = []
    raw_halt = {}
    replay = {}
    with np.load(data204.TAPE) as old, np.load(EARLY) as early:
        for k in CODES:
            refs = trade204.limits(k, ds, px[k], div[k])
            wait = old[k].tolist()
            first = np.concatenate([old[k][:, :10], early[k]], axis=1).tolist()
            # 13:12 falls on the boundary of a partial minute. Exclude it too.
            stop = ds.index("2016-01-04")
            for mode in trade204.MODES:
                p = signals[ds[stop]]["early"].get(k)
                if p:
                    raw_halt.setdefault(k, {})[mode] = trade204.event(
                        k, stop, p, ds, first, refs, div[k], mode
                    )
            first[stop][16:30] = [[0] * 6 for _ in range(14)]
            for i, d in enumerate(ds):
                if d not in signals:
                    continue
                s = signals[d]
                for moment, tape in [("early", first), ("wait", wait)]:
                    if k not in s[moment]:
                        continue
                    chosen = s["asset"] == k
                    if not chosen and not s["shock"]:
                        continue
                    p = s[moment][k]
                    row = {
                        "date": d,
                        "asset": k,
                        "chosen": chosen,
                        "shock": s["shock"],
                        "moment": moment,
                    }
                    for mode in trade204.MODES:
                        t = trade204.event(k, i, p, ds, tape, refs, div[k], mode)
                        assert not t["failed"] and not t["split"]
                        for name in ["net", "gross", "weight", "fees"]:
                            row[("" if mode == "base" else mode + "_") + name] = t[name]
                        if mode == "base":
                            replay.setdefault(d, {}).setdefault(moment, {})[k] = t
                            row.update(
                                wait=t["wait"],
                                delayed=int(t["end"] > i + 1),
                                empty=int(not t["lots"]),
                            )
                            if chosen and s["shock"]:
                                for flag in s["flags"]:
                                    if (flag == "E") == (moment == "early"):
                                        orders[flag][i] = (k, t)
                    entries.append(row)
    write(HERE / "raw_halt.json", raw_halt)
    write(HERE / "orders.json.gz", replay)
    df = pd.DataFrame(entries).sort_values(["date", "moment", "asset"])
    df.to_csv(
        HERE / "events.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )
    write(HERE / "accounts.json.gz", {k: account(o, ds, px) for k, o in orders.items()})
    print(len(df), "events", df["empty"].sum(), df.delayed.sum())


if __name__ == "__main__":
    main()
