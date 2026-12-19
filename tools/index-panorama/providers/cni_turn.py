"""深证成指（399001）、创业板指（399006）本指数换手率：自算 provider。

为什么自算：腾讯、东方财富的 sz399001 / sz399006 量额与换手都是综指口径（深证综指、创业板综），
国证官网日行情只有本指数成交额与成交量，没有换手率（见 reports/cni-turn.md）。

口径（2026-12-05 与原站 Choice TURN 核对：创业板指 2.98%、深证成指 1.91%，逐位一致）：
  换手率(%) = 国证本指数成交量 ÷ 成份股流通股本合计 × 100
  * 本指数成交量：data/store/liquidity_<code>.csv（国证官网日行情 volume，百万股×1e6）
  * 成份股：data/store/cni_members_<code>.csv 逐期名单，自 2016-12-05（与其他 A 股指数换手的 10 年窗口同一起点）。
    历史名单由深交所当前样本股按国证调样公告（定期与临时）逐期倒推，每次调整的生效日用成交量恒等式确定；
    每次刷新再取国证官网当前名单，名单变化时新增一期
  * 流通股本：腾讯个股日K（不复权）成交量(手)×100 ÷ 换手率(%)×100；换手率只有两位小数，取前后、仅向前、
    仅向后三个 5 日窗口中位数中最接近当天原值的一个（降噪，解禁跳变当天切换）；停牌日沿用最近一次估计
  * 校验：每天成份股成交量合计必须与本指数成交量相差不超过 VOL_TOL，否则当天不写（名单错、个股数据缺失都会被拦下）

store：data/store/turn_cni_<code>.csv  date,turn,liq_share,member_vol,vol_check
       data/store/cni_members_<code>.csv  start,codes,source

运行时接口：
  update(code, today, get, volume, store_dir, size, offline) -> notes      每次刷新重算最近 RECOMPUTE_DAYS 个交易日
  backfill(code, get, volume, store_dir, since) -> (rows, notes)           一次性回补（成份股日K各取 BACKFILL_COUNT 条）
  load_turn(path) -> [{date, turn, liq_share, member_vol, vol_check}]
只用标准库。
"""
from __future__ import annotations

import bisect
import csv
import datetime as dt
import json
import os
import statistics
import tempfile
from concurrent.futures import ThreadPoolExecutor
from typing import Callable

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STORE_DIR = os.path.join(HERE, "data", "store")
MEMBERS_URL = "https://www.cnindex.com.cn/sample-detail/detail?indexcode={code6}&dateStr=&pageNum=1&rows={rows}"
MEMBERS_PAGE = "https://www.cnindex.com.cn/module/index-detail.html?act_menu=1&indexCode={code6}"
KLINE_URL = "https://proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get?param={sym},day,,{end},{count},"
SIZES = {"399001.SZ": 500, "399006.SZ": 100}
VOL_TOL = 0.002          # 成份股成交量合计与本指数成交量的最大相对差
HALF_WINDOW = 5          # 流通股本估计：前后各取 5 个有效日的中位数
RECOMPUTE_DAYS = 15      # 每次刷新重算最近 15 个交易日（中位数窗口补齐后数值收敛）
KLINE_COUNT = 45         # 日常刷新每只成份股取 45 条日K（覆盖重算窗口 + 中位数窗口）
BACKFILL_COUNT = 1800    # 回补每页 1800 条（接口只按截止日往前取 N 条、忽略起始日，上限约 2000），不够早时按截止日分页
FETCH_WORKERS = 4        # 成份股日K 并发数（深证成指 500 只：串行约 7 分钟，4 线程约 2 分钟）
TURN_COLS = ["date", "turn", "liq_share", "member_vol", "vol_check"]
METHOD = ("国证本指数成交量 ÷ 成份股流通股本合计 × 100；成份股按国证调样公告逐期还原（2016-12-05 起），"
          "流通股本由腾讯个股日K 成交量÷换手率反推（前后 5 日中位数），逐日校验成份股成交量合计与本指数一致（差 ≤0.2%）才写入")


class FetchError(Exception):
    pass


# ---------------------------------------------------------------------------
# 解析
# ---------------------------------------------------------------------------
def sym_of(code6: str) -> str:
    return ("sh" if code6.startswith(("6", "9")) else "sz") + code6


def parse_kline(payload, sym: str) -> dict[str, tuple[float, float | None]]:
    """newfqkline 不复权日K → {date: (成交量手, 换手率%)}；第 7 列须是对象占位，防列错位。"""
    try:
        obj = json.loads(payload)
    except (ValueError, TypeError) as e:
        raise FetchError(f"{sym} 日K 非 JSON：{e}")
    if not isinstance(obj, dict) or obj.get("code") not in (0, "0", None):
        raise FetchError(f"{sym} 日K 返回异常：{str(obj)[:120]}")
    node = (obj.get("data") or {}).get(sym)
    if not isinstance(node, dict):
        return {}
    out = {}
    for k in node.get("day") or []:
        if not isinstance(k, (list, tuple)) or len(k) < 8 or not isinstance(k[6], dict):
            continue
        try:
            vol = float(k[5])
        except (TypeError, ValueError):
            continue
        try:
            turn = float(k[7])
        except (TypeError, ValueError):
            turn = None
        out[str(k[0])[:10]] = (vol, turn)
    return out


def parse_cni_members(payload, expect: int | None = None) -> tuple[str, list[str]]:
    """国证官网当前样本股 → (名单日期, 排序后的代码)；条数与 expect 不符时报错（分页没取全不能当新名单）。"""
    try:
        obj = json.loads(payload)
        rows = obj["data"]["rows"]
    except (ValueError, TypeError, KeyError) as e:
        raise FetchError(f"国证样本股返回异常：{e}")
    codes = sorted({str(r.get("seccode") or "").strip() for r in rows if r.get("seccode")})
    if expect is not None and len(codes) != expect:
        raise FetchError(f"国证样本股 {len(codes)} 只，应为 {expect} 只")
    dates = sorted({str(r.get("dateStr") or "")[:10] for r in rows if r.get("dateStr")})
    return (dates[-1] if dates else ""), codes


# ---------------------------------------------------------------------------
# 计算
# ---------------------------------------------------------------------------
def float_estimates(k: dict, half_window: int = HALF_WINDOW) -> dict[str, float]:
    """逐日流通股本（股）：成交量(手)×100 ÷ (换手率%/100)，再用邻近有效日降噪。

    换手率只有两位小数，单日反推有舍入误差；限售股解禁时流通股本又会当天跳变。所以对每一天取
    前后、仅向前、仅向后三个窗口（各 half_window 个有效日）的中位数，选最接近当天原值的那个：
    平稳时三者都接近真值，跳变日附近总有一个窗口完全落在当天所在的一侧，单日异常值也会被邻近日拉回。
    """
    est = [(d, v * 100 / (t / 100)) for d, (v, t) in sorted(k.items()) if v and v > 0 and t and t > 0]
    vals = [x for _, x in est]
    h = half_window
    out = {}
    for i, (d, x) in enumerate(est):
        cands = (statistics.median(vals[max(0, i - h): i + h + 1]),
                 statistics.median(vals[max(0, i - h): i + 1]),
                 statistics.median(vals[i: i + h + 1]))
        out[d] = min(cands, key=lambda m: abs(m - x))
    return out


class FloatSeries:
    """按日期取流通股本：当天没有估计时沿用最近一次；早于首个估计时用首个估计。"""

    def __init__(self, est: dict[str, float]):
        self.dates = sorted(est)
        self.est = est

    def on(self, d: str) -> float | None:
        if not self.dates:
            return None
        i = bisect.bisect_right(self.dates, d) - 1
        return self.est[self.dates[max(i, 0)]]


def members_on(periods: list[tuple[str, list[str]]], d: str) -> set[str] | None:
    starts = [s for s, _ in periods]
    i = bisect.bisect_right(starts, d) - 1
    return set(periods[i][1]) if i >= 0 else None


def compute_day(d: str, index_volume: float, members: set[str], klines: dict, floats: dict,
                tol: float = VOL_TOL) -> tuple[dict | None, str | None]:
    """单日换手率；成份股缺流通股本或成交量合计对不上本指数时返回 (None, 原因)。"""
    if not index_volume or index_volume <= 0:
        return None, "本指数成交量缺失"
    liq, missing = 0.0, []
    for c in sorted(members):
        f = floats[c].on(d) if c in floats else None
        if f is None:
            missing.append(c)
        else:
            liq += f
    if missing:
        return None, f"{len(missing)} 只成份股缺流通股本（{', '.join(missing[:5])}）"
    member_vol = sum((klines.get(c) or {}).get(d, (0.0, None))[0] * 100 for c in members)
    check = (index_volume - member_vol) / index_volume
    if abs(check) > tol:
        return None, f"成份股成交量合计与本指数成交量相差 {check:.2%}"
    return {"date": d, "turn": round(index_volume / liq * 100, 4), "liq_share": round(liq),
            "member_vol": round(member_vol), "vol_check": round(check, 6)}, None


# ---------------------------------------------------------------------------
# store
# ---------------------------------------------------------------------------
def turn_path(store_dir: str, code: str) -> str:
    return os.path.join(store_dir, f"turn_cni_{code.replace('.', '_')}.csv")


def members_path(store_dir: str, code: str) -> str:
    return os.path.join(store_dir, f"cni_members_{code.replace('.', '_')}.csv")


def _atomic_write(path: str, rows: list[list]) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), suffix=".tmp")
    with os.fdopen(fd, "w", newline="", encoding="utf-8") as f:
        csv.writer(f, lineterminator="\n").writerows(rows)
    os.replace(tmp, path)


def load_turn(path: str) -> list[dict]:
    if not os.path.exists(path):
        return []
    out = []
    with open(path, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            out.append({"date": r["date"], "turn": float(r["turn"]), "liq_share": float(r["liq_share"]),
                        "member_vol": float(r["member_vol"]), "vol_check": float(r["vol_check"])})
    return out


def write_turn(path: str, rows: list[dict]) -> None:
    _atomic_write(path, [TURN_COLS] + [[r[c] for c in TURN_COLS] for r in sorted(rows, key=lambda r: r["date"])])


def load_members(path: str) -> list[tuple[str, list[str]]]:
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
        return [(r["start"], sorted(r["codes"].split())) for r in csv.DictReader(f)]


def write_members(path: str, periods: list[tuple[str, list[str]]], source: str | list[str] = "") -> None:
    srcs = source if isinstance(source, list) else [source] * len(periods)
    old = {}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            old = {r["start"]: r.get("source", "") for r in csv.DictReader(f)}
    rows = [["start", "codes", "source"]]
    for i, (start, codes) in enumerate(sorted(periods)):
        rows.append([start, " ".join(sorted(codes)), old.get(start) or (srcs[i] if i < len(srcs) else "")])
    _atomic_write(path, rows)


# ---------------------------------------------------------------------------
# 取数与刷新
# ---------------------------------------------------------------------------
def fetch_klines(codes, end: str, get: Callable, count: int, since: str | None = None,
                 workers: int = FETCH_WORKERS) -> tuple[dict, list[str]]:
    """逐只取不复权日K → ({code: {date: (量手, 换手%)}}, 失败代码)；get 须线程安全。

    接口只按截止日往前给 count 条（count 上限约 2000）。给了 since 时按截止日分页往前取，
    直到最早一条不晚于 since，或某页不足 count 条（已到上市首日）。
    """
    def one(c):
        sym = sym_of(c)
        out, stop = {}, end
        try:
            while True:
                page = parse_kline(get(KLINE_URL.format(sym=sym, end=stop, count=count), timeout=30), sym)
                fresh = {d: v for d, v in page.items() if d not in out}
                out.update(fresh)
                if not since or not fresh or len(page) < count or min(page) <= since:
                    return c, out
                stop = (dt.date.fromisoformat(min(page)) - dt.timedelta(days=1)).isoformat()
        except (FetchError, OSError):
            return c, None
    codes = sorted(codes)
    with ThreadPoolExecutor(max_workers=max(1, workers)) as ex:
        got = list(ex.map(one, codes))
    return {c: k for c, k in got if k is not None}, [c for c, k in got if k is None]


def _floats(klines: dict) -> dict:
    return {c: FloatSeries(float_estimates(k)) for c, k in klines.items()}


def update(code: str, today: str, get: Callable, volume: dict[str, float], store_dir: str = STORE_DIR,
           size: int | None = None, offline: bool = False, window: int = RECOMPUTE_DAYS,
           count: int = KLINE_COUNT) -> list[str]:
    """重算最近 window 个交易日并写 store；名单变化时新增一期；任何失败都保留已有数据。"""
    if offline:
        return []
    mpath, tpath = members_path(store_dir, code), turn_path(store_dir, code)
    periods = load_members(mpath)
    if not periods:
        return [f"{code} 缺成份股名单文件，换手率未更新"]
    size = size or SIZES.get(code)
    code6 = code.split(".")[0]
    notes: list[str] = []
    days = [d for d in sorted(volume) if d <= today and d >= periods[0][0]][-window:]
    if not days:
        return notes
    current = None
    try:
        current = parse_cni_members(get(MEMBERS_URL.format(code6=code6, rows=(size or 500) + 50), timeout=30), expect=size)
    except (FetchError, OSError) as e:
        notes.append(f"国证当前样本股获取失败，沿用已有名单：{e}")
    need = set().union(*[members_on(periods, d) or set() for d in days]) | set(current[1] if current else [])
    klines, failed = fetch_klines(need, today, get, count)
    floats = _floats(klines)
    if current and current[1] != periods[-1][1]:
        new = set(current[1])
        start = next((d for d in days if d > periods[-1][0]
                      and compute_day(d, volume[d], new, klines, floats)[0] is not None), None)
        if start:
            periods.append((start, current[1]))
            write_members(mpath, periods, source=f"国证官网当前样本股（{current[0]}）")
            notes.append(f"成份股名单变化：自 {start} 起采用国证官网 {current[0]} 名单")
        else:
            notes.append(f"国证名单（{current[0]}）与已有名单不同，但最近 {len(days)} 个交易日成交量都对不上，未采用")
    stored = {r["date"]: r for r in load_turn(tpath)}
    fails = []
    for d in days:
        row, why = compute_day(d, volume[d], members_on(periods, d), klines, floats)
        if row:
            stored[d] = row
        else:
            fails.append(f"{d} {why}")
    if failed:
        notes.append(f"{len(failed)} 只成份股日K获取失败（{', '.join(failed[:5])}）")
    if fails:
        notes.append(f"{len(fails)} 个交易日未写入，保留已有数据：{'；'.join(fails[-3:])}")
    if stored:
        write_turn(tpath, list(stored.values()))
    return notes


def backfill(code: str, get: Callable, volume: dict[str, float], store_dir: str = STORE_DIR,
             since: str | None = None, today: str | None = None) -> tuple[list[dict], list[str]]:
    """一次性回补：名单文件覆盖的全部交易日；校验不过的日子不写并列出。"""
    periods = load_members(members_path(store_dir, code))
    if not periods:
        raise FetchError(f"{code} 缺成份股名单文件")
    since = max(since or periods[0][0], periods[0][0])
    days = [d for d in sorted(volume) if d >= since and (today is None or d <= today)]
    allc = set().union(*[set(c) for _, c in periods])
    # 往前多取一个月，供起点附近的流通股本中位数窗口使用
    first = (dt.date.fromisoformat(days[0]) - dt.timedelta(days=31)).isoformat()
    klines, failed = fetch_klines(allc, today or days[-1], get, BACKFILL_COUNT, since=first)
    floats = _floats(klines)
    rows, fails = [], []
    for d in days:
        row, why = compute_day(d, volume[d], members_on(periods, d), klines, floats)
        (rows.append(row) if row else fails.append(f"{d} {why}"))
    notes = ([f"{len(failed)} 只日K获取失败：{', '.join(failed[:10])}"] if failed else []) + fails
    return rows, notes
