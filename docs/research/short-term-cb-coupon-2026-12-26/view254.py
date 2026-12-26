"""Fee arithmetic on frozen fills. No order re-selection."""

import json

import pandas as pd

from select254 import HERE, read


def main():
    results = read(HERE / "results.json")
    events = pd.read_csv(HERE / "events.csv")
    for k, r in results.items():
        x = events[events.rule == k]
        daily = (
            x.assign(filled=x.status.eq("exit"))
            .groupby("entry")
            .mean(numeric_only=True)
        )
        coef = 2 * daily.filled.mean() + r["price_only"]
        assert abs((r["after_tax"] - 0.0015 * coef) / 1.0015 - r["net"]) < 1e-10
        r["coef"] = coef
        r["breakeven"] = r["after_tax"] / coef
        b = r["B"]["ctrl"]
        r["peer_fee"] = (r["after_tax"] - b) / (coef + b)
        r["mean_trade"] = x.net.mean()
        r["max_count"] = int(x.groupby("entry").size().max())
        print(k, round(1e4 * r["breakeven"], 2), round(1e4 * r["peer_fee"], 2))
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template")
        .read_text()
        .replace("__DATA__", json.dumps(results, allow_nan=False))
    )


if __name__ == "__main__":
    main()
