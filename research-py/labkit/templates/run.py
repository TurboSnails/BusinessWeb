"""{{title}}：自带计算脚本。用法 python run.py <inputs 目录> <输出目录>

二选一输出：
- trades.csv：entry_date, exit_date, asset, net_ret（扣费后的小数收益）
- nav.csv：date, nav, bench_nav（夏普要减现金时再加一列 cash：当日现金收益）
能算就再写成本翻倍与晚一期两份：同名加后缀，例如 trades-cost2x.csv、trades-late.csv。
净值表日期严格递增，压力情景与主表逐日对齐。成本翻倍逐笔表保持同一批标的、进出日期和笔数。
若要检验晚一期成交，在预注册里写明怎么逐笔核对原始信号。
输出哪一种、门槛是什么，写在 study.json 的 custom 里。
"""

import sys
from pathlib import Path

import pandas as pd


def main(inputs: Path, out: Path) -> None:
    prices = pd.read_csv(inputs / "prices.csv", parse_dates=["date"])        # 【待填：自己的计算】
    raise NotImplementedError(len(prices))


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
