"""A 股资金/筹码类数据下载：股东户数、龙虎榜、5 分钟 K 线（baostock）。只做数据，不含任何收益分析。

用法（research-py 下）：
  uv run python -m factorlab.sources.cn_flow gdhs [--limit N]
  uv run python -m factorlab.sources.cn_flow lhb
  uv run python -m factorlab.sources.cn_flow min5-probe
  uv run python -m factorlab.sources.cn_flow min5 [--start 2019-01-02] [--limit N] [--shard i/n] [--codes a,b]

各部分均可续传：
- gdhs：原始返回逐只缓存于 cn/raw/flow/gdhs/{code}.parquet（空结果写 .empty，失败只记日志、下次重试）。
- lhb：原始返回按月缓存于 cn/raw/flow/lhb_*/{YYYYMM}.parquet（当月与上月不缓存，保证补齐）。
- min5：cn/min5/{code}.parquet 存在即跳过（先写临时文件再改名，不会留下半截文件）。
日志写 factor-data/cn-flow-*.log。接口只用东方财富 datacenter（不碰 push2）与 baostock。

接口自带的「上榜后 N 日」收益列一律丢弃（含未来信息）。股东户数的「区间涨跌幅」同样丢弃。
"""

from __future__ import annotations

import argparse
import sys
import time
from datetime import date, datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

from .. import store

MARKET = "cn"

GDHS_COLS = {
    "股东户数统计截止日": "end_date",
    "股东户数-本次": "holders",
    "股东户数-上次": "holders_prev",
    "股东户数-增减": "holders_chg",
    "股东户数-增减比例": "holders_chg_pct",
    "户均持股市值": "avg_hold_mcap",
    "户均持股数量": "avg_hold_shares",
    "总市值": "total_mcap",
    "总股本": "total_shares",
    "股本变动": "share_chg",
    "股本变动原因": "share_chg_reason",
    "股东户数公告日期": "ann_date",
    "代码": "code",
    "名称": "name",
}  # 「区间涨跌幅」有意丢弃

LHB_DETAIL_COLS = {
    "序号": "seq", "代码": "code", "名称": "name", "上榜日": "list_date", "解读": "interpretation",
    "收盘价": "close", "涨跌幅": "pct_chg", "龙虎榜净买额": "lhb_net_buy", "龙虎榜买入额": "lhb_buy",
    "龙虎榜卖出额": "lhb_sell", "龙虎榜成交额": "lhb_turnover", "市场总成交额": "mkt_turnover",
    "净买额占总成交比": "net_buy_ratio", "成交额占总成交比": "turnover_ratio", "换手率": "turnover_rate",
    "流通市值": "float_mcap", "上榜原因": "reason",
}
LHB_DETAIL_DROP = ["上榜后1日", "上榜后2日", "上榜后5日", "上榜后10日"]

LHB_INST_COLS = {
    "序号": "seq", "代码": "code", "名称": "name", "收盘价": "close", "涨跌幅": "pct_chg",
    "买方机构数": "n_buy_inst", "卖方机构数": "n_sell_inst", "机构买入总额": "inst_buy",
    "机构卖出总额": "inst_sell", "机构买入净额": "inst_net_buy", "市场总成交额": "mkt_turnover",
    "机构净买额占总成交额比": "inst_net_buy_ratio", "换手率": "turnover_rate", "流通市值": "float_mcap",
    "上榜原因": "reason", "上榜日期": "list_date",
}


def cn_dir() -> Path:
    return store.market_dir(MARKET)


def raw_dir(sub: str) -> Path:
    d = cn_dir() / "raw" / "flow" / sub
    d.mkdir(parents=True, exist_ok=True)
    return d


class Log:
    def __init__(self, name: str):
        self.path = store.root() / f"cn-flow-{name}.log"
        self.path.parent.mkdir(parents=True, exist_ok=True)

    def __call__(self, msg: str) -> None:
        line = f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
        print(line, flush=True)
        with open(self.path, "a", encoding="utf-8") as f:
            f.write(line + "\n")


def _call_with_retry(fn, log: Log, what: str, tries: int = 5, empty_excs=(TypeError, KeyError, ValueError)):
    """调用 akshare；空结果（akshare 常以 TypeError 表示）返回 None；其他异常指数退避后重试。"""
    for k in range(tries):
        try:
            return fn()
        except empty_excs:
            return None
        except Exception as e:  # 网络/限流
            wait = min(120, 5 * 2 ** k)
            log(f"WARN {what} 失败({type(e).__name__}: {str(e)[:80]})，{wait}s 后重试 {k + 1}/{tries}")
            time.sleep(wait)
    raise RuntimeError(f"{what} 重试耗尽")


def trading_days() -> pd.DatetimeIndex:
    p = pd.read_parquet(cn_dir() / "prices.parquet", columns=["date"])
    return pd.DatetimeIndex(sorted(pd.to_datetime(p["date"]).unique()))


# ---------------------------------------------------------------- 股东户数
def gdhs_fetch(limit: int | None = None, shard: str | None = None, sleep: float = 0.3) -> None:
    import akshare as ak

    log = Log("gdhs" + (f"-{shard.replace('/', 'of')}" if shard else ""))
    sec = pd.read_parquet(cn_dir() / "securities.parquet")
    all_codes = sec["code"].astype(str).tolist()
    if limit:
        all_codes = all_codes[:limit]
    codes = all_codes
    if shard:
        si, sn = map(int, shard.split("/"))
        codes = [c for k, c in enumerate(all_codes) if k % sn == si]
    d = raw_dir("gdhs")
    failed, n_empty, n_ok, t0 = [], 0, 0, time.time()
    for i, c in enumerate(codes, 1):
        f, fe = d / f"{c}.parquet", d / f"{c}.empty"
        if f.exists() or fe.exists():
            continue
        try:
            df = _call_with_retry(lambda: ak.stock_zh_a_gdhs_detail_em(symbol=c), log, f"gdhs {c}")
        except RuntimeError as e:
            failed.append(c)
            log(f"FAIL {c}: {e}")
            continue
        if df is None or len(df) == 0:
            fe.touch()
            n_empty += 1
        else:
            df.to_parquet(f, index=False)
            n_ok += 1
        if i % 100 == 0:
            log(f"gdhs 进度 {i}/{len(codes)} 新取成功 {n_ok} 空 {n_empty} 失败 {len(failed)} 用时 {time.time() - t0:.0f}s")
        time.sleep(sleep)
    log(f"gdhs 抓取结束：新取成功 {n_ok} 空 {n_empty} 失败 {len(failed)}")
    if not shard:
        gdhs_build(all_codes, log)


def gdhs_build_all() -> None:
    sec = pd.read_parquet(cn_dir() / "securities.parquet")
    gdhs_build(sec["code"].astype(str).tolist(), Log("gdhs"))


def gdhs_build(codes: list[str], log: Log) -> pd.DataFrame:
    d = raw_dir("gdhs")
    parts = []
    n_empty = n_missing = 0
    missing = []
    for c in codes:
        f = d / f"{c}.parquet"
        if f.exists():
            parts.append(pd.read_parquet(f))
        elif (d / f"{c}.empty").exists():
            n_empty += 1
        else:
            n_missing += 1
            missing.append(c)
    df = pd.concat(parts, ignore_index=True).rename(columns=GDHS_COLS)
    df = df[[c for c in GDHS_COLS.values() if c in df.columns]]
    df["code"] = df["code"].astype(str).str.zfill(6)
    df["end_date"] = pd.to_datetime(df["end_date"], errors="coerce")
    df["ann_date"] = pd.to_datetime(df["ann_date"], errors="coerce")
    for c in ["holders", "holders_prev", "holders_chg", "total_shares", "share_chg"]:
        df[c] = pd.to_numeric(df[c], errors="coerce")
    for c in ["holders_chg_pct", "avg_hold_mcap", "avg_hold_shares", "total_mcap"]:
        df[c] = pd.to_numeric(df[c], errors="coerce")
    days = trading_days()
    idx = days.searchsorted(df["ann_date"].values, side="right")  # 公告日之后的第一个交易日
    ok = df["ann_date"].notna().values & (idx < len(days))
    avail = pd.Series(pd.NaT, index=df.index, dtype="datetime64[ns]")
    avail[ok] = days[idx[ok]]
    df["avail_date"] = avail
    df["ann_missing"] = df["ann_date"].isna()
    df["avail_beyond_calendar"] = df["ann_date"].notna() & ~ok  # 公告日晚于日历末日，avail_date 暂缺
    df["ann_before_end"] = df["ann_date"] < df["end_date"]  # 接口口径异常：公告日早于统计截止日
    df = df.sort_values(["code", "end_date"]).reset_index(drop=True)
    df.to_parquet(cn_dir() / "gdhs.parquet", index=False)
    log(f"gdhs.parquet 写入：{len(df)} 行 {df['code'].nunique()} 只 end_date {df['end_date'].min():%F}~{df['end_date'].max():%F} "
        f"ann_date {df['ann_date'].min():%F}~{df['ann_date'].max():%F} 公告日缺失 {int(df['ann_missing'].sum())} 行 "
        f"接口空 {n_empty} 只 未取到 {n_missing} 只")
    if missing:
        (store.root() / "cn-flow-gdhs-missing.txt").write_text("\n".join(missing))
    return df


# ---------------------------------------------------------------- 龙虎榜
def _month_chunks(start: date, end: date):
    y, m = start.year, start.month
    while date(y, m, 1) <= end:
        a = date(y, m, 1)
        b = (date(y + (m == 12), m % 12 + 1, 1)) - timedelta(days=1)
        yield a, min(b, end)
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def lhb_fetch(start: str = "2003-01-01", sleep: float = 0.5) -> None:
    import akshare as ak

    log = Log("lhb")
    today = date.today()
    specs = [
        ("detail", ak.stock_lhb_detail_em, LHB_DETAIL_COLS, LHB_DETAIL_DROP, "lhb_detail", "list_date"),
        ("inst", ak.stock_lhb_jgmmtj_em, LHB_INST_COLS, [], "lhb_inst", "list_date"),
    ]
    for name, fn, cols, drop, out, dcol in specs:
        d = raw_dir(f"lhb_{name}")
        parts = []
        t0 = time.time()
        for a, b in _month_chunks(date.fromisoformat(start), today):
            tag = f"{a:%Y%m}"
            f = d / f"{tag}.parquet"
            fe = d / f"{tag}.empty"
            settled = b < today - timedelta(days=40)  # 近两个月反复重取
            if settled and f.exists():
                parts.append(pd.read_parquet(f))
                continue
            if settled and fe.exists():
                continue
            df = _call_with_retry(lambda: fn(start_date=f"{a:%Y%m%d}", end_date=f"{b:%Y%m%d}"), log, f"lhb_{name} {tag}")
            if df is None or len(df) == 0:
                if settled:
                    fe.touch()
                continue
            df = df.drop(columns=[c for c in df.columns if c in drop or "上榜后" in c])
            df.to_parquet(f, index=False)
            parts.append(df)
            if a.month == 1:
                log(f"lhb_{name} {tag} 行数 {len(df)}（累计 {sum(map(len, parts))}，{time.time() - t0:.0f}s）")
            time.sleep(sleep)
        df = pd.concat(parts, ignore_index=True).rename(columns=cols)
        df["code"] = df["code"].astype(str).str.zfill(6)
        df[dcol] = pd.to_datetime(df[dcol])
        for c in df.columns:
            if c not in ("code", "name", "interpretation", "reason", dcol):
                df[c] = pd.to_numeric(df[c], errors="coerce")
        df = df.drop(columns=["seq"]).drop_duplicates()
        df = df.sort_values([dcol, "code", "reason"]).reset_index(drop=True)
        df.to_parquet(cn_dir() / f"{out}.parquet", index=False)
        log(f"{out}.parquet 写入：{len(df)} 行 {df['code'].nunique()} 只 {dcol} {df[dcol].min():%F}~{df[dcol].max():%F}")
    (cn_dir() / "lhb_columns.txt").write_text(
        "# lhb_detail.parquet（stock_lhb_detail_em）\n"
        + "\n".join(f"{v}\t{k}" for k, v in LHB_DETAIL_COLS.items() if k != "序号")
        + "\n# 已丢弃：" + "、".join(LHB_DETAIL_DROP) + "\n\n# lhb_inst.parquet（stock_lhb_jgmmtj_em）\n"
        + "\n".join(f"{v}\t{k}" for k, v in LHB_INST_COLS.items() if k != "序号") + "\n",
        encoding="utf-8",
    )


# ---------------------------------------------------------------- 5 分钟线
def _bs_query(bs, bc: str, a: str, b: str) -> pd.DataFrame:
    rs = bs.query_history_k_data_plus(
        bc, "date,time,open,high,low,close,volume,amount", start_date=a, end_date=b,
        frequency="5", adjustflag="3",
    )
    if rs.error_code != "0":
        raise RuntimeError(f"baostock {bc} {rs.error_code} {rs.error_msg}")
    rows = []
    while rs.next():
        rows.append(rs.get_row_data())
    return pd.DataFrame(rows, columns=rs.fields)


def _bs_login(log: Log):
    import baostock as bs

    for k in range(10):
        r = bs.login()
        if r.error_code == "0":
            return bs
        wait = min(120, 5 * 2 ** k)
        log(f"WARN baostock 登录失败 {r.error_msg.strip()[:40]}，{wait}s 后重试 {k + 1}/10")
        time.sleep(wait)
    raise RuntimeError("baostock 登录失败（重试耗尽）")


def min5_probe() -> None:
    """二分找 baostock 5 分钟线最早可得日期（多只股票确认）。"""
    log = Log("min5")
    bs = _bs_login(log)
    probes = ["sh.600519", "sh.600036", "sz.000001", "sz.000002"]

    def has(bc: str, d: date) -> bool:
        # 该日起 7 天内是否有数据（避开周末/假日）
        return len(_bs_query(bs, bc, f"{d:%F}", f"{d + timedelta(days=6):%F}")) > 0

    for bc in probes:
        lo, hi = date(2016, 1, 4), date(2020, 1, 3)  # lo 无, hi 有
        assert not has(bc, lo) and has(bc, hi), f"{bc} 端点假设不成立"
        while (hi - lo).days > 1:
            mid = lo + (hi - lo) // 2
            if has(bc, mid):
                hi = mid
            else:
                lo = mid
        first = _bs_query(bs, bc, f"{hi:%F}", f"{hi + timedelta(days=6):%F}")["date"].min()
        log(f"probe {bc} 最早有数据的窗口起点 {hi}，首个日期 {first}（窗口起点前一天 {lo} 无数据）")
        # 检查之前几天确实无数据，防止单调性假设失效
        miss = [d for d in range(1, 40) if has(bc, lo - timedelta(days=d * 7))]
        log(f"probe {bc} 之前 39 周内仍有数据的窗口数：{len(miss)}")
    bs.logout()


def min5_fetch(start: str, limit: int | None, shard: str | None, codes_arg: str | None, sleep: float = 0.0) -> None:
    import pyarrow as pa
    import pyarrow.parquet as pq

    tag = f"min5-{shard.replace('/', 'of')}" if shard else "min5"
    log = Log(tag)
    sec = pd.read_parquet(cn_dir() / "securities.parquet")
    sec["code"] = sec["code"].astype(str)
    skipped_bse = sec[~sec["exchange"].isin(["SSE", "SZSE"])]
    sec = sec[sec["exchange"].isin(["SSE", "SZSE"])].sort_values("code")
    if codes_arg:
        sec = sec[sec["code"].isin(codes_arg.split(","))]
    if shard:
        i, n = map(int, shard.split("/"))
        sec = sec[(np.arange(len(sec)) % n) == i]
    if limit:
        sec = sec.iloc[:limit]
    out = cn_dir() / "min5"
    out.mkdir(exist_ok=True)
    log(f"min5 开始：目标 {len(sec)} 只（北交所跳过 {len(skipped_bse)} 只），起始 {start}")
    bs = _bs_login(log)
    end = f"{date.today():%F}"
    t0, n_new, n_empty, bytes_new, failed = time.time(), 0, 0, 0, []
    todo = [r for r in sec.itertuples() if not (out / f"{r.code}.parquet").exists() and not (out / f"{r.code}.empty").exists()]
    log(f"待取 {len(todo)} 只（已存在 {len(sec) - len(todo)}）")
    for k, r in enumerate(todo, 1):
        a = start
        if pd.notna(r.list_date):
            a = max(start, f"{pd.Timestamp(r.list_date):%F}")
        bc = ("sh." if r.exchange == "SSE" else "sz.") + r.code
        df = None
        for attempt in range(4):
            try:
                df = _bs_query(bs, bc, a, end)
                break
            except Exception as e:
                log(f"WARN {bc} {type(e).__name__}: {str(e)[:80]}，重连重试 {attempt + 1}/4")
                time.sleep(5 * 2 ** attempt)
                try:
                    import baostock

                    baostock.logout()
                    bs = _bs_login(log)
                except Exception:
                    pass
        if df is None:
            failed.append(r.code)
            log(f"FAIL {bc}")
            continue
        if len(df) == 0:
            (out / f"{r.code}.empty").touch()
            n_empty += 1
        else:
            t = df["time"].astype(str)
            bar = (t.str[8:10].astype(int) * 60 + t.str[10:12].astype(int)).astype("int16")  # 5 分钟线结束时刻的分钟序号 = HH*60+MM
            o = pd.DataFrame({
                "date": pd.to_datetime(df["date"]).dt.date,
                "bar": bar,
                **{c: pd.to_numeric(df[c], errors="coerce").astype("float32") for c in ["open", "high", "low", "close"]},
                "volume": pd.to_numeric(df["volume"], errors="coerce").fillna(0).astype("int64"),
                "amount": pd.to_numeric(df["amount"], errors="coerce").astype("float64"),
            })
            tmp = out / f"{r.code}.parquet.tmp"
            pq.write_table(pa.Table.from_pandas(o, preserve_index=False), tmp, compression="zstd")
            bytes_new += tmp.stat().st_size
            tmp.rename(out / f"{r.code}.parquet")
            n_new += 1
        if k % 25 == 0 or k == len(todo):
            el = time.time() - t0
            eta = el / k * (len(todo) - k)
            log(f"min5 进度 {k}/{len(todo)} 新写 {n_new} 空 {n_empty} 失败 {len(failed)} 用时 {el:.0f}s "
                f"剩余约 {eta / 60:.0f} 分钟 本次磁盘 {bytes_new / 1e6:.0f}MB 预计总 {bytes_new / max(n_new, 1) * len(todo) / 1e9:.2f}GB")
        if sleep:
            time.sleep(sleep)
    import baostock

    baostock.logout()
    log(f"min5 结束：新写 {n_new} 空 {n_empty} 失败 {len(failed)} {failed[:20]}")
    if failed:
        (store.root() / f"cn-flow-{tag}-failed.txt").write_text("\n".join(failed))


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="cn_flow")
    sub = ap.add_subparsers(dest="cmd", required=True)
    g = sub.add_parser("gdhs")
    g.add_argument("--limit", type=int)
    g.add_argument("--shard")
    sub.add_parser("gdhs-build")
    sub.add_parser("lhb").add_argument("--start", default="2003-01-01")
    sub.add_parser("min5-probe")
    m = sub.add_parser("min5")
    m.add_argument("--start", default="2020-01-01")
    m.add_argument("--limit", type=int)
    m.add_argument("--shard")
    m.add_argument("--codes")
    a = ap.parse_args(argv)
    if a.cmd == "gdhs":
        gdhs_fetch(a.limit, a.shard)
    elif a.cmd == "gdhs-build":
        gdhs_build_all()
    elif a.cmd == "lhb":
        lhb_fetch(a.start)
    elif a.cmd == "min5-probe":
        min5_probe()
    elif a.cmd == "min5":
        min5_fetch(a.start, a.limit, a.shard, a.codes)
    return 0


if __name__ == "__main__":
    sys.exit(main())
