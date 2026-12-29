"""美国上年四季度消费增速处于历史高位时，次年 7 月起一年改持现金：第二份独立计算。用法 python replicate.py <inputs 目录> <输出 json>

照 PLAN.md 从头再写一遍，只读输入目录，只用标准库、numpy、pandas、scipy；
不导入 labkit，也不看主实现——否则同一个错会出现两次。
输出的名字与 results.json 相同（小数，不是百分数），至少要有：s.cagr、s.maxdd、b.cagr、b.maxdd
可在输出 json 旁边另写 nav.csv（date, nav），命令会逐日比较。
"""

import json
import sys
from pathlib import Path


def main(inputs: Path, out: Path) -> None:
    metrics = {}                                                             # 【待填：自己的计算】
    out.write_text(json.dumps(metrics))


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
