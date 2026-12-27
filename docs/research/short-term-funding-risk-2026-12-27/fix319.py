"""Cross-check missing or empty trading windows against daily official files."""

import hashlib
import io
import json
from zipfile import ZipFile

import pandas as pd
import requests
from source319 import ROOT, fetch300


def main():
    gaps = {}
    for coin in ["XRP", "BCH"]:
        for kind, dates in [
            ("spot", ["2020-12-21"]),
            ("perp", ["2022-05-28"]),
            (
                "perp",
                ["2022-02-26", "2022-02-27", "2022-02-28", "2022-04-01", "2022-04-02"]
                if coin == "XRP"
                else [],
            ),
        ]:
            for day in dates:
                sym = coin + "USDT"
                url = (
                    fetch300.ROOT
                    + fetch300.TYPES[kind].replace("monthly", "daily")
                    + f"/{sym}/5m/{sym}-5m-{day}.zip"
                )
                file = requests.get(url, timeout=22)
                file.raise_for_status()
                digest = hashlib.sha256(file.content).hexdigest()
                assert (
                    digest
                    == requests.get(url + ".CHECKSUM", timeout=20).text.split()[0]
                )
                with ZipFile(io.BytesIO(file.content)) as z:
                    data = pd.read_csv(z.open(z.namelist()[0]), header=None, dtype=str)
                data = data[data[0].str.isdigit()]
                dt = pd.to_datetime(data[0].astype("int64"), unit="ms")
                assert dt.dt.strftime("%Y-%m-%d").eq(day).all() and dt.is_unique
                rows = (
                    data.loc[dt.dt.hour.isin([17, 18]), [0, 5, 7]].to_numpy().tolist()
                )
                print(
                    coin, day, kind, len(rows), [r[1] for r in rows[::12]], flush=True
                )
                gaps[f"{coin}-{kind}-{day}"] = {"url": url, "sha": digest, "rows": rows}
    (ROOT / "fixes.json").write_text(json.dumps(gaps, indent=1) + "\n")


if __name__ == "__main__":
    main()
