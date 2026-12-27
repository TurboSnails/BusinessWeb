"""Cross-check maximum relative basis deviations with independent interval files."""

import hashlib
import io
import json
from datetime import timedelta

import pandas as pd
import requests
from source319 import COINS, ROOT, fetch300


def main():
    checks = []
    for coin in COINS:
        df = pd.read_csv(ROOT / f"{coin}-close.csv.gz", index_col=0, parse_dates=True)
        delta = df.perp / df.spot - 1
        for stamp in (delta.idxmin(), delta.idxmax()):
            for k in ("spot", "perp"):
                sym = coin + "USDT"
                date = stamp.strftime("%Y-%m-%d")
                url = (
                    fetch300.ROOT
                    + fetch300.TYPES[k].replace("monthly", "daily")
                    + f"/{sym}/1m/{sym}-1m-{date}.zip"
                )
                resp = requests.get(url, timeout=25)
                resp.raise_for_status()
                sha = hashlib.sha256(resp.content).hexdigest()
                assert (
                    sha == requests.get(url + ".CHECKSUM", timeout=25).text.split()[0]
                )
                z = pd.read_csv(
                    io.BytesIO(resp.content), header=None, compression="zip", dtype=str
                )
                z = z[z[0].str.isdigit()]
                z.index = pd.to_datetime(z[0].astype("int64"), unit="ms")
                v = z.loc[stamp : stamp + timedelta(minutes=4), [4, 5]]
                assert len(v) == 5 and float(v.iloc[-1, 0]) == df.loc[stamp, k]
                checks.append(
                    {
                        "coin": coin,
                        "kind": k,
                        "url": url,
                        "sha": sha,
                        "start": str(stamp),
                        "closeVolume": v.to_numpy().tolist(),
                    }
                )
                print(coin, k, stamp, v[4].tolist(), flush=True)
    (ROOT / "extremes.json").write_text(json.dumps(checks, indent=1) + "\n")


if __name__ == "__main__":
    main()
