"""Post-hoc accounting for repeated bonds in nested resolution samples."""

import pandas as pd

from fetch199 import HERE, START, write


def compare(table):
    groups = {}
    common = set(table[table.used].code)
    out = {}
    for m in START:
        sub = table[(table.minutes == m) & table.used].set_index(
            "code", verify_integrity=True
        )
        groups[m] = sub
        common &= set(sub.index)
        ref = sub.loc[sorted(common)].base15
        r = {}
        for scale, z in groups.items():
            a = z.loc[sorted(common)]
            assert a.base15.equals(ref)
            g = a.groupby("date")[["base15", "both15"]].mean()
            r[str(scale)] = {
                "n": len(a),
                "days": len(g),
                "avg": g.both15.mean(),
                "base": g.base15.mean(),
                "missed": a.index[a.both_filled == False].to_list(),
                "profit": a.both15_pnl.sum(),
                "diff_profit": (a.both15_pnl - a.base15_pnl).sum(),
            }
        out[str(m)] = r
    return out


if __name__ == "__main__":
    data = compare(pd.read_csv(HERE / "trades.csv", dtype={"code": str}))
    write(HERE / "overlap.json", data)
