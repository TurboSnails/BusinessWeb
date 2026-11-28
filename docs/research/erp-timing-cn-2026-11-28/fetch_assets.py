"""L-057 冻结后取资产数据（PREREG 第三节）：中证官网 index-perf 日收盘。
- H00300 沪深 300 全收益（主资产）、000300 沪深 300 价格（只用于 V2′ 的信号构造）、H00985 中证全指全收益（E5）。
- 按 4 年一段串行取（YYYY0101–YYYY+3 1231），每次间隔 5 秒；剔除接口在查询起始日补的那一行（tradeDate == startDate）与周末行。
- 另取 3 个月 Shibor（现金敏感性），经 AkShare。
输出 data-raw/erp-timing-cn/raw/asset_<code>.json、shibor_3m.json。
用法：research-py/.venv/bin/python -I docs/research/erp-timing-cn-2026-11-28/fetch_assets.py
"""
import json, time, urllib.request, pathlib, datetime as dt, sys
ROOT = pathlib.Path(__file__).resolve().parents[3]
OUT = ROOT / "data-raw/erp-timing-cn/raw"
URL = "https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode={c}&startDate={s}&endDate={e}"
codes = [c for c in sys.argv[1:] if c != "shibor"] if len(sys.argv) > 1 else ["H00300", "000300", "H00985"]
for code in codes:
    rows, dropped = {}, 0
    for y0 in range(2005, 2027, 4):
        s, e = f"{y0}0101", f"{min(y0 + 3, 2026)}1231"
        for attempt in range(3):
            try:
                req = urllib.request.Request(URL.format(c=code, s=s, e=e), headers={"User-Agent": "Mozilla/5.0"})
                body = json.load(urllib.request.urlopen(req, timeout=60)); break
            except Exception as ex:
                print("retry", code, s, ex, flush=True); time.sleep(60)
        assert str(body["code"]) == "200", body
        for r in body["data"]:
            d = r["tradeDate"]
            if d == s:
                dropped += 1; continue
            if dt.date(int(d[:4]), int(d[4:6]), int(d[6:])).weekday() >= 5:
                dropped += 1; continue
            rows[d] = {"date": f"{d[:4]}-{d[4:6]}-{d[6:]}", "close": r["close"]}
        print(code, s, e, len(body["data"]), flush=True)
        time.sleep(5)
    out = sorted(rows.values(), key=lambda x: x["date"])
    (OUT / f"asset_{code}.json").write_text(json.dumps({
        "url": URL, "code": code, "fields": "date, close", "dropped_padding_or_weekend_rows": dropped,
        "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "rows": out}, ensure_ascii=False))
    print(code, "rows", len(out), out[0], out[-1], "dropped", dropped, flush=True)

try:
    import akshare as ak
    df = ak.interest_rate_interbank_em(market="上海银行同业拆借市场", symbol="Shibor人民币", indicator="3月")
    df = df.iloc[:, :2]; df.columns = ["date", "rate"]
    df["date"] = df["date"].astype(str).str[:10]
    (OUT / "shibor_3m.json").write_text(json.dumps({"source": "AkShare 1.20.70 interest_rate_interbank_em(上海银行同业拆借市场, Shibor人民币, 3月)（东方财富）",
        "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "rows": df.values.tolist()}, ensure_ascii=False, default=float))
    print("shibor", len(df), df.iloc[0].tolist(), df.iloc[-1].tolist())
except Exception as ex:
    print("shibor failed", type(ex).__name__, ex)
