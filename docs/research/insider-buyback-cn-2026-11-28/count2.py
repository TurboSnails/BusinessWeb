"""L-054 第二轮计数：以沪深交易所董监高库（含退市股）为主表重建 E1，并按公告日规则重算 E1 / E2。

只数次数，不读任何价格或收益。只读：
  data-raw/insider-buyback-cn/raw/exchange_insider/{sse,szse}/  （dl_exchange_insider.py 下载，变动日 ≤ 2023-10-31）
  data-raw/insider-buyback-cn/raw/cninfo_p_sysapi1030/           （巨潮公告日）
  data-raw/insider-buyback-cn/raw/em_repurchase.json              （E2）
  research-py/factor-data/cn/securities.parquet、st_pit.parquet   （证券表、点时 ST）
  research-py/factor-data/cn/prices.parquet 的 **date 列**，且只取 ≤ 2023-10-31 的行（交易日历；不读任何价格、市值、成交列）
输出同目录：counts2.json、events-e1.csv、events-e2.csv、exchange-insider-rows.sha256（合并表的校验值）。
口径见 COUNTS-2.md 与 PREREG.md 第三、四节。
"""
import collections
import datetime as dt
import glob
import hashlib
import json
import os
import re

import numpy as np
import pandas as pd
import pyarrow.parquet as pq

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
RAW = os.path.join(ROOT, "data-raw", "insider-buyback-cn", "raw")
EXR = os.path.join(RAW, "exchange_insider")
CN = os.path.join(ROOT, "research-py", "factor-data", "cn")
CUT = "2023-10-31"
OPEN_MKT = {"二级市场买卖", "竞价交易"}   # 主口径；大宗交易单列
H2_2015 = ("2015-07-01", "2015-12-31")

# ---------------------------------------------------------------- 证券表、ST、交易日历
sec = pd.read_parquet(os.path.join(CN, "securities.parquet"))
list_date = dict(zip(sec.code, sec.list_date.dt.strftime("%Y-%m-%d")))
delist_date = {c: d.strftime("%Y-%m-%d") for c, d in zip(sec.code, sec.delist_date) if pd.notna(d)}
delisted = set(sec.code[sec.status == "delisted"])
sec_exch = dict(zip(sec.code, sec.exchange))
stp = pd.read_parquet(os.path.join(CN, "st_pit.parquet"))
stp = stp[stp.flag.isin(["ST", "*ST", "delisting"])]
st_iv = collections.defaultdict(list)
for r in stp.itertuples():
    st_iv[r.code].append((r.start_date.strftime("%Y-%m-%d"),
                          r.end_date.strftime("%Y-%m-%d") if pd.notna(r.end_date) else "9999-12-31"))

cal = pq.read_table(os.path.join(CN, "prices.parquet"), columns=["date"],
                    filters=[("date", "<=", pd.Timestamp(CUT))]).column("date").to_pandas()
TD = np.array(sorted(set(cal.dt.strftime("%Y-%m-%d"))))
del cal


def td_index_on_or_after(day):
    return int(np.searchsorted(TD, day, side="left"))


def td_shift(day, k):
    """day 当天或之后的第一个交易日再往后 k 个交易日（k=0 即当天或之后第一个交易日）。超出日历返回 None。"""
    i = td_index_on_or_after(day) + k
    return TD[i] if i < len(TD) else None


def td_lag(a, b):
    """从 a 到 b 的交易日数（b 当天或之后第一个交易日的序号 − a 当天或之后第一个交易日的序号）。"""
    return td_index_on_or_after(b) - td_index_on_or_after(a)


def tags(code, day):
    t = []
    if code not in list_date:
        t.append("not_in_securities")
    else:
        ld = list_date[code]
        if ld and (dt.date.fromisoformat(day) - dt.date.fromisoformat(ld)).days < 365:
            t.append("new_listing")
    if any(a <= day <= b for a, b in st_iv.get(code, [])):
        t.append("st")
    if code in delisted:
        t.append("later_delisted")
    return t


def bucket(code):
    """factorlab guard.code_bucket：sha256(code) → [0,1)；< 0.7 探索，≥ 0.7 验证。"""
    return int(hashlib.sha256(str(code).encode()).hexdigest()[:8], 16) / 16 ** 8


def num(x):
    try:
        return float(str(x).replace(",", ""))
    except (TypeError, ValueError):
        return np.nan


out = {"cutoff": CUT, "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
       "note": "只数次数，没有读取任何价格或收益；prices.parquet 只读 date 列（≤ 2023-10-31）作交易日历"}

# ---------------------------------------------------------------- 1. 交易所库
meta_rows, rows = [], []
for ex in ("sse", "szse"):
    for d in sorted(glob.glob(os.path.join(EXR, ex, "*"))):
        mp = os.path.join(d, "_meta.json")
        if not os.path.exists(mp):
            continue
        m = json.load(open(mp, encoding="utf-8"))
        meta_rows.append(m)
        for f in sorted(glob.glob(os.path.join(d, "p*.json"))):
            j = json.load(open(f, encoding="utf-8"))
            data = j["result"] if ex == "sse" else j[0]["data"]
            for r in data:
                if ex == "sse":
                    rows.append(dict(ex="SSE", code=r["COMPANY_CODE"], name=r["COMPANY_ABBR"], dse=r["NAME"], person=r["NAME"],
                                     relation=None, duty=r.get("DUTY"), date=str(r["CHANGE_DATE"])[:10],
                                     shares=num(r["CHANGE_NUM"]), price=num(r["CURRENT_AVG_PRICE"]), reason=r["CHANGE_REASON"],
                                     form_date=(str(r.get("FORM_DATE"))[:10] if r.get("FORM_DATE") else None),
                                     stock_type=r.get("STOCK_TYPE"), window=m["start"][:7]))
                else:
                    rows.append(dict(ex="SZSE", code=r["zqdm"], name=r["zqjc"], dse=r["ggxm"], person=r["gdxm"],
                                     relation=r.get("gxlb"), duty=r.get("zw"), date=str(r["jyrq"])[:10],
                                     shares=num(r["bdgs"]) * 1e4, price=num(r["bdjj"]), reason=r["bdyy"], form_date=None,
                                     stock_type=None, window=m["start"][:7]))
meta = pd.DataFrame(meta_rows)
xr = pd.DataFrame(rows)
cols_key = ["ex", "code", "dse", "person", "relation", "duty", "date", "shares", "price", "reason", "form_date"]
n_raw = len(xr)
dup_mask = xr.duplicated(cols_key, keep="first")
xr = xr[~dup_mask].copy()
xr = xr[xr.date <= CUT]
n_bh = int((xr.stock_type.fillna("A股") != "A股").sum())
xr = xr[xr.stock_type.fillna("A股") == "A股"]   # 上交所库含少量 B 股 / H 股行
canon = xr.sort_values(cols_key, na_position="first")[cols_key].astype(str).to_csv(index=False).encode()
out["exchange"] = {
    "windows": int(len(meta)), "windows_incomplete": meta[~meta.complete.astype("boolean").fillna(False)]["start"].tolist() if "complete" in meta else None,
    "expected_rows_by_exchange": meta.groupby("exchange").total.sum().to_dict(),
    "rows_raw": int(n_raw), "sse_b_h_share_rows_dropped": n_bh, "exact_duplicates_dropped": int(dup_mask.sum()), "rows": int(len(xr)),
    "rows_by_exchange": xr.ex.value_counts().to_dict(),
    "date_range": [xr.date.min(), xr.date.max()],
    "distinct_codes": int(xr.code.nunique()),
    "sha256_canonical_rows": hashlib.sha256(canon).hexdigest(),
    "reason_counts": {e: g.reason.value_counts().head(15).to_dict() for e, g in xr.groupby("ex")},
    "relation_counts_szse": xr[xr.ex == "SZSE"].relation.value_counts().head(10).to_dict(),
    "sse_stock_type": xr[xr.ex == "SSE"].stock_type.value_counts().to_dict(),
}
open(os.path.join(HERE, "exchange-insider-rows.sha256"), "w").write(
    f"{out['exchange']['sha256_canonical_rows']}  exchange-insider-rows (按 {','.join(cols_key)} 排序后的 CSV，见 count2.py)\n")

# 退市股覆盖
dl_after = {c for c, d in delist_date.items() if d >= "2008-01-01" and sec_exch.get(c) in ("SSE", "SZSE")}
codes_x = set(xr.code)
out["exchange"]["delisted_coverage"] = {
    "delisted_since_2008_in_securities": len(dl_after),
    "of_which_with_any_exchange_row": len(dl_after & codes_x),
    "delisted_codes_in_exchange_rows_total": len(delisted & codes_x),
    "rows_of_delisted_codes": int(xr.code.isin(delisted).sum()),
    "open_market_buy_rows_of_delisted_codes": int((xr.code.isin(delisted) & xr.reason.isin(OPEN_MKT) & (xr.shares > 0)).sum()),
}
out["exchange"]["codes_not_in_securities"] = int(len(codes_x - set(list_date)))

# ---------------------------------------------------------------- 2. 巨潮（公告日）
cr = []
for f in sorted(glob.glob(os.path.join(RAW, "cninfo_p_sysapi1030", "[BS]_*.json"))):
    for r in json.load(open(f, encoding="utf-8")).get("records") or []:
        cr.append(dict(code=r["SECCODE"], declare=str(r["DECLAREDATE"])[:10] if r.get("DECLAREDATE") else None,
                       date=str(r["ENDDATE"])[:10] if r.get("ENDDATE") else None, person=r.get("HUMANNAME"),
                       dse=r.get("F001V"), relation=r.get("F003V"), shares=r.get("F006N"), reason=r.get("F010V")))
cn = pd.DataFrame(cr).drop_duplicates()
cn = cn[(cn.date <= CUT) & cn.declare.notna()]
cnb = cn[cn.shares > 0].copy()
cnb["sh100"] = (cnb.shares / 100).round()

# 交易所买入行（全部原因，股数 > 0）与巨潮买入行匹配
xb = xr[xr.shares > 0].copy()
xb["sh100"] = (xb.shares / 100).round()
xb["rid"] = np.arange(len(xb))


def first_match(left, right, on):
    m = left.merge(right, on=on, how="inner", suffixes=("", "_cn"))
    m = m.sort_values(["rid", "declare"]).drop_duplicates("rid")
    return m


right_cols = ["code", "date", "person", "sh100", "declare", "dse", "relation", "reason"]
r1 = cnb[right_cols].rename(columns={"dse": "dse_cn", "relation": "relation_cn", "reason": "reason_cn"})
m1 = first_match(xb, r1, ["code", "date", "person", "sh100"]).assign(match="code+date+person+shares")
rest = xb[~xb.rid.isin(m1.rid)]
m2 = first_match(rest, r1.drop(columns=["sh100"]), ["code", "date", "person"]).assign(match="code+date+person")
rest = rest[~rest.rid.isin(m2.rid)]
m3 = first_match(rest, r1.drop(columns=["person"]), ["code", "date", "sh100"]).assign(match="code+date+shares")
rest = rest[~rest.rid.isin(m3.rid)]
# 变动日 ±3 天、同人
r4 = r1.drop(columns=["sh100"]).rename(columns={"date": "date_cn"})
m4 = rest.merge(r4, on=["code", "person"], how="inner")
m4 = m4[(pd.to_datetime(m4.date_cn) - pd.to_datetime(m4.date)).dt.days.abs() <= 3]
m4 = m4.sort_values(["rid", "declare"]).drop_duplicates("rid").drop(columns=["date_cn"]).assign(match="code+person+date±3")
mm = pd.concat([m1, m2, m3, m4])[["rid", "declare", "dse_cn", "relation_cn", "reason_cn", "match"]]
xb = xb.merge(mm, on="rid", how="left")
xb.loc[xb.declare < xb.date, "match"] = "declare_before_change(作废)"
xb.loc[xb.declare < xb.date, "declare"] = None

# 匹配上的行：公告日 − 变动日（交易日）
okm = xb[xb.declare.notna()].copy()
okm["lag_td"] = [td_lag(a, b) for a, b in zip(okm.date, okm.declare)]
okm["year"] = okm.date.str[:4]
om_buys = okm[okm.reason.isin(OPEN_MKT)]
q = om_buys[om_buys.year >= "2010"].lag_td.quantile([0.5, 0.8, 0.9, 0.95, 0.975, 0.99])
K_FALLBACK = 5   # 写死：法定 2 个交易日内申报 + 3 个交易日余量（SCOPE 建议 3，这里更保守）；敏感性 3 / 10 / 剔除
lag_by_year = om_buys.groupby(["ex", "year"]).lag_td.agg(
    n="size", median="median", p90=lambda s: float(s.quantile(0.9)), p95=lambda s: float(s.quantile(0.95)),
    share_le_3=lambda s: float((s <= 3).mean()), share_le_5=lambda s: float((s <= 5).mean()),
    share_le_10=lambda s: float((s <= 10).mean())).reset_index()

# 上交所填报日期 FORM_DATE 的可信度：与巨潮公告日比（上交所、匹配上、公开市场买入）
sse_chk = om_buys[(om_buys.ex == "SSE") & om_buys.form_date.notna()].copy()
sse_chk["form_minus_declare_td"] = [td_lag(b, a) if a >= b else -td_lag(a, b) for a, b in zip(sse_chk.form_date, sse_chk.declare)]
sse_chk["form_minus_change_days"] = (pd.to_datetime(sse_chk.form_date) - pd.to_datetime(sse_chk.date)).dt.days
form_by_year = sse_chk.groupby("year").agg(
    n=("form_minus_declare_td", "size"),
    share_form_le_declare=("form_minus_declare_td", lambda s: float((s <= 0).mean())),
    share_form_within_1td_of_declare=("form_minus_declare_td", lambda s: float((s.abs() <= 1).mean())),
    share_declare_le_form_plus_1td=("form_minus_declare_td", lambda s: float((s >= -1).mean())),
    share_declare_le_form_plus_2td=("form_minus_declare_td", lambda s: float((s >= -2).mean())),
    median_form_minus_change_days=("form_minus_change_days", "median")).reset_index()

out["announce_date"] = {
    "match_counts_all_buys": xb.match.fillna("unmatched").value_counts().to_dict(),
    "open_market_buys": int(xb.reason.isin(OPEN_MKT).sum()),
    "open_market_buys_matched": int((xb.reason.isin(OPEN_MKT) & xb.declare.notna()).sum()),
    "open_market_buys_matched_by_exchange": xb[xb.reason.isin(OPEN_MKT)].assign(m=lambda d: d.declare.notna())
    .groupby("ex").m.mean().round(4).to_dict(),
    "open_market_buys_unmatched_delisted": int((xb.reason.isin(OPEN_MKT) & xb.declare.isna() & xb.code.isin(delisted)).sum()),
    "open_market_buys_unmatched_listed": int((xb.reason.isin(OPEN_MKT) & xb.declare.isna() & ~xb.code.isin(delisted)).sum()),
    "lag_td_quantiles_2010plus": {str(k): float(v) for k, v in q.items()},
    "K_FALLBACK_trading_days": K_FALLBACK,
    "lag_by_year": lag_by_year.to_dict(orient="records"),
    "sse_form_date_vs_declare_by_year": form_by_year.to_dict(orient="records"),
}
# 巨潮有、交易所没有的公开市场买入（覆盖核对）
cno = cn[(cn.shares > 0) & cn.reason.isin(OPEN_MKT)].copy()
cno["sh100"] = (cno.shares / 100).round()
kx = set(zip(xb.code, xb.date, xb.sh100))
cno["in_x"] = [(c, d, s) in kx for c, d, s in zip(cno.code, cno.date, cno.sh100)]
out["announce_date"]["cninfo_open_market_buys"] = int(len(cno))
out["announce_date"]["cninfo_open_market_buys_not_in_exchange_by_code_date_shares"] = int((~cno.in_x).sum())
out["announce_date"]["cninfo_only_by_year"] = cno[~cno.in_x].date.str[:4].value_counts().sort_index().to_dict()


# ---------------------------------------------------------------- 3. 公告日规则（PREREG 3.2）
def announce(row):
    """返回 (公告日, 来源)。顺序：巨潮公告日 → 上交所填报日期后第 2 个交易日 → 变动日后第 K 个交易日。"""
    if isinstance(row.declare, str):
        return row.declare, "cninfo"
    if row.ex == "SSE" and isinstance(row.form_date, str) and row.form_date >= row.date:
        return td_shift(row.form_date, 2), "sse_form_date+2td"
    return td_shift(row.date, K_FALLBACK), "fallback_change+5td"


xb["ann"], xb["ann_src"] = zip(*[announce(r) for r in xb.itertuples()])
out["announce_date"]["ann_src_counts_open_market_buys"] = xb[xb.reason.isin(OPEN_MKT)].ann_src.value_counts().to_dict()

# ---------------------------------------------------------------- 4. E1
# 上交所「二级市场买卖」不区分竞价与大宗：匹配上巨潮、且巨潮记为大宗交易的剔除（未匹配的无法区分，照留）
sse_block = (xb.ex == "SSE") & (xb.reason_cn == "大宗交易")
out["announce_date"]["sse_rows_dropped_as_block_by_cninfo"] = int((sse_block & xb.reason.isin(OPEN_MKT)).sum())
buy = xb[xb.reason.isin(OPEN_MKT) & xb.ann.notna() & ~sse_block].copy()
buy["ident"] = np.where(buy.dse_cn.notna() & (buy.ex == "SSE"), buy.dse_cn, buy.dse)  # 同一董监高的亲属算同一人
buy["amount"] = buy.shares * buy.price
bf = buy.groupby(["code", "ident", "ann"]).agg(end=("date", "max"), amount=("amount", "sum"), n=("date", "size"),
                                               src=("ann_src", "first")).reset_index()

# CMP 例行：以（代码，董监高）为单位，公开市场买卖（含卖出）的月份；前 3 年每年同一日历月都交易过 = 例行
trades = xr[xr.reason.isin(OPEN_MKT) & (xr.shares != 0)].copy()
hist = collections.defaultdict(set)
for c, p, d in zip(trades.code, trades.dse, trades.date):
    hist[(c, p)].add(d[:7])


def cmp_class(code, ident, ym):
    y, m = int(ym[:4]), ym[5:]
    h = hist[(code, ident)]
    if not all(any(x.startswith(f"{y-k}-") for x in h) for k in (1, 2, 3)):
        return "no_history"
    return "routine" if all(f"{y-k}-{m}" in h for k in (1, 2, 3)) else "opportunistic"


bf["cls"] = [cmp_class(c, p, e[:7]) for c, p, e in zip(bf.code, bf.ident, bf.end)]


def e1_events(df, k=2, win=30, gap=180, min_amt=1e6, drop_routine=True):
    """同一股票：按公告日顺序逐条看申报；以该申报的变动截止日为终点、往前 win 个自然日内（按变动截止日）、且公告日不晚于该申报的
    申报中，不同董监高 ≥ k 且合计金额 ≥ min_amt → 触发；事件日 = 该申报的公告日；与上一事件日相隔 ≤ gap 天的触发并入上一事件。"""
    ev = []
    d = df[df.cls != "routine"] if drop_routine else df
    for code, g in d.groupby("code"):
        g = g.sort_values(["ann", "end"])
        recs = list(zip(g.ann, g.end, g.ident, g.amount))
        last = None
        for i, (ann, end, ident, amt) in enumerate(recs):
            e = dt.date.fromisoformat(end)
            inwin = [x for x in recs[: i + 1] if 0 <= (e - dt.date.fromisoformat(x[1])).days <= win]
            names = {x[2] for x in inwin}
            tot = sum(x[3] for x in inwin if x[3] == x[3])
            if len(names) >= k and tot >= min_amt:
                if last is None or (dt.date.fromisoformat(ann) - dt.date.fromisoformat(last)).days > gap:
                    ev.append(dict(code=code, event_date=ann, n_insiders=len(names), amount=tot,
                                   first_change=min(x[1] for x in inwin), last_change=end))
                    last = ann
    return pd.DataFrame(ev)


def apply_filters(ev, day_col="event_date"):
    if ev.empty:
        return ev
    t = [tags(c, d) for c, d in zip(ev.code, ev[day_col])]
    ev = ev.assign(st=[("st" in x) for x in t], new_listing=[("new_listing" in x) for x in t],
                   not_in_sec=[("not_in_securities" in x) for x in t], later_delisted=[("later_delisted" in x) for x in t])
    return ev


years = [str(y) for y in range(2005, 2024)]


def by_year(s):
    c = collections.Counter(s)
    return {y: int(c.get(y, 0)) for y in years}


e1_all = apply_filters(e1_events(bf))
keep = ~(e1_all.st | e1_all.new_listing | e1_all.not_in_sec)
e1 = e1_all[keep].copy()
e1["year"] = e1.event_date.str[:4]
e1["in_2015H2"] = e1.event_date.between(*H2_2015)
e1["split"] = np.where([bucket(c) < 0.7 for c in e1.code], "explore", "validate")
e1["exchange"] = [sec_exch.get(c) for c in e1.code]
e1["entry_day"] = [td_shift(d, 1) for d in e1.event_date]   # 公告日之后第一个交易日（开盘买入，涨停 / 停牌顺延在 PREREG 规定）
# 事件日的公告日来源：触发申报的来源
src_map = {(c, a): s for c, a, s in zip(bf.code, bf.ann, bf.src)}
e1["ann_src"] = [src_map.get((c, d), "?") for c, d in zip(e1.code, e1.event_date)]

# 对照：只用巨潮（当前上市股）的老口径在同一规则下的数（同一函数，公告日只用巨潮）
bf_cn = bf[bf.src == "cninfo"]
e1_cnonly = apply_filters(e1_events(bf_cn))
e1_cnonly = e1_cnonly[~(e1_cnonly.st | e1_cnonly.new_listing | e1_cnonly.not_in_sec)]

e1_window_end = "2023-03-31"   # 持有 6 个月须在 2023-09-30 前结束
e1_s = e1[e1.event_date <= e1_window_end]
out["E1"] = {
    "definition": "≥2 名不同董监高（亲属并入本人）30 天内公开市场（竞价 / 二级市场买卖）买入、合计 ≥ 100 万元；事件日 = 凑齐条件那次申报的公告日；180 天内不重复；剔除 CMP 例行；剔除事件日 ST、上市不满 365 天、证券表外",
    "n_before_filters": int(len(e1_all)),
    "removed": {"st": int(e1_all.st.sum()), "new_listing": int(e1_all.new_listing.sum()), "not_in_securities": int(e1_all.not_in_sec.sum())},
    "n": int(len(e1)), "stocks": int(e1.code.nunique()),
    "n_excl_2015H2": int((~e1.in_2015H2).sum()),
    "later_delisted_events": int(e1.later_delisted.sum()), "later_delisted_stocks": int(e1[e1.later_delisted].code.nunique()),
    "by_year": by_year(e1.year), "by_year_later_delisted": by_year(e1[e1.later_delisted].year),
    "by_exchange": e1.exchange.value_counts().to_dict(),
    "by_split": e1.split.value_counts().to_dict(),
    "ann_src": e1.ann_src.value_counts().to_dict(),
    "sample_event_date_le_2023-03-31": {"n": int(len(e1_s)), "explore": int((e1_s.split == "explore").sum()),
                                        "validate": int((e1_s.split == "validate").sum()),
                                        "excl_2015H2": int((~e1_s.in_2015H2).sum()),
                                        "validate_excl_2015H2": int(((e1_s.split == "validate") & ~e1_s.in_2015H2).sum())},
    "n_insiders_dist": e1.n_insiders.value_counts().sort_index().to_dict(),
    "same_rule_cninfo_only_n": int(len(e1_cnonly)),
    "cmp_routine_filings_dropped": int((bf.cls == "routine").sum()),
    "buy_filings": int(len(bf)), "buy_filings_by_class": bf.cls.value_counts().to_dict(),
}
# 子期（计数）：2018-10-26《公司法》修订前后、2015H2


# 公告日敏感性（计数）：保守日 K = 3 / 10 个交易日；或剔除用保守日的申报
def e1_variant(ann_override=None, drop_fallback=False):
    b = buy.copy()
    fbm = b.ann_src.str.startswith("fallback")
    if drop_fallback:
        b = b[~fbm]
    elif ann_override is not None:
        b.loc[fbm, "ann"] = [td_shift(d, ann_override) for d in b.loc[fbm, "date"]]
        b = b[b.ann.notna()]
    f = b.groupby(["code", "ident", "ann"]).agg(end=("date", "max"), amount=("amount", "sum")).reset_index()
    f["cls"] = [cmp_class(c, p, e[:7]) for c, p, e in zip(f.code, f.ident, f.end)]
    ev = apply_filters(e1_events(f))
    return int((~(ev.st | ev.new_listing | ev.not_in_sec)).sum())


out["E1"]["announce_sensitivity_n"] = {"K3": e1_variant(3), "K10": e1_variant(10), "drop_fallback_filings": e1_variant(drop_fallback=True)}
out["E1"]["periods"] = {
    "2007-04_to_2015-06": int(e1_s.event_date.between("2007-04-01", "2015-06-30").sum()),
    "2015H2": int(e1_s.in_2015H2.sum()),
    "2016-01_to_2018-10-25": int(e1_s.event_date.between("2016-01-01", "2018-10-25").sum()),
    "2018-10-26_to_2023-03": int(e1_s.event_date.between("2018-10-26", "2023-03-31").sum()),
}

# ---------------------------------------------------------------- 5. E2
rp = pd.DataFrame(json.load(open(os.path.join(RAW, "em_repurchase.json"), encoding="utf-8"))["rows"])
rp["plan"] = rp.DIM_DATE.str[:10]
rp = rp[rp.plan <= CUT]


def purpose(t):
    t = t or ""
    inc_ = bool(re.search(r"股权激励|员工持股|激励计划", t))
    val = bool(re.search(r"维护公司价值|股东权益所必需|低估|信心|稳定股价|股价", t))
    can = ("注销" in t) or ("减少注册资本" in t)
    if inc_ and not (val or can):
        return "incentive"
    if (val or can) and not inc_:
        return "value_or_cancel"
    if inc_:
        return "mixed"
    return "unstated"


rp["purpose"] = rp.REPUROBJECTIVE.map(purpose)
rp["done_pct"] = rp.REPURNUM / (rp.ZSZ / rp.CPRICE) * 100
rp["finish"] = rp.FINISHDATE.str[:10]
rp["notice"] = rp.NOTICEDATE.str[:10]
done = rp[(rp.REPURPROGRESS == "006") & rp.finish.notna()].copy()


def e2_ann(fin, notice):
    """完成公告日：NOTICEDATE 落在 [完成日, 完成日 + 10 天] 时取 NOTICEDATE；否则取完成日当天或之后第 3 个交易日（保守）。
    两者再取较晚者以外不做别的调整。"""
    fb = td_shift(fin, 3) if fin <= TD[-1] else None
    if isinstance(notice, str) and fin <= notice <= (dt.date.fromisoformat(fin) + dt.timedelta(days=10)).isoformat():
        return notice, "noticedate"
    return fb, "finish+3td"


done["ann"], done["ann_src"] = zip(*[e2_ann(f, n) for f, n in zip(done.finish, done.notice)])
cand = done[(done.done_pct >= 1) & (done.purpose != "incentive") & done.ann.notna() & (done.ann <= CUT)].copy()
cand = cand.rename(columns={"DIM_SCODE": "code"}).sort_values(["code", "ann"])
cand = apply_filters(cand.assign(event_date=cand.ann))
cand = cand[~(cand.st | cand.new_listing | cand.not_in_sec)]
# 同一股票 365 天内只取第一个（持有期 12 个月不重叠）
keep_rows, last = [], {}
for r in cand.itertuples():
    if r.code in last and (dt.date.fromisoformat(r.event_date) - dt.date.fromisoformat(last[r.code])).days <= 365:
        continue
    keep_rows.append(r.Index)
    last[r.code] = r.event_date
e2 = cand.loc[keep_rows].copy()
e2["year"] = e2.event_date.str[:4]
e2["split"] = np.where([bucket(c) < 0.7 for c in e2.code], "explore", "validate")
e2["entry_day"] = [td_shift(d, 1) for d in e2.event_date]
e2_window_end = "2022-09-30"
e2_s = e2[e2.event_date <= e2_window_end]
out["E2"] = {
    "definition": "回购方案进度 = 完成实施、实际回购股数 ≥ 方案公告时总股本 1%、目的不是纯股权激励；事件日 = 完成公告日（NOTICEDATE 在完成日后 10 天内则取之，否则完成日后第 3 个交易日）；同一股票 365 天内只取第一个；剔除事件日 ST、上市不满 365 天、证券表外",
    "n": int(len(e2)), "stocks": int(e2.code.nunique()), "by_year": by_year(e2.year),
    "ann_src": e2.ann_src.value_counts().to_dict(), "by_split": e2.split.value_counts().to_dict(),
    "later_delisted_events": int(e2.later_delisted.sum()),
    "merged_within_365d": int(len(cand) - len(e2)),
    "sample_event_date_le_2022-09-30": {"n": int(len(e2_s)), "explore": int((e2_s.split == "explore").sum()),
                                        "validate": int((e2_s.split == "validate").sum()),
                                        "from_2019": int((e2_s.event_date >= "2019-01-01").sum()),
                                        "validate_from_2019": int(((e2_s.split == "validate") & (e2_s.event_date >= "2019-01-01")).sum())},
    "periods": {"before_2018-10-26": int((e2_s.event_date < "2018-10-26").sum()),
                "from_2018-10-26": int((e2_s.event_date >= "2018-10-26").sum())},
    "purpose_counts_completed_ge1": done[done.done_pct >= 1].purpose.value_counts().to_dict(),
}
# E1 与 E2 的重叠（同一股票、事件日相差 ≤ 90 天）
e2d = collections.defaultdict(list)
for c, d in zip(e2.code, e2.event_date):
    e2d[c].append(dt.date.fromisoformat(d))
ov = sum(any(abs((dt.date.fromisoformat(d) - x).days) <= 90 for x in e2d.get(c, [])) for c, d in zip(e1.code, e1.event_date))
out["overlap_E1_E2_within_90d"] = int(ov)

# 平均同时持仓数（计数性质：按交易日数在持事件个数；不用价格）
def avg_active(ev, hold_td, start, end):
    idx = {d: i for i, d in enumerate(TD)}
    days = TD[(TD >= start) & (TD <= end)]
    cnt = np.zeros(len(TD), dtype=int)
    for d in ev.entry_day.dropna():
        i = idx[d]
        cnt[i:i + hold_td] += 1
    sel = cnt[(TD >= start) & (TD <= end)]
    return {"mean": float(sel.mean()), "median": float(np.median(sel)), "share_days_zero": float((sel == 0).mean()),
            "share_days_lt_20": float((sel < 20).mean()), "days": int(len(days))}


out["active_positions"] = {}
for nm, ev, h, wins in (("E1", e1_s, 121, [("2010-01-01", "2023-09-30"), ("2017-01-01", "2023-09-30")]),
                        ("E2", e2_s, 242, [("2019-01-01", "2023-09-30")])):
    for a, b in wins:
        for sp in ("all", "explore", "validate"):
            sub = ev if sp == "all" else ev[ev.split == sp]
            out["active_positions"][f"{nm}_{sp}_{a[:4]}-{b[:7]}"] = avg_active(sub, h, a, b)

# ---------------------------------------------------------------- 输出
e1_cols = ["code", "event_date", "entry_day", "n_insiders", "amount", "first_change", "last_change", "ann_src", "split",
           "exchange", "in_2015H2", "later_delisted"]
e1[e1_cols].sort_values(["event_date", "code"]).to_csv(os.path.join(HERE, "events-e1.csv"), index=False)
e2_cols = ["code", "event_date", "entry_day", "REPURCODE", "plan", "finish", "notice", "ann_src", "done_pct", "purpose", "split",
           "later_delisted"]
e2[e2_cols].sort_values(["event_date", "code"]).to_csv(os.path.join(HERE, "events-e2.csv"), index=False)
for f in ("events-e1.csv", "events-e2.csv"):
    out.setdefault("files_sha256", {})[f] = hashlib.sha256(open(os.path.join(HERE, f), "rb").read()).hexdigest()
json.dump(out, open(os.path.join(HERE, "counts2.json"), "w"), ensure_ascii=False, indent=1, default=str)
print(json.dumps({k: out[k] for k in ("exchange",)}, ensure_ascii=False, default=str)[:3000])
print(json.dumps({"E1": {k: out["E1"][k] for k in ("n", "stocks", "n_excl_2015H2", "later_delisted_events", "same_rule_cninfo_only_n",
                                                   "sample_event_date_le_2023-03-31")},
                  "E2": {k: out["E2"][k] for k in ("n", "stocks", "sample_event_date_le_2022-09-30", "ann_src")},
                  "K": K_FALLBACK}, ensure_ascii=False, default=str))
