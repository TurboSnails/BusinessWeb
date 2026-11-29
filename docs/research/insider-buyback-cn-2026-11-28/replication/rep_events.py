"""L-054 独立第二实现 · 第 1 步：只凭 PREREG 第三、四节与原始文件重建 E1 / E2 事件表。

技术栈：标准库 json + DuckDB（SQL）；不 import factorlab，不用 pandas。
只读 prices.parquet 的 date 列（扫描时就过滤 <= 2023-10-31）作交易日历；不读任何价格列。
运行：cd research-py && uv run --with duckdb python ../docs/research/insider-buyback-cn-2026-11-28/replication/rep_events.py
"""
from __future__ import annotations

import bisect
import csv
import datetime as dt
import glob
import json
import math
import os
import re
import sys
from collections import defaultdict

import duckdb

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
RAW = os.path.join(REPO, "data-raw", "insider-buyback-cn", "raw")
FD = os.path.join(REPO, "research-py", "factor-data", "cn")
CUTOFF = dt.date(2023, 10, 31)
OPEN_MKT = ("二级市场买卖", "竞价交易")


def D(s):
    return dt.date(int(s[0:4]), int(s[5:7]), int(s[8:10])) if s else None


def fnum(s):
    if s is None:
        return None
    s = str(s).replace(",", "").strip()
    if s in ("", "-"):
        return None
    return float(s)


ROUND_MODE = "half_even"


def round100(x: float) -> int:
    """100 股取整。"""
    if ROUND_MODE == "half_up":
        return int(math.floor(x / 100.0 + 0.5))
    if ROUND_MODE == "half_even":
        return int(round(x / 100.0))
    if ROUND_MODE == "floor":
        return int(math.floor(x / 100.0))
    raise ValueError(ROUND_MODE)


def load_calendar(con):
    rows = con.sql(f"SELECT DISTINCT CAST(date AS DATE) d FROM read_parquet('{FD}/prices.parquet') "
                   f"WHERE date <= TIMESTAMP '2023-10-31' ORDER BY 1").fetchall()
    return [r[0] for r in rows]


def td_shift(cal, d, n):
    """d 当天或之后第一个交易日，再往后 n 个交易日；越出日历返回 None。"""
    i = bisect.bisect_left(cal, d) + n
    return cal[i] if i < len(cal) else None


# ------------------------------------------------------------------ 交易所库
def load_exchange(dedup_mode="trade"):
    """dedup_mode='trade'：按交易字段去重（不看持股结存 / 币种 / 股票类型列），可复现 PREREG 3.1 的 242 行；
    'full'：全部原始字段（上交所除页内序号 NUM）完全相同才算重复（230 行）。"""
    sse, szse = [], []
    for f in sorted(glob.glob(os.path.join(RAW, "exchange_insider", "sse", "*", "p*.json"))):
        sse += json.load(open(f, encoding="utf-8"))["result"]
    for f in sorted(glob.glob(os.path.join(RAW, "exchange_insider", "szse", "*", "p*.json"))):
        szse += json.load(open(f, encoding="utf-8"))[0]["data"]
    n_raw = (len(sse), len(szse))
    if dedup_mode == "trade":
        ks = ["COMPANY_CODE", "COMPANY_ABBR", "NAME", "DUTY", "CHANGE_DATE", "CHANGE_NUM", "CURRENT_AVG_PRICE",
              "CHANGE_REASON", "FORM_DATE"]
        kz = ["zqdm", "zqjc", "ggxm", "gdxm", "gxlb", "zw", "jyrq", "bdgs", "bdjj", "bdyy"]
    else:
        ks = [k for k in sorted(sse[0]) if k != "NUM"]
        kz = sorted(szse[0])

    def dd(rows, keys):
        seen, out = set(), []
        for r in rows:
            k = tuple(r[x] for x in keys)
            if k in seen:
                continue
            seen.add(k)
            out.append(r)
        return out

    sse_d = dd(sse, ks)
    szse_d = dd(szse, kz)
    sse_a = [r for r in sse_d if r["STOCK_TYPE"] == "A股"]
    rows = []
    for r in sse_a:
        rows.append(dict(exch="SSE", code=r["COMPANY_CODE"], insider=r["NAME"].strip(), changer=r["NAME"].strip(),
                         chg=D(r["CHANGE_DATE"]), shares=fnum(r["CHANGE_NUM"]), price=fnum(r["CURRENT_AVG_PRICE"]),
                         reason=r["CHANGE_REASON"], form=D(r["FORM_DATE"])))
    for r in szse_d:
        sh = fnum(r["bdgs"])
        rows.append(dict(exch="SZSE", code=r["zqdm"], insider=r["ggxm"].strip(), changer=r["gdxm"].strip(),
                         chg=D(r["jyrq"]), shares=None if sh is None else float(round(sh * 100)) * 100.0,
                         price=fnum(r["bdjj"]), reason=r["bdyy"], form=None))
    for i, r in enumerate(rows):
        r["rid"] = i
    stats = dict(raw_sse=n_raw[0], raw_szse=n_raw[1], dup_sse=len(sse) - len(sse_d), dup_szse=len(szse) - len(szse_d),
                 bh_removed=len(sse_d) - len(sse_a), final_sse=len(sse_a), final_szse=len(szse_d),
                 final=len(rows), codes=len({r["code"] for r in rows}))
    return rows, stats


def load_cninfo():
    out = []
    for f in sorted(glob.glob(os.path.join(RAW, "cninfo_p_sysapi1030", "B_*.json"))):
        for r in json.load(open(f, encoding="utf-8"))["records"]:
            out.append((r["SECCODE"], D(r["ENDDATE"]), (r["HUMANNAME"] or "").strip(), (r["F001V"] or "").strip(),
                        float(r["F006N"]), round100(float(r["F006N"])), D(r["DECLAREDATE"])))
    return out


# ------------------------------------------------------------------ E1
def build_e1(con, cal, dedup_mode="trade", K=5, verbose=True, cmp_mode="same_month_cut", incl_szse_b=True):
    rows, st = load_exchange(dedup_mode)
    cn = load_cninfo()
    con.execute("CREATE OR REPLACE TABLE ex(rid INT, exch VARCHAR, code VARCHAR, insider VARCHAR, changer VARCHAR, "
                "chg DATE, shares DOUBLE, sh100 BIGINT, price DOUBLE, reason VARCHAR, form DATE)")
    con.executemany("INSERT INTO ex VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    [(r["rid"], r["exch"], r["code"], r["insider"], r["changer"], r["chg"], r["shares"],
                      None if r["shares"] is None else round100(r["shares"]), r["price"], r["reason"], r["form"])
                     for r in rows])
    con.execute("CREATE OR REPLACE TABLE cn(code VARCHAR, enddate DATE, human VARCHAR, f001 VARCHAR, sh DOUBLE, "
                "sh100 BIGINT, decl DATE)")
    con.executemany("INSERT INTO cn VALUES (?,?,?,?,?,?,?)", cn)
    # 四级匹配（全部买入行：股数 > 0）；每级取最早公告日，及该最早公告日记录里的董监高姓名（并列取字典序最小的非空值）
    con.execute("""
    CREATE OR REPLACE TABLE buy AS SELECT * FROM ex WHERE shares > 0;
    CREATE OR REPLACE TABLE m1 AS SELECT b.rid, min(c.decl) a, arg_min(c.f001, (c.decl, c.f001 = '', c.f001)) f
      FROM buy b JOIN cn c ON c.code=b.code AND c.enddate=b.chg AND c.human=b.changer AND c.sh100=b.sh100 GROUP BY 1;
    CREATE OR REPLACE TABLE m2 AS SELECT b.rid, min(c.decl) a, arg_min(c.f001, (c.decl, c.f001 = '', c.f001)) f
      FROM buy b JOIN cn c ON c.code=b.code AND c.enddate=b.chg AND c.human=b.changer GROUP BY 1;
    CREATE OR REPLACE TABLE m3 AS SELECT b.rid, min(c.decl) a, arg_min(c.f001, (c.decl, c.f001 = '', c.f001)) f
      FROM buy b JOIN cn c ON c.code=b.code AND c.enddate=b.chg AND c.sh100=b.sh100 GROUP BY 1;
    CREATE OR REPLACE TABLE m4 AS SELECT b.rid, min(c.decl) a, arg_min(c.f001, (c.decl, c.f001 = '', c.f001)) f
      FROM buy b JOIN cn c ON c.code=b.code AND c.human=b.changer
       AND c.enddate BETWEEN b.chg - INTERVAL 3 DAY AND b.chg + INTERVAL 3 DAY GROUP BY 1;
    CREATE OR REPLACE TABLE matched AS
      SELECT b.*, CASE WHEN m1.rid IS NOT NULL THEN 1 WHEN m2.rid IS NOT NULL THEN 2 WHEN m3.rid IS NOT NULL THEN 3
                       WHEN m4.rid IS NOT NULL THEN 4 ELSE 0 END lvl,
             coalesce(m1.a, m2.a, m3.a, m4.a) cn_a,
             CASE WHEN m1.rid IS NOT NULL THEN m1.f WHEN m2.rid IS NOT NULL THEN m2.f WHEN m3.rid IS NOT NULL THEN m3.f
                  WHEN m4.rid IS NOT NULL THEN m4.f END cn_f
      FROM buy b LEFT JOIN m1 USING(rid) LEFT JOIN m2 USING(rid) LEFT JOIN m3 USING(rid) LEFT JOIN m4 USING(rid);
    """)
    mrows = con.sql("SELECT rid, exch, code, insider, changer, chg, shares, price, reason, form, lvl, cn_a, cn_f "
                    "FROM matched ORDER BY rid").fetchall()
    lvl_cnt = defaultdict(int)
    src_cnt = defaultdict(int)
    recs = []
    for rid, exch, code, insider, changer, chg, shares, price, reason, form, lvl, cn_a, cn_f in mrows:
        void = lvl > 0 and cn_a < chg
        key = "void" if void else ("unmatched" if lvl == 0 else f"k{lvl}")
        lvl_cnt[key] += 1
        if lvl > 0 and not void:
            A, src = cn_a, "cninfo"
            ident = (cn_f or insider) if exch == "SSE" else insider
        else:
            ident = insider
            if exch == "SSE" and form is not None and form >= chg:
                A, src = td_shift(cal, form, 2), "sse_form"
            else:
                A, src = td_shift(cal, chg, K), "conservative"
        is_open = reason in OPEN_MKT and (incl_szse_b or not (exch == "SZSE" and code[:1] == "2"))
        if is_open:
            src_cnt[src] += 1
            recs.append(dict(code=code, ident=ident, A=A, chg=chg, amt=shares * (price or 0.0), src=src, exch=exch))
    n_open = len(recs)
    recs = [r for r in recs if r["A"] is not None]
    # 申报：同一（代码，身份，公告日）
    fil = {}
    for r in recs:
        k = (r["code"], r["ident"], r["A"])
        f = fil.get(k)
        if f is None:
            fil[k] = dict(code=r["code"], ident=r["ident"], A=r["A"], amt=r["amt"], cut=r["chg"], src=r["src"],
                          exch=r["exch"])
        else:
            f["amt"] += r["amt"]
            f["cut"] = max(f["cut"], r["chg"])
    # CMP 例行：用公开市场买卖（含卖出）的变动日月份；卖出行的身份：深市 = 董监高姓名，沪市 = 姓名字段
    months = defaultdict(lambda: defaultdict(set))  # (code, ident) -> year -> {month}
    ident_of_buy = {}
    for rid, exch, code, insider, changer, chg, shares, price, reason, form, lvl, cn_a, cn_f in mrows:
        void = lvl > 0 and cn_a < chg
        ident_of_buy[rid] = ((cn_f or insider) if (exch == "SSE" and lvl > 0 and not void) else insider)
    for r in rows:
        if r["reason"] in OPEN_MKT and r["shares"] not in (None, 0.0):
            ident = ident_of_buy.get(r["rid"], r["insider"])
            months[(r["code"], ident)][r["chg"].year].add(r["chg"].month)
    n_routine = 0
    filings = []
    for f in fil.values():
        base = f["cut"] if cmp_mode.endswith("_cut") else f["A"]
        y = base.year
        m = months[(f["code"], f["ident"])]
        common = m.get(y - 1, set()) & m.get(y - 2, set()) & m.get(y - 3, set())
        if cmp_mode.startswith("same_month"):
            common = common & {base.month}
        if common:
            n_routine += 1
            continue
        filings.append(f)
    # 触发与 180 天合并
    by_code = defaultdict(list)
    for f in filings:
        by_code[f["code"]].append(f)
    events = []
    for code in sorted(by_code):
        fl = sorted(by_code[code], key=lambda f: (f["A"], f["cut"], f["ident"]))
        last = None
        for j, fj in enumerate(fl):
            lo = fj["cut"] - dt.timedelta(days=30)
            win = [f for f in fl if f["A"] <= fj["A"] and lo <= f["cut"] <= fj["cut"]]
            ids = {f["ident"] for f in win}
            amt = sum(f["amt"] for f in win)
            if len(ids) >= 2 and amt >= 1e6:
                if last is not None and (fj["A"] - last).days <= 180:
                    continue
                last = fj["A"]
                events.append(dict(code=code, event_date=fj["A"], n_ids=len(ids), amount=round(amt, 2),
                                   src=fj["src"], exch=fj["exch"]))
    events = [e for e in events if e["event_date"] <= CUTOFF]
    kept, excl = apply_exclusions(con, events)
    info = dict(exchange=st, match_levels=dict(lvl_cnt), open_buy_rows=n_open, open_buy_src=dict(src_cnt),
                filings=len(fil), routine_filings=n_routine, events_before_excl=len(events), excluded=excl,
                events=len(kept), codes=len({e["code"] for e in kept}),
                event_src={s: sum(1 for e in kept if e["src"] == s) for s in ("cninfo", "sse_form", "conservative")})
    if verbose:
        print(json.dumps(info, ensure_ascii=False, indent=1, default=str))
    return kept, info


def apply_exclusions(con, events):
    sec = {r[0]: r[1] for r in con.sql(
        f"SELECT code, CAST(list_date AS DATE) FROM read_parquet('{FD}/securities.parquet')").fetchall()}
    st = defaultdict(list)
    for code, s, e in con.sql(f"SELECT code, CAST(start_date AS DATE), CAST(end_date AS DATE) "
                              f"FROM read_parquet('{FD}/st_pit.parquet')").fetchall():
        st[code].append((s, e))
    kept, excl = [], dict(not_in_securities=0, st=0, new=0)
    for e in events:
        d = e["event_date"]
        if e["code"] not in sec:
            excl["not_in_securities"] += 1
            continue
        if any(s <= d and (en is None or d <= en) for s, en in st.get(e["code"], [])):
            excl["st"] += 1
            continue
        ld = sec[e["code"]]
        if ld is None or (d - ld).days < 365:
            excl["new"] += 1
            continue
        kept.append(e)
    return kept, excl


# ------------------------------------------------------------------ E2
def purpose(t):
    """PREREG 第四节指定的回购目的分类（count2.py 的 purpose()，逐字照抄规则）。"""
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


def build_e2(con, cal, verbose=True):
    rows = json.load(open(os.path.join(RAW, "em_repurchase.json"), encoding="utf-8"))["rows"]
    cand, n_done, n_ge1, n_inc = [], 0, 0, 0
    for r in rows:
        if r["REPURPROGRESS"] != "006":
            continue
        n_done += 1
        if r["REPURNUM"] is None or not r["ZSZ"] or not r["CPRICE"]:
            continue
        ratio = r["REPURNUM"] / (r["ZSZ"] / r["CPRICE"])
        if not ratio >= 0.01:
            continue
        n_ge1 += 1
        p = purpose(r["REPUROBJECTIVE"])
        if p == "incentive":
            n_inc += 1
            continue
        fin = D(r["FINISHDATE"])
        if fin is None:
            continue
        nd = D(r["NOTICEDATE"])
        if nd is not None and fin <= nd <= fin + dt.timedelta(days=10):
            ev, src = nd, "notice"
        else:
            ev, src = td_shift(cal, fin, 3), "finish+3td"
        if ev is None or ev > CUTOFF:
            continue
        cand.append(dict(code=r["DIM_SCODE"], event_date=ev, src=src, purpose=p, ratio=round(ratio, 6),
                         finish=fin, repurcode=r["REPURCODE"]))
    cand.sort(key=lambda e: (e["code"], e["event_date"], e["finish"], e["repurcode"]))
    events, merged, last = [], 0, {}
    for e in cand:
        l = last.get(e["code"])
        if l is not None and (e["event_date"] - l).days <= 365:
            merged += 1
            continue
        last[e["code"]] = e["event_date"]
        events.append(e)
    kept, excl = apply_exclusions(con, events)
    info = dict(schemes=len(rows), done=n_done, done_ge1pct=n_ge1, pure_incentive=n_inc, candidates=len(cand),
                merged_365=merged, events_before_excl=len(events), excluded=excl, events=len(kept),
                codes=len({e["code"] for e in kept}),
                src={s: sum(1 for e in kept if e["src"] == s) for s in ("notice", "finish+3td")})
    if verbose:
        print(json.dumps(info, ensure_ascii=False, indent=1, default=str))
    return kept, info


def write_csv(path, events, cols):
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(cols)
        for e in sorted(events, key=lambda e: (e["event_date"], e["code"])):
            w.writerow([e[c] for c in cols])


def main():
    con = duckdb.connect()
    cal = load_calendar(con)
    e1, i1 = build_e1(con, cal)
    e2, i2 = build_e2(con, cal)
    write_csv(os.path.join(HERE, "events-rebuilt-e1.csv"), e1, ["code", "event_date", "n_ids", "amount", "src", "exch"])
    write_csv(os.path.join(HERE, "events-rebuilt-e2.csv"), e2,
              ["code", "event_date", "src", "purpose", "ratio", "finish", "repurcode"])
    json.dump(dict(E1=i1, E2=i2), open(os.path.join(HERE, "events-rebuilt-info.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1, default=str)


if __name__ == "__main__":
    main()
