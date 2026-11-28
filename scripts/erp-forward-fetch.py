#!/usr/bin/env python3
"""L-057 前推记录的当日输入抓取（只抓、不算）。每个源独立 try，失败记 ok=false 与错误信息，不影响其他源。

- lg：乐咕乐股 stock_index_pe_lg("沪深300") 的「滚动市盈率」，月度行（当月行的日期为当月已有的最新交易日）
- em：东方财富 bond_zh_us_yield_em 的「中国国债收益率10年」，近 400 天日频
- csindex：中证官网 index-perf 的 peg（沪深 300 滚动市盈率），近 150 天日频（剔除查询起始日补行与周末行）
- sina：新浪 macro_china_money_supply_sina 的 M1、M2 同比（统计月）

不保存任何价格字段。输出 JSON 给 scripts/erp-forward-record.mjs --inputs。
用法：uv run --python 3.12 --with akshare python scripts/erp-forward-fetch.py OUT.json
"""
import datetime as dt
import json
import sys
import time
import urllib.request


def safe(fn):
    try:
        return {"ok": True, "rows": fn()}
    except Exception as e:  # noqa: BLE001 — 任何上游异常都只记录，交给写入脚本按回退规则处理
        return {"ok": False, "error": f"{type(e).__name__}: {e}"[:400], "rows": []}


def lg():
    import akshare as ak
    df = ak.stock_index_pe_lg(symbol="沪深300")
    rows = [[str(d)[:10], float(v)] for d, v in zip(df["日期"], df["滚动市盈率"]) if v == v and float(v) > 0]
    if len(rows) < 200:
        raise ValueError(f"只取到 {len(rows)} 行")
    return rows


def em():
    import akshare as ak
    start = (dt.date.today() - dt.timedelta(days=400)).strftime("%Y%m%d")
    df = ak.bond_zh_us_yield_em(start_date=start)
    return [[str(d)[:10], float(v)] for d, v in zip(df["日期"], df["中国国债收益率10年"]) if v == v]


def csindex():
    end = dt.date.today()
    start = end - dt.timedelta(days=150)
    s, e = start.strftime("%Y%m%d"), end.strftime("%Y%m%d")
    url = f"https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=000300&startDate={s}&endDate={e}"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    body = json.load(urllib.request.urlopen(req, timeout=60))
    if str(body.get("code")) != "200":
        raise ValueError(f"code={body.get('code')}")
    rows = []
    for i, r in enumerate(body["data"]):
        d = r["tradeDate"]
        if i == 0 and d == s:  # 查询起始日补行
            continue
        if dt.date(int(d[:4]), int(d[4:6]), int(d[6:])).weekday() >= 5:
            continue
        peg = r.get("peg")
        if peg is not None and float(peg) > 0:
            rows.append([f"{d[:4]}-{d[4:6]}-{d[6:]}", float(peg)])
    return rows


def sina():
    import akshare as ak
    df = ak.macro_china_money_supply_sina()
    out = []
    for t, m1, m2 in zip(df["统计时间"], df["货币(狭义货币M1)同比增长"], df["货币和准货币（广义货币M2）同比增长"]):
        y, mo = str(t).split(".")
        if int(y) < 2024:
            continue
        out.append([f"{y}-{int(mo):02d}", None if m1 != m1 else float(m1), None if m2 != m2 else float(m2)])
    return sorted(out)


def main():
    out = {"fetched_at": dt.datetime.now(dt.timezone.utc).isoformat()}
    for name, fn in (("lg", lg), ("em", em), ("csindex", csindex), ("sina", sina)):
        out[name] = safe(fn)
        r = out[name]
        print(f"{name}: ok={r['ok']} rows={len(r['rows'])} last={r['rows'][-1] if r['rows'] else None} {r.get('error', '')}", file=sys.stderr, flush=True)
        time.sleep(3)
    path = sys.argv[1] if len(sys.argv) > 1 else "-"
    text = json.dumps(out, ensure_ascii=False)
    if path == "-":
        print(text)
    else:
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)


if __name__ == "__main__":
    main()
