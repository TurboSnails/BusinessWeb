"""L-054 报告项用的事件表变体（R7、R9）：按 count2.py 的同一套逻辑重读交易所董监高库与巨潮公告日。

不改 count2.py、不写任何冻结文件；不读任何价格。交易日历由调用方传入（run.py 的面板日历，≤ 2023-10-31）。
base 变体必须与冻结的 events-e1.csv 逐行相同（代码 + 事件日），否则报错。
变体：
  base            = 冻结口径（K = 5）
  K3 / K10        = 保守日改为变动日后 3 / 10 个交易日
  drop_fallback   = 剔除所有用保守日的申报
  sell_cluster    = 同一规则换成公开市场**卖出**（R7 对照；金额取绝对值）
  block_buy       = 同一规则换成**大宗交易买入**（R7；深市「大宗交易」+ 上交所匹配到巨潮记为大宗交易的行）
"""
from __future__ import annotations

import collections
import datetime as dt
import glob
import hashlib
import json
import os

import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
RAW = os.path.join(ROOT, "data-raw", "insider-buyback-cn", "raw")
EXR = os.path.join(RAW, "exchange_insider")
CN = os.path.join(ROOT, "research-py", "factor-data", "cn")
CUT = "2023-10-31"
OPEN_MKT = {"二级市场买卖", "竞价交易"}
K_FALLBACK = 5


def available() -> bool:
    return os.path.isdir(os.path.join(EXR, "sse")) and os.path.isdir(os.path.join(RAW, "cninfo_p_sysapi1030"))


def num(x):
    try:
        return float(str(x).replace(",", ""))
    except (TypeError, ValueError):
        return np.nan


def bucket(code):
    return int(hashlib.sha256(str(code).encode()).hexdigest()[:8], 16) / 16 ** 8


def build(TD: np.ndarray) -> dict:
    """TD：升序的交易日字符串数组（≤ 2023-10-31）。返回 {变体名: 事件 DataFrame}。"""
    TD = np.asarray(TD)

    def td_shift(day, k):
        i = int(np.searchsorted(TD, day, side="left")) + k
        return TD[i] if i < len(TD) else None

    sec = pd.read_parquet(os.path.join(CN, "securities.parquet"))
    list_date = dict(zip(sec.code, sec.list_date.dt.strftime("%Y-%m-%d")))
    delisted = set(sec.code[sec.status == "delisted"])
    sec_exch = dict(zip(sec.code, sec.exchange))
    stp = pd.read_parquet(os.path.join(CN, "st_pit.parquet"))
    stp = stp[stp.flag.isin(["ST", "*ST", "delisting"])]
    st_iv = collections.defaultdict(list)
    for r in stp.itertuples():
        st_iv[r.code].append((r.start_date.strftime("%Y-%m-%d"),
                              r.end_date.strftime("%Y-%m-%d") if pd.notna(r.end_date) else "9999-12-31"))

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

    # ---- 交易所库
    rows = []
    for ex in ("sse", "szse"):
        for d in sorted(glob.glob(os.path.join(EXR, ex, "*"))):
            mp = os.path.join(d, "_meta.json")
            if not os.path.exists(mp):
                continue
            m = json.load(open(mp, encoding="utf-8"))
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
    xr = pd.DataFrame(rows)
    cols_key = ["ex", "code", "dse", "person", "relation", "duty", "date", "shares", "price", "reason", "form_date"]
    xr = xr[~xr.duplicated(cols_key, keep="first")].copy()
    xr = xr[xr.date <= CUT]
    xr = xr[xr.stock_type.fillna("A股") == "A股"]
    canon = xr.sort_values(cols_key, na_position="first")[cols_key].astype(str).to_csv(index=False).encode()
    rows_sha = hashlib.sha256(canon).hexdigest()

    # ---- 巨潮
    cr = []
    for f in sorted(glob.glob(os.path.join(RAW, "cninfo_p_sysapi1030", "[BS]_*.json"))):
        for r in json.load(open(f, encoding="utf-8")).get("records") or []:
            cr.append(dict(code=r["SECCODE"], declare=str(r["DECLAREDATE"])[:10] if r.get("DECLAREDATE") else None,
                           date=str(r["ENDDATE"])[:10] if r.get("ENDDATE") else None, person=r.get("HUMANNAME"),
                           dse=r.get("F001V"), relation=r.get("F003V"), shares=r.get("F006N"), reason=r.get("F010V")))
    cn = pd.DataFrame(cr).drop_duplicates()
    cn = cn[(cn.date <= CUT) & cn.declare.notna()]

    def first_match(left, right, on):
        m = left.merge(right, on=on, how="inner", suffixes=("", "_cn"))
        return m.sort_values(["rid", "declare"]).drop_duplicates("rid")

    def matched(side: int) -> pd.DataFrame:
        """side = +1 买入行、−1 卖出行（股数取绝对值后按 count2.py 的四级规则匹配巨潮公告日）。"""
        cnb = cn[cn.shares * side > 0].copy()
        cnb["sh100"] = (cnb.shares.abs() / 100).round()
        xb = xr[xr.shares * side > 0].copy()
        xb["shares"] = xb.shares.abs()
        xb["sh100"] = (xb.shares / 100).round()
        xb["rid"] = np.arange(len(xb))
        right_cols = ["code", "date", "person", "sh100", "declare", "dse", "relation", "reason"]
        r1 = cnb[right_cols].rename(columns={"dse": "dse_cn", "relation": "relation_cn", "reason": "reason_cn"})
        m1 = first_match(xb, r1, ["code", "date", "person", "sh100"])
        rest = xb[~xb.rid.isin(m1.rid)]
        m2 = first_match(rest, r1.drop(columns=["sh100"]), ["code", "date", "person"])
        rest = rest[~rest.rid.isin(m2.rid)]
        m3 = first_match(rest, r1.drop(columns=["person"]), ["code", "date", "sh100"])
        rest = rest[~rest.rid.isin(m3.rid)]
        r4 = r1.drop(columns=["sh100"]).rename(columns={"date": "date_cn"})
        m4 = rest.merge(r4, on=["code", "person"], how="inner")
        m4 = m4[(pd.to_datetime(m4.date_cn) - pd.to_datetime(m4.date)).dt.days.abs() <= 3]
        m4 = m4.sort_values(["rid", "declare"]).drop_duplicates("rid").drop(columns=["date_cn"])
        mm = pd.concat([m1, m2, m3, m4])[["rid", "declare", "dse_cn", "relation_cn", "reason_cn"]]
        xb = xb.merge(mm, on="rid", how="left")
        xb.loc[xb.declare < xb.date, "declare"] = None

        def announce(row):
            if isinstance(row.declare, str):
                return row.declare, "cninfo"
            if row.ex == "SSE" and isinstance(row.form_date, str) and row.form_date >= row.date:
                return td_shift(row.form_date, 2), "sse_form_date+2td"
            return td_shift(row.date, K_FALLBACK), "fallback_change+5td"

        xb["ann"], xb["ann_src"] = zip(*[announce(r) for r in xb.itertuples()])
        return xb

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

    def e1_events(df, k=2, win=30, gap=180, min_amt=1e6):
        ev = []
        d = df[df.cls != "routine"]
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

    def finish(ev):
        t = [tags(c, d) for c, d in zip(ev.code, ev.event_date)]
        keep = [not ({"st", "new_listing", "not_in_securities"} & set(x)) for x in t]
        ev = ev.assign(later_delisted=[("later_delisted" in x) for x in t])[keep].copy()
        ev["split"] = np.where([bucket(c) < 0.7 for c in ev.code], "explore", "validate")
        ev["exchange"] = [sec_exch.get(c) for c in ev.code]
        ev["in_2015H2"] = ev.event_date.between("2015-07-01", "2015-12-31")
        return ev.sort_values(["event_date", "code"]).reset_index(drop=True)

    def filings(b):
        f = b.groupby(["code", "ident", "ann"]).agg(end=("date", "max"), amount=("amount", "sum")).reset_index()
        f["cls"] = [cmp_class(c, p, e[:7]) for c, p, e in zip(f.code, f.ident, f.end)]
        return f

    out = {}
    xb = matched(+1)
    sse_block = (xb.ex == "SSE") & (xb.reason_cn == "大宗交易")
    buy = xb[xb.reason.isin(OPEN_MKT) & xb.ann.notna() & ~sse_block].copy()
    buy["ident"] = np.where(buy.dse_cn.notna() & (buy.ex == "SSE"), buy.dse_cn, buy.dse)
    buy["amount"] = buy.shares * buy.price
    out["base"] = finish(e1_events(filings(buy)))
    fbm = buy.ann_src.str.startswith("fallback")
    for name, kk in (("K3", 3), ("K10", 10)):
        b = buy.copy()
        b.loc[fbm, "ann"] = [td_shift(d, kk) for d in b.loc[fbm, "date"]]
        out[name] = finish(e1_events(filings(b[b.ann.notna()])))
    out["drop_fallback"] = finish(e1_events(filings(buy[~fbm])))
    # R7：大宗交易买入
    blk = xb[((xb.reason == "大宗交易") | (sse_block & xb.reason.isin(OPEN_MKT))) & xb.ann.notna()].copy()
    blk["ident"] = np.where(blk.dse_cn.notna() & (blk.ex == "SSE"), blk.dse_cn, blk.dse)
    blk["amount"] = blk.shares * blk.price
    out["block_buy"] = finish(e1_events(filings(blk)))
    # R7：聚集卖出
    xs = matched(-1)
    sse_block_s = (xs.ex == "SSE") & (xs.reason_cn == "大宗交易")
    sell = xs[xs.reason.isin(OPEN_MKT) & xs.ann.notna() & ~sse_block_s].copy()
    sell["ident"] = np.where(sell.dse_cn.notna() & (sell.ex == "SSE"), sell.dse_cn, sell.dse)
    sell["amount"] = sell.shares * sell.price
    out["sell_cluster"] = finish(e1_events(filings(sell)))

    # ---- R1 / R3：东方财富股东增减持表（只报告；口径为本实现临时写定，见 RESULTS.md）
    def dedupe(df, gap):
        keep, last = [], {}
        for r in df.sort_values(["code", "event_date"]).itertuples():
            if r.code in last and (dt.date.fromisoformat(r.event_date) - dt.date.fromisoformat(last[r.code])).days <= gap:
                continue
            keep.append(r.Index)
            last[r.code] = r.event_date
        return df.loc[keep]

    hp = os.path.join(RAW, "em_holder_increase.json")
    if os.path.exists(hp):
        h = pd.DataFrame(json.load(open(hp, encoding="utf-8"))["rows"])
        h["event_date"] = h.NOTICE_DATE.str[:10]
        h = h[h.event_date.notna() & (h.event_date <= CUT) & (h.event_date >= "2007-01-01")].rename(columns={"SECURITY_CODE": "code"})
        chg = pd.to_numeric(h.AFTER_CHANGE_RATE, errors="coerce").abs()
        after = pd.to_numeric(h.HOLD_RATIO, errors="coerce")
        dec = h[(h.DIRECTION == "减持") & ((after + chg) >= 5)]
        out["holder_decrease_ge5"] = finish(dedupe(dec[["code", "event_date"]].drop_duplicates(), 180))
        nt = h.HOLDER_NAME.fillna("").str.contains("证券金融|中央汇金|汇金资产|外汇管理局|梧桐树|社保基金|社会保障基金")
        inc = h[(h.DIRECTION == "增持") & ((after - chg) >= 5) & ~nt].assign(chg=chg)
        out["holder_increase_ge5"] = finish(dedupe(inc[["code", "event_date"]].drop_duplicates(), 90))
        big = inc[inc.chg >= 0.5]
        out["holder_increase_ge5_chg05"] = finish(dedupe(big[["code", "event_date"]].drop_duplicates(), 90))
    # ---- R4：回购预案版
    import re
    rp = pd.DataFrame(json.load(open(os.path.join(RAW, "em_repurchase.json"), encoding="utf-8"))["rows"])

    def purpose(t):
        t = t or ""
        inc_ = bool(re.search(r"股权激励|员工持股|激励计划", t))
        val = bool(re.search(r"维护公司价值|股东权益所必需|低估|信心|稳定股价|股价", t))
        can = ("注销" in t) or ("减少注册资本" in t)
        if inc_ and not (val or can):
            return "incentive"
        return "other"

    def first_remark(t):
        m = re.match(r"\s*(\d{4})\.(\d{2})\.(\d{2})公告", t or "")
        return f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else None

    rp["plan"] = rp.DIM_DATE.str[:10]
    fr = rp.REMARK.map(first_remark)
    rp["event_date"] = np.where(fr.notna() & (fr < rp.plan), fr, rp.plan)
    cap = pd.to_numeric(rp.ZSZSX, errors="coerce")
    cap = cap.fillna(pd.to_numeric(rp.REPURNUMCAP, errors="coerce") / (rp.ZSZ / rp.CPRICE) * 100)
    pl = rp[(cap >= 1) & (rp.REPUROBJECTIVE.map(purpose) != "incentive") & (rp.event_date <= CUT)
            & (rp.event_date >= "2007-01-01")].rename(columns={"DIM_SCODE": "code"})
    out["repurchase_plan_ge1"] = finish(dedupe(pl[["code", "event_date"]].drop_duplicates(), 365))
    # ---- R2：解禁（事先已知的日期，不走入场规则，run.py 直接算窗口收益）
    lp = os.path.join(RAW, "em_lift_stage.json")
    if os.path.exists(lp):
        lf = pd.DataFrame(json.load(open(lp, encoding="utf-8"))["rows"])
        lf = lf[pd.to_numeric(lf.TOTAL_RATIO, errors="coerce") >= 0.05]
        lf = lf.assign(code=lf.SECURITY_CODE, event_date=lf.FREE_DATE.str[:10], kind=lf.FREE_SHARES_TYPE.fillna(""))
        out["lift_ge5"] = lf[["code", "event_date", "kind"]].drop_duplicates(["code", "event_date"]).sort_values(
            ["event_date", "code"]).reset_index(drop=True)

    frozen = pd.read_csv(os.path.join(HERE, "events-e1.csv"), dtype={"code": str})
    same = (len(frozen) == len(out["base"]) and (frozen.code.to_numpy() == out["base"].code.to_numpy()).all()
            and (frozen.event_date.to_numpy() == out["base"].event_date.to_numpy()).all())
    if not same:
        raise RuntimeError("sens_events：base 变体与冻结的 events-e1.csv 不一致，敏感性不可用")
    out["_meta"] = {"exchange_rows_sha256": rows_sha, "base_equals_frozen_csv": True,
                    "n": {k: int(len(v)) for k, v in out.items() if not k.startswith("_")}}
    return out
