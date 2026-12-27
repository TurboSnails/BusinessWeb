"""Post-screen checks frozen in CHECK.md. No signal or account is refit."""

import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent


def check():
    z = pd.read_csv(ROOT / "priced.csv.gz", dtype={"code": str})
    fills = pd.read_csv(ROOT / "fills.csv.gz", dtype={"code": str})
    quotes = json.loads((ROOT / "tencent.json").read_text())
    cols = ["net", "style", "industry", "tape"]
    sample = z.dropna(subset=cols)
    diff = (sample.rawGross - sample.gross).abs() > 1e-6
    hf = (sample.state == "F") & sample.high
    audit = []
    for r in sample[diff | hf].itertuples():
        key = r.code + "_" + r.ex
        rows = quotes[key]
        assert rows[0][0] == r.record and rows[1][0] == r.ex and rows[-1][0] == r.end
        assert float(rows[0][2]) == r.prev and float(rows[1][2]) == r.close
        div = rows[1][3]
        delta = float(div["fh_sh"]) - r.cash10
        assert div["djr"] == r.record and div["cqr"] == r.ex
        gross = float(rows[-1][1]) / float(rows[2][1]) - 1
        assert abs(gross - r.rawGross) < 1e-8
        audit.append(
            {
                "key": key,
                "cash10Diff": delta,
                "buy": rows[2][0],
                "open": float(rows[2][1]),
                "exit": float(rows[-1][1]),
                "other": [(v[0], v[3]) for v in rows[2:] if v[3]],
            }
        )
    daily = sample[hf].groupby("ex")[cols].mean().sort_values("net", ascending=False)
    yr = daily.index.str[:4]
    annual = daily.groupby(yr).net.agg(["size", "mean", "sum"])
    best = annual["sum"].idxmax()
    trades = fills[fills.rule == "HF"].sort_values("profit", ascending=False)
    for r in trades.itertuples():
        record = next(
            x for x in audit if x["buy"] == r.buy and x["key"].startswith(r.code + "_")
        )
        assert record["open"] * r.qty < r.cost and record["exit"] * r.qty > r.received
    stuck = z[z.status == 2]
    path = ROOT.parents[2] / "research-py/factor-data/cn/prices.parquet"
    raw = pd.read_parquet(
        path,
        columns=["code", "date", "open_adj", "close_adj", "amount"],
        filters=[
            ("date", ">=", pd.Timestamp("2015-07-01")),
            ("date", "<", pd.Timestamp("2023-11-01")),
        ],
    )
    dates = sorted(raw.date.unique())
    marks = []
    for r in stuck.itertuples():
        q = raw[raw.code == r.code].set_index("date").reindex(dates)
        i = dates.index(pd.Timestamp(r.ex))
        mark = q.close_adj.iloc[: i + 27].dropna().iloc[-1]
        assert abs(mark / q.open_adj.iloc[i + 1] - 1 - r.gross) < 1e-8
        adv = q.amount.iloc[i - 19 : i + 1].median()
        slip = np.select(
            [adv >= 1e9, adv >= 2e8, adv >= 5e7], [0.0005, 0.001, 0.002], default=0.004
        )
        assert abs((1 + r.gross) / (1.00026 + slip) - 1 - r.net) < 1e-8
        marks.append(
            {"code": r.code, "ex": r.ex, "mark": mark, "net": r.net, "last": r.end}
        )
    out = {
        "quotes": audit,
        "stuck": marks,
        "exOther": sample[~diff].groupby("ex").net.mean().mean(),
        "topDates": daily.head(3).to_dict("index"),
        "skip1": daily.iloc[1:].mean().to_dict(),
        "skip3": daily.iloc[3:].mean().to_dict(),
        "annual": annual.to_dict("index"),
        "bestYear": best,
        "exBestYear": daily[yr != best].mean().to_dict(),
        "bookSkip1": trades.profit.iloc[1:].sum(),
        "bookSkip3": trades.profit.iloc[3:].sum(),
    }
    (ROOT / "check.json").write_text(
        json.dumps(out, indent=2, allow_nan=False, ensure_ascii=False) + "\n"
    )
    print({k: v for k, v in out.items() if k not in ["quotes", "stuck"]})
    print([(r["key"], r["cash10Diff"]) for r in audit if abs(r["cash10Diff"]) > 1e-8])


if __name__ == "__main__":
    check()
