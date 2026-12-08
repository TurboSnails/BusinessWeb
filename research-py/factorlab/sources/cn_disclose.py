"""A 股公开披露类数据下载：机构调研明细、增发、股权激励、员工持股计划、十大流通股东。只做数据，不含任何收益分析。

用法（research-py 下）：
  uv run python -m factorlab.sources.cn_disclose jgdy [--is-source 1|0|both] [--start 2011-01-01] [--workers 6]
  uv run python -m factorlab.sources.cn_disclose jgdy-build
  uv run python -m factorlab.sources.cn_disclose seo
  uv run python -m factorlab.sources.cn_disclose incentive
  uv run python -m factorlab.sources.cn_disclose esop [--start 2014-06-01]
  uv run python -m factorlab.sources.cn_disclose esop-parse [--limit N]
  uv run python -m factorlab.sources.cn_disclose top10 --period 2026-09-30 [--probe]
  uv run python -m factorlab.sources.cn_disclose top10-build

数据源：东方财富 datacenter-web（reportName 见各 *_REPORT 常量）与巨潮资讯公告检索（员工持股计划）。
均可续传：原始返回缓存于 cn/raw/disclose/<name>/，近 21 天的窗口每次重取以补齐；日志写 factor-data/cn-disclose-*.log。
不使用 push2 实时接口；全局限速（所有线程合计）每次请求间隔 >= 0.3 秒。

研究纪律：接口自带的收益 / 涨跌幅 / 最新价列一律不保留（不进 parquet）。
"""

from __future__ import annotations

import argparse
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd
import requests

from .. import store

MARKET = "cn"
DC_URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"
UA = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124 Safari/537.36"}
MIN_INTERVAL = 0.3
REFETCH_DAYS = 21  # 近窗口反复重取（公告可能迟到）

JGDY_REPORT = "RPT_ORG_SURVEY"
SEO_REPORT = "RPT_SEO_DETAIL"
INC_PLAN_REPORT = "RPT_EQUITY_INCENTIVE"
INC_EVENT_REPORT = "RPT_EQUITYINCENTIVE"
TOP10_REPORT = "RPT_F10_EH_FREEHOLDERS"

# RPT_ORG_SURVEY 一页最多 99 行（>=100 报「服务器繁忙」）；不能取 CONTENT（调研纪要正文，体积巨大会直接报繁忙）
JGDY_COLS = (
    "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,ORG_CODE,NOTICE_DATE,RECEIVE_START_DATE,RECEIVE_END_DATE,"
    "RECEIVE_OBJECT_TYPE,RECEIVE_OBJECT,OBJECT_CODE,SOURCE,RECEIVE_PLACE,RECEIVE_WAY,RECEIVE_WAY_EXPLAIN,"
    "INVESTIGATORS,RECEPTIONIST,NUM,IS_MAX_REPORT,EUTIME,SUM,ORG_TYPE,ORG_TYPE_CODE,IS_SOURCE,NUMBERNEW"
)
# 精简列（2026-12-08）：带调研人员 / 接待人员 / 地点等长文本时单页响应约 50 秒，去掉后约 1.5 秒；H1 用到的字段都在
JGDY_COLS_SLIM = ("SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,NOTICE_DATE,RECEIVE_START_DATE,RECEIVE_END_DATE,"
                  "RECEIVE_OBJECT,RECEIVE_WAY_EXPLAIN,NUM,SUM,ORG_TYPE,IS_SOURCE")
JGDY_RENAME = {
    "SECURITY_CODE": "code", "SECURITY_NAME_ABBR": "name", "ORG_CODE": "company_org_code",
    "NOTICE_DATE": "ann_date", "RECEIVE_START_DATE": "survey_start", "RECEIVE_END_DATE": "survey_end",
    "RECEIVE_OBJECT_TYPE": "object_type_code", "RECEIVE_OBJECT": "org_name", "OBJECT_CODE": "org_object_code",
    "SOURCE": "source_code", "RECEIVE_PLACE": "place", "RECEIVE_WAY": "way_code",
    "RECEIVE_WAY_EXPLAIN": "way", "INVESTIGATORS": "investigators", "RECEPTIONIST": "receptionist",
    "NUM": "seq_in_event", "IS_MAX_REPORT": "is_max_report", "EUTIME": "update_time", "SUM": "n_org_event",
    "ORG_TYPE": "org_type", "ORG_TYPE_CODE": "org_type_code", "IS_SOURCE": "is_source", "NUMBERNEW": "seq_new",
}


def cn_dir() -> Path:
    return store.market_dir(MARKET)


def raw_dir(*sub: str) -> Path:
    d = cn_dir() / "raw" / "disclose"
    for s in sub:
        d = d / s
    d.mkdir(parents=True, exist_ok=True)
    return d


class Log:
    def __init__(self, name: str):
        self.path = store.root() / f"cn-disclose-{name}.log"
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()

    def __call__(self, msg: str) -> None:
        line = f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
        with self._lock:
            print(line, flush=True)
            with open(self.path, "a", encoding="utf-8") as f:
                f.write(line + "\n")


class Limiter:
    """全局限速：所有线程合计，相邻两次请求至少间隔 interval 秒。"""

    def __init__(self, interval: float = MIN_INTERVAL):
        self.interval, self._last, self._lock = interval, 0.0, threading.Lock()

    def wait(self) -> None:
        with self._lock:
            now = time.monotonic()
            delay = self._last + self.interval - now
            if delay > 0:
                time.sleep(delay)
            self._last = time.monotonic()


LIMITER = Limiter()
_local = threading.local()


def _session() -> requests.Session:
    s = getattr(_local, "s", None)
    if s is None:
        s = _local.s = requests.Session()
        s.headers.update(UA)
    return s


def dc_get(params: dict, log: Log, what: str, tries: int = 7) -> dict | None:
    """datacenter 一次请求。返回 result 字典；无数据返回 None；繁忙/网络错误指数退避重试，耗尽抛 RuntimeError。"""
    last = ""
    for k in range(tries):
        LIMITER.wait()
        try:
            j = _session().get(DC_URL, params=params, timeout=40).json()
        except Exception as e:  # noqa: BLE001
            last = f"{type(e).__name__}: {str(e)[:60]}"
        else:
            if j.get("result"):
                return j["result"]
            msg = str(j.get("message"))
            if "为空" in msg:
                return None
            last = msg
        wait = min(120, 4 * 2 ** k)
        log(f"WARN {what} {last}，{wait}s 后重试 {k + 1}/{tries}")
        time.sleep(wait)
    raise RuntimeError(f"{what} 重试耗尽：{last}")


def dc_fetch_all(report: str, filt: str | None, sort: tuple[str, str] | None, cols: str, page_size: int,
                 log: Log, what: str) -> pd.DataFrame:
    """取一个查询的所有页（顺序）。核对总行数。"""
    base = {"reportName": report, "columns": cols, "pageSize": page_size, "pageNumber": 1,
            "source": "WEB", "client": "WEB"}
    if filt:
        base["filter"] = filt
    if sort:
        base["sortColumns"], base["sortTypes"] = sort
    res = dc_get(base, log, f"{what} p1")
    if res is None:
        return pd.DataFrame()
    frames = [pd.DataFrame(res["data"])]
    for pn in range(2, int(res["pages"]) + 1):
        r = dc_get({**base, "pageNumber": pn}, log, f"{what} p{pn}")
        if r is None:
            raise RuntimeError(f"{what} p{pn} 意外为空")
        frames.append(pd.DataFrame(r["data"]))
    df = pd.concat(frames, ignore_index=True)
    if len(df) != int(res["count"]):
        raise RuntimeError(f"{what} 行数不符 取到 {len(df)} / 报告 {res['count']}")
    return df


def _week_windows(start: date, end: date):
    """[a, b) 周窗口（以周一对齐）。"""
    a = start - timedelta(days=start.weekday())
    while a <= end:
        yield a, a + timedelta(days=7)
        a += timedelta(days=7)


# ---------------------------------------------------------------- 机构调研明细
def _jgdy_unit(is_source: str, a: date, b: date, d: Path, log: Log) -> tuple[int, int]:
    tag = f"{a:%Y%m%d}"
    f, fe = d / f"{tag}.parquet", d / f"{tag}.empty"
    settled = b < date.today() - timedelta(days=REFETCH_DAYS)
    if settled and (f.exists() or fe.exists()):
        return 0, 0
    def fetch(x: date, y: date, extra: str) -> pd.DataFrame:
        filt = f"(NOTICE_DATE>='{x:%F}')(NOTICE_DATE<'{y:%F}')(IS_SOURCE=\"{is_source}\"){extra}"
        return dc_fetch_all(JGDY_REPORT, filt, ("SECURITY_CODE,RECEIVE_START_DATE,NUM,NOTICE_DATE", "1,1,1,1"),
                            JGDY_COLS_SLIM, 99, log, f"jgdy s{is_source} {x:%Y%m%d}{extra[:6]}")

    def count(x: date, y: date, extra: str) -> int:
        filt = f"(NOTICE_DATE>='{x:%F}')(NOTICE_DATE<'{y:%F}')(IS_SOURCE=\"{is_source}\"){extra}"
        h = dc_get({"reportName": JGDY_REPORT, "columns": "SECURITY_CODE", "pageSize": 1, "pageNumber": 1,
                    "filter": filt, "source": "WEB", "client": "WEB"}, log, f"jgdy s{is_source} {x:%Y%m%d} count")
        return int(h["count"]) if h else 0

    # 2026-12-08 起只取 H1 用得到的两部分（约为全量的四分之一）：每次调研的第一行（NUM=1，带调研日 / 公告日 / 方式）
    # 和基金公司的全部行（算基金家数）。这样下载的周 fetch_mode = "num1+fund"，n_org（全部机构家数）不可用。
    # 接口最多翻到约 100 页（99 行/页），超过就「服务器繁忙」：超过 95 页的查询拆成按天取。
    parts = []
    for extra in ("(NUM=1)", '(ORG_TYPE="基金管理公司")'):
        n = count(a, b, extra)
        if n == 0:
            continue
        if n > 95 * 99:
            got = pd.concat([x for x in (fetch(a + timedelta(days=k), a + timedelta(days=k + 1), extra)
                                         for k in range((b - a).days)) if len(x)], ignore_index=True)
            log(f"jgdy s{is_source} {tag}{extra} {n} 行，超过分页上限，已按天拆分")
        else:
            got = fetch(a, b, extra)
        if len(got) != n:
            raise RuntimeError(f"jgdy s{is_source} {tag}{extra} 行数不符 {len(got)}/{n}")
        parts.append(got)
    df = pd.concat(parts, ignore_index=True) if parts else pd.DataFrame()
    if len(df):
        df["fetch_mode"] = "num1+fund"
    if len(df) == 0:
        if settled:
            fe.touch()
        else:
            f.unlink(missing_ok=True)
        return 0, 1
    tmp = d / f"{tag}.parquet.tmp"
    df.to_parquet(tmp, index=False)
    tmp.rename(f)
    return len(df), 1


def jgdy_fetch(is_source: str = "both", start: str = "2011-01-01", workers: int = 6) -> None:
    log = Log("jgdy")
    srcs = ["1", "0"] if is_source == "both" else [is_source]
    end = date.today() + timedelta(days=1)
    for s in srcs:
        d = raw_dir("jgdy", f"s{s}")
        st = date.fromisoformat(start) if s == "0" or start != "2011-01-01" else date(2012, 1, 1)
        wins = list(_week_windows(st, end))
        log(f"jgdy is_source={s} 开始：{len(wins)} 个周窗口 {wins[0][0]}~{wins[-1][1]}，{workers} 线程")
        t0, tot, done, fails = time.time(), 0, 0, []

        def run(w):
            try:
                return _jgdy_unit(s, w[0], w[1], d, log)
            except Exception as e:  # noqa: BLE001
                log(f"FAIL jgdy s{s} {w[0]}: {e}")
                fails.append(w[0])
                return 0, 0

        with ThreadPoolExecutor(workers) as ex:
            for n, _ in ex.map(run, wins):
                tot += n
                done += 1
                if done % 25 == 0:
                    log(f"jgdy s{s} 进度 {done}/{len(wins)} 新取 {tot} 行 {time.time() - t0:.0f}s")
        log(f"jgdy is_source={s} 抓取结束：新取 {tot} 行 失败窗口 {len(fails)} {fails[:10]}")
    jgdy_build(log)


def jgdy_build(log: Log | None = None) -> None:
    log = log or Log("jgdy")
    parts = []
    for s in ("1", "0"):
        for f in sorted((raw_dir("jgdy", f"s{s}")).glob("*.parquet")):
            parts.append(pd.read_parquet(f))
    if not parts:
        log("jgdy-build：无原始数据")
        return
    df = pd.concat(parts, ignore_index=True)
    df = parse_jgdy(df)
    df.to_parquet(cn_dir() / "jgdy_detail.parquet", index=False)
    ev = jgdy_events(df)
    ev.to_parquet(cn_dir() / "jgdy_event.parquet", index=False)
    log(f"jgdy_detail.parquet {len(df)} 行 {df['code'].nunique()} 只 ann {df['ann_date'].min():%F}~{df['ann_date'].max():%F}；"
        f"jgdy_event.parquet {len(ev)} 事件")


def parse_jgdy(df: pd.DataFrame) -> pd.DataFrame:
    df = df.rename(columns=JGDY_RENAME)
    df["code"] = df["code"].astype(str).str.zfill(6)
    for c in ("ann_date", "survey_start", "survey_end"):
        df[c] = pd.to_datetime(df[c], errors="coerce")
    if "update_time" in df:
        df["update_time"] = pd.to_datetime(df["update_time"], errors="coerce")
    for c in ("seq_in_event", "n_org_event", "seq_new"):
        if c in df:
            df[c] = pd.to_numeric(df[c], errors="coerce")
    df["is_source"] = df["is_source"].astype(str)
    df = df.drop(columns=[c for c in ("SECUCODE",) if c in df.columns])
    df = df.drop_duplicates(["code", "survey_start", "ann_date", "org_name", "seq_in_event", "is_source"])
    return df.sort_values(["ann_date", "code", "survey_start", "is_source", "seq_in_event"]).reset_index(drop=True)


def jgdy_events(df: pd.DataFrame) -> pd.DataFrame:
    """事件级汇总：同一 (code, survey_start, ann_date, is_source) 为一次调研；机构家数按明细行去重机构名计。"""
    g = df.groupby(["code", "survey_start", "ann_date", "is_source"], as_index=False)
    agg = dict(name=("name", "first"), n_rows=("org_name", "size"), n_org=("org_name", "nunique"),
               n_org_reported=("n_org_event", "max"), survey_end=("survey_end", "max"), way=("way", "first"))
    if "source_code" in df:   # 精简列下载的周没有这一列
        agg["source_code"] = ("source_code", "first")
    ev = g.agg(**agg)
    for key, t in (("fund", ["基金管理公司"]), ("broker", ["证券公司", "证券研究所"]),
                   ("insurance", ["保险资产管理公司", "寿险公司", "财产保险公司", "保险公司"]),
                   ("private", ["资产管理公司", "投资公司", "私募基金", "信托公司"])):
        n = df[df["org_type"].isin(t)].groupby(["code", "survey_start", "ann_date", "is_source"])["org_name"].nunique()
        ev = ev.merge(n.rename(f"n_{key}"), on=["code", "survey_start", "ann_date", "is_source"], how="left")
        ev[f"n_{key}"] = ev[f"n_{key}"].fillna(0).astype(int)
    ev["ann_lag_days"] = (ev["ann_date"] - ev["survey_start"]).dt.days
    return ev.sort_values(["ann_date", "code"]).reset_index(drop=True)


# ---------------------------------------------------------------- 增发
SEO_RENAME = {
    "SECURITY_CODE": "code", "SECURITY_NAME_ABBR": "name", "TRADE_MARKET": "market", "SEO_TYPE": "seo_type_code",
    "ISSUE_WAY": "issue_way", "ISSUE_NUM": "issue_shares", "ISSUE_PRICE": "issue_price",
    "ISSUE_SHARE_BEFORE": "shares_before", "ISSUE_SHARE_AFTER": "shares_after",
    "TOTAL_RAISE_FUNDS": "raise_total", "NET_RAISE_FUNDS": "raise_net", "ISSUE_OBJECT": "issue_object",
    "ISSUE_DATE": "issue_date", "ISSUE_LISTING_DATE": "listing_date", "EQUITY_RECORD_DATE": "record_date",
    "LOT_DATE": "lot_date", "ISSUE_ON_DATE": "issue_on_date", "ISSUE_OFF_DATE": "issue_off_date",
    "LOCKIN_PERIOD": "lockin_period", "PRICE_PRINCIPLE": "price_principle", "FUND_FOR": "fund_for",
    "LEAD_UNDER_WRITER": "lead_underwriter", "BVPS_BEFORE": "bvps_before", "BVPS_AFTER": "bvps_after",
    "PLACING_RATIO": "placing_ratio", "FINANCE_CODE": "finance_code", "CORRECODE": "corre_code",
}  # 有意丢弃：OPEN_PRICE / CLOSE_PRICE / CHANGE_RATE（上市首日价量，含后验信息）、NEW_PRICE 等


def seo_fetch(refresh: bool = False) -> None:
    """全量重取（约 6 千行，几分钟）；--no-refresh 时复用 raw 缓存只重做解析。"""
    log = Log("seo")
    f = raw_dir("seo") / "all.parquet"
    if f.exists() and not refresh:
        df = pd.read_parquet(f)
    else:
        df = dc_fetch_all(SEO_REPORT, None, ("ISSUE_DATE,SECURITY_CODE", "-1,1"), "ALL", 100, log, "seo")
        df.to_parquet(f, index=False)
    base = parse_seo(df)
    base.to_parquet(cn_dir() / "seo.parquet", index=False)   # 先落主表（主规则只用主表字段），键值表补充字段随后合并
    log(f"seo.parquet（仅主表）{len(base)} 行")
    kv = raw_dir("seo") / "placement_kv.parquet"
    if kv.exists() and not refresh:
        pp = pd.read_parquet(kv)
    else:
        filt = "(TYPE in (" + ",".join(str(k) for k in PLACEMENT_TYPES) + "))"
        pp = dc_fetch_all(PLACEMENT_REPORT, filt, ("FINANCE_CODE,TYPE", "1,1"), "ALL", 500, log, "seo_prop")
        pp.to_parquet(kv, index=False)
    out = base.merge(seo_extra(pp), on="finance_code", how="left")
    out.to_parquet(cn_dir() / "seo.parquet", index=False)
    log(f"seo.parquet {len(out)} 行 {out['code'].nunique()} 只 issue_date {out['issue_date'].min():%F}~{out['issue_date'].max():%F}")


def parse_seo(df: pd.DataFrame) -> pd.DataFrame:
    keep = [c for c in SEO_RENAME if c in df.columns]
    out = df[keep].rename(columns=SEO_RENAME).copy()
    out["code"] = out["code"].astype(str).str.zfill(6)
    out["seo_type"] = out["seo_type_code"].map({"1": "定向增发", "2": "公开增发"}).fillna(out["seo_type_code"].astype(str))
    for c in ("issue_date", "listing_date", "record_date", "lot_date", "issue_on_date", "issue_off_date"):
        if c in out:
            out[c] = pd.to_datetime(out[c], errors="coerce")
    for c in ("issue_shares", "issue_price", "shares_before", "shares_after", "raise_total", "raise_net",
              "placing_ratio", "bvps_before", "bvps_after"):
        if c in out:
            out[c] = pd.to_numeric(out[c], errors="coerce")
    out["lockin_months"] = out["lockin_period"].map(parse_lockin_months)  # 区间时取上限
    out["lockin_min_months"] = out["lockin_period"].map(lambda x: parse_lockin_months(x, "min"))
    if "issue_object" in out:
        n = out["issue_object"].astype(str).str.extract(r"等\s*(\d+)\s*名", expand=False).astype(float)
        cnt = out["issue_object"].map(lambda t: float(len([x for x in re.split(r"[,，、;；]", str(t)) if x.strip()]))
                                      if t is not None and str(t).strip() not in ("", "None") else np.nan)
        out["n_subscribers"] = n.fillna(cnt)   # 「等 N 名」优先，否则数名单
    return out.sort_values(["issue_date", "code"]).reset_index(drop=True)


def parse_lockin_months(s, which: str = "max") -> float:
    """'1年' -> 12, '6个月' -> 6, '1-3年' -> max 36 / min 12, '0.5-1.5年' -> max 18 / min 6；其他/空 -> NaN。"""
    if s is None or (isinstance(s, float) and np.isnan(s)):
        return np.nan
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:[-~至到]\s*(\d+(?:\.\d+)?))?\s*(年|个月|月)", str(s))
    if not m:
        return np.nan
    lo = float(m.group(1))
    hi = float(m.group(2)) if m.group(2) else lo
    v = hi if which == "max" else lo
    return v * 12 if m.group(3) == "年" else v


PLACEMENT_REPORT = "RPT_PRIVATE_PLACEMENT"  # 键值表：FINANCE_CODE + PROTYPE(类型) + DETAIL
PLACEMENT_TYPES = {3: "base_date_type", 5: "price_vs_base_pct", 9: "major_holder_ratio", 10: "major_holder_way"}
LIFT_REPORT = "RPT_LIFT_STAGE"


def seo_extra(raw: pd.DataFrame) -> pd.DataFrame:
    """RPT_PRIVATE_PLACEMENT 键值表 -> 每个 finance_code 一行：定价基准日类型、价格相对基准价比例、大股东认购比例/方式。"""
    r = raw[raw["TYPE"].isin(PLACEMENT_TYPES)].copy()
    r["col"] = r["TYPE"].map(PLACEMENT_TYPES)
    w = r.pivot_table(index="FINANCE_CODE", columns="col", values="DETAIL", aggfunc="first").reset_index()
    w = w.rename(columns={"FINANCE_CODE": "finance_code"})
    for c in ("price_vs_base_pct", "major_holder_ratio"):
        if c in w:
            w[c] = pd.to_numeric(w[c], errors="coerce")
    w["finance_code"] = w["finance_code"].astype(str)
    return w


def lift_fetch() -> None:
    """限售股解禁（含定增机构配售股份的解禁日）。接口自带的解禁前后 20 日涨跌幅（B20/A20_ADJCHRATE）有意丢弃。"""
    log = Log("seo")
    df = dc_fetch_all(LIFT_REPORT, None, ("FREE_DATE,SECURITY_CODE", "-1,1"), "ALL", 200, log, "lift")
    df.to_parquet(raw_dir("seo") / "lift.parquet", index=False)
    df = df.drop(columns=[c for c in df.columns if c in ("B20_ADJCHRATE", "A20_ADJCHRATE")])
    out = df.rename(columns={"SECURITY_CODE": "code", "SECURITY_NAME_ABBR": "name", "FREE_DATE": "free_date",
                             "BATCH_HOLDER_NUM": "n_holders", "CURRENT_FREE_SHARES": "free_shares",
                             "FREE_SHARES_TYPE": "free_type", "FREE_RATIO": "free_ratio_float",
                             "TOTAL_RATIO": "free_ratio_total", "ABLE_FREE_SHARES": "able_free_shares",
                             "NON_FREE_SHARES": "non_free_shares", "FREE_SHARES": "free_shares_total",
                             "MARKET_TYPE": "market"})
    out["code"] = out["code"].astype(str).str.zfill(6)
    out["free_date"] = pd.to_datetime(out["free_date"], errors="coerce")
    keep = [c for c in ["code", "name", "free_date", "n_holders", "free_shares", "free_type", "free_ratio_float",
                        "free_ratio_total", "able_free_shares", "non_free_shares", "market"] if c in out]
    out = out[keep].sort_values(["free_date", "code"]).reset_index(drop=True)
    out.to_parquet(cn_dir() / "lift_stage.parquet", index=False)
    log(f"lift_stage.parquet {len(out)} 行 {out['code'].nunique()} 只 free_date {out['free_date'].min():%F}~{out['free_date'].max():%F}")


# ---------------------------------------------------------------- 股权激励
INC_PLAN_RENAME = {
    "SECURITY_CODE": "code", "SECURITY_NAME_ABBR": "name", "LASTEST_NOTICE_DATE": "latest_ann_date",
    "PLAN_PROCESS": "plan_process", "EI_TARGET": "target", "EI_WAY": "way", "INCENTIVE_SHARES": "incentive_shares_wan",
    "EXERCISE_PRICE": "exercise_price", "INITIAL_EXERCISE_PRICE": "initial_price", "AUTHORIZE_DATE": "grant_date",
    "EXTRACT_FUND_AMT": "extract_fund_amt", "IS_DONE": "is_done",
}
INC_EVENT_RENAME = {
    "SECURITY_CODE": "code", "NOTICE_DATE": "ann_date", "ORG_NAME": "company", "EI_TARGET": "target_code",
    "EI_TARGET_CH": "target", "INITIAL_EXERCISE_PRICE": "initial_price", "TOTAL_INCENTIVE_SHARES": "total_shares_wan",
    "PLAN_PROCESS": "process_code", "PLAN_PROCESS_CH": "process", "RELINFOCODE": "ann_id",
    "PLAN_NOTICE_DATE": "plan_ann_date", "NOTICE_TITLE": "title", "EI_NUM": "n_grantee",
}


def incentive_fetch() -> None:
    log = Log("incentive")
    plan = dc_fetch_all(INC_PLAN_REPORT, None, ("LASTEST_NOTICE_DATE,SECURITY_CODE", "-1,1"), "ALL", 200, log, "inc_plan")
    plan.to_parquet(raw_dir("incentive") / "plan.parquet", index=False)
    ev = dc_fetch_all(INC_EVENT_REPORT, None, ("NOTICE_DATE,SECURITY_CODE", "-1,1"), "ALL", 200, log, "inc_event")
    ev.to_parquet(raw_dir("incentive") / "event.parquet", index=False)
    p, e = parse_inc_plan(plan), parse_inc_event(ev)
    p.to_parquet(cn_dir() / "incentive_plan.parquet", index=False)
    e.to_parquet(cn_dir() / "incentive_event.parquet", index=False)
    log(f"incentive_plan {len(p)} 行 {p['code'].nunique()} 只；incentive_event {len(e)} 行 {e['code'].nunique()} 只 "
        f"ann {e['ann_date'].min():%F}~{e['ann_date'].max():%F}")


def parse_inc_plan(df: pd.DataFrame) -> pd.DataFrame:
    out = df[[c for c in INC_PLAN_RENAME if c in df.columns]].rename(columns=INC_PLAN_RENAME).copy()
    out["code"] = out["code"].astype(str).str.zfill(6)
    for c in ("latest_ann_date", "grant_date"):
        if c in out:
            out[c] = pd.to_datetime(out[c], errors="coerce")
    for c in ("incentive_shares_wan", "exercise_price", "initial_price", "extract_fund_amt"):
        if c in out:
            out[c] = pd.to_numeric(out[c], errors="coerce")
    return out.sort_values(["latest_ann_date", "code"]).reset_index(drop=True)


def parse_inc_event(df: pd.DataFrame) -> pd.DataFrame:
    out = df[[c for c in INC_EVENT_RENAME if c in df.columns]].rename(columns=INC_EVENT_RENAME).copy()
    out["code"] = out["code"].astype(str).str.zfill(6)
    for c in ("ann_date", "plan_ann_date"):
        if c in out:
            out[c] = pd.to_datetime(out[c], errors="coerce")
    for c in ("initial_price", "total_shares_wan", "n_grantee"):
        if c in out:
            out[c] = pd.to_numeric(out[c], errors="coerce")
    return out.sort_values(["ann_date", "code"]).reset_index(drop=True)


# ---------------------------------------------------------------- 十大流通股东
TOP10_COLS = (
    "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,END_DATE,UPDATE_DATE,NOTICE_DATE,HOLDER_RANK,HOLDER_NAME,HOLDER_TYPE,"
    "HOLDER_NEWTYPE,SHARES_TYPE,HOLD_NUM,FREE_HOLDNUM_RATIO,HOLD_RATIO,HOLD_NUM_CHANGE,HOLDNUM_CHANGE_NAME,XZCHANGE,"
    "CHANGE_RATIO,IS_HOLDORG,HOLDER_CODE,COOPERATION_HOLDER_MARK,REPORT_DATE_NAME"
)
TOP10_RENAME = {
    "SECURITY_CODE": "code", "SECURITY_NAME_ABBR": "name", "END_DATE": "period_end", "UPDATE_DATE": "ann_date",
    "NOTICE_DATE": "notice_date", "HOLDER_RANK": "rank", "HOLDER_NAME": "holder_name", "HOLDER_TYPE": "holder_type",
    "HOLDER_NEWTYPE": "holder_type_new", "SHARES_TYPE": "shares_type", "HOLD_NUM": "hold_shares",
    "FREE_HOLDNUM_RATIO": "free_ratio", "HOLD_RATIO": "total_ratio", "HOLD_NUM_CHANGE": "chg_text",
    "HOLDNUM_CHANGE_NAME": "chg_name", "XZCHANGE": "chg_shares", "CHANGE_RATIO": "chg_ratio",
    "IS_HOLDORG": "is_org", "HOLDER_CODE": "holder_code", "COOPERATION_HOLDER_MARK": "holder_group",
    "REPORT_DATE_NAME": "report_name",
}  # 有意丢弃：HOLDER_MARKET_CAP（期末市值，含价格）


def quarter_ends(start: date, end: date) -> list[date]:
    out = []
    for y in range(start.year, end.year + 1):
        for m, d in ((3, 31), (6, 30), (9, 30), (12, 31)):
            q = date(y, m, d)
            if start <= q <= end:
                out.append(q)
    return out


def _top10_unit(period: date, d: Path, log: Log) -> int:
    f = d / f"{period:%Y%m%d}.parquet"
    if f.exists() and period < date.today() - timedelta(days=200):
        return 0
    df = dc_fetch_all(TOP10_REPORT, f"(END_DATE='{period:%F}')", ("SECURITY_CODE,HOLDER_RANK,HOLD_NUM", "1,1,-1"),
                      TOP10_COLS, 500, log, f"top10 {period}")
    if len(df) == 0:
        return 0
    tmp = d / f"{period:%Y%m%d}.parquet.tmp"
    df.to_parquet(tmp, index=False)
    tmp.rename(f)
    return len(df)


def top10_fetch(start: str = "2003-12-31", workers: int = 3, only: str | None = None) -> None:
    log = Log("top10")
    d = raw_dir("top10")
    ps = [date.fromisoformat(only)] if only else quarter_ends(date.fromisoformat(start), date.today())
    t0 = time.time()
    done = [0]
    fails: list[date] = []

    def run(p):
        t = time.time()
        try:
            n = _top10_unit(p, d, log)
        except Exception as e:  # noqa: BLE001
            log(f"FAIL top10 {p}: {e}")
            fails.append(p)
            return 0
        done[0] += 1
        if n:
            log(f"top10 {p} {n} 行 {time.time() - t:.0f}s（{done[0]}/{len(ps)}，累计 {time.time() - t0:.0f}s）")
        return n

    with ThreadPoolExecutor(workers) as ex:
        tot = sum(ex.map(run, ps))
    log(f"top10 抓取结束：新取 {tot} 行 失败 {len(fails)} {fails}")
    if not only:
        top10_build(log)


def parse_top10(df: pd.DataFrame) -> pd.DataFrame:
    df = df.rename(columns=TOP10_RENAME)
    df["code"] = df["code"].astype(str).str.zfill(6)
    for c in ("period_end", "ann_date", "notice_date"):
        if c in df:
            df[c] = pd.to_datetime(df[c], errors="coerce")
    for c in ("rank", "hold_shares", "free_ratio", "total_ratio", "chg_shares", "chg_ratio"):
        if c in df:
            df[c] = pd.to_numeric(df[c], errors="coerce")
    df = df.drop(columns=[c for c in ("SECUCODE",) if c in df.columns])
    return df.sort_values(["period_end", "code", "rank"]).reset_index(drop=True)


def top10_build(log: Log | None = None) -> None:
    log = log or Log("top10")
    fs = sorted(raw_dir("top10").glob("*.parquet"))
    if not fs:
        log("top10-build：无原始数据")
        return
    df = parse_top10(pd.concat([pd.read_parquet(f) for f in fs], ignore_index=True))
    df.to_parquet(cn_dir() / "top10_free.parquet", index=False)
    log(f"top10_free.parquet {len(df)} 行 {df['code'].nunique()} 只 {df['period_end'].min():%F}~{df['period_end'].max():%F}")


# ---------------------------------------------------------------- 员工持股计划（巨潮公告检索）
CNINFO_URL = "http://www.cninfo.com.cn/new/hisAnnouncement/query"
CNINFO_PDF = "http://static.cninfo.com.cn/"
CNINFO_H = {**UA, "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "Accept": "application/json"}

_ESOP_EXCL = re.compile(r"法律意见|独立董事|独立财务顾问|财务顾问|监事会|职工代表|职工大会|董事会|股东大会|管理办法|管理规则|管理细则|"
                        r"资产管理合同|资管合同|管理合同|审核意见|核查意见|说明|问询|回复|考核|持有人会议|决议|提示性|自查|法律|律师|"
                        r"权益变动|简式|减持|关于.*回购注销|会计|补充|更正|取消|终止|延期|展期|调整|出售|提前|解锁|届满|到期|变更")


def classify_esop_title(t: str) -> str:
    """公告标题分类：draft（草案/预案正文）、draft_summary（摘要）、complete（完成购买/过户）、prep（筹划/停牌复牌）、progress（实施进展）、
    lock_expire（锁定期届满）、term_event（存续期届满/展期）、other。仅依据标题，不读正文。"""
    if "员工持股" not in t and "持股计划" not in t:
        return "other"
    if re.search(r"锁定期.{0,8}(届满|即将届满|将届满|期满)|解锁", t):
        return "lock_expire"
    if re.search(r"存续期.{0,6}(届满|到期|展期|延长)|展期", t):
        return "term_event"
    if re.search(r"(完成|已完成).{0,6}(购买|非交易过户|过户|认购|股票购买|回购股份非交易过户)|购买完成|完成股票购买|非交易过户.{0,6}完成|"
                 r"完成.{0,8}(过户|购买)", t):
        return "complete" if not re.search(r"法律意见|独立财务顾问|核查意见", t) else "other"
    if re.search(r"筹划.{0,12}(员工持股|持股计划)|拟(?:实施|推出|筹划).{0,8}员工持股|停牌|复牌", t):
        return "prep"
    if re.search(r"实施进展|进展公告|购买进展|购买情况|持股情况", t):
        return "progress"
    if re.search(r"(草案|预案)", t) and not re.search(r"法律意见|独立董事|独立财务顾问|财务顾问|监事会|职工代表|职工大会|决议|意见|说明|"
                                                      r"核查|律师|问询|回复|修订|更正|取消|终止", t):
        return "draft_summary" if "摘要" in t else "draft"
    return "other"


def cninfo_query(key: str, start: str, end: str, page: int, log: Log, tries: int = 6, category: str = "") -> dict:
    d = {"pageNum": page, "pageSize": 30, "column": "szse", "tabName": "fulltext", "plate": "", "stock": "",
         "searchkey": key, "secid": "", "category": category, "trade": "", "seDate": f"{start}~{end}", "sortName": "",
         "sortType": "", "isHLtitle": "true"}
    last = ""
    for k in range(tries):
        LIMITER.wait()
        try:
            r = requests.post(CNINFO_URL, data=d, headers=CNINFO_H, timeout=40)
            return r.json()
        except Exception as e:  # noqa: BLE001
            last = f"{type(e).__name__}: {str(e)[:60]}"
        wait = min(60, 3 * 2 ** k)
        log(f"WARN cninfo {key} {start} p{page} {last}，{wait}s 后重试")
        time.sleep(wait)
    raise RuntimeError(f"cninfo {key} {start} p{page} 重试耗尽：{last}")


def _esop_month(a: date, b: date, d: Path, log: Log, key: str = "员工持股计划", category: str = "") -> int:
    tag = f"{a:%Y%m}"
    f = d / f"{tag}.parquet"
    settled = b < date.today() - timedelta(days=45)
    if settled and f.exists():
        return 0
    rows, page = [], 1
    while True:
        j = cninfo_query(key, f"{a:%F}", f"{b:%F}", page, log, category=category)
        anns = j.get("announcements") or []
        rows += anns
        total = int(j.get("totalAnnouncement") or 0)
        if not anns or len(rows) >= total or page >= 60:
            break
        page += 1
    df = pd.DataFrame(rows)
    if len(df) == 0:
        pd.DataFrame(columns=["announcementId"]).to_parquet(f, index=False)
        return 0
    if len(df) < int(j.get("totalAnnouncement") or 0):
        raise RuntimeError(f"cninfo {tag} 行数不符 {len(df)}/{j.get('totalAnnouncement')}")
    keep = ["secCode", "secName", "announcementId", "announcementTitle", "announcementTime", "adjunctUrl",
            "announcementType", "orgId"]
    df = df[[c for c in keep if c in df.columns]]
    tmp = d / f"{tag}.parquet.tmp"
    df.to_parquet(tmp, index=False)
    tmp.rename(f)
    return len(df)


def esop_fetch(start: str = "2014-06-01", workers: int = 2) -> None:
    log = Log("esop")
    d = raw_dir("esop_ann")
    wins = list(_month_chunks_open(date.fromisoformat(start), date.today()))
    t0, tot = time.time(), 0
    fails = []

    def run(w):
        try:
            return _esop_month(w[0], w[1], d, log)
        except Exception as e:  # noqa: BLE001
            log(f"FAIL esop {w[0]}: {e}")
            fails.append(w[0])
            return 0

    with ThreadPoolExecutor(workers) as ex:
        for i, n in enumerate(ex.map(run, wins), 1):
            tot += n
            if i % 12 == 0:
                log(f"esop 进度 {i}/{len(wins)} 新取 {tot} 条 {time.time() - t0:.0f}s")
    log(f"esop 公告检索结束：新取 {tot} 条 失败 {len(fails)} {fails}")
    esop_build(log)


def _month_chunks_open(start: date, end: date):
    y, m = start.year, start.month
    while date(y, m, 1) <= end:
        a = date(y, m, 1)
        b = date(y + (m == 12), m % 12 + 1, 1) - timedelta(days=1)
        yield a, min(b, end)
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


_PLAN_NAME = re.compile(r"((?:19|20)\d{2}\s*年(?:度)?(?:第[一二三四五六七八九十百零\d]+期)?(?:[一-龥“”\"]{0,12}?)员工持股计划|"
                        r"第[一二三四五六七八九十百零\d]+期(?:[一-龥“”\"]{0,12}?)员工持股计划|[“\"][^”\"]{1,12}[”\"]员工持股计划)")


def parse_esop_ann(df: pd.DataFrame) -> pd.DataFrame:
    df = df.drop_duplicates("announcementId").copy()
    df["code"] = df["secCode"].astype(str).str.zfill(6)
    df["title"] = df["announcementTitle"].astype(str).str.replace(r"<[^>]+>", "", regex=True)
    df["ann_date"] = (pd.to_datetime(df["announcementTime"], unit="ms") + pd.Timedelta(8, "h")).dt.normalize()
    df["kind"] = df["title"].map(classify_esop_title)
    df["plan_name"] = df["title"].str.extract(_PLAN_NAME, expand=False)
    df["pdf_url"] = CNINFO_PDF + df["adjunctUrl"].astype(str)
    out = df.rename(columns={"secName": "name", "announcementId": "ann_id"})[
        ["code", "name", "ann_date", "kind", "title", "plan_name", "ann_id", "pdf_url"]]
    return out.sort_values(["ann_date", "code", "ann_id"]).reset_index(drop=True)


def esop_build(log: Log | None = None) -> None:
    log = log or Log("esop")
    fs = sorted(raw_dir("esop_ann").glob("*.parquet"))
    parts = [pd.read_parquet(f) for f in fs]
    parts = [p for p in parts if len(p)]
    if not parts:
        log("esop-build：无数据")
        return
    ann = parse_esop_ann(pd.concat(parts, ignore_index=True))
    ann.to_parquet(cn_dir() / "esop_ann.parquet", index=False)
    vc = ann["kind"].value_counts().to_dict()
    log(f"esop_ann.parquet {len(ann)} 条 {ann['code'].nunique()} 只 {ann['ann_date'].min():%F}~{ann['ann_date'].max():%F} 分类 {vc}")


# 正文解析（可选，需 pypdf：uv run --with pypdf python -m factorlab.sources.cn_disclose esop-parse）
def _num(s: str) -> float:
    return float(s.replace(",", "").replace("，", ""))


def parse_esop_complete_text(t: str) -> dict:
    """完成购买公告正文：累计买入股数、成交金额、成交均价、占总股本比例、锁定期（月）。拿不到的为 NaN。"""
    t = re.sub(r"\s+", "", t)
    out = {"shares": np.nan, "amount": np.nan, "avg_price": np.nan, "pct_total": np.nan, "lock_months": np.nan}
    for pat in (r"(?:取得|获得|受让|过户)[^，。；\d]{0,12}?(?:股份|股票)?数量为([\d,]+(?:\.\d+)?)(万)?股",
                r"(?:共计|累计|合计)[^，。；\d]{0,6}?([\d,]+(?:\.\d+)?)(万)?股",
                r"(?:持有|取得|受让|过户至)[^，。；\d]{0,24}?([\d,]+(?:\.\d+)?)(万)?股",
                r"买入(?:公司|本公司)?(?:股票|股份)[^，。；\d]{0,6}?([\d,]+(?:\.\d+)?)(万)?股"):
        m = re.search(pat, t)
        if m:
            out["shares"] = _num(m.group(1)) * (1e4 if m.group(2) else 1)
            break
    m = re.search(r"成交(?:总)?金额[^，。；\d]{0,6}([\d,]+(?:\.\d+)?)(万)?元", t)
    if m:
        out["amount"] = _num(m.group(1)) * (1e4 if m.group(2) else 1)
    m = re.search(r"(?:成交|购买|买入)?均价[^，。；\d]{0,8}([\d,]+(?:\.\d+)?)】?元", t) or \
        re.search(r"(?:平均|均)(?:成交|购买|买入)?(?:价格|价)[^，。；\d]{0,8}([\d,]+(?:\.\d+)?)】?元", t)
    if m:
        out["avg_price"] = _num(m.group(1))
    m = re.search(r"占(?:公司)?(?:当前)?总股本[^，。；\d]{0,6}([\d.]+)%", t)
    if m:
        out["pct_total"] = float(m.group(1))
    out["lock_months"] = _lock_months(t)
    if np.isnan(out["avg_price"]) and not np.isnan(out["shares"]) and not np.isnan(out["amount"]) and out["shares"] > 0:
        out["avg_price"] = out["amount"] / out["shares"]
    return out


_STOCK_SRC = (("二级市场", r"二级市场[^，。；]{0,12}?(?:购买|买入|购入|竞价|大宗)|竞价交易|大宗交易|集中竞价"), ("回购", r"回购(?:专用证券账户|的股份|股份)|公司回购"),
              ("定增", r"非公开发行|定向发行|认购公司"), ("股东转让", r"受让|协议转让|赠与|控股股东[^。；]{0,12}大宗|大宗[^。；]{0,12}控股股东"))


def stock_source(t: str) -> str | None:
    """正文里出现的股票来源（可多项，逗号分隔）。t 须已去空白。"""
    src = [k for k, pat in _STOCK_SRC if re.search(pat, t)]
    return ",".join(src) or None


_CN_DATE = r"(\d{4})年(\d{1,2})月(\d{1,2})日"


def _lock_months(t: str) -> float:
    """锁定期（月）。依次尝试：「锁定（期）……N 个月」「锁定期为 日期 至 日期」「解锁……满 N 个月」（分期取第一期）。t 须已去空白。"""
    m = re.search(r"锁定(?:期)?[^。；]{0,40}?(\d+)个月", t)
    if m:
        return float(m.group(1))
    m = re.search(r"锁定期(?:为|自)?" + _CN_DATE + r"(?:起)?(?:至|到|－|-|—)" + _CN_DATE, t)
    if m:
        a = date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        b = date(int(m.group(4)), int(m.group(5)), int(m.group(6)))
        return float(round(((b - a).days + 1) / 30.4375))
    m = re.search(r"解锁[^。；]{0,60}?满(\d+)个月", t) or re.search(r"(\d+)个月[^。；]{0,10}(?:后|届满)[^。；]{0,10}解锁", t)
    if m:
        return float(m.group(1))
    return np.nan


def esop_reparse(log: Log | None = None) -> None:
    """用 esop_text/*.json 里留存的正文重新解析（不重下 PDF），再重建 esop_event.parquet。"""
    import json

    log = log or Log("esop-parse")
    ann = pd.read_parquet(cn_dir() / "esop_ann.parquet").set_index("ann_id")
    n = 0
    for f in raw_dir("esop_text").glob("*.json"):
        d = json.loads(f.read_text(encoding="utf-8"))
        txt = d.get("text")
        aid = f.stem
        if not txt or aid not in ann.index.astype(str):
            continue
        kind = ann.loc[ann.index.astype(str) == aid, "kind"].iloc[0]
        if kind == "complete":
            d.update(parse_esop_complete_text(txt), stock_source=stock_source(re.sub(r"\s+", "", txt)))
        else:
            d.update(parse_esop_draft_text(txt))
        f.write_text(json.dumps(d, ensure_ascii=False, default=lambda x: None), encoding="utf-8")
        n += 1
    log(f"esop-reparse 重新解析 {n} 篇")
    esop_plan_build(log)


def parse_esop_draft_text(t: str) -> dict:
    """草案/摘要正文：股票来源、资金来源、锁定期（月）、持有人上限、规模上限（万元）。"""
    t = re.sub(r"\s+", "", t)
    src = [k for k, pat in _STOCK_SRC if re.search(pat, t)]
    fund = []
    for k, pat in (("薪酬", r"合法薪酬"), ("自筹", r"自筹资金|自有资金"), ("借款", r"(?:控股股东|大股东|公司)(?:提供)?借款|融资|杠杆"),
                   ("公司提取", r"(?:提取|计提)[^。；]{0,10}(?:激励基金|奖励基金)|公司[^。；]{0,6}出资")):
        if re.search(pat, t):
            fund.append(k)
    out = {"stock_source": ",".join(src) or None, "fund_source": ",".join(fund) or None,
           "lock_months": np.nan, "max_holders": np.nan, "max_amount_wan": np.nan}
    m = re.search(r"锁定期[^。；]{0,60}?(\d+)个月", t) or re.search(r"(\d+)个月[^。；]{0,20}锁定", t)
    if m:
        out["lock_months"] = float(m.group(1))
    m = re.search(r"参加(?:对象|人数)?[^。；]{0,30}?不超过([\d,]+)人", t) or re.search(r"(?:总人数|持有人)[^。；]{0,12}?不超过([\d,]+)人", t)
    if m:
        out["max_holders"] = _num(m.group(1))
    m = re.search(r"(?:资金总额|规模|筹集资金)[^。；\d]{0,16}?不超过([\d,]+(?:\.\d+)?)(万|亿)?元", t)
    if m:
        out["max_amount_wan"] = _num(m.group(1)) * (1e4 if m.group(2) == "亿" else 1 if m.group(2) == "万" else 1e-4)
    return out


def _pdf_text(url: str, log: Log, max_pages: int = 10) -> str | None:
    import io

    from pypdf import PdfReader

    for k in range(3):
        LIMITER.wait()
        try:
            r = _session().get(url, timeout=60)
            if r.status_code != 200:
                return None
            rd = PdfReader(io.BytesIO(r.content))
            return "\n".join((rd.pages[i].extract_text() or "") for i in range(min(len(rd.pages), max_pages)))
        except Exception as e:  # noqa: BLE001
            time.sleep(3 * 2 ** k)
            last = f"{type(e).__name__}: {str(e)[:50]}"
    log(f"WARN pdf {url} {last}")
    return None


def esop_parse(kinds=("complete", "draft_summary", "draft"), limit: int | None = None, workers: int = 4) -> None:
    """下载并解析公告 PDF 正文（可续传：结果缓存于 raw/disclose/esop_text/{ann_id}.json）。"""
    import json

    log = Log("esop-parse")
    ann = pd.read_parquet(cn_dir() / "esop_ann.parquet")
    ann = ann[ann["kind"].isin(kinds)]
    d = raw_dir("esop_text")
    todo = [r for r in ann.itertuples() if not (d / f"{r.ann_id}.json").exists()]
    if limit:
        todo = todo[:limit]
    log(f"esop-parse 待解析 {len(todo)} 篇（已有 {len(ann) - len(todo)}）")
    t0 = time.time()

    def run(r):
        txt = _pdf_text(r.pdf_url, log)
        if txt is None:
            res = {"ok": False}
        elif r.kind == "complete":
            # 完成公告另记股票来源；正文（≤2 万字）留存，供人工核对解析
            res = {"ok": True, **parse_esop_complete_text(txt), "stock_source": stock_source(re.sub(r"\s+", "", txt)),
                   "text": txt[:20000]}
        else:
            res = {"ok": True, **parse_esop_draft_text(txt), "text": txt[:6000]}
        (d / f"{r.ann_id}.json").write_text(json.dumps(res, ensure_ascii=False, default=lambda x: None), encoding="utf-8")

    with ThreadPoolExecutor(workers) as ex:
        for i, _ in enumerate(ex.map(run, todo), 1):
            if i % 100 == 0:
                log(f"esop-parse 进度 {i}/{len(todo)} {time.time() - t0:.0f}s")
    esop_plan_build(log)


def esop_plan_build(log: Log | None = None) -> pd.DataFrame:
    """公告级 -> 事件表 esop_event.parquet：每条草案 / 完成公告一行，附正文解析字段（若已解析）。"""
    import json

    log = log or Log("esop")
    ann = pd.read_parquet(cn_dir() / "esop_ann.parquet")
    ev = ann[ann["kind"].isin(["draft", "draft_summary", "complete"])].copy()
    d = raw_dir("esop_text")
    rows = []
    for r in ev.itertuples():
        f = d / f"{r.ann_id}.json"
        rows.append(json.loads(f.read_text(encoding="utf-8")) if f.exists() else {})
    ex = pd.DataFrame(rows, index=ev.index)
    ev = pd.concat([ev, ex.reindex(columns=["ok", "shares", "amount", "avg_price", "pct_total", "lock_months",
                                             "stock_source", "fund_source", "max_holders", "max_amount_wan"])], axis=1)
    ev = ev.rename(columns={"ok": "text_parsed"})
    ev.to_parquet(cn_dir() / "esop_event.parquet", index=False)
    log(f"esop_event.parquet {len(ev)} 行（已解析正文 {int(ev['text_parsed'].fillna(False).sum())}）")
    return ev


# ---------------------------------------------------------------- 股权激励预案公告日（巨潮公告检索，补 datacenter 缺失的首次公告日）
def classify_inc_title(t: str) -> str:
    if not re.search(r"激励计划|股票期权|限制性股票|股票增值权", t):
        return "other"
    if re.search(r"法律意见|独立财务顾问|财务顾问|核查意见|监事会|独立董事|董事会|股东大会|审核意见|说明|问询|回复|考核|管理办法|"
                 r"实施考核|激励对象名单|公示|自查|更正|取消|终止|修订说明|提示性", t):
        return "other"
    if "草案" in t or "预案" in t:
        if re.search(r"修订稿|修订版|修订案", t):
            return "draft_revised"
        return "draft_summary" if "摘要" in t else "draft"
    return "other"


def incentive_ann_fetch(start: str = "2005-01-01", workers: int = 2) -> None:
    log = Log("incentive")
    d = raw_dir("inc_ann")
    wins = list(_month_chunks_open(date.fromisoformat(start), date.today()))

    def run(w):
        try:
            return _esop_month(w[0], w[1], d, log, key="激励计划草案", category="category_gqjl_szsh")
        except Exception as e:  # noqa: BLE001
            log(f"FAIL inc_ann {w[0]}: {e}")
            return 0

    with ThreadPoolExecutor(workers) as ex:
        tot = sum(ex.map(run, wins))
    parts = [pd.read_parquet(f) for f in sorted(d.glob("*.parquet"))]
    parts = [p for p in parts if len(p)]
    ann = parse_esop_ann(pd.concat(parts, ignore_index=True))
    ann["kind"] = ann["title"].map(classify_inc_title)
    ann = ann.drop(columns=["plan_name"])
    ann.to_parquet(cn_dir() / "incentive_ann.parquet", index=False)
    log(f"incentive_ann.parquet {len(ann)} 条（新取 {tot}）{ann['code'].nunique()} 只 {ann['ann_date'].min():%F}~{ann['ann_date'].max():%F} "
        f"分类 {ann['kind'].value_counts().to_dict()}")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="cn_disclose")
    sub = ap.add_subparsers(dest="cmd", required=True)
    j = sub.add_parser("jgdy")
    j.add_argument("--is-source", default="both", choices=["1", "0", "both"])
    j.add_argument("--start", default="2011-01-01")
    j.add_argument("--workers", type=int, default=6)
    sub.add_parser("jgdy-build")
    sq = sub.add_parser("seo")
    sq.add_argument("--refresh", action="store_true", help="重新下载（默认复用缓存）")
    sub.add_parser("lift")
    sub.add_parser("incentive-ann")
    sub.add_parser("incentive")
    t = sub.add_parser("top10")
    t.add_argument("--start", default="2003-12-31")
    t.add_argument("--workers", type=int, default=3)
    t.add_argument("--period", help="只取一个报告期（探测用，不 build）")
    sub.add_parser("top10-build")
    e = sub.add_parser("esop")
    e.add_argument("--start", default="2014-06-01")
    sub.add_parser("esop-build")
    sub.add_parser("esop-reparse")
    ep = sub.add_parser("esop-parse")
    ep.add_argument("--limit", type=int)
    ep.add_argument("--workers", type=int, default=4)
    a = ap.parse_args(argv)
    if a.cmd == "jgdy":
        jgdy_fetch(a.is_source, a.start, a.workers)
    elif a.cmd == "jgdy-build":
        jgdy_build()
    elif a.cmd == "seo":
        seo_fetch(a.refresh)
    elif a.cmd == "incentive-ann":
        incentive_ann_fetch()
    elif a.cmd == "lift":
        lift_fetch()
    elif a.cmd == "incentive":
        incentive_fetch()
    elif a.cmd == "top10":
        top10_fetch(a.start, a.workers, a.period)
    elif a.cmd == "top10-build":
        top10_build()
    elif a.cmd == "esop":
        esop_fetch(a.start)
    elif a.cmd == "esop-build":
        esop_build()
    elif a.cmd == "esop-reparse":
        esop_reparse()
    elif a.cmd == "esop-parse":
        esop_parse(limit=a.limit, workers=a.workers)
    return 0


if __name__ == "__main__":
    sys.exit(main())
