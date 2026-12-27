"""Descriptive bridge from signal averages to cash P&L. No new selection rules."""

import json
from datetime import date

import pandas as pd
from source320 import HERE

# Some grants of options call this the authorisation date instead.
AUTHORISED = {
    "61296903": "2012-07-19",
    "1204165634": "2017-11-24",
    "1214882638": "2022-10-24",
}


def document_gaps(docs):
    out = []
    for r in docs:
        assert r["instrument"] and r["codeFound"]
        first = AUTHORISED.get(r["id"]) or r["dateCandidates"][0]
        diff = (date.fromisoformat(r["date"]) - date.fromisoformat(first)).days
        out.append(
            {
                "id": r["id"],
                "kind": r["kind"],
                "grant": first,
                "disclosed": r["date"],
                "days": diff,
            }
        )
    return pd.DataFrame(out)


def main():
    gaps = document_gaps(json.loads((HERE / "docs.json").read_text()))
    print(gaps.days.value_counts())
    gaps.to_csv(HERE / "dates.csv", index=False)
    events = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str})
    orders = pd.read_csv(HERE / "orders.csv.gz", dtype={"code": str})
    stats = json.loads((HERE / "results.json").read_text())["tests"]
    out = {}
    for k, r in stats.items():
        z = events[events[k]]
        assert len(z) == r["matched"]
        book = orders[orders.rule == k].merge(
            z[["code", "buy", "net", "day"]],
            on=["code", "buy"],
            how="left",
            validate="one_to_one",
        )
        assert book.net.notna().all()
        d = z.groupby("day").net.mean().sort_values()
        assert abs(d.mean() - r["net"]) < 1e-12
        pnls = book.pnl.sort_values()
        out[k] = {
            "date": d.mean(),
            "event": z.net.mean(),
            "tradedSignal": book.net.mean(),
            "tradeRatio": (book.pnl / book.paid).mean(),
            "paidWeighted": book.pnl.sum() / book.paid.sum(),
            "paid": book.paid.sum(),
            "actual": book.pnl.sum(),
            "netDrop5": d.iloc[:-5].mean(),
            "cashDrop5": pnls.iloc[:-5].sum(),
            "largest": pnls.max(),
            "stuck": int((z.status == 2).sum()),
        }
        print(
            k,
            *[round(v * 100, 3) for v in list(out[k].values())[:5]],
            round(out[k]["netDrop5"] * 100, 3),
            round(out[k]["cashDrop5"]),
            out[k]["stuck"],
        )
    (HERE / "attribution.json").write_text(
        json.dumps(out, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
