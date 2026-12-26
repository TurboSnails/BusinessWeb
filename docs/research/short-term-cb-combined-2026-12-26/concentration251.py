"""Delete attribution only, leaving every realized trade and cash path unchanged."""

import json
from collections import defaultdict

from compare251 import LATE, LEAVE, MAIN
from replay251 import DAYS, HERE, dump, run, tapes


def main():
    results = json.loads((HERE / "results.json").read_text())
    increments = json.loads((HERE / "increments.json").read_text())
    restarts = json.loads((HERE / "restarts.json").read_text())
    arr = tapes()
    out = {}
    for case in [MAIN, LATE]:
        out[case] = {}
        by_window = []
        for w in restarts[case]["paths"]:
            rows = {}
            for k in [*LEAVE.values(), "NMR"]:
                orders, _ = run(
                    arr["all", False] if case == MAIN else arr["hour", True],
                    DAYS[DAYS.index(w["start"]) :],
                    k,
                    15 if case == MAIN else 30,
                    until=w["until"],
                )
                rows[k] = defaultdict(float)
                for r in orders:
                    rows[k][r["entry"][:7]] += r.get("pnl", 0.0)
                assert abs(sum(rows[k].values()) - w["pnl"][k]) < 1e-5
            by_window.append((w, rows))
        for leg, k in LEAVE.items():
            z = increments[case][leg]
            monthly = {d: t[0] for d, t in z["months"].items()}
            top = sorted(monthly, key=lambda d: -monthly[d])[:3]
            year = defaultdict(float)
            dropped = {}
            for d, v in monthly.items():
                year[d[:4]] += v
                effects = [
                    t["pnl"]["NMR"] - t["pnl"][k] - r["NMR"][d] + r[k][d]
                    for t, r in by_window
                ]
                dropped[d] = {
                    "positive": sum(x > 1e-6 for x in effects),
                    "windows": sum(
                        t["start"][:7] <= d <= t["until"][:7] for t, r in by_window
                    ),
                }
            low = min(dropped, key=lambda d: (dropped[d]["positive"], d))
            legs = {
                a: results[case]["NMR"]["by_leg"][a] - results[case][k]["by_leg"][a]
                for a in k
            }
            assert abs(sum(legs.values()) - z["other"]) < 1e-5
            rec = {
                "leaders": {d: monthly[d] for d in top},
                "less1": z["diff"] - monthly[top[0]],
                "less3": z["diff"] - sum(monthly[d] for d in top),
                "year": dict(year),
                "changed": legs,
                "worst": low,
                "dropped": dropped,
            }
            print(
                case,
                leg,
                top,
                round(rec["less1"]),
                round(rec["less3"]),
                low,
                dropped[low],
                {a: round(x) for a, x in legs.items()},
            )
            out[case][leg] = rec
    dump("concentration.json", out)


if __name__ == "__main__":
    main()
