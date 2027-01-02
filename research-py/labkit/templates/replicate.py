"""{{title}}：第二份独立计算。用法 python replicate.py <inputs 目录> <输出 json>

照 {{plan}} 从头再写一遍，只用标准库、numpy、pandas、scipy；不导入 labkit，也不看主实现——否则同一个错会出现两次。
输入目录由 replicate 命令备好，文件名同 inputs.lock.json。写的时候要先看数据：stored 是 inputs 的在本目录 inputs/，
是 snapshot 的在 research-py/.snapshots/<sha256 前两位>/<sha256>。
stored 是 factor-data 的（行情库）只许这样读：from labkit.inputs import load_prices
按预注册里的名字输出指标，至少要有 {{required}}。收益率和回撤用小数，_pp 用百分点。
新增确认研究要取得通过类等级，须复算门槛两侧的指标，包括分段、压力情景和原始 p 值。
净值研究还须在输出 json 旁写 nav.csv（date, nav, bench_nav），逐日比较策略与基准。
逐笔研究按笔计算 e.mean，先按进场日平均再计算 e.t 和 e.p。
"""

import json
import sys
from pathlib import Path


def main(inputs: Path, out: Path) -> None:
    metrics = {}                                                             # 【待填：自己的计算】
    out.write_text(json.dumps(metrics))


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
