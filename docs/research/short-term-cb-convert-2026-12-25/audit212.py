"""Explain shifts and discount closure without re-optimizing any tickets."""

import pandas as pd

from events212 import HERE, MODES, RULES, read, write


def timing(x, tapes):
    rows = []
    for r in x.itertuples():
        t = tapes[r.id]
        c = t["primary"][r.code]
        o = t["opening"][r.code]
        flag = (
            ("both" if "buy" in o else "close")
            if "buy" in c
            else ("open" if "buy" in o else "none")
        )
        row = {
            "rule": r.rule,
            "id": r.id,
            "code": r.code,
            "entry": r.entry,
            "group": flag,
            "close_return": c["net"],
            "open_return": o["net"],
            "diff": c["net"] - o["net"],
        }
        if flag == "both":
            assert min(c["sell"], o["sell"]) > 0
            row.update(
                entry_move=c["buy"] / o["buy"] - 1,
                exit_move=c["sell"] / o["sell"] - 1,
                same_end=c["end"] == o["end"],
            )
        rows.append(row)
    a = pd.DataFrame(rows)
    a["weight"] = 1 / a.groupby("entry").entry.transform("size") / a.entry.nunique()
    a["contribution"] = a.weight * a["diff"]
    assert (
        abs(a.contribution.sum() - (x.net - x.opening).groupby(x.entry).mean().mean())
        < 1e-9
    )
    out = {
        k: {"n": len(y), "impact": y.contribution.sum()} for k, y in a.groupby("group")
    }
    z = a[a.group == "both"]
    out["both"].update(
        entry=z.entry_move.mean(),
        exit=z.exit_move.mean(),
        aligned=int(z.same_end.sum()),
    )
    return a, out


def missed(x, tapes):
    z = x.groupby("entry").mean(numeric_only=True)
    result = {h: (z.net - z[h + "_last"]).mean() for h in "AB"}
    rows = []
    for r in x.itertuples():
        t = tapes[r.id]
        for mode in MODES:
            for k, v in t[mode].items():
                if v["status"] != "unresolved":
                    continue
                assert k != r.code
                rows.append(
                    {
                        "rule": r.rule,
                        "target": r.code,
                        "mode": mode,
                        "code": k,
                        "entry": v["entry"],
                        "end": v["end"],
                        "last": v["last"],
                        "A": k in t["A"],
                        "B": k in t["B"],
                    }
                )
    return result, rows


def group_stats(a):
    return {
        "n": len(a),
        "filled": int(a.gross.notna().sum()),
        "gross": a.gross.mean(),
        "conversion": a.conversion.mean(),
        "residual": a.residual.mean(),
        "net": a.net.mean(),
        "pnl": a.pnl.sum(),
        "ex5": a.pnl.sum() - a.pnl.nlargest(5).sum(),
        "years": a.groupby(a.entry.str[:4]).pnl.sum().to_dict(),
    }


def overlap(x, accounts):
    z = x[x.rule == "preAll"].copy()
    m = z.premium < -1e-9
    h = z.parity >= 130
    z = z[m | h].copy()
    z["sample"] = [
        "both" if m[i] and h[i] else ("discount" if m[i] else "high") for i in z.index
    ]
    z["pnl"] = 0.0
    for tag in ["preHigh", "preDiscount"]:
        acc = accounts[tag]["primary"]
        assert all(reason != "cash" for _, reason in acc["missed"])
        for row in acc["orders"]:
            z.loc[z.id == row["id"], "pnl"] = row["pnl"]
    z.loc[z.status != "exit", "gross"] = float("nan")
    return {k: group_stats(a) for k, a in z.groupby("sample")}


def discounts(x):
    a = x[x.rule.str.endswith("Discount") & (x.status == "exit")].copy()
    a["move_before"] = a.prem_buy - a.premium
    a["move_held"] = a.prem_exit - a.prem_buy
    a["parity_down"] = a.conversion < 0
    a["profit"] = a.net > 0
    a["narrowed"] = (a.prem_buy < -1e-9) & (a.move_held > 1e-9)
    a["signal_narrowed"] = a.prem_exit > a.premium + 1e-9
    a["down_since_signal"] = a.parity_end < a.parity
    a.to_csv(HERE / "discounts.csv", index=False)
    results = {}
    for stage, z in a.groupby("stage"):
        y = z[z.narrowed]
        results[stage] = {
            "n": len(z),
            "before": z.move_before.mean(),
            "held": z.move_held.mean(),
            "down": int(z.down_since_signal.sum()),
            "signal_shrunk": int(z.signal_narrowed.sum()),
            "signal_win": int((z.signal_narrowed & z.profit).sum()),
            "held_shrunk": len(y),
            "held_win": int(y.profit.sum()),
            "held_lose": int((~y.profit).sum()),
            "held_down": int(y.parity_down.sum()),
            "held_loss_down": int((~y.profit & y.parity_down).sum()),
        }
    return results


def main():
    x = pd.read_csv(
        HERE / "events.csv", dtype={"code": str}, float_precision="round_trip"
    )
    tapes = {k["id"]: k for k in read(HERE / "orders.json.gz")}
    result = {
        "discounts": discounts(x),
        "intersection": overlap(x, read(HERE / "accounts.json.gz")),
    }
    rows = []
    unresolved = []
    for rule in RULES:
        z = x[x.rule == rule]
        a, t = timing(z, tapes)
        last, failed = missed(z, tapes)
        rows.append(a)
        unresolved.extend(failed)
        result[rule] = {"timing": t, "last": last}
    pd.concat(rows).to_csv(HERE / "timing.csv", index=False)
    pd.DataFrame(unresolved).to_csv(HERE / "failed.csv", index=False)
    write(HERE / "audit.json", result)


if __name__ == "__main__":
    main()
