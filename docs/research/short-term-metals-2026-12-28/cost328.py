"""Post hoc diagnostics only. Neither order selection nor the registered decision changes."""

import json
from pathlib import Path

import pandas as pd

P = Path(__file__).resolve().parent


def diagnostics():
    rows = pd.read_csv(P / "orders.csv.gz")
    out = {}
    for k, g in rows.groupby("key"):
        # One tick each way, excluding explicit fees, costs half the two-tick assumption.
        one = (g.feeOnly - g.net).mean() / 2
        clean = g[~g.blocked]
        out[k] = {
            "gross": g.gross.mean(),
            "oneTickCost": one,
            "zeroFeeOneTick": g.gross.mean() - one,
            "withoutFlag": clean.net.mean(),
            "withoutFlagGross": clean.gross.mean(),
            "flagDays": g.loc[g.blocked, "day"].tolist(),
            "cleanStrict": clean.loc[clean.strict, "net"].mean(),
        }
    return out


if __name__ == "__main__":
    out = diagnostics()
    (P / "cost.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")
    for k, q in out.items():
        print(k, *(round(v, 3) for v in q.values() if isinstance(v, float)))
