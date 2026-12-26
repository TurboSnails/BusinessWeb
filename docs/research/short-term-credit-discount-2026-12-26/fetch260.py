"""Extract only Historical and Distributions tabs and daily ETF quotes."""

import csv
import gzip
import hashlib
import json
import re
import subprocess
from datetime import datetime
from html import unescape
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-bond-end-2026-12-25" / "data"
CACHE = Path("/tmp/L260")
END = "2026-11-27"
CODES = {
    "HYG": "239565/ishares-iboxx-high-yieldcorporate-bond-etf",
    "LQD": "239566/ishares-iboxx-investment-grade-corporate-bond-etf",
}


def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def write(name, rows):
    with (HERE / name).open("w", newline="") as f:
        w = csv.DictWriter(f, list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def archive(name, obj):
    (HERE / name).write_bytes(
        gzip.compress(
            json.dumps(obj, allow_nan=False, separators=(",", ":")).encode(), mtime=0
        )
    )


def get(file, url, meta):
    CACHE.mkdir(exist_ok=True)
    path = CACHE / file
    if not path.exists():
        raw = subprocess.check_output(
            [
                "curl",
                "-fsSL",
                "--compressed",
                "--max-time",
                "60",
                "--retry",
                "2",
                "-A",
                "Mozilla/5.0",
                url,
            ]
        )
        path.write_bytes(raw)
    raw = path.read_bytes()
    meta.append({"file": file, "url": url, "sha256": hashlib.sha256(raw).hexdigest()})
    return raw


def tab(s, name):
    body = s.split(f'ss:Name="{name}">')[1].split("</ss:Worksheet>")[0]
    # Unescaped URL ampersands outside the tables prevent an XML document parse.
    rows = [
        re.findall(r"<ss:Data [^>]*>(.*?)</ss:Data>", r)
        for r in body.split("</ss:Row>")
    ]
    assert not rows[-1] and all(len(x) == len(rows[0]) for x in rows[:-1])
    return rows[:-1]


def iso(d):
    return datetime.strptime(d, "%b %d, %Y").date().isoformat()


def fetch(k, meta):
    page = unescape(
        get(
            k + ".html", "https://www.ishares.com/us/products/" + CODES[k], meta
        ).decode()
    )
    url = re.search(
        'https://www.blackrock.com/[^"< ]+component=fundDownload[^"< ]*', page
    )[0]
    assert "portfolioId=" + CODES[k][:6] in url
    xml = get(k + ".download", url, meta).decode()
    data = tab(xml, "Historical")
    assert data[0] == ["As Of", "NAV per Share", "Ex-Dividends", "Shares Outstanding"]
    hist = {}
    for d, nav, _, units in data[1:]:
        key = iso(d)
        assert key not in hist
        if key <= END:
            hist[key] = [float(x) if x != "--" else None for x in (nav, units)]
    cash = tab(xml, "Distributions")
    assert cash[0][1:4] == ["Ex-Date", "Payable Date", "Total Distribution"]
    div = {iso(r[1]): float(r[3]) for r in cash[1:] if iso(r[1]) <= END}
    assert len({r[1] for r in cash[1:]}) == len(cash) - 1
    h = json.JSONDecoder().raw_decode(page[page.index('"exDate":{') - 1 :])[0]
    web = {
        datetime.strptime(str(d), "%Y%m%d").date().isoformat(): float(v)
        for d, v in zip(
            h["exDate"]["value"], h["totalDistribution"]["value"], strict=True
        )
        if int(d) <= 20261127
    }
    assert web == div
    yurl = f"https://query1.finance.yahoo.com/v8/finance/chart/{k}?period1=1009843200&period2=1796083200&interval=1d&events=div%2Csplit%2CcapitalGains"
    y = json.loads(get(k + ".json", yurl, meta))["chart"]["result"][0]
    assert (
        y["meta"]["symbol"] == k
        and y["meta"]["currency"] == "USD"
        and set(y["events"]) == {"dividends"}
    )

    def day(t):
        return (
            datetime.fromtimestamp(t, ZoneInfo("America/New_York")).date().isoformat()
        )

    q = y["indicators"]["quote"][0]
    market = {}
    for i, t in enumerate(y["timestamp"]):
        d = day(t)
        assert d not in market
        if d <= END:
            market[d] = [q[f][i] for f in ("open", "close", "high", "low", "volume")]
    reported = {
        day(v["date"]): v["amount"]
        for v in y["events"]["dividends"].values()
        if day(v["date"]) <= END
    }
    joint = reported.keys() & div.keys()
    print(
        k,
        len(hist),
        min(hist),
        len(market),
        min(market),
        "distributions",
        len(div),
        len(reported),
        list(div.keys() - joint)[:8],
        list(reported.keys() - joint)[:8],
        max(abs(div[d] - reported[d]) for d in joint),
    )
    chart = json.JSONDecoder().raw_decode(
        page[page.index('"premiumDiscountChartData":{') - 1 :]
    )[0]["premiumDiscountChartData"]
    official = {
        datetime.strptime(str(d), "%Y%m%d").date().isoformat(): float(v) / 100
        for d, v in zip(chart["asOfDate"], chart["value"], strict=True)
        if int(d) <= 20261127
    }
    return {
        "hist": hist,
        "market": market,
        "div": div,
        "yahoo_cash": reported,
        "official": official,
    }


def main():
    meta = []
    raw = {k: fetch(k, meta) for k in CODES}
    archive("data.json.gz", raw)
    write("sources.csv", meta)


if __name__ == "__main__":
    main()
