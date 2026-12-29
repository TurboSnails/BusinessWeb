#!/usr/bin/env python3
"""Task D：研究脚本重复实现审计（只读，不 import、不运行任何研究脚本）。

用法（仓库根目录）：
  research-py/.venv/bin/python -I openspec/changes/add-research-kernel/research/D-audit.py
只写同目录 D-functions.csv，统计打到标准输出。

对拍方法：ast 抽出函数定义，加上它引用的同文件常量与小函数，在只放了
math / numpy / pandas / scipy / statsmodels 的命名空间里执行，禁用 open 和非白名单 import。
"""
import ast
import builtins
import collections
import copy
import csv
import hashlib
import json
import math
import pathlib
import re
import statistics
import signal
import subprocess
import warnings

import numpy as np
import pandas as pd

warnings.filterwarnings("ignore")
np.seterr(all="ignore")

OUT = pathlib.Path(__file__).resolve().parent
ROOT = OUT.parents[3]
PY_ROOTS = ["docs/research", "research-py/engines", "research-py/replications", "research-py/factorlab"]

CATEGORIES = {
    "holm": r"holm(_adjust|_bonferroni)?",
    "mdd": r"(mdd|maxdd|max_dd|max_drawdown|drawdown|mdd_of|daily_mdd|mdd_only|mdd_info|dd|mdd_list|mdd_mat)",
    "cagr": r"(cagr|cagr_of|annual|annualized|annual_return|ann|ann_of)",
    "sharpe": r"(sharpe|sharpe_of)",
    "nw_t": r"(nw_t|hac|hac_t|nw|newey_west|nw_mean|nw_p|nw_stats|hac_mean|hac_se|t_nw)",
    "bootstrap": r".*(boot|bootstrap).*",
    "sim_cost": r"(simulate|sim|trade|trades|fill|fills|fee|fees|cost|costs|slip|unit_cost|backtest|match)",
    "read": r"(read|load|fetch|download|read_.+|load_.+|jload)",
    "sha256": r"(sha|sha256|_sha|sha256_file|digest|check_sha|file_sha|sha_file)",
    "stats": r"(stats|metrics|perf|mstats|dstats|wstats|window_stats|month_stats|summ|summary|summarize)",
}
JS_CATEGORIES = {
    "holm": r"holm\w*", "mdd": r"(mdd\w*|maxDd|maxDD|maxDrawdown|drawdown)",
    "cagr": r"(cagr\w*|annuali[sz]e\w*)", "sharpe": r"sharpe\w*", "nw_t": r"(nw\w{0,3}|hac\w*|newey\w*)",
    "bootstrap": r"\w*[bB]ootstrap\w*", "sim_cost": r"(simulate\w*|trade|fill\w*|fee\w*|cost\w*|backtest\w*)",
    "read": r"(read\w*|load\w*|fetch\w*)", "sha256": r"(sha\w*|digest)", "stats": r"(stats|metrics|summar\w+)",
}


def py_files():
    for root in PY_ROOTS:
        for p in sorted((ROOT / root).rglob("*.py")):
            if ".working" not in p.parts and "__pycache__" not in p.parts:
                yield p


def normalized(node):
    """函数体归一化：去函数名、文档串、类型标注；局部变量按出现顺序改名。"""
    n = copy.deepcopy(node)
    n.name = "f"
    n.returns = None
    n.decorator_list = []
    if n.body and isinstance(n.body[0], ast.Expr) and isinstance(getattr(n.body[0], "value", None), ast.Constant):
        n.body = n.body[1:] or [ast.Pass()]
    local = {a.arg for a in ast.walk(n) if isinstance(a, ast.arg)}
    local |= {x.id for x in ast.walk(n) if isinstance(x, ast.Name) and isinstance(x.ctx, ast.Store)}
    names = {}
    for x in ast.walk(n):
        if isinstance(x, ast.arg):
            x.annotation = None
            x.arg = names.setdefault(x.arg, f"v{len(names)}")
        elif isinstance(x, ast.Name) and x.id in local:
            x.id = names.setdefault(x.id, f"v{len(names)}")
    return hashlib.sha1(ast.dump(n).encode()).hexdigest()[:12]


# ---------------------------------------------------------------- 抽取与执行
ALLOWED = {"math", "numpy", "pandas", "statistics", "scipy", "statsmodels", "itertools", "bisect",
           "collections", "datetime", "functools", "operator"}


def safe_import(name, *a, **k):
    if name.split(".")[0] not in ALLOWED:
        raise ImportError(name)
    return builtins.__import__(name, *a, **k)


def literalish(node, ok_names):
    """右值只含常量、已允许的名字、四则运算、容器、math/np 调用。"""
    for x in ast.walk(node):
        if isinstance(x, ast.Name) and x.id not in ok_names | {"math", "np", "float", "int"}:
            return False
        if isinstance(x, ast.Call):
            f = x.func
            while isinstance(f, ast.Attribute):
                f = f.value
            if not (isinstance(f, ast.Name) and f.id in {"math", "np", "float", "int"}):
                return False
            if isinstance(x.func, ast.Attribute) and x.func.attr.startswith(("load", "from", "read", "memmap")):
                return False
        if isinstance(x, (ast.Lambda, ast.Await, ast.ListComp, ast.GeneratorExp, ast.DictComp)):
            return False
    return True


def extract(tree, node):
    """返回只含目标函数与其同文件依赖的可执行命名空间。"""
    consts, funcs, imports = {}, {}, []
    for s in tree.body:
        if isinstance(s, (ast.Import, ast.ImportFrom)):
            mod = s.module if isinstance(s, ast.ImportFrom) else None
            if (mod and mod.split(".")[0] in ALLOWED) or (not mod and all(a.name.split(".")[0] in ALLOWED for a in s.names)):
                imports.append(s)
        elif isinstance(s, ast.FunctionDef):
            funcs[s.name] = s
        elif isinstance(s, ast.Assign) and literalish(s.value, set(consts)):
            for t in s.targets:
                if isinstance(t, ast.Name):
                    consts[t.id] = s
                elif isinstance(t, ast.Tuple):
                    for e in t.elts:
                        if isinstance(e, ast.Name):
                            consts[e.id] = s
    need, seen, order = [node], set(), []
    while need:
        cur = need.pop()
        for x in ast.walk(cur):
            if isinstance(x, ast.Name) and isinstance(x.ctx, ast.Load) and x.id not in seen:
                seen.add(x.id)
                dep = funcs.get(x.id) or consts.get(x.id)
                if dep is not None and dep is not node:
                    order.append(dep)
                    need.append(dep)
    body = imports + sorted({id(d): d for d in order}.values(), key=lambda d: d.lineno) + [node]
    node = body[-1]
    clean = []
    for s in body:
        if isinstance(s, ast.FunctionDef):
            s = copy.deepcopy(s)
            s.decorator_list, s.returns = [], None
            s.args.defaults = [d if literalish(d, set(consts)) else ast.Constant(None) for d in s.args.defaults]
            s.args.kw_defaults = [d if d is None or literalish(d, set(consts)) else ast.Constant(None) for d in s.args.kw_defaults]
            for a in ast.walk(s):
                if isinstance(a, ast.arg):
                    a.annotation = None
        clean.append(s)
    safe = {k: v for k, v in vars(builtins).items() if k not in ("open", "exec", "eval", "input", "__import__")}
    safe["__import__"] = safe_import
    ns = {"__builtins__": safe, "__name__": "extracted", "math": math, "np": np, "pd": pd, "statistics": statistics}
    mod = ast.fix_missing_locations(ast.Module(body=clean, type_ignores=[]))
    exec(compile(mod, "<extracted>", "exec"), ns)
    return ns[node.name]


class Timeout(Exception):
    pass


def _alarm(*_):
    raise Timeout


signal.signal(signal.SIGALRM, _alarm)


def call(fn, *args):
    signal.setitimer(signal.ITIMER_REAL, 1.0)
    try:
        return True, fn(*args)
    except BaseException as e:  # 抽取出来的代码任何异常都只记录
        return False, f"{type(e).__name__}: {e}"[:80]
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)


def close(a, b, tol=1e-9):
    try:
        a, b = float(a), float(b)
    except Exception:
        return False
    return (math.isnan(a) and math.isnan(b)) or abs(a - b) <= tol * max(1.0, abs(b))


# ---------------------------------------------------------------- 标准实现
def ref_holm(p):
    order = sorted(range(len(p)), key=lambda i: p[i])
    out, run = [0.0] * len(p), 0.0
    for rank, i in enumerate(order):
        run = max(run, min(1.0, p[i] * (len(p) - rank)))
        out[i] = run
    return out


def ref_mdd_returns(r, initial=True):
    nav = np.cumprod(1 + np.asarray(r, float))
    if initial:
        nav = np.r_[1.0, nav]
    return float((nav / np.maximum.accumulate(nav) - 1).min())


def ref_mdd_nav(v):
    v = np.asarray(v, float)
    return float((v / np.maximum.accumulate(v) - 1).min())


def ref_nw(x, lag, adjust=False):
    x = np.asarray(x, float)
    n = len(x)
    e = x - x.mean()
    v = e @ e / n
    for k in range(1, min(lag, n - 1) + 1):
        v += 2 * (1 - k / (lag + 1)) * (e[k:] @ e[:-k]) / (n - k if adjust else n)
    return float(x.mean() / math.sqrt(v / n)) if v > 0 else float("nan")


# 输入：含并列、首日亏损且为最大回撤、起点不为 1、全 0、单元素、空值
_rng = np.random.default_rng(7)
R_FIRSTLOSS = np.array([-0.30, 0.05, 0.02, -0.01, 0.04, 0.03, -0.02, 0.05, 0.01, 0.02, -0.03, 0.04] * 2)
R_FIRSTLOSS[12:] = np.abs(R_FIRSTLOSS[12:]) / 2
R_MIXED = _rng.normal(0.008, 0.05, 36)
RF = np.full(36, 0.002) + np.arange(36) * 1e-5
NAV_NOT1 = 3.7 * np.cumprod(1 + R_MIXED)
NW_X = np.convolve(_rng.normal(0.3, 1, 130), np.ones(8) / 8, "valid")[:120]
P_CASES = {
    "distinct": [0.03, 0.001, 0.02, 0.20],
    "needs_monotone": [0.010, 0.011, 0.012, 0.013],
    "ties": [0.02, 0.02, 0.02, 0.6, 0.6],
    "single": [0.04],
    "zeros": [0.0, 0.0, 0.0],
    "over_one": [0.5, 0.9, 0.7],
}


def scaled(v, ref):
    """返回值与参照相等时给出口径（原值 / 取正 / 百分数）。"""
    for mult, label in ((1, ""), (-1, "取正数"), (100, "百分数"), (-100, "百分数且取正")):
        if close(v, ref * mult):
            return label
    return None


def first_number(v, keys=()):
    if isinstance(v, dict):
        for k in keys:
            if k in v:
                return v[k]
        return None
    if isinstance(v, (tuple, list)):
        return v[0] if v else None
    if isinstance(v, np.ndarray) and v.size == 1:
        return v.item()
    return v


def nparams(node):
    a = node.args
    pos = [x.arg for x in a.posonlyargs + a.args]
    if pos and pos[0] == "self":
        return None
    return pos, len(pos) - len(a.defaults)


def input_kind(src):
    return "returns" if re.search(r"\bnav(_of)?\(|cumprod|\*=\s*\(?1(\.0)?\s*\+|1(\.0)?\s*\+\s*\w+.{0,40}\*=|\*\s*\(1\s*\+|log1p|compound", src) else "nav"


def containers(x):
    return [("ndarray", x), ("series", pd.Series(x, index=pd.period_range("2015-01", periods=len(x), freq="M").astype(str))),
            ("list", [float(v) for v in x])]


# ---------------------------------------------------------------- 各类对拍
def test_holm(fn, node, src):
    sig = nparams(node)
    pos, required = sig
    keys = "abcdefgh"
    shapes = {
        "dict": lambda p: {keys[i]: v for i, v in enumerate(p)},
        "dict_rows": lambda p: {keys[i]: {"p": v, "p_boot": v, "A": {"p": v}, "B": {"p": v}, "screen": True, "basic": True,
                                          "gates": {}, "checks": {}, "n": 0, "test": {}, "blocks": 0, "missing": 0, "early": 0}
                                for i, v in enumerate(p)},
        "list_rows": lambda p: [{"p": v} for v in p],
        "list": lambda p: list(p),
        "ndarray": lambda p: np.array(p),
    }
    if required == 2:
        a, b = 0.020, 0.030
        ok, v = call(fn, a, b)
        if ok and np.allclose(v, ref_holm([a, b])):
            return "一致", "两假设版本"
        return ("未测", str(v)) if not ok else ("口径不同", "两假设版本输出不同")
    errs = []
    for shape, make in shapes.items():
        results, good = {}, True
        for name, p in P_CASES.items():
            data = make(p)
            ok, v = call(fn, data)
            if not ok:
                errs.append(v)
                good = False
                break
            got = None
            rows = list(data.values()) if isinstance(data, dict) else list(data) if isinstance(data, list) else []
            if rows and isinstance(rows[0], dict) and all("holm" in r for r in rows):
                got = [r["holm"] for r in rows]
            elif isinstance(v, tuple) and len(v) == 2 and hasattr(v[0], "__len__"):
                got = list(v[0])
            elif isinstance(v, dict) and len(v) == len(p):
                vals = [v[k] for k in keys[: len(p)]] if all(k in v for k in keys[: len(p)]) else None
                got = vals and [x[1] if isinstance(x, tuple) else x for x in vals]
            elif isinstance(v, (list, np.ndarray)) and len(v) == len(p):
                got = list(v)
            if got is None:
                good = False
                errs.append("输出形状认不出")
                break
            results[name] = got
        if not good:
            continue
        if all(isinstance(x, (bool, np.bool_)) for g in results.values() for x in g):
            alpha = None
            for al in (0.05, 0.10, 0.025):
                if all(list(map(bool, results[n])) == [a <= al for a in ref_holm(p)] for n, p in P_CASES.items()):
                    alpha = al
                    break
            return ("口径不同", f"输出是否拒绝（α={alpha}），与 Holm 逐步拒绝一致") if alpha else ("真错", "拒绝结果与 Holm 不符")
        bad = [n for n, p in P_CASES.items() if not np.allclose(np.array(results[n], float), ref_holm(p))]
        if not bad:
            return "一致", f"输入 {shape}"
        return "真错", f"输入 {shape}；不符用例 {bad}：{[round(float(x), 4) for x in results[bad[0]]]} 应为 {[round(x, 4) for x in ref_holm(P_CASES[bad[0]])]}"
    return "未测", (errs or ["?"])[0]


MDD_KEYS = ("mdd", "maxDd", "maxdd", "max_dd", "dd", "maxDD", "max_drawdown", "drawdown", "mdd_pct")
CAGR_KEYS = ("cagr", "annual", "ann", "annualized", "cagr_pct")


def mdd_verdict(get, x, kind):
    """get(x) -> 标量。x 是收益序列（returns）或净值序列（nav）。"""
    ref = ref_mdd_returns(x) if kind == "returns" else ref_mdd_nav(x)
    ok, v = get(x)
    if not ok:
        return None
    label = scaled(v, ref)
    if label is not None:
        return ("口径不同", label) if label else ("一致", "")
    if kind == "returns" and scaled(v, ref_mdd_returns(x, False)) is not None:
        return "真错", f"漏掉起点 1：首期 -30% 的序列给 {float(v):.4f}，应为 {ref:.4f}"
    return "口径不同", f"数值不同（{float(v):.4g} vs {ref:.4g}），需看定义"


def test_mdd(fn, node, src, keys=None, extra=()):
    kind = input_kind(src)
    xs = {"returns": R_FIRSTLOSS, "nav": NAV_NOT1}
    last = "无法适配签名"
    labels = list(pd.period_range("2015-01", periods=len(xs[kind]), freq="M").astype(str))
    two_d = [("2d", np.vstack([xs[kind], xs[kind]]))]
    for k in (kind,):
        for cname, data in containers(xs[k]) + two_d:
            for args in [()] + list(extra) + [(labels,), (0, len(labels) - 1)]:
                def get(x, data=data, args=args):
                    ok, v = call(fn, data, *args)
                    if not ok:
                        return ok, v
                    if isinstance(v, np.ndarray) and v.shape == (2,):
                        v = v[0]
                    if isinstance(v, (tuple, list)) and keys:
                        # stats 类返回元组：取等于两种回撤参照之一的那一项
                        for item in v:
                            if np.ndim(item) == 0 and isinstance(item, (float, np.floating)) and any(
                                    scaled(item, r) is not None for r in (ref_mdd_returns(xs[k]), ref_mdd_returns(xs[k], False))):
                                return True, item
                        return False, "元组里认不出回撤"
                    v = first_number(v, keys or MDD_KEYS)
                    return (v is not None and np.ndim(v) == 0), v
                res = mdd_verdict(get, xs[k], k)
                if res:
                    return res[0], f"{k}/{cname} {res[1]}".strip()
                ok, v = call(fn, data, *args)
                last = v if not ok else "返回值里没有回撤"
    return "未测", str(last)


def test_cagr(fn, node, src):
    pos, required = nparams(node)
    r = R_MIXED
    growth = float(np.prod(1 + r))
    extra = []
    if required == 2 and re.search(r"day", pos[1], re.I):
        extra = [(1096,)]
        ok, v = call(fn, r, 1096)
        if ok and close(v, growth ** (365.25 / 1096) - 1):
            return "一致", "按日历天 365.25"
    if required == 2 and pos[1] == "T":
        ok, v = call(fn, r, 12)
        if ok and close(v, growth ** (12 / len(r)) - 1):
            return "一致", "周期由调用方传 T"
    if required > 1:
        return "未测", f"需要 {required} 个参数 {pos}"
    nav_input = input_kind(src) == "nav" and re.search(r"\[-1\]\s*/", src)
    last = "?"
    for cname, data in containers(NAV_NOT1 if nav_input else r):
        ok, v = call(fn, data)
        if not ok:
            last = v
            continue
        v = first_number(v, CAGR_KEYS)
        if nav_input:
            n = len(NAV_NOT1)
            for P in (12, 252, 244, 250, 365, 52):
                for steps in (n - 1, n):
                    if close(v, (NAV_NOT1[-1] / NAV_NOT1[0]) ** (P / steps) - 1):
                        return "一致" if steps == n - 1 else "口径不同", f"净值输入 P={P} 分母 {steps}"
            continue
        for P in (12, 252, 244, 250, 365, 52):
            lab = scaled(v, growth ** (P / len(r)) - 1)
            if lab is not None:
                return ("一致" if not lab else "口径不同"), f"P={P} {lab}".strip()
        return "口径不同", f"不是几何年化（{v}）"
    return "未测", str(last)


def test_sharpe(fn, node, src):
    pos, required = nparams(node)
    r, rf = R_MIXED, RF
    ex = r - rf
    idx = pd.period_range("2015-01", periods=len(r), freq="M").astype(str)
    if required == 2 and re.search(r"date|month|^ms$", pos[1]):
        return "未测", f"第二参数是日期 {pos}，需要同文件现金数据"
    last = "?"
    for cname, a, b in [("ndarray", r, rf), ("series", pd.Series(r, idx), pd.Series(rf, idx)), ("list", list(r), list(rf))]:
        args = (a,) if required == 1 else (a, b) if required == 2 else (a, b, 12) if required == 3 else None
        if args is None:
            return "未测", f"参数 {pos}"
        ok, v = call(fn, *args)
        if not ok:
            last = v
            continue
        if isinstance(v, np.ndarray) and v.size == 1:
            v = v.item()
        cash = fn.__globals__.get("CASH", fn.__globals__.get("RF")) if required == 1 else None
        base_x = ex if required >= 2 else r - cash if isinstance(cash, (float, np.floating)) else r
        total = base_x if isinstance(cash, (float, np.floating)) else r
        bases = [("超额÷超额标准差", base_x.mean() / base_x.std(ddof=1)),
                 ("超额÷超额标准差 ddof=0", base_x.mean() / base_x.std()),
                 ("超额÷总收益标准差", base_x.mean() / total.std(ddof=1)),
                 ("超额÷总收益标准差 ddof=0", base_x.mean() / total.std())]
        for label, base in bases:
            for P in (12, 252, 244, 250, 365, 52):
                if close(v, base * math.sqrt(P)):
                    return ("一致" if label == bases[0][0] else "口径不同"), f"{label} P={P}" + (" (调用方传超额)" if required == 1 else "")
        return "口径不同", f"其它定义（{v}）"
    return "未测", str(last)


def test_nw(fn, node, src):
    pos, required = nparams(node)
    x = NW_X
    calls = [("ndarray", (x,)), ("series", (pd.Series(x),)), ("list", ([float(v) for v in x],)),
             ("2d", (np.column_stack([x, x]),)), ("lag", (x, 6))]
    last = "无法适配签名"
    for cname, args in calls:
        if len(args) < required:
            continue
        ok, v = call(fn, *args)
        if not ok:
            last = v
            continue
        if isinstance(v, dict):
            cands = [v.get(k) for k in ("t", "neweyWest_t")]
        elif isinstance(v, (tuple, list)):
            cands = list(v)
        elif isinstance(v, np.ndarray):
            cands = v.ravel().tolist()
        else:
            cands = [v]
        for c in cands:
            if not isinstance(c, (float, int, np.floating)):
                continue
            for lag in range(0, 80):
                for adj in (False, True):
                    if close(c, ref_nw(x, lag, adj), 1e-8):
                        return ("口径不同" if adj else "一致"), f"{cname} lag={lag}" + (" 自协方差除以 n-k" if adj else "")
        last = f"t 对不上任何滞后：{cands[:3]}"
        if cname in ("ndarray",) and any(isinstance(c, (float, np.floating)) for c in cands):
            return "口径不同", last
    return "未测", str(last)


def test_stats(fn, node, src):
    """stats/metrics 类只验回撤一项（起点 1）。"""
    if not re.search(r"cummax|maximum\.accumulate|max\((pk|peak)|(pk|peak)\s*=\s*max", src):
        return "未测", "不含回撤"
    pos, required = nparams(node)
    if required > 2:
        return "未测", f"需要 {required} 个参数"
    zero = pd.Series(0.0, index=pd.period_range("2015-01", periods=24, freq="M").astype(str))
    extra = [(zero,), (np.zeros(24),)] if required == 2 else []
    if input_kind(src) != "returns":
        return "未测", "净值输入或自定义结构"
    return test_mdd(fn, node, src, MDD_KEYS, extra)


TESTS = {"holm": test_holm, "mdd": test_mdd, "cagr": test_cagr, "sharpe": test_sharpe, "nw_t": test_nw, "stats": test_stats}


# ---------------------------------------------------------------- 内联回撤扫描
def inline_drawdown(tree, src):
    """找 maximum.accumulate(X) / X.cummax()，且 X 在同一作用域由 cumprod 得到、没有补起点 1。"""
    hits = []
    scopes = [tree] + [n for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))]
    for scope in scopes:
        stmts, stack = [], list(scope.body)
        while stack:
            s = stack.pop()
            if isinstance(s, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                continue
            stmts.append(s)
            stack.extend(c for c in ast.iter_child_nodes(s) if isinstance(c, (ast.stmt, ast.excepthandler)))
        stmts.sort(key=lambda s: s.lineno)
        raw = {}  # 变量名 -> 是否是没补起点的累计净值
        for s in stmts:
            if isinstance(s, ast.Assign) and len(s.targets) == 1 and isinstance(s.targets[0], ast.Name):
                v = ast.unparse(s.value)
                is_nav = bool(re.search(r"cumprod\(", v))
                prefixed = bool(re.search(r"r_\[\s*1|concatenate|insert|hstack|append|\[1(\.0)?\]\s*\+", v))
                extrema = bool(re.search(r"maximum|cummax|\bmin\(", v))
                if not extrema:
                    raw[s.targets[0].id] = is_nav and not prefixed
            exprs = [c for c in ast.iter_child_nodes(s) if isinstance(c, ast.expr)]
            for e in exprs:
                for x in ast.walk(e):
                    target = None
                    if isinstance(x, ast.Call) and isinstance(x.func, ast.Attribute):
                        if x.func.attr == "accumulate" and "maximum" in ast.unparse(x.func) and x.args:
                            target = x.args[0]
                        elif x.func.attr == "cummax" and not x.args:
                            target = x.func.value
                            if "cummax().clip" in ast.unparse(e).replace(" ", ""):
                                continue
                    if target is None:
                        continue
                    t = ast.unparse(target)
                    if raw.get(t) or (re.search(r"cumprod\(", t) and not re.search(r"r_\[|concatenate|maximum\(", t)):
                        if any(isinstance(c, ast.Call) and ast.unparse(c.func) in ("np.maximum", "max")
                               and any(ast.unparse(a) in ("1", "1.0") for a in c.args) for c in ast.walk(e)):
                            continue
                        hits.append((s.lineno, src.splitlines()[s.lineno - 1].strip()[:150]))
    return sorted(set(hits))


def annualizers(tree):
    """代码里写死的年化倍数：sqrt(P) 与 ** (P / n)。"""
    c = collections.Counter()
    for x in ast.walk(tree):
        if isinstance(x, ast.Call) and ast.unparse(x.func) in ("math.sqrt", "np.sqrt", "sqrt") and x.args:
            a = x.args[0]
            if isinstance(a, ast.Constant) and a.value in (12, 52, 244, 250, 252, 365):
                c[("sqrt", a.value)] += 1
        if isinstance(x, ast.BinOp) and isinstance(x.op, ast.Pow) and isinstance(x.right, ast.BinOp) and isinstance(x.right.op, ast.Div):
            a = x.right.left
            if isinstance(a, ast.Constant) and a.value in (12, 52, 244, 250, 252, 365, 365.25):
                c[("pow", a.value)] += 1
    return c


def js_functions():
    files = sorted(set(ROOT.glob("scripts/**/*.mjs")) | set(ROOT.glob("scripts/**/*.js"))
                   | set((ROOT / "docs/research").rglob("*.mjs")) | set((ROOT / "docs/research").rglob("*.js"))
                   | set((ROOT / "research-py").rglob("*.mjs")))
    files = [p for p in files if "node_modules" not in p.parts and ".venv" not in p.parts]
    pat = re.compile(r"^[ \t]*(?:export\s+)?(?:(?:async\s+)?function\s+(\w+)\s*\(|(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)\n]*\)|\w+)\s*=>)", re.M)
    for p in files:
        src = p.read_text(errors="replace")
        for m in pat.finditer(src):
            name = m.group(1) or m.group(2)
            start = m.end()
            i = src.find("{", start) if m.group(1) else start
            line_end = src.find("\n", start)
            if m.group(2):
                brace = src[start:line_end].strip().startswith("{")
                i = src.find("{", start) if brace else -1
            if i < 0:
                body = src[start:line_end]
            else:
                depth, j = 0, i
                if m.group(1):
                    paren, k = 1, start
                    while k < len(src) and paren:
                        paren += {"(": 1, ")": -1}.get(src[k], 0)
                        k += 1
                    i = j = src.find("{", k)
                while j < len(src):
                    depth += {"{": 1, "}": -1}.get(src[j], 0)
                    j += 1
                    if depth == 0:
                        break
                body = src[i:j]
            body = re.sub(r"//[^\n]*|/\*.*?\*/", "", body, flags=re.S)
            yield str(p.relative_to(ROOT)), name, src.count("\n", 0, m.start()) + 1, hashlib.sha1(re.sub(r"\s+", "", body).encode()).hexdigest()[:12]


# ---------------------------------------------------------------- 回测 ↔ 前推对拍（L-042 风格轮动）
JS_DRIVER = """
import { readFileSync } from 'node:fs'
import { readingFor } from './scripts/lib/style-rotation-shadow.mjs'
const { months, prices } = JSON.parse(readFileSync(0, 'utf8'))
console.log(JSON.stringify(months.map(t => readingFor('us', prices, t))))
"""
ETF_US = {"V+": "IVE", "V-": "IVW", "M+": "MTUM", "P+": "QUAL", "S+": "IJR", "MKT": "IVV"}


def parity_l042():
    """回测的长历史月收益合成月末价格，喂给 JS 前推规则，逐月与 Python weights() 比权重。"""
    path = ROOT / "docs/research/style-rotation-2026-11-28/run.py"
    tree = ast.parse(path.read_text())
    node = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "weights")
    weights = extract(tree, node)
    legs = list(ETF_US)
    weights.__globals__.update(LEGS=legs, PAIRS=[("V+", "V-"), ("M+", "MKT"), ("P+", "MKT"), ("S+", "MKT")])
    out = []
    for market in ("us", "dxus", "em"):
        df = pd.read_csv(path.parent / "inputs" / f"legs_{market}.csv", index_col="month")[legs].dropna()
        price = (1 + df).cumprod()
        first = str(pd.Period(df.index[0], "M") - 1)
        prices = {ETF_US[l]: [[first + "-28", 1.0]] + [[m + "-28", float(v)] for m, v in price[l].items()] for l in legs}
        months = list(df.index[12:])
        res = subprocess.run(["node", "--input-type=module", "-e", JS_DRIVER], cwd=ROOT, capture_output=True, text=True,
                             check=True, input=json.dumps({"months": months, "prices": prices}))
        bad = collections.Counter()
        samples = []
        for month, rd in zip(months, json.loads(res.stdout)):
            w1 = weights(df, "R1", [month], 12, 2).iloc[0]
            w2 = weights(df, "R2", [month], 12, 2).iloc[0]
            w2["MKT"] += 0.2  # Python 是五对各 20%；ETF 版投资因子没有 ETF，固定放大盘
            if set(w1[w1 > 0].index) != set(rd["r1"]):
                bad["R1"] += 1
                samples.append((month, "R1", rd["r1"], sorted(w1[w1 > 0].index)))
            if any(abs(w2[l] - rd["r2"][l]) > 1e-9 for l in legs):
                bad["R2"] += 1
                samples.append((month, "R2", rd["r2"], {l: round(float(w2[l]), 2) for l in legs}))
        out.append((market, len(months), months[0], months[-1], dict(bad), samples[:3]))
    return out


# ---------------------------------------------------------------- 研究骨架与登记簿
def ledger_rows():
    return [[c.strip() for c in ln.split("|")[1:-1]] for ln in (ROOT / "docs/research/LEDGER.md").read_text().splitlines()
            if re.match(r"\| L-\d+", ln)]


def role(name):
    for label, pat in (("测试", r"test_"), ("取数/快照", r"(fetch|capture|collect|source|download|crawl|probe|sse|szse|em|yahoo|pull)"),
                       ("登记/发布", r"(register|freeze|prereg|ledger|publish|report|render|export)"),
                       ("独立复算", r"(audit|check|verify|recheck|repro|replic|cross)")):
        if re.match(pat, name):
            return label
    return "主计算"


def skeleton(n=20):
    """登记簿里最近 n 份已出结果的 short-term / long-term 研究。"""
    dirs = []
    for r in reversed(ledger_rows()):
        m = re.search(r"((?:short|long)-term-[a-z0-9-]+-\d{4}-\d\d-\d\d)", "|".join(r))
        if m and m[1] not in dirs and (ROOT / "docs/research" / m[1] / "RESULTS.md").exists():
            dirs.append(m[1])
        if len(dirs) == n:
            break
    lines, has = collections.Counter(), collections.Counter()
    steps = {"读 gzip/json": r"gzip\.(decompress|open)", "sha256": r"sha256\(", "Holm": r"[Hh]olm",
             "HAC/t/自助": r"default_rng|stdtr|erfc|scipy|1 - \w+ ?/ ?\d", "费用常数": r"FEE|fee ?=|RATE",
             "回撤": r"peak|maximum\.accumulate|cummax", "过线门槛": r"gates|passes|observe|watch", "写结果 json": r"results?\.json"}
    for d in dirs:
        files = [p for p in (ROOT / "docs/research" / d).rglob("*") if p.suffix in (".py", ".mjs") and ".working" not in p.parts]
        for p in files:
            lines[role(p.name)] += p.read_text(errors="replace").count("\n")
        main_src = "".join(p.read_text(errors="replace") for p in files if not p.name.startswith("test_"))
        for k, pat in steps.items():
            has[k] += bool(re.search(pat, main_src))
    return dirs, {k: round(v / len(dirs)) for k, v in lines.items()}, round(sum(lines.values()) / len(dirs)), dict(has)


def ledger_audit():
    rows = ledger_rows()
    last = rows[-60:]
    zero = sum(bool(re.match(r"\**0\s*(个)?\s*确认", r[5])) for r in last if len(r) > 5)
    dec = [r for r in rows if r[1] >= "2026-12-01"]
    judged = [(r[0], r[5][:40], "超预算" in r[5]) for r in dec
              if re.match(r"\**[1-9]\d*\s*(（|组|判定|个|份|$|\()", r[5])]
    return {"总条数": len(rows), "最近60条": (last[0][0], last[-1][0]), "最近60条中0确认": zero, "12月条数": len(dec),
            "12月带确认/判定名额的条目(编号, 候选数, 是否标超预算)": judged,
            "标题含阴缩阳放": [r[0] for r in rows if "阴缩阳放" in r[2]]}


def main():
    rows, inline, ann, files, parse_fail = [], [], collections.Counter(), 0, []
    lines = 0
    for p in py_files():
        files += 1
        src = p.read_text(errors="replace")
        lines += src.count("\n")
        try:
            tree = ast.parse(src)
        except SyntaxError:
            parse_fail.append(str(p.relative_to(ROOT)))
            continue
        rel = str(p.relative_to(ROOT))
        inline += [(rel, ln, text) for ln, text in inline_drawdown(tree, src)]
        ann.update(annualizers(tree))
        for node in ast.walk(tree):
            if not isinstance(node, ast.FunctionDef) or node.name.startswith("test_"):
                continue
            for cat, pat in CATEGORIES.items():
                if not re.fullmatch(pat, node.name):
                    continue
                if cat in ("mdd", "cagr") and node.name in ("dd", "ann"):
                    body = ast.unparse(node)
                    if not re.search(r"peak|pk|cummax|maximum|\*\*", body):
                        continue
                row = {"category": cat, "file": rel, "line": node.lineno, "name": node.name,
                       "variant": normalized(node), "verdict": "", "note": ""}
                if cat in TESTS:
                    body = ast.get_source_segment(src, node)
                    if nparams(node) is None:
                        row["verdict"], row["note"] = "未测", "方法（带 self）"
                    else:
                        try:
                            fn = extract(tree, node)
                        except BaseException as e:
                            row["verdict"], row["note"] = "未测", f"抽取失败 {type(e).__name__}: {e}"[:100]
                        else:
                            row["verdict"], row["note"] = TESTS[cat](fn, node, body)
                rows.append(row)
                break
    with open(OUT / "D-functions.csv", "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)

    print(f"Python 文件 {files}，约 {lines} 行，解析失败 {len(parse_fail)} {parse_fail}")
    print("\n## 盘点（类别：份数 / 归一化后不同写法 / 所在文件）")
    for cat in CATEGORIES:
        sub = [r for r in rows if r["category"] == cat]
        print(f"{cat}: {len(sub)} / {len({r['variant'] for r in sub})} / {len({r['file'] for r in sub})}")
    print("\n## JS / mjs")
    js = list(js_functions())
    print(f"函数总数 {len(js)}，文件 {len({j[0] for j in js})}")
    for cat, pat in JS_CATEGORIES.items():
        sub = [j for j in js if re.fullmatch(pat, j[1])]
        print(f"{cat}: {len(sub)} / {len({j[3] for j in sub})} / {len({j[0] for j in sub})}")
    print("\n## 对拍")
    for cat in TESTS:
        sub = [r for r in rows if r["category"] == cat]
        print(cat, dict(collections.Counter(r["verdict"] for r in sub)))
        print("   口径：", collections.Counter(re.sub(r"（[^（）]*[0-9][^（）]*）", "", r["note"]) for r in sub if r["verdict"] in ("口径不同", "一致")).most_common(12))
    print("\n## 函数对拍判为真错")
    for r in rows:
        if r["verdict"] == "真错":
            print(f"{r['category']} {r['file']}:{r['line']} {r['name']} — {r['note']}")
    print(f"\n## 内联回撤没补起点 1（静态扫描，含函数内与脚本顶层）：{len(inline)} 处，{len({i[0] for i in inline})} 个文件")
    for f, ln, text in inline:
        print(f"{f}:{ln}: {text}")
    print("\n## 回测↔前推对拍 L-042（市场, 比对月数, 起, 止, 不一致数, 样例）")
    for line in parity_l042():
        print(line)
    dirs, by_role, mean_lines, has = skeleton()
    print(f"\n## 最近 20 份研究骨架：平均 {mean_lines} 行/份，按角色 {by_role}")
    print("   含该步骤的份数（/20）", has)
    print("  ", dirs)
    print("\n## 登记簿")
    for k, v in ledger_audit().items():
        print(k, v)
    print("\n## 写死的年化倍数（全部代码）")
    print(sorted(ann.items()))


if __name__ == "__main__":
    main()
