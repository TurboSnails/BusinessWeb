#!/usr/bin/env python3
"""L-115 取数与定义（预注册时冻结；只读已入库数据、核对 SHA，不计算任何候选或对照的收益）。

- 大盘与现金：Ken French 月度 Mkt−RF + RF（`trend-1871-2026-11-26/inputs/ff-factors.json`，月末口径）。
- v2.2 读数：`robustness-2026-11-25/inputs.json` 的 realtime（1973-01 至 2026-10 每个月末的实时口径分项读数、
  below（标普月均价低于十个月均线）与页面最终档位 pageFinal）。
- `classify()` 把生产代码 `scripts/lib/macro-posture/model.mjs` 的 v2.2 分档逐行搬到 Python（分项打分 →
  支柱 → 综合分 R → 基础档 → 熔断 → 战术修正 → 修复确认），自检时必须 646/646 个月复现 pageFinal。
- `buffered_base()` 是 C1 的缓冲带（只作用于综合分 R → 基础档这一层），`crisis_segments()` 沿用 L-079。
- 日度档位文件 `public/data/macro-posture-daily.json` 只用于描述日度档位翻转次数（报告项，不算收益）。
"""
from __future__ import annotations

import hashlib
import json
import math
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R_ = ROOT / "docs/research"

P = {
    "ff": R_ / "trend-1871-2026-11-26/inputs/ff-factors.json",
    "tiers": R_ / "robustness-2026-11-25/inputs.json",
}
SHA = {
    "ff": "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8",
    "tiers": "701bfabf4fdd329964304a5f1f6a0504ef2ea4bce2e956a7fd5fb57c3c1e7d41",
}
DAILY = ROOT / "public/data/macro-posture-daily.json"

TIER_IDS = ["offense", "lean-offense", "neutral", "lean-defense", "defense"]
SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
TH_OFF, TH_LOFF, TH_LDEF, TH_DEF = 0.50, 0.15, -0.25, -0.75
DELTA = 0.10  # C1 缓冲带宽度（SPEC 第 2 节写定）

MAIN = ("1973-02", "2026-09")
HALF1, HALF2 = ("1973-02", "1999-11"), ("1999-12", "2026-09")
RECENT = ("2015-01", "2026-09")
R2020, R2023 = ("2020-01", "2026-09"), ("2023-01", "2026-09")
CRISIS_TH = -0.15

PILLARS = [("growth", 0.35), ("credit", 0.30), ("liquidity", 0.20), ("inflation", 0.15)]


def stop(msg):
    raise SystemExit(f"停止：{msg}")


def sha256(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def check_sha():
    for k, h in SHA.items():
        got = sha256(P[k])
        if got != h:
            stop(f"{P[k]} SHA {got} ≠ {h}")


def add_month(d, k):
    y, m = map(int, d.split("-"))
    n = y * 12 + (m - 1) + k
    return f"{n // 12:04d}-{n % 12 + 1:02d}"


def months(a, b):
    out, d = [], a
    while d <= b:
        out.append(d)
        d = add_month(d, 1)
    return out


def clean(x):
    """JS Math.round(x * 1e10) / 1e10（半数向上取整）。"""
    return math.floor(x * 1e10 + 0.5) / 1e10


# ---------------------------------------------------------------- v2.2 分项规则（model.mjs COMPONENTS 原样）
def _v(op, bound):
    return ("value", op, bound)


def _simple(bad, caution, good):
    rules = []
    if bad:
        rules.append((-2, [[_v(*bad)]]))
    rules.append((-1, [[_v(*caution)]]))
    rules.append((1, [[_v(*good)]]))
    return rules


COMPONENTS = [
    ("sahm", "growth", _simple((">=", 0.50), (">=", 0.30), ("<", 0.20))),
    ("claims", "growth", _simple((">=", 30), (">=", 15), ("<=", 5))),
    ("payrolls", "growth", _simple(("<", 0), ("<", 0.05), (">", 0.12))),
    ("indpro", "growth", _simple(None, ("<", -2), (">", 2))),
    ("hours", "growth", _simple(None, ("<=", -0.5), (">=", 0.3))),
    ("baaLevel", "credit", _simple((">=", 90), (">=", 75), ("<=", 35))),
    ("baaChange", "credit", _simple((">=", 0.40), (">=", 0.20), ("<=", -0.15))),
    ("nfciCredit", "credit", [
        (-2, [[_v(">", 0.75)]]),
        (-1, [[_v(">", 0.25)], [("delta", ">=", 0.25)]]),
        (1, [[_v("<", -0.50), ("delta", "<=", 0)]]),
    ]),
    ("fedPath", "liquidity", [
        (-2, [[_v(">=", 3)]]),
        (-1, [[_v(">=", 1.5)]]),
        (1, [[("delta6", "<=", -0.50)]]),
    ]),
    ("curve", "liquidity", [
        (-1, [[_v("<", 0)], [("inverted12", "=", True)]]),
        (1, [[_v(">", 1), ("inverted24", "=", False)]]),
    ]),
    ("nfci", "liquidity", [
        (-2, [[_v(">", 0)]]),
        (-1, [[_v(">", -0.30), ("delta", ">", 0.15)]]),
        (1, [[_v("<", -0.40), ("delta", "<=", 0)]]),
    ]),
    ("realRate", "liquidity", _simple(None, (">", 2), ("<", 0))),
    ("corePce", "inflation", [
        (-2, [[("yoy", ">=", 4), ("value", ">=", ("yoy", 0))]]),
        (-1, [[_v(">=", 3.5)], [("yoy", ">=", 3), ("value", ">", ("yoy", 0.3))]]),
        (1, [[_v("<=", 2.5), ("value", "<=", ("yoy", 0))]]),
    ]),
]

CMP = {
    ">=": lambda a, b: a >= b, "<=": lambda a, b: a <= b, ">": lambda a, b: a > b,
    "<": lambda a, b: a < b, "=": lambda a, b: a == b,
}


def _finite(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def score_component(rules, reading):
    if not reading or not _finite(reading.get("value")):
        return None
    for score, any_ in rules:
        groups = []
        for group in any_:
            res = []
            for axis, op, bound in group:
                if isinstance(bound, tuple):
                    b = reading.get(bound[0])
                    right = None if b is None else clean(b + bound[1])
                else:
                    right = bound
                left = reading.get(axis)
                res.append(None if left is None or right is None else CMP[op](left, right))
            groups.append(res)
        if any(all(r is True for r in g) for g in groups):
            return score
        if any((False not in g) and (None in g) for g in groups):
            return None
    return 0


def pillar_score(scores):
    known = [s for s in scores if s is not None]
    return sum(known) / len(known) if known and len(known) >= len(scores) / 2 else None


def base_tier(R):
    if R is None:
        return None
    if R >= TH_OFF:
        return 0
    if R >= TH_LOFF:
        return 1
    if R <= TH_DEF:
        return 4
    if R <= TH_LDEF:
        return 3
    return 2


BREAKERS = [  # (cap 档位序号, 条件)
    (4, [("growth", "<=", -1.25), ("credit", "<=", -0.75)]),
    (3, [("credit", "<=", -1.25)]),
    (3, [("sahm", "=", -2)]),
    (2, [("inflation", "=", -2), ("liquidity", "<=", -1)]),
]


def frame_parts(frame):
    """返回 (R, pillars, scores, below, creditDelta)；与 model.mjs classify 的输入一致。"""
    comps = frame["components"]
    scores = {cid: score_component(rules, comps.get(cid)) for cid, _, rules in COMPONENTS}
    pillars = {pid: pillar_score([scores[cid] for cid, p, _ in COMPONENTS if p == pid]) for pid, _ in PILLARS}
    known = [(pid, w) for pid, w in PILLARS if pillars[pid] is not None]
    complete = pillars["growth"] is not None and pillars["credit"] is not None
    if complete:
        kw = sum(w for _, w in known)
        R = clean(sum(w / kw * pillars[pid] for pid, w in known))
    else:
        R = None
    nc = comps.get("nfciCredit") or {}
    return R, pillars, scores, frame.get("below"), nc.get("delta")


def finish(base_idx, pillars, scores, below, credit_delta):
    """基础档（序号）→ 熔断 → 战术 → 修复，返回最终档位序号（None 表示证据不足）。"""
    if base_idx is None:
        return None
    states = dict(pillars)
    states["sahm"] = scores["sahm"]
    regime = base_idx
    for cap, conds in BREAKERS:
        if all(states.get(k) is not None and CMP[op](states[k], c) for k, op, c in conds):
            regime = max(regime, cap)
    tactical = min(regime + (1 if below is True else 0), 4)
    eligible = tactical >= 3
    missing = below is None or not _finite(scores["baaChange"]) or not _finite(credit_delta)
    repaired = eligible and not missing and below is False and scores["baaChange"] >= 0 and credit_delta <= 0
    return tactical - 1 if repaired else tactical


def buffered_base(R, prev_idx, delta=DELTA):
    """C1 缓冲带：基础档离开上月（缓冲后）基础档，需要 R 越过相邻分界至少 delta。

    下移候选 = base_tier(R + delta)，上移候选 = base_tier(R − delta)；
    下移候选比上月更防守 → 取下移候选；上移候选比上月更进攻 → 取上移候选；否则维持上月。
    """
    if R is None:
        return None
    if prev_idx is None:
        return base_tier(R)
    down = base_tier(clean(R + delta))
    up = base_tier(clean(R - delta))
    if down > prev_idx:
        return down
    if up < prev_idx:
        return up
    return prev_idx


def load():
    """返回 (MKT, RF, FRAMES)：月度小数收益；FRAMES = {信号月: realtime 行}。"""
    ff = json.loads(P["ff"].read_text())
    MKT = {m: (x + rf) / 100 for m, x, rf in ff["rows"]}
    RF = {m: rf / 100 for m, x, rf in ff["rows"]}
    FRAMES = {r["d"]: r for r in json.loads(P["tiers"].read_text())["realtime"]}
    for t in months(*MAIN):
        if t not in MKT or add_month(t, -1) not in FRAMES:
            stop(f"主窗口缺 {t}")
    return MKT, RF, FRAMES


def tier_paths(FRAMES, delta=DELTA):
    """返回 {信号月: dict(raw=基础档, buf=缓冲后基础档, B=现行最终档, C1=缓冲后最终档)}（档位序号）。"""
    out, prev = {}, None
    for d in sorted(FRAMES):
        R, pillars, scores, below, cd = frame_parts(FRAMES[d])
        raw = base_tier(R)
        buf = buffered_base(R, prev, delta) if delta > 0 else raw
        if buf is not None:
            prev = buf
        out[d] = {"R": R, "raw": raw, "buf": buf,
                  "B": finish(raw, pillars, scores, below, cd),
                  "C1": finish(buf, pillars, scores, below, cd),
                  "parts": (pillars, scores, below, cd)}
    return out


def verify_production(FRAMES):
    """Python 版 v2.2 必须逐月复现 pageFinal（646/646），否则停止。"""
    paths = tier_paths(FRAMES, 0.0)
    bad = [d for d in FRAMES if TIER_IDS[paths[d]["B"]] != FRAMES[d]["pageFinal"]]
    if bad:
        stop(f"v2.2 复现失败 {len(bad)} 个月，例如 {bad[:5]}")
    return len(FRAMES)


def crisis_segments(series, ms, th=CRISIS_TH):
    """L-079 common.crisis_segments 原样：按持有大盘的月末净值划危机段。返回 [(高点月或 None, 谷底月)]。"""
    V, idx = [1.0], [None]
    for t in ms:
        V.append(V[-1] * (1 + series[t]))
        idx.append(t)
    segs, i, n = [], 0, len(V)
    pk = 0
    while i < n - 1:
        i += 1
        if V[i] >= V[pk]:
            pk = i
            continue
        if V[i] / V[pk] - 1 <= th:
            j, tr = i, i
            while j < n and V[j] < V[pk]:
                if V[j] < V[tr]:
                    tr = j
                j += 1
            segs.append((idx[pk], idx[tr]))
            if j >= n:
                break
            pk, i = j, j
    return segs


def daily_flips():
    """日度最终档位（rows[i][3]）每年翻转次数；另报「连续 n 个交易日不变才认」的翻转次数（只描述显示层）。"""
    rows = json.loads(DAILY.read_text())["rows"]

    def flips(n):
        shown, run_val, run_len, out = rows[0][3], rows[0][3], 0, {}
        for r in rows:
            v = r[3]
            if v == run_val:
                run_len += 1
            else:
                run_val, run_len = v, 1
            if run_val != shown and run_len >= n:
                out[r[0][:4]] = out.get(r[0][:4], 0) + 1
                shown = run_val
        return out

    return {f"n{n}": flips(n) for n in (1, 2, 3, 5)}


if __name__ == "__main__":
    check_sha()
    MKT, RF, FRAMES = load()
    n = verify_production(FRAMES)
    print(json.dumps({"frames": n, "reproduced": True, "main_months": len(months(*MAIN))}, ensure_ascii=False))
