#!/usr/bin/env python3
"""L-141 输入：9 只 SPDR 板块 ETF、SPY、BIL、DBMF、KMLM 每月最后一个交易日的复权收盘（1998-12 至 2026-11）。

默认（无参数）：照搬 L-138 已冻结的同一份文件 `turbulence-mf-forward-2026-12-06/inputs/etf_month_end.json`
（Yahoo v8 chart，interval=1d，adjclose，2026-12-05 抓取；品种、起止月份与本研究要的完全相同），
先按 L-138 的 MANIFEST 核对 SHA-256，再逐字节复制到 inputs/，写本研究的 MANIFEST.json。
这样 L-138 与 L-141 两份前推预注册用的是逐字节相同的历史价格，口径核对的数字可以互相对照。

`--refetch`：改为从 Yahoo 重新抓取（与 L-138 fetch_inputs.py 同一写法），只用于 L-138 文件丢失时；
重新抓取的复权价会因分红复权基点不同而与冻结文件有微小差别，冻结后不得替换已提交的 inputs/。

用法：research-py/.venv/bin/python -I fetch_inputs.py [--refetch]
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import ssl
import sys
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "inputs"
L138 = HERE.parent / "turbulence-mf-forward-2026-12-06" / "inputs"
SECTORS = ["XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY"]
OTHERS = ["SPY", "BIL", "DBMF", "KMLM"]
LAST_MONTH = "2026-11"
NAME = "etf_month_end.json"


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def copy_l138() -> None:
    src = L138 / NAME
    want = json.loads((L138 / "MANIFEST.json").read_text())[NAME]
    if sha(src) != want:
        raise SystemExit(f"L-138 冻结文件 SHA 不符：{sha(src)} ≠ {want}")
    body = json.loads(src.read_text())
    if body["lastMonth"] != LAST_MONTH or sorted(body["series"]) != sorted(SECTORS + OTHERS):
        raise SystemExit("L-138 冻结文件的品种或截止月份与本研究不符")
    (OUT / NAME).write_bytes(src.read_bytes())


def _ctx():
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def chart(sym):
    p1 = int(dt.datetime(1998, 12, 1, tzinfo=dt.timezone.utc).timestamp())
    p2 = int(dt.datetime(2026, 12, 6, tzinfo=dt.timezone.utc).timestamp())
    url = f"https://query2.finance.yahoo.com/v8/finance/chart/{sym}?period1={p1}&period2={p2}&interval=1d&events=div"
    req = urllib.request.Request(url, headers={"user-agent": "Mozilla/5.0"})
    err = None
    for _ in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30, context=_ctx()) as r:
                return json.loads(r.read())
        except Exception as e:  # noqa: BLE001
            err = e
            time.sleep(2)
    raise SystemExit(f"{sym}: {err}")


def month_end(body, sym):
    r = body["chart"]["result"][0]
    if r["meta"]["symbol"] != sym:
        raise SystemExit(f"{sym} 品种不符")
    off = r["meta"].get("gmtoffset", -18000)
    last = {}
    for t, a in zip(r["timestamp"], r["indicators"]["adjclose"][0]["adjclose"]):
        if a is None or a <= 0:
            continue
        d = dt.datetime.fromtimestamp(t + off, dt.timezone.utc).strftime("%Y-%m-%d")
        if d[:7] <= LAST_MONTH:
            last[d[:7]] = [d, a]
    return [last[m] for m in sorted(last)]


def refetch() -> None:
    data = {"source": "Yahoo Finance v8 chart，interval=1d，adjclose（含分红复权），每月最后一个交易日",
            "fetchedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "lastMonth": LAST_MONTH,
            "sectors": SECTORS, "series": {}}
    for s in SECTORS + OTHERS:
        data["series"][s] = month_end(chart(s), s)
        print(s, data["series"][s][0], len(data["series"][s]))
    (OUT / NAME).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")


def main():
    OUT.mkdir(exist_ok=True)
    if "--refetch" in sys.argv:
        refetch()
    else:
        copy_l138()
    man = {NAME: sha(OUT / NAME)}
    (OUT / "MANIFEST.json").write_text(json.dumps(man, indent=2) + "\n")
    print(json.dumps(man))


if __name__ == "__main__":
    main()
