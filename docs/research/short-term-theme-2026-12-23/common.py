"""冻结检查、登记、打印。"""
from __future__ import annotations

import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
REL = "docs/research/short-term-theme-2026-12-23"
CODE = ["PLAN.md", "signals.py", "engine.py", "lib.py", "common.py", "run_short.py", "run_mid.py", "holm.py",
        "chan/chan.py", "chan/signals_mid.py", "panel/rotation_signals.py"]


def require_frozen() -> str:
    """计划与全部计算代码都须已推送到 origin/main 且本地没有改动。返回最后一次改动它们的提交。"""
    git = lambda *a: subprocess.run(["git", *a], cwd=ROOT, capture_output=True, text=True)
    paths = [f"{REL}/{f}" for f in CODE]
    for p in paths:
        if git("cat-file", "-e", f"origin/main:{p}").returncode:
            raise SystemExit(f"还没有冻结：{p} 不在 origin/main 上")
    if git("diff", "--quiet", "origin/main", "--", *paths).returncode:
        raise SystemExit("还没有冻结：计算代码或 PLAN.md 与 origin/main 不同")
    return git("log", "-1", "--format=%H", "origin/main", "--", *paths).stdout.strip()


def record(name: str, H: int, mode: str, stats: dict, params: dict) -> None:
    from factorlab import events
    src = "".join((HERE / f).read_text() for f in CODE if f.endswith(".py"))
    events.record(f"L159_{name}", params | {"engine": "L-159 engine.py"}, mode, H, stats, "L159-short",
                  "user request 2026-12-23: 短线题材 / 预埋 / 做 T / 缠论", note="成交与对照见 docs/research/short-term-theme-2026-12-23/engine.py", signal_source=src)


def show(name: str, s: dict) -> None:
    f = lambda k, m=100: f"{s[k] * m:+.2f}" if s.get(k) is not None else "—"
    print(f"{name:30s} n {s.get('n', 0):6d} 天 {s.get('n_days', 0):4d} | 净 {f('net')}% 对照 {f('ctrl')}% 差 {f('mean')}% 扣费前差 {f('ex_gross')}% "
          f"t {f('t_hac', 1)} p {f('p_boot', 1)} | 前段 {f('before2017')} 后段 {f('from2017')} 双滑点 {f('ex2')} {s.get('note', '')}", flush=True)
