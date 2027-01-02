"""2026Q4 锁箱候选的前推记账（A 股 L-038 + L-043，港股 L-045）与批内 Holm 三档判定。

CLI::

    uv run python -m factorlab.forward run --market {cn,hk} [--dry-run] [--out PATH] [--prereg H]
    uv run python -m factorlab.forward status --market {cn,hk} [--out PATH]
    uv run python -m factorlab.forward holm --market cn --batch BATCH
           [--mean cn_sue=.. --mean cn_sur=..]   # 可选覆盖；默认读 confirm 登记簿
           [--p cn_sue=..]              # K1/K2 默认 p_tmu，K3 从等权 NW t 换算

设计：
- 候选身份（源码/参数/配置哈希 + 判定口径 + 预注册提交）冻结在本文件，与各预注册逐位一致：
  A 股 K1–K3 = CANDIDATES（PREREG.md，提交 001087bd），K4 = CN_K4（PREREG-L043.md，提交 24ce2039）；
  港股 H1 = HK_CANDIDATES（PREREG-L045-hk.md，提交 6dc801f9）。
  运行时用 candidate_spec 核对本市场全部前推候选，任何一个不一致整次拒绝。
- 每个候选按自己的预注册提交调用 evaluate_factor(mode='forward')（--prereg 只给测试覆盖用）。
- A 股记到 forward.json，港股记到 forward-hk.json；两份文件的 market 字段不同，写错文件拒绝。
- 统计复用 evaluate_factor(..., mode='forward')；从锁箱结束的次月开始，连续记录已结束的月份。
- forward.json 已写入的月份冻结：再次运行若旧行被改写则失败（frozen_violations）。
- 撤下：累计期数 ≥ 24 且累计 NW t < −1（三份预注册「连续 24 个月 t < −1」的唯一解释见
  docs/research/factorlab-confirm-2026Q4/CLARIFY-1.md，manager 2026-11-28 裁定）。
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date, datetime, timezone
from math import isclose, isfinite
from numbers import Real
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.special import ndtr

from .evaluate import NoCompletedForwardPeriod, candidate_spec, evaluate_factor, nw_tstat
from .guard import Lockbox, TrialLedger, confirm_passes, holm, trial_key

REPO = Path(__file__).resolve().parents[2]
DEFAULT_OUT = REPO / "docs/research/factorlab-confirm-2026Q4/forward.json"
HK_STATUS_OUT = DEFAULT_OUT.with_name("forward-hk.json")   # 港股前推记账文件（L-045）
PREREG_COMMIT = "001087bd"   # L-038（K1–K3）
PREREG_L043 = "24ce2039"     # L-043（K4 cn_multi4）
PREREG_L045 = "6dc801f9"     # L-045（H1 hk_vqs52）
PREREG_BATCH = "2026Q4-cn"
WITHDRAW_MIN_PERIODS = 24
WITHDRAW_T = -1.0

# 与 docs/research/factorlab-confirm-2026Q4/PREREG.md 冻结值一致（小数，非百分数）
CANDIDATES: list[dict] = [
    {
        "id": "K1",
        "factor": "cn_sue",
        "prereg": PREREG_COMMIT,
        "metric": "tmu_cap",
        "source_hash": "5e60044b630a",
        "params_hash": "2f0d6888b739",
        "config_hash": "efc06e526d76",
        "half_m_star": 0.00137,   # +0.137%/月
        "m_star": 0.00274,
    },
    {
        "id": "K2",
        "factor": "cn_sur",
        "prereg": PREREG_COMMIT,
        "metric": "tmu_cap",
        "source_hash": "e4013d23f458",
        "params_hash": "8f32cce74a31",
        "config_hash": "efc06e526d76",
        "half_m_star": 0.00153,
        "m_star": 0.00306,
    },
    {
        "id": "K3",
        "factor": "turnover_vol_20d",
        "prereg": PREREG_COMMIT,
        "metric": "tmu_ew",
        "source_hash": "864ea3375908",
        "params_hash": "ba71e90221ca",
        "config_hash": "97643c4fdcb6",
        "half_m_star": 0.00226,
        "m_star": 0.00451,
    },
]

# L-043 补充预注册（PREREG-L043.md，并入 2026Q4 批次）。前推与 K1–K3 同记 forward.json；
# L-038 的 Holm 调用仍只用 CANDIDATES（批内 3 个），K4 的 4 个族在确认时另算，不在这里。
CN_K4 = {
    "id": "K4",
    "factor": "cn_multi4",
    "prereg": PREREG_L043,
    "metric": "tmu_ew",
    "source_hash": "005c85c7cbcc",
    "params_hash": "8181f7de3f67",
    "config_hash": "efc06e526d76",
    "half_m_star": 0.00305,   # +0.305%/月
    "m_star": 0.00611,
}
CN_STATUS_EXTRA = CN_K4          # 兼容旧名
CN_FORWARD_EXTRA = [CN_K4]       # A 股前推在 CANDIDATES 之外追加的候选

# L-045 港股（PREREG-L045-hk.md）
HK_CANDIDATES = [
    {
        "id": "H1",
        "factor": "hk_vqs52",
        "prereg": PREREG_L045,
        "metric": "tmu_ew",
        "source_hash": "7663e476652b",
        "params_hash": "7a42a11f2fa5",
        "config_hash": "14a984b84f02",
        "half_m_star": 0.00268,   # +0.268%/月
        "m_star": 0.00536,
    },
]
HK_STATUS_CANDIDATES = HK_CANDIDATES   # 兼容旧名
MARKET_PREREG = {"cn": PREREG_COMMIT, "hk": PREREG_L045}


def forward_candidates(market: str) -> list[dict]:
    """本市场全部前推候选（调用时读模块变量，便于测试替换）。"""
    if market == "cn":
        return [*CANDIDATES, *CN_FORWARD_EXTRA]
    if market == "hk":
        return list(HK_STATUS_CANDIDATES)
    raise SystemExit(f"市场 {market!r} 没有冻结的前推候选（只有 cn、hk）")


def default_out(market: str) -> Path:
    if market == "cn":
        return DEFAULT_OUT
    if market == "hk":
        return HK_STATUS_OUT
    raise SystemExit(f"市场 {market!r} 没有前推记账文件（只有 cn、hk）")

RULE_TEXT = (f"前推区（锁箱 end 之后）按月冻结；累计 ≥{WITHDRAW_MIN_PERIODS} 期且 NW t < {WITHDRAW_T} 撤下"
             "（口径见 CLARIFY-1.md）")

TIER_PASS = "通过"
TIER_WEAK = "方向一致、证据不足"
TIER_FAIL = "不通过"


# ---------------------------------------------------------------- 哈希核对
def verify_frozen(market: str = "cn", candidates: list[dict] | None = None) -> list[str]:
    """当前代码的 candidate_spec 与冻结哈希不一致时返回错误信息列表（空 = 全部 OK）。"""
    errs = []
    for c in (candidates if candidates is not None else forward_candidates(market)):
        got = candidate_spec(market, c["factor"])
        for k in ("source_hash", "params_hash", "config_hash"):
            if got.get(k) != c[k]:
                errs.append(
                    f"{c['factor']}: {k} 当前={got.get(k)!r} 冻结={c[k]!r}（拒绝前推，先对齐代码与 PREREG）"
                )
    return errs


# ---------------------------------------------------------------- 撤下与月度行
def withdraw_triggered(n_periods: int, nw_t: float | None) -> bool:
    """连续前推满 24 期且累计 NW t < −1 → 撤下。"""
    if n_periods < WITHDRAW_MIN_PERIODS:
        return False
    if nw_t is None or not np.isfinite(nw_t):
        return False
    return bool(nw_t < WITHDRAW_T)


def month_key(ts) -> str:
    t = pd.Timestamp(ts)
    return f"{t.year:04d}-{t.month:02d}"


def _next_month(month: str) -> str:
    return str(pd.Period(month, freq="M") + 1)


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


# 与判定口径对应的两腿列（evaluate.quantile_analysis：tmu_x = top_x − univ_x）
LEG_COLUMNS = {"tmu_cap": ("top_cap", "univ_cap"), "tmu_ew": ("top_ew", "univ_ew")}
LEG_TOL = 1e-9


def legs_for_metric(res, metric: str) -> pd.DataFrame | None:
    """取判定口径对应的两腿真实月收益（top = 前 20% 组合，univ = 股票池）。

    只读 EvalResult.series 里已有的 top_*/univ_* 列，不重算；缺列返回 None。
    两腿之差须与判定口径 ret 一致（容差 1e-9），不一致的月份不返回。
    """
    cols = LEG_COLUMNS.get(metric)
    s = getattr(res, "series", None)
    if cols is None or s is None or any(c not in s.columns for c in cols) or metric not in s.columns:
        return None
    legs = pd.DataFrame({"top": s[cols[0]], "univ": s[cols[1]]})
    ok = np.isfinite(legs["top"]) & np.isfinite(legs["univ"]) & ((legs["top"] - legs["univ"] - s[metric]).abs() <= LEG_TOL)
    return legs[ok]


def _cumulative_stats(returns: list[float]) -> tuple[float, float | None]:
    mean = float(np.mean(returns))
    if not isfinite(mean):
        raise ValueError("累计均值无效，拒绝追加")
    t = nw_tstat(returns)
    return mean, float(t) if isfinite(t) else None


def _finite_return(value) -> bool:
    return isinstance(value, Real) and not isinstance(value, bool) and isfinite(value)


def _matches_stat(value, expected: float | None) -> bool:
    if expected is None:
        return value is None
    return _finite_return(value) and isclose(value, expected, rel_tol=1e-9, abs_tol=1e-12)


def _frozen_returns(rows: list[dict], first_month: str | None,
                    before_month: str | None) -> tuple[set[str], list[float]]:
    months = set()
    returns = []
    last_month = ""
    expected = first_month
    for n, row in enumerate(rows, start=1):
        try:
            period_end = date.fromisoformat(row["period_end"]).isoformat()
        except (KeyError, ValueError, TypeError) as e:
            raise ValueError(f"冻结行第 {n} 期的 period_end 无效，拒绝追加") from e
        month = row.get("month")
        if row["period_end"] != period_end or month != period_end[:7]:
            raise ValueError(f"冻结行第 {n} 期的月份与期末不一致，拒绝追加")
        if month in months:
            raise ValueError(f"冻结历史含重复月份 {month}，拒绝追加")
        if month < last_month:
            raise ValueError(f"冻结历史月份顺序错误：{month} 早于 {last_month}，拒绝追加")
        if expected is not None and month != expected:
            raise ValueError(f"冻结历史月份不连续：应为 {expected}，实际 {month}，拒绝追加")
        if before_month is not None and month >= before_month:
            raise ValueError(f"冻结历史含未结束月份 {month}，拒绝追加")
        if not _finite_return(row.get("ret")):
            raise ValueError(f"冻结行 {month} 的 ret 无效，拒绝追加")
        if type(row.get("n_periods")) is not int or row["n_periods"] != n:
            raise ValueError(f"冻结行 {month} 的累计期数应为 {n}，拒绝追加")

        returns.append(float(row["ret"]))
        mean, t = _cumulative_stats(returns)
        if not _matches_stat(row.get("cum_mean"), mean):
            raise ValueError(f"冻结行 {month} 的累计均值与冻结月收益不一致，拒绝追加")
        if "nw_t" not in row or not _matches_stat(row["nw_t"], t):
            raise ValueError(f"冻结行 {month} 的累计 NW t 与冻结月收益不一致，拒绝追加")
        if row.get("withdraw_trigger") is not withdraw_triggered(n, row["nw_t"]):
            raise ValueError(f"冻结行 {month} 的撤下标志与累计期数或 NW t 不一致，拒绝追加")
        months.add(month)
        last_month = month
        expected = _next_month(month)
    return months, returns


def build_rows_from_series(rets: pd.Series, existing: list[dict] | None = None,
                           now: datetime | None = None, legs: pd.DataFrame | None = None, *,
                           first_month: str | None = None, before_month: str | None = None) -> list[dict]:
    """由判定口径月收益序列生成（或追加）冻结行。

    rets：索引为期末日期（与 EvalResult.series 一致），值为该月判定口径收益。
    已有行原样保留；累计统计只用冻结收益和已追加的新月收益。拒绝重复、跳月及回插。
    first_month 是锁箱后的首月，before_month 是当前自然月（只冻结它之前的月份）。
    legs：可选，列 top / univ，索引同 rets；只给「本次新增」月份的行额外写
    top_ret / univ_ret（两腿真实月收益，不是超额）。其余字段与旧行定义不变。
    """
    now = now or _now_utc()
    frozen_at = now.isoformat(timespec="seconds")
    out = list(existing or [])
    frozen_months, returns = _frozen_returns(out, first_month, before_month)

    if rets is None or rets.empty:
        return out

    last_frozen = out[-1]["month"] if out else ""
    expected = _next_month(last_frozen) if last_frozen else first_month
    by_month = {}
    for dt, ret in rets.items():
        try:
            period_end = pd.Timestamp(dt)
        except (ValueError, TypeError) as e:
            raise ValueError(f"前推收益期末无效：{dt!r}，拒绝追加") from e
        if pd.isna(period_end):
            raise ValueError("前推收益缺少期末，拒绝追加")
        month = month_key(period_end)
        if before_month is not None and month >= before_month:
            continue
        if month in by_month:
            raise ValueError(f"前推收益含重复月份 {month}，拒绝追加")
        by_month[month] = dt, period_end, ret

    for month, (dt, period_end, ret) in sorted(by_month.items()):
        if expected is None:
            expected = month
        if month in frozen_months or pd.isna(ret):
            continue
        if month <= last_frozen:
            raise ValueError(f"前推月份 {month} 早于最后冻结月 {last_frozen}，拒绝回插")
        if month != expected:
            raise ValueError(f"前推月份不连续：应为 {expected}，实际 {month}，拒绝追加")
        if not _finite_return(ret):
            raise ValueError(f"前推月份 {month} 的收益无效，拒绝追加")
        ret = float(ret)
        returns.append(ret)
        n = len(returns)
        mean, t = _cumulative_stats(returns)
        row = {
            "month": month,
            "period_end": period_end.date().isoformat(),
            "ret": ret,
            "n_periods": n,
            "cum_mean": mean,
            "nw_t": t,
            "withdraw_trigger": withdraw_triggered(n, t),
            "frozen_at": frozen_at,
        }
        if legs is not None and dt in legs.index:
            top, univ = float(legs.at[dt, "top"]), float(legs.at[dt, "univ"])
            if np.isfinite(top) and np.isfinite(univ) and abs(top - univ - ret) <= LEG_TOL:
                row["top_ret"] = top
                row["univ_ret"] = univ
        out.append(row)
        expected = _next_month(month)
    return out


def frozen_violations(previous: dict | None, nxt: dict | None) -> list[str]:
    """已冻结行不能改、不能删。返回违规描述（候选.月份）。"""
    prev_c = (previous or {}).get("candidates") or {}
    next_c = (nxt or {}).get("candidates") or {}
    bad = []
    for name, pc in prev_c.items():
        nc = next_c.get(name) or {}
        previous_rows = pc.get("rows") or []
        updated_rows = nc.get("rows") or []
        if not previous_rows:
            continue
        for field in ("id", "metric", "source_hash", "params_hash", "config_hash"):
            if pc.get(field) != nc.get(field):
                bad.append(f"{name}: 已冻结的候选 {field} 被改写")
        # 首版 K1–K3 的预注册提交只写在文件头。
        if pc.get("prereg", (previous or {}).get("prereg")) != nc.get("prereg", (nxt or {}).get("prereg")):
            bad.append(f"{name}: 已冻结的候选预注册被改写")
        # 必须按原顺序原样保留整个前缀。按月份转字典会吞掉重复行，也发现不了回插。
        if len(updated_rows) < len(previous_rows):
            bad.append(f"{name}: 已冻结行被删除")
        elif json.dumps(previous_rows, sort_keys=True) != json.dumps(updated_rows[:len(previous_rows)], sort_keys=True):
            bad.append(f"{name}: 已冻结行被改写或重排")
    return bad


# ---------------------------------------------------------------- Holm 三档
def tier_verdict(mean: float, half_m_star: float, holm_p: float, alpha: float = 0.05) -> str:
    """PREREG 三档：通过 / 方向一致、证据不足 / 不通过。

    门槛：均值 ≥ ½·m*（同号）；再要求 Holm 单边 p < alpha 才叫「通过」。
    """
    if not np.isfinite(mean) or not np.isfinite(half_m_star):
        return TIER_FAIL
    # confirm_passes(effect, m*)：方向一致且 |effect| ≥ 0.5·|m*|；此处 half_m_star = ½·m*
    m_star = half_m_star / 0.5
    if not confirm_passes(mean, m_star, ratio=0.5):
        return TIER_FAIL
    if not np.isfinite(holm_p) or holm_p >= alpha:
        return TIER_WEAK
    return TIER_PASS


def holm_judge(means: dict[str, float], pvals: dict[str, float],
               candidates: list[dict] | None = None, alpha: float = 0.05) -> dict:
    """批内 Holm + 三档判定。keys = 因子名。返回 {factor: {mean, p, holm_p, half_m_star, verdict}}。"""
    # 三档判定必须齐备。缺项时停止，不能给剩下的候选缩小多重检验分母。
    family = CANDIDATES if candidates is None else candidates
    cands = {c["factor"]: c for c in family}
    if not cands or len(cands) != len(family):
        raise ValueError("Holm 候选清单为空或重复")
    if not _finite_return(alpha) or not 0 < alpha < 1:
        raise ValueError("显著性水平必须介于 0 与 1 之间")
    for label, values in (("均值", means), ("p", pvals)):
        if set(values) != set(cands):
            raise ValueError(f"Holm {label} 与预注册清单不符，缺少 {sorted(cands.keys() - values.keys())}，"
                             f"多出 {sorted(values.keys() - cands.keys())}")
    names = list(cands)
    for name in names:
        if not _finite_return(means[name]):
            raise ValueError(f"{name} 的均值无效")
        if not _finite_return(pvals[name]) or not 0 <= pvals[name] <= 1:
            raise ValueError(f"{name} 的单侧 p 无效")
    adj, _ = holm([pvals[n] for n in names], alpha=alpha)
    out = {}
    for n, hp in zip(names, adj.tolist()):
        c = cands[n]
        m = float(means[n])
        out[n] = {
            "id": c["id"],
            "metric": c["metric"],
            "mean": m,
            "p": float(pvals[n]),
            "holm_p": float(hp),
            "half_m_star": c["half_m_star"],
            "m_star": c["m_star"],
            "verdict": tier_verdict(m, c["half_m_star"], float(hp), alpha),
        }
    return out


def holm_from_ledger(market: str, batch_id: str, means: dict[str, float] | None = None,
                     pvals: dict[str, float] | None = None, metric_key: str | None = None) -> dict:
    """L-038 只判 K1–K3。等权 K3 不能复用市值加权的 p_tmu。

    显式覆盖保留来源标志。三项均完整手填时不访问登记簿。
    """
    if market != "cn" or not batch_id.strip():
        raise ValueError("L-038 只适用于有批次号的 A 股确认")
    cands = {c["factor"]: c for c in CANDIDATES}
    means, pvals = dict(means or {}), dict(pvals or {})
    mean_sources = dict.fromkeys(means, "manual")
    p_sources = dict.fromkeys(pvals, "manual")
    manual = means.keys() == pvals.keys() == cands.keys()
    seen = set()
    for r in (() if manual else TrialLedger().trials(market, mode="confirm")):
        if r.get("batch_id") != batch_id:
            continue
        name = r.get("factor")
        if name == CN_K4["factor"]:
            continue  # L-043 单独按四项校正，不改变 L-038 原三项口径。
        if (not isinstance(name, str) or name not in cands or r.get("market") != market
                or r.get("status") != "ok" or trial_key(r) != trial_key(cands[name])):
            raise ValueError(f"批次 {batch_id} 的 {name} 确认记录与冻结身份不符")
        if name in seen:
            raise ValueError(f"{name} 在批次 {batch_id} 重复确认")
        seen.add(name)
        st = r.get("stats")
        if not isinstance(st, dict):
            raise ValueError(f"{name} 的统计量缺失或格式错误")
        metric = cands[name]["metric"]
        mean_key = f"{metric}_mean"
        if name not in means and st.get(mean_key) is not None:
            means[name] = st[mean_key]
            mean_sources[name] = mean_key
        if name in pvals:
            continue
        if metric == "tmu_cap" and st.get("p_tmu") is not None:
            pvals[name] = st["p_tmu"]
            p_sources[name] = "p_tmu"
        else:
            tkey = f"{metric}_t_nw"
            if not _finite_return(st.get(tkey)):
                raise ValueError(f"{name} 缺少有效的 {tkey}，不能换用其他加权口径")
            pvals[name] = float(ndtr(-float(st[tkey])))
            p_sources[name] = tkey
    result = holm_judge(means, pvals)
    for name, row in result.items():
        row.update(mean_source=mean_sources[name], p_source=p_sources[name])
    return result


# ---------------------------------------------------------------- forward.json
def empty_doc(market: str, reason: str, prereg: str | None = None) -> dict:
    lb = Lockbox()
    iv = lb.interval(market)
    end = None if iv is None else str(iv[1].date())
    cands = {}
    for c in forward_candidates(market):
        cands[c["factor"]] = {
            "id": c["id"],
            "prereg": prereg or c["prereg"],
            "metric": c["metric"],
            "source_hash": c["source_hash"],
            "params_hash": c["params_hash"],
            "config_hash": c["config_hash"],
            "withdrawn": False,
            "rows": [],
        }
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "market": market,
        "prereg": prereg or MARKET_PREREG[market],
        "lockbox_end": end,
        "note": reason,
        "rule": RULE_TEXT,
        "candidates": cands,
    }


def load_forward(path: Path) -> dict | None:
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def save_forward(doc: dict, path: Path, previous: dict | None = None) -> None:
    # 复用登记簿写锁，只把重读、核对、替换放在同一个临界区，评估阶段不占锁。
    with TrialLedger().locked():
        current = load_forward(path)
        if previous is not None and current != previous:
            raise SystemExit(f"{path} 的冻结记录在评估期间已变化，请重新读取后再追加")
        if current is not None and current.get("market") not in (None, doc.get("market")):
            raise SystemExit(f"{path} 是市场 {current.get('market')!r} 的记账文件，拒绝写入市场 {doc.get('market')!r} 的记录")
        bad = frozen_violations(current, doc)
        if bad:
            raise SystemExit("forward.json 冻结行被改写/删除，拒绝写入：\n  - " + "\n  - ".join(bad))
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(path.suffix + ".tmp")
        tmp.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        tmp.replace(path)


def series_for_metric(res, metric: str) -> pd.Series:
    s = res.series
    if metric not in s.columns:
        raise KeyError(f"评估结果没有列 {metric}（有 {list(s.columns)}）")
    return s[metric]


def run_forward(market: str = "cn", *, prereg: str | None = None, out: Path | None = None,
                dry_run: bool = False, panel=None, securities=None, repo=None,
                run_backtest: bool = False, now: datetime | None = None) -> dict:
    """核对哈希 →（可选）evaluate_factor forward → 追加冻结行 → 写本市场记账文件。

    market：cn（K1–K4 → forward.json）或 hk（H1 → forward-hk.json）。
    prereg：默认 None = 每个候选用自己冻结的预注册提交；给出时覆盖全部候选（只给测试用）。
    panel/securities/repo 仅测试注入。只复用已确认批次的凭证衔接首期，无凭证时仍隐藏锁箱。
    now 可注入带时区的时钟，按与监控页相同的 UTC 自然月判断月份是否结束。
    """
    candidates = forward_candidates(market)
    out = Path(out) if out else default_out(market)
    errs = verify_frozen(market, candidates)
    if errs:
        raise SystemExit("候选哈希与 PREREG 冻结值不一致：\n  - " + "\n  - ".join(errs))

    previous = load_forward(out)
    if previous is not None and previous.get("market") not in (None, market):
        raise SystemExit(f"{out} 是市场 {previous.get('market')!r} 的记账文件，不能记 {market!r}")
    lb = Lockbox()
    iv = lb.interval(market)
    if iv is None:
        raise SystemExit(f"{market} 缺冻结的锁箱结束日，拒绝前推")
    lockbox_end = iv[1]
    # 沿用本轮已完成确认的批次，不创建凭证、不重做确认。无凭证时保留 guard 的隔离，
    # 月份连续性校验会拒绝跳过首期。每个候选的身份与确认状态由 evaluate_factor 再核验。
    batch = f"2026Q4-{market}"
    prior = next((u for u in lb.unseals(market) if u["batch_id"] == batch), None)
    if prior is not None and prior.get("interval") != [str(d.date()) for d in iv]:
        raise SystemExit(f"{batch} 的解封区间与当前锁箱不符，拒绝前推")
    token = lb.token(market, batch) if prior is not None else None
    first_month = _next_month(month_key(lockbox_end))
    now = now or _now_utc()
    if now.utcoffset() is None:
        raise ValueError("前推记账时间须带时区")
    now = now.astimezone(timezone.utc)
    current_month = month_key(now)
    current_month_start = pd.Timestamp(current_month)

    reasons = []
    cand_out = {}
    for c in candidates:
        name, metric = c["factor"], c["metric"]
        c_prereg = prereg or c["prereg"]
        prev_c = ((previous or {}).get("candidates") or {}).get(name, {})
        prev_rows = prev_c.get("rows") or []
        rows = prev_rows
        err = None
        try:
            kw = dict(mode="forward", token=token, prereg=c_prereg, run_backtest=run_backtest, repo=repo)
            if panel is not None:
                kw.update(panel=panel, securities=securities)
            res = evaluate_factor(market, name, **kw)
            rets = series_for_metric(res, metric)
            legs = legs_for_metric(res, metric)
            # 期末按交易日标记，当前自然月尚未结束，即使已有月末交易日的读数也不冻结。
            rets = rets[(rets.index > lockbox_end) & (rets.index < current_month_start)]
            rows = build_rows_from_series(rets, prev_rows, now=now, legs=legs,
                                          first_month=first_month, before_month=current_month)
            if rets.empty:
                err = "前推区尚无已完成调仓期"
            elif pd.isna(rets.loc[rets.index.max()]):
                err = "最近已结束月份缺少判定口径收益，等待补齐"
        except NoCompletedForwardPeriod as e:
            err = str(e)
        except PermissionError as e:
            err = f"PermissionError: {e}"
        except ValueError as e:
            err = f"ValueError: {e}"
        except FileNotFoundError as e:
            err = f"FileNotFoundError: {e}"
        except Exception as e:
            err = f"{type(e).__name__}: {e}"

        if err:
            reasons.append(f"{name}: {err}")
            withdrawn = prev_c.get("withdrawn", False)
        else:
            withdrawn = bool(rows and rows[-1]["withdraw_trigger"])
        cand_out[name] = {
            "id": c["id"],
            "prereg": c_prereg,
            "metric": metric,
            "source_hash": c["source_hash"],
            "params_hash": c["params_hash"],
            "config_hash": c["config_hash"],
            "withdrawn": withdrawn,
            "rows": rows,
            **({"last_error": err} if err else {}),
        }

    # 旧文件里有、但本次候选表里没有的候选：原样保留（只增不删，删了也会被冻结检查拦下）
    for name, pc in ((previous or {}).get("candidates") or {}).items():
        cand_out.setdefault(name, pc)

    if not any(v["rows"] for v in cand_out.values()):
        note = ("还没有前推月份可记账。"
                + (" " + "; ".join(reasons) if reasons else
                   f" 锁箱结束于 {lockbox_end.date()}，"
                   "需行情补到其后第一个交易日且至少跑完一期调仓。"))
    else:
        note = "按月追加前推记录；已有行冻结。"
        if reasons:
            note += " 部分候选未更新：" + "; ".join(reasons)

    doc = {
        "generated_at": now.isoformat(timespec="seconds"),
        "market": market,
        "prereg": prereg or MARKET_PREREG[market],
        "lockbox_end": str(lockbox_end.date()),
        "note": note,
        "rule": RULE_TEXT,
        "candidates": cand_out,
    }

    if dry_run:
        # 冻结检查照做（只报告不退出），便于事先发现会被拒绝的写入
        bad = frozen_violations(previous, doc)
        print(json.dumps(doc, ensure_ascii=False, indent=2))
        if bad:
            print("[dry-run] 若写入将被拒绝（冻结行被改写/删除）：\n  - " + "\n  - ".join(bad))
        print("[dry-run] 未写入", out)
        return doc

    save_forward(doc, out, previous)
    print(f"已写 {out}；各候选行数："
          + ", ".join(f"{n}={len(v['rows'])}" for n, v in cand_out.items()))
    if reasons:
        print("备注：", note)
    return doc


def status_forward(market: str = "cn", out: Path | None = None) -> int:
    if market not in ("cn", "hk"):
        print(f"市场 {market} 暂无前推状态配置", file=sys.stderr)
        return 1
    candidates = forward_candidates(market)
    out = Path(out) if out else default_out(market)
    errs = verify_frozen(market, candidates)
    print(f"市场 {market} 锁箱 {Lockbox().interval(market)}")
    print(f"输出 {out} {'存在' if out.exists() else '不存在'}")
    if errs:
        print("哈希核对 FAIL：")
        for e in errs:
            print(" ", e)
    else:
        print("哈希核对 OK（与 PREREG 冻结值一致）")
    doc = load_forward(out)
    if doc is None:
        print("尚无本市场的前推记录")
        recorded = {}
    else:
        if doc.get("market") != market:
            print(f"输出文件的市场 {doc.get('market')!r} 与请求的市场 {market!r} 不符", file=sys.stderr)
            return 1
        print(f"generated_at={doc.get('generated_at')} prereg={doc.get('prereg')}")
        print(f"note: {doc.get('note')}")
        recorded = doc.get("candidates") or {}
    for candidate in candidates:
        name = candidate["factor"]
        c = recorded.get(name, {})
        rows = c.get("rows") or []
        last = rows[-1] if rows else None
        print(f"  {candidate['id']} {name} metric={candidate['metric']} rows={len(rows)} "
              f"prereg={candidate['prereg']} withdrawn={c.get('withdrawn', False)} "
              + (f"last={last['month']} n={last['n_periods']} mean={last['cum_mean']:.6f} "
                 f"t={last['nw_t']}" if last else "（无行）"))
    return 1 if errs else 0


# ---------------------------------------------------------------- CLI
def _parse_kv(items: list[str] | None) -> dict[str, float]:
    out = {}
    for raw in items or []:
        if "=" not in raw:
            raise SystemExit(f"期望 NAME=VALUE，收到 {raw!r}")
        k, v = raw.split("=", 1)
        k = k.strip()
        if k in out:
            raise ValueError(f"{k} 手填参数重复")
        out[k] = float(v)
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="python -m factorlab.forward",
                                 description="L-038 / L-043 / L-045 前推记账与 Holm 三档判定")
    sub = ap.add_subparsers(dest="cmd", required=True)

    r = sub.add_parser("run", help="评估前推区已完成月份并追加冻结行")
    r.add_argument("--market", default="cn", choices=["cn", "hk"])
    r.add_argument("--prereg", default=None,
                   help="覆盖全部候选的预注册提交（默认各用冻结值：K1–K3 001087bd、K4 24ce2039、H1 6dc801f9）")
    r.add_argument("--out", type=Path, default=None)
    r.add_argument("--dry-run", action="store_true")

    s = sub.add_parser("status", help="核对冻结哈希并显示记账文件摘要")
    s.add_argument("--market", default="cn")
    s.add_argument("--out", type=Path, default=None)

    h = sub.add_parser("holm", help="批内 Holm + PREREG 三档判定（读 confirm 登记簿）")
    h.add_argument("--market", default="cn")
    h.add_argument("--batch", default=PREREG_BATCH, help="解封批次号，默认 2026Q4-cn")
    h.add_argument("--mean", action="append", help="覆盖均值，可重复：cn_sue=0.002")
    h.add_argument("--p", action="append", dest="pvals", help="覆盖单边 p，可重复：cn_sue=0.03")
    h.add_argument("--json", type=Path, help="把判定结果写到该路径")

    a = ap.parse_args(argv)

    if a.cmd == "run":
        run_forward(a.market, prereg=a.prereg, out=a.out, dry_run=a.dry_run)
        return 0
    if a.cmd == "status":
        return status_forward(a.market, out=a.out)
    if a.cmd == "holm":
        try:
            res = holm_from_ledger(a.market, a.batch, means=_parse_kv(a.mean), pvals=_parse_kv(a.pvals))
        except ValueError as error:
            print(f"批次 {a.batch} 无法判定。{error}", file=sys.stderr)
            return 1
        print(json.dumps(res, ensure_ascii=False, indent=2))
        for n, v in res.items():
            print(f"{v['id']} {n}: mean={v['mean']:.6f} ½m*={v['half_m_star']:.6f} "
                  f"p={v['p']:.4f} holm_p={v['holm_p']:.4f} → {v['verdict']}")
        if a.json:
            a.json.write_text(json.dumps(res, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())
