"""Overlapping 24-month cold starts. Only the prefix of each replay is scored."""

import json

import pandas as pd

from audit210 import MONTHS, delta, risk
from book210 import CAPITAL, CASES, DAYS, HERE, replay, tapes


def restart(tape, case):
    rows = []
    for i in range(len(MONTHS) - 23):
        dates = [d for d in DAYS if d[:7] >= MONTHS[i]]
        _, full = replay(tape, "MR", case, dates)
        d = full[full.index.str[:7] <= MONTHS[i + 23]]
        z = risk(d)
        rows.append(
            {
                "scenario": case,
                "start": dates[0],
                "end": d.index[-1],
                "gain": d.equity.iloc[-1] / CAPITAL - 1,
                "dd": z["dd"],
                "peak": z["peak"],
                "trough": z["trough"],
                "marked": d.equity.iloc[-1] - d.cash.iloc[-1],
            }
        )
    return pd.DataFrame(rows)


def changes(t):
    solo = t[t.book != "MR"].set_index("uid")
    pool = t[t.book == "MR"].set_index("uid")
    z = pool[["scenario", "entry", "leg", "code"]].copy()
    z["solo"] = solo.pnl
    z["pool"] = pool.pnl
    z["effect"] = z.pool.fillna(0) - z.solo.fillna(0)
    z = z[z.pool.isna() != z.solo.isna()].copy()
    z["why"] = pool.status.where(z.pool.isna(), solo.status)
    return z.sort_values("effect", key=abs, ascending=False)


def eras(t, d):
    out = []
    for older in [True, False]:
        f = t[(t.book == "MR") & t.pnl.notna() & ((t.entry < "2022-08-01") == older)]
        daily = delta(d.set_index("date").equity - CAPITAL)
        out.append(
            {
                "n": len(f),
                "by_entry": f.pnl.sum(),
                "etf": f.etf.sum(),
                "by_day": daily[(daily.index < "2022-08-01") == older].sum(),
                "legs": f.groupby("leg").pnl.sum().to_dict(),
            }
        )
    return out


def run():
    tape = tapes()
    orders = pd.read_csv(HERE / "orders.csv.gz", dtype={"code": str})
    daily = pd.read_csv(HERE / "daily.csv.gz")
    summary = {}
    windows = []
    effects = []
    for case in CASES:
        w = restart(tape, case)
        t = orders[orders.scenario == case]
        d = daily[(daily.scenario == case) & (daily.book == "MR")]
        x = changes(t)
        summary[case] = {
            "windows": len(w),
            "negative": int((w.gain < 0).sum()),
            "median": w.gain.median(),
            "worst": w.loc[w.gain.idxmin()].to_dict(),
            "best": w.loc[w.gain.idxmax()].to_dict(),
            "low": w.loc[w.dd.idxmin()].to_dict(),
            "top5": x.effect.head().sum(),
            "total": x.effect.sum(),
            "eras": eras(t, d),
        }
        effects.append(x)
        windows.append(w)
    pd.concat(effects).to_csv(HERE / "conflicts.csv", float_format="%.6f")
    pd.concat(windows).to_csv(HERE / "windows.csv", index=False, float_format="%.9f")
    (HERE / "restart.json").write_text(
        json.dumps(summary, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    run()
