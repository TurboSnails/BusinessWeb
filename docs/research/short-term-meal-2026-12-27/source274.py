"""Freeze dated OHLC data, scaled to integer thousandths in original quote units."""

import gzip
import hashlib
import json
import subprocess
import sys
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parent
END = "2026-11-27"
FUT = "https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20test=/GlobalFuturesService.getGlobalFuturesDailyKLine?symbol="
CN = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=sz159985&scale={}&ma=no&datalen=5000"
TX = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sz159985,day,{}-01-01,{}-12-31,640,"


def mills(x):
    val = Decimal(str(x)) * 1000
    assert val == int(val)
    return int(val)


def bars(arr, stamp):
    rows = {}
    for r in arr:
        d = r[stamp]
        if not "2019-12-01" <= d[:10] <= END:
            continue
        assert d not in rows
        price = [mills(r[k]) for k in ("open", "high", "low", "close")]
        if stamp == "day":
            price.append(int(r["volume"]))
        rows[d] = price
    return rows


def save(name, data):
    (ROOT / name).write_bytes(
        gzip.compress(
            json.dumps(data, separators=(",", ":"), allow_nan=False).encode(), mtime=0
        )
    )


def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def main(cache):
    cache.mkdir(exist_ok=True, parents=True)
    manifest = {}

    def fetch(key, url):
        f = cache / key
        if not f.exists():
            subprocess.run(
                [
                    "curl",
                    "-fsSL",
                    "--compressed",
                    "--max-time",
                    "40",
                    "--retry",
                    "2",
                    url,
                    "-o",
                    str(f),
                ],
                check=True,
            )
        raw = f.read_bytes()
        manifest[key] = {"url": url, "sha256": hashlib.sha256(raw).hexdigest()}
        return raw.decode()

    def future(key, symbol):
        s = fetch(key, FUT + symbol)
        return bars(json.loads(s[s.index("[") : s.rindex("]") + 1]), "date")

    data = {
        "S": future("sf", "S"),
        "SM": future("sm", "SM"),
        "daily": bars(json.loads(fetch("sina", CN.format(240))), "day"),
        "hour": bars(json.loads(fetch("h", CN.format(60))), "day"),
    }
    mirror = {}
    data["txVolume"] = {}
    for y in (2019, 2021, 2023, 2025):
        for d, o, c, h, l, v, *_ in json.loads(
            fetch("tx" + str(y), TX.format(y, y + 1))
        )["data"]["sz159985"]["day"]:
            if d <= END:
                assert d not in mirror
                mirror[d] = list(map(mills, [o, h, l, c]))
                data["txVolume"][d] = int(Decimal(v) * 100)
    data["tx"] = mirror
    div = fetch("actions", "https://fundf10.eastmoney.com/fhsp_159985.html")
    assert "暂无分红信息" in div and "暂无拆分信息" in div
    ds = read(ROOT.parent / "short-term-twins-2026-12-25/prices.json.gz")["510300"][
        "rows"
    ]
    data["days"] = [r[0] for r in ds if "2019-12-31" <= r[0] <= END]
    assert data["days"][0] == "2019-12-31" and data["days"][-1] == END
    save("quotes.json.gz", data)
    (ROOT / "sources.json").write_text(json.dumps(manifest, indent=1) + "\n")
    print({k: len(v) for k, v in data.items()})
    for key in ["daily", "tx"]:
        print(key, "missing", sorted(set(data["days"]) - set(data[key]))[:15])
    print("US date mismatch", len(set(data["S"]) ^ set(data["SM"])))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
