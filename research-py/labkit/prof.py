"""性能排查：把现成工具包一层，不用记各自的参数。工具在独立依赖组，默认不装。"""

from __future__ import annotations

import subprocess
import sys
from collections.abc import Sequence
from importlib.util import find_spec
from pathlib import Path

from .errors import LabError

TOOLS = {"pyinstrument": "时间花在哪（先用这个）", "memray": "内存花在哪", "viztracer": "逐次调用的时间线"}
RESEARCH_PY = Path(__file__).resolve().parents[1]


def profile(tool: str, target: Sequence[str], out: Path) -> tuple[int, Path]:
    """target 是 labkit 的一条命令，或一个 .py 脚本加参数。返回（退出码，报告路径）。"""
    if find_spec(tool) is None:
        raise LabError(f"没装 {tool}；在 research-py 下运行 uv sync --group profile，用完可再跑 uv sync 卸掉")
    if not target:
        raise LabError("没说要测什么；例如 profile --tool memray -- check <研究目录>，或 -- 某个脚本.py 参数")
    what = list(target) if target[0].endswith(".py") else ["-m", "labkit", *target]
    out.mkdir(parents=True, exist_ok=True)
    report = out / {"pyinstrument": "time.html", "memray": "memory.bin", "viztracer": "trace.json"}[tool]
    options = {"pyinstrument": ["-r", "html", "-o", str(report)], "memray": ["run", "--force", "-o", str(report)],
               "viztracer": ["-o", str(report)]}[tool]
    code = subprocess.run([sys.executable, "-m", tool, *options, *what], cwd=RESEARCH_PY).returncode
    if tool == "memray" and report.exists():
        html = report.with_suffix(".html")
        subprocess.run([sys.executable, "-m", "memray", "flamegraph", "--force", "-o", str(html), str(report)], cwd=RESEARCH_PY)
        report = html
    if not report.exists():
        raise LabError(f"{tool} 没写出报告（退出码 {code}）；先单独跑一遍要测的命令，确认它本身能跑完")
    return code, report
