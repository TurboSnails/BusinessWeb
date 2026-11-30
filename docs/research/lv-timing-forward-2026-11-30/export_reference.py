"""L-110 上线前核对第 1 步：原样运行 L-109 附录 3 的 lv_fuse.py（经 erp_channel.py / _base.py），导出逐日参考序列，
供 check-formula.mjs 与前推脚本的公式逐日对照。

- 不改动 lv_fuse.py / erp_channel.py / _base.py 的任何计算；只做两件事：
  ① 把 _base.py 的原始数据目录 RAW 指到 --raw（data-raw 不入库，worktree 里没有，默认用仓库根目录下的 data-raw）；
  ② 屏蔽这两个脚本运行时对自身结果文件（lv-fuse-results.json、erp-channel-results.json）的改写。
- 输出（--out，默认标准输出）：{dates, first, T, bull, gold, dead, zc, bF2, navLVF2, navLVMIX50, metrics2014}。

用法（仓库根目录）：
  research-py/.venv/bin/python docs/research/lv-timing-forward-2026-11-30/export_reference.py --raw <data-raw/erp-timing-cn/raw> --out <file.json>
"""
from __future__ import annotations

import argparse
import contextlib
import io
import json
import math
import pathlib
import runpy
import sys
import types

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SRC = ROOT / "docs/research/dividend-spread-variants-2026-11-30"

ap = argparse.ArgumentParser()
ap.add_argument("--raw", default=str(ROOT / "data-raw/erp-timing-cn/raw"))
ap.add_argument("--out", default="-")
args = ap.parse_args()

# ① _base.py 原文，只替换 RAW 一行
base_src = (SRC / "_base.py").read_text(encoding="utf-8")
line = 'RAW = ROOT / "data-raw/erp-timing-cn/raw"'
assert base_src.count(line) == 1
base_src = base_src.replace(line, f"RAW = Path({str(pathlib.Path(args.raw).resolve())!r})")

# ② 屏蔽结果文件写入
_write_text = pathlib.Path.write_text
def _guarded(self, *a, **k):
    if self.resolve().parent == SRC:
        return len(a[0]) if a else 0
    return _write_text(self, *a, **k)
pathlib.Path.write_text = _guarded

sys.path.insert(0, str(SRC))
mod = types.ModuleType("_base")
mod.__file__ = str(SRC / "_base.py")
sys.modules["_base"] = mod
exec(compile(base_src, str(SRC / "_base.py"), "exec"), mod.__dict__)

with contextlib.redirect_stdout(io.StringIO()):
    g = runpy.run_path(str(SRC / "lv_fuse.py"), run_name="lv_fuse")
pathlib.Path.write_text = _write_text

E = g["E"]
B = sys.modules["_base"]
gold, dead = B.macd_cross(B.TR)
F2 = "LV-F2：红利低波 30/50/70% + 其余影子"
MIX = "LV-MIX50：50% 红利低波 + 50% 影子做沪深300"


def clean(xs):
    return [None if (isinstance(x, float) and math.isnan(x)) else x for x in xs]


out = {
    "note": "lv_fuse.py 原样运行的逐日参考序列（日历 = asset_000300 日期）",
    "dates": [str(d.date()) for d in E.CAL],
    "first": int(E.FIRST),
    "T": [int(x) for x in E.T],
    "bull": [bool(x) for x in B.BULL],
    "gold": [bool(x) for x in gold],
    "dead": [bool(x) for x in dead],
    "zc": clean([float(x) for x in g["zc"]]),
    "bF2": clean([float(x) for x in g["b_f2"]]),
    "lv": clean([float(x) for x in g["LV"]]),
    "navLVF2": [float(x) for x in g["RUNS"][F2]["nav"]],
    "navLVMIX50": [float(x) for x in g["RUNS"][MIX]["nav"]],
    "metrics2014": {"LVF2": g["res"][F2]["2014 起"], "LVMIX50": g["res"][MIX]["2014 起"]},
}
text = json.dumps(out, ensure_ascii=False)
if args.out == "-":
    print(text)
else:
    pathlib.Path(args.out).write_text(text + "\n", encoding="utf-8")
