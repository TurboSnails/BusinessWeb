"""Capture frozen public prices, NAVs, corporate actions and notice titles for L-407."""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
FUNDS = {"513800": "南方顶峰 TOPIX", "513310": "华泰柏瑞中韩半导体"}
START = {"513800": "2022-06-01", "513310": "2022-12-22"}


def quotes(fetch, c):
    symbol = "sh"+c
    text, meta = fetch.get("https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/"
                           f"CN_MarketData.getKLineData?symbol={symbol}&scale=240&ma=no&datalen=2000")
    rows = [[x[k] for k in ["day", "open", "close", "high", "low", "volume"]]
            for x in json.loads(text) if START[c] <= x["day"] <= fetch.END]
    assert rows[0][0] == START[c] and rows[-1][0] == fetch.END
    link, acts = fetch.fhsp(c)
    q, sources = {}, []
    for year in [2022, 2024, 2026]:
        end = min(f"{year+1}-12-31", fetch.END)
        text, info = fetch.get("https://web.ifzq.gtimg.cn/appstock/app/fqkline/"
                               f"get?param={symbol},day,{year}-01-01,{end},640,")
        sources.append(info)
        for d, op, cl, *_ in json.loads(text)["data"][symbol]["day"]:
            if START[c] <= d <= fetch.END:
                assert d not in q
                q[d] = cl
    print(c, len(rows), len(q), acts["dividends"], acts["splits"], flush=True)
    return dict(rows=rows, source=meta, mirror=q, urls=sources, actions=acts, actionPage=link)


if __name__ == "__main__":
    sys.path.insert(0, str(HERE.parent / "short-term-qdii-transfer-2026-12-28"))
    import fetch365 as fetch
    fetch.HERE = HERE
    with TemporaryDirectory(dir=HERE) as tmp, ThreadPoolExecutor(3) as pool:
        fetch.TMP = Path(tmp)
        jobs = {c: pool.submit(fetch.evidence, c) for c in FUNDS}
        tapes = {c: pool.submit(quotes, fetch, c) for c in FUNDS}
        fetch.write("evidence", {c: jobs[c].result() for c in FUNDS})
        fetch.write("prices", {c: tapes[c].result() for c in FUNDS})
