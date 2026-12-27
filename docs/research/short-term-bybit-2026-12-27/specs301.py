"""Retain only the contract and spot size filters used for the local-cost stress."""

import json

import requests

from fetch301 import API, HERE


def run():
    out = {}
    for c in ("BTC", "ETH"):
        for k in ("spot", "linear"):
            r = requests.get(
                API + "instruments-info",
                params={"category": k, "symbol": c + "USDT"},
                timeout=20,
            )
            r.raise_for_status()
            item = r.json()["result"]["list"][0]
            assert item["symbol"] == c + "USDT"
            out[c + k] = {
                "url": r.url,
                "lot": item["lotSizeFilter"],
                "tick": item["priceFilter"]["tickSize"],
                "hours": int(item.get("fundingInterval", 0)) / 60,
            }
    (HERE / "specs.json").write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    run()
