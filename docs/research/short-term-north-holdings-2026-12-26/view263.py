"""Build a portable two-window illustration from the registered counterexample."""

import json

import pandas as pd
from hold263 import HERE, base, read


def main():
    r = json.loads((HERE / "results.json").read_text())
    examples = r["examples"]
    d, _ = read()
    code = examples[0]["code"]
    raw = pd.read_parquet(
        base.store.market_dir("cn") / "prices.parquet",
        columns=["date", "open", "high", "low", "close", "volume"],
        filters=[
            ("code", "==", code),
            ("date", ">=", pd.Timestamp("2017-06-01")),
            ("date", "<", base.CUT),
        ],
    )
    hist = (
        raw.rename(columns={"date": "day"})
        .sort_values("day")
        .merge(
            d[d.code == code][["day", "hold"]],
            on="day",
            how="left",
            validate="one_to_one",
        )
    )
    windows = []
    for ex in examples:
        g = hist[hist.day <= ex["day"]].tail(11).copy()
        assert g.hold.iloc[-1] - g.hold.iloc[0] == ex["past"]
        assert g.volume.iloc[1:].sum() == ex["vol10"]
        g.day = g.day.dt.strftime("%F")
        windows.append(json.loads(g.to_json(orient="records")))
    data = {
        "code": code,
        "examples": windows,
        "stats": {
            k: r[k] for k in ["all", "spaced", "active", "draw", "off", "early", "late"]
        },
    }
    html = (
        (HERE / "viewer.tpl")
        .read_text()
        .replace("DATA_HERE", json.dumps(data, ensure_ascii=False, allow_nan=False))
    )
    (HERE / "viewer.html").write_text(html)


if __name__ == "__main__":
    main()
