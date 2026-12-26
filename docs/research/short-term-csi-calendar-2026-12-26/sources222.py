"""Rebuild the extension from public fund and CSI data, saving only the required facts."""

import hashlib
import json
import re
import sys
import time
from pathlib import Path

import requests
from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
PRIOR = HERE.parent / "short-term-rebalance-2026-12-26"
IDS = [15044, 15267, 15471, 15690, 3006000, 3006137, 3006324]
FUNDS = ["510300", "510500", "159901", "159915"]
STOP = "2026-11-27"


def get(root, key, url, log):
    p = root / key
    if not p.exists():
        for i in range(3):
            time.sleep(0.5 + i)
            try:
                r = requests.get(
                    url,
                    headers={"Referer": "https://www.csindex.com.cn/"}
                    if key.startswith("a") and not key.startswith("ac")
                    else {},
                    timeout=25,
                )
                r.raise_for_status()
                if key.startswith("ac"):
                    assert "分红" in r.content.decode()
                elif key.startswith("sina"):
                    assert r.json()
                else:
                    assert r.json()["data"]
                p.write_bytes(r.content)
                break
            except requests.RequestException:
                if i == 2:
                    raise
    b = p.read_bytes()
    log[key] = {"url": url, "sha256": hashlib.sha256(b).hexdigest()}
    return b


def compile_data(root):
    root.mkdir(parents=True, exist_ok=True)
    log = {}
    a = [
        {k: v[k] for k in ("id", "url", "announced")}
        for v in json.loads((PRIOR / "notices.json").read_text())
        if v["announced"] >= "2013-04"
    ]
    for uid in IDS:
        url = f"https://www.csindex.com.cn/csindex-home/announcement/queryAnnouncementById?id={uid}&lang=cn"
        info = json.loads(get(root, "a" + str(uid), url, log))["data"]
        assert info["id"] == uid and "定期调整结果" in info["title"]
        text = BeautifulSoup(info["content"], "html.parser").get_text(strip=True)
        assert "沪深300" in text and "中证500" in text
        a.append({"id": uid, "url": url, "announced": info["publishDate"]})
    dates = [v["announced"] for v in a]
    assert dates == sorted(set(dates)) and len(a) == 28 and dates[-1] == STOP
    tail = {}
    for code in FUNDS:
        symbol = ("sh" if code.startswith("5") else "sz") + code
        url = f"https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param={symbol},day,2026-10-01,2026-12-25,100,"
        qq = json.loads(get(root, code, url, log))["data"][symbol]["day"]
        rows = [
            [r[0], float(r[1]), float(r[2])] for r in qq if STOP <= r[0] <= "2026-12-25"
        ]
        assert rows[0][0] == STOP and rows[-1][0] == "2026-12-25"
        url = f"https://fundf10.eastmoney.com/fhsp_{code}.html"
        html = get(root, "ac" + code, url, log).decode()
        z = BeautifulSoup(html, "html.parser")
        values = [r.get_text(" ", strip=True) for r in z.select("tr")]
        assert "分红" in html and "拆分" in html
        years = [r for r in values if r.startswith("2026年")]
        assert not any(
            d > STOP for r in years for d in re.findall(r"2026-\d\d-\d\d", r)
        )
        tail[code] = {"rows": rows, "actions2026": years}
        if code in FUNDS[:2]:
            url = f"https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=sh{code}&scale=240&ma=no&datalen=60"
            data = json.loads(get(root, "sina" + code, url, log))
            days = {
                r["day"]: float(r["open"])
                for r in data
                if STOP <= r["day"] <= "2026-12-25"
            }
            assert days == {row[0]: row[1] for row in rows}
            tail[code]["sina_open"] = days
    return {"announcements": a, "quotes": tail, "source": log}


if __name__ == "__main__":
    doc = compile_data(Path(sys.argv[1]))
    (HERE / "inputs.json").write_text(
        json.dumps(doc, ensure_ascii=False, indent=2) + "\n"
    )
