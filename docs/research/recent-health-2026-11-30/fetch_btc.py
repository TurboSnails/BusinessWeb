#!/usr/bin/env python3
"""L-094 取数：Bitstamp BTC/USD 日线（公开 API，免 key），用同 L-039 SOURCES.md 的 6 个请求（L-039 的原始响应已不在本机）。

只保留 2011-08-18 至 2026-11-26（L-039 历史部分的末日；2026-12-01 起是 B-3 前推，本研究不读 public/data/crypto-forward/）。
输出 inputs/bitstamp_btcusd_daily.json：[UTC 日期, open, close, volume]（字符串原样保留），以及每个响应的 SHA-256。
用法：python3 docs/research/recent-health-2026-11-30/fetch_btc.py
"""
import hashlib
import json
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
STARTS = [(1293840000, 1380153600), (1380240000, 1466553600), (1466640000, 1552953600),
          (1553040000, 1639353600), (1639440000, 1725753600), (1725840000, 1795651200)]
END = "2026-11-26"

rows, shas = {}, []
for a, b in STARTS:
    url = f"https://www.bitstamp.net/api/v2/ohlc/btcusd/?step=86400&limit=1000&start={a}&end={b}&exclude_current_candle=true"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (research-client)"})
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read()
    shas.append(hashlib.sha256(raw).hexdigest())
    for x in json.loads(raw)["data"]["ohlc"]:
        d = datetime.fromtimestamp(int(x["timestamp"]), tz=timezone.utc).strftime("%Y-%m-%d")
        if d > END:
            continue
        rec = [d, x["open"], x["close"], x["volume"]]
        if d in rows and rows[d] != rec:
            raise SystemExit(f"重叠日不一致 {d}: {rows[d]} vs {rec}")
        rows[d] = rec
    time.sleep(1)
out = {"source": "Bitstamp API v2 ohlc btcusd step=86400（与 L-039 SOURCES.md 同 6 个请求）",
       "fetchedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "responseSha256": shas,
       "end": END, "rows": [rows[d] for d in sorted(rows)]}
(HERE / "inputs/bitstamp_btcusd_daily.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
print(len(out["rows"]), out["rows"][0][0], out["rows"][-1][0])
