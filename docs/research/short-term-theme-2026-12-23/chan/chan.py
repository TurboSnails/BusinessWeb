"""缠论结构（单只股票、复权 OHLC）：包含处理 → 分型 → 笔（新笔）→ 中枢（笔中枢）→ 三类买卖点。

全部按 bar 顺序一次扫描，第 t 根只用到 [0, t]，因此信号一经发出不会改写（test_chan.py 验证截断不变性）。
规则与出处见 SPEC-MID.md。本模块不计算任何买入后的收益。
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

TOP, BOT = 1, -1
MIN_MERGED_GAP = 3   # 新笔：两分型中心 K（包含处理后）序号差 ≥ 3，即两个分型不共用 K 线
MIN_RAW_BETWEEN = 3  # 新笔：顶最高、底最低两根原始 K 之间（不含两端）至少 3 根原始 K

# 买点 b1 趋势背驰 / b2 / b3，卖点 s1 / s2 / s3；b1p、s1p 盘整背驰（只报告）；bot / top 笔端分型确认（做 T 用）
KINDS = ("b1", "b2", "b3", "s1", "s2", "s3", "b1p", "s1p", "bot", "top")


@dataclass(frozen=True)
class Signal:
    kind: str
    bar: int      # 买卖点所在原始 K 序号（笔端极值 K）
    known: int    # 确认日 K 序号（收盘后可知）
    price: float  # 买点 = 该笔端最低价（止损参考），卖点 = 最高价


@dataclass
class Point:
    typ: int      # TOP / BOT
    m: int        # 合并 K 序号
    raw: int      # 极值所在原始 K
    price: float  # 顶 = 高，底 = 低
    high: float   # 极值合并 K 的高点


@dataclass
class Center:
    zd: float
    zg: float
    dd: float
    gg: float
    start: int    # 第一笔序号
    end: int      # 最后一笔序号


def macd_hist(close, fast: int = 12, slow: int = 26, sig: int = 9) -> list[float]:
    a, b, c = 2 / (fast + 1), 2 / (slow + 1), 2 / (sig + 1)
    ef = es = float(close[0])
    dea = 0.0
    out = []
    for x in close:
        ef += a * (x - ef)
        es += b * (x - es)
        dif = ef - es
        dea += c * (dif - dea)
        out.append(2 * (dif - dea))
    return out


class Chan:
    """confirm='fx'：笔端分型确认即发信号（主规则）；'lock'：反向笔成立、端点不可能再移动时才发。"""

    def __init__(self, high, low, close, confirm: str = "fx"):
        assert confirm in ("fx", "lock")
        self.h = np.asarray(high, float).tolist()
        self.l = np.asarray(low, float).tolist()
        self.hist = macd_hist(np.asarray(close, float).tolist()) if len(self.h) else []
        self.confirm = confirm
        # 合并 K
        self.mh: list[float] = []
        self.ml: list[float] = []
        self.hi: list[int] = []
        self.li: list[int] = []
        self.pts: list[Point] = []
        self.centers: list[Center] = []        # 已结束
        self.center: Center | None = None      # 进行中
        self.search_from = 1                   # 中枢第一笔的最小序号（之前要有一笔进入段）
        self.strokes: list[tuple[float, float, int]] = []   # 已锁定的笔 (低, 高, 方向)
        self.is1: dict[int, bool] = {}         # 端点序号 → 该端点是否一类买卖点（锁定时即最终值）
        self.signals: list[Signal] = []
        self._seen: set[tuple[str, int]] = set()
        self._pending: dict[str, Signal] = {}
        for t in range(len(self.h)):
            self._bar(t)

    # ------------------------------------------------------------ 包含处理与分型
    def _bar(self, t: int) -> None:
        h, l, mh, ml = self.h[t], self.l[t], self.mh, self.ml
        if mh and ((h <= mh[-1] and l >= ml[-1]) or (h >= mh[-1] and l <= ml[-1])):
            up = len(mh) < 2 or mh[-1] > mh[-2]
            if (h > mh[-1]) if up else (h < mh[-1]):
                mh[-1], self.hi[-1] = h, t
            if (l > ml[-1]) if up else (l < ml[-1]):
                ml[-1], self.li[-1] = l, t
            return
        mh.append(h)
        ml.append(l)
        self.hi.append(t)
        self.li.append(t)
        if len(mh) < 3:
            return
        m = len(mh) - 2   # 第三根合并 K 出现，m 处分型从此不再变化
        if mh[m] > mh[m - 1] and mh[m] > mh[m + 1]:
            self._fractal(Point(TOP, m, self.hi[m], mh[m], mh[m]), t)
        elif mh[m] < mh[m - 1] and mh[m] < mh[m + 1]:
            self._fractal(Point(BOT, m, self.li[m], ml[m], mh[m]), t)

    # ------------------------------------------------------------ 笔
    def _valid(self, p: Point, f: Point) -> bool:
        if f.m - p.m < MIN_MERGED_GAP or f.raw - p.raw - 1 < MIN_RAW_BETWEEN:
            return False
        top, bot = (f, p) if f.typ == TOP else (p, f)
        if top.high <= bot.high:          # 课 77：顶 K 区间至少有一部分高于底 K
            return False
        if f.typ == TOP:                  # 终点必须是本笔内的极值
            return f.price >= max(self.h[p.raw:f.raw + 1])
        return f.price <= min(self.l[p.raw:f.raw + 1])

    def _fractal(self, f: Point, t: int) -> None:
        pts = self.pts
        if not pts:
            pts.append(f)
            return
        last = pts[-1]
        if f.typ == last.typ:             # 同类分型：更极端的顶 / 底延伸当前笔
            if (f.price - last.price) * f.typ <= 0:
                return
            pts[-1] = f
        elif self._valid(last, f):
            pts.append(f)
            if len(pts) >= 3:
                self._lock(len(pts) - 3, t)
        else:
            return
        if len(pts) >= 2:
            self._judge(t)

    # ------------------------------------------------------------ 中枢
    def _lock(self, k: int, t: int) -> None:
        """第 k 笔两端都不会再动：发 'lock' 模式的信号，再并入中枢。"""
        if self.confirm == "lock":
            for s in self._pending.values():
                self.signals.append(Signal(s.kind, s.bar, t, s.price))
        self._pending = {}
        a, b = self.pts[k], self.pts[k + 1]
        lo, hi = min(a.price, b.price), max(a.price, b.price)
        self.strokes.append((lo, hi, b.typ))
        c = self.center
        if c is not None:
            if lo <= c.zg and hi >= c.zd:
                c.dd, c.gg, c.end = min(c.dd, lo), max(c.gg, hi), k
                return
            # 这一笔完全在中枢外（未回到中枢）→ 中枢结束；上一笔是离开段，不计入中枢波动区间 [DD, GG]
            c.end = max(k - 2, c.start + 2)
            own = self.strokes[c.start:c.end + 1]
            c.dd, c.gg = min(x[0] for x in own), max(x[1] for x in own)
            self.centers.append(c)
            self.center = None
            self.search_from = k
        if k - 2 >= self.search_from:
            three = self.strokes[k - 2:k + 1]
            zg, zd = min(x[1] for x in three), max(x[0] for x in three)
            if zg > zd:
                self.center = Center(zd, zg, min(x[0] for x in three), max(x[1] for x in three), k - 2, k)

    # ------------------------------------------------------------ 买卖点
    def _area(self, k: int, sign: int) -> float:
        """第 k 笔区间内与笔同向的 MACD 柱面积。"""
        a, b = self.pts[k].raw, self.pts[k + 1].raw
        return sum(x * sign for x in self.hist[a:b + 1] if x * sign > 0)

    def _emit(self, kind: str, n: int, end: Point, t: int) -> None:
        if (kind, n) in self._seen:
            return
        s = Signal(kind, end.raw, t, end.price)
        if self.confirm == "fx":
            self._seen.add((kind, n))
            self.signals.append(s)
        else:
            self._pending[kind] = s

    def _judge(self, t: int) -> None:
        """当前笔 = pts[n] → pts[n+1]（终点刚确认或刚延伸）。中枢只含此前已锁定的笔。"""
        pts = self.pts
        n = len(pts) - 2
        end = pts[-1]
        d = end.typ            # 当前笔方向：TOP 向上，BOT 向下
        buy = d == BOT
        p = "b" if buy else "s"
        if self.confirm == "lock":
            self._pending = {}  # 端点延伸后只保留最终端点的判定
        self._emit("bot" if buy else "top", n, end, t)

        one = False
        c = self.center
        if c is not None:
            # 三类：上一笔离开中枢，本笔回试不回中枢
            prev_lo, prev_hi, _ = self.strokes[n - 1]
            if (buy and prev_hi > c.zg and end.price > c.zg) or (not buy and prev_lo < c.zd and end.price < c.zd):
                self._emit(p + "3", n, end, t)
            # 一类：本笔创出中枢波动区间之外的新极值，且 MACD 面积小于进入段
            if (end.price < c.dd) if buy else (end.price > c.gg):
                a = c.start - 1 if self.strokes[c.start - 1][2] == d else c.start - 2
                if a >= 0 and self._area(n, d) < self._area(a, d):
                    prev = self.centers[-1] if self.centers else None
                    trend = prev is not None and ((c.gg < prev.dd) if buy else (c.dd > prev.gg))
                    one = trend
                    self._emit(p + ("1" if trend else "1p"), n, end, t)
        self.is1[n + 1] = one
        # 二类：上一个同向端点是一类买卖点，本笔不创新低 / 新高
        if n >= 1 and self.is1.get(n - 1) and (end.price - pts[n - 1].price) * d < 0:
            self._emit(p + "2", n, end, t)


def signals(high, low, close, confirm: str = "fx") -> list[Signal]:
    return Chan(high, low, close, confirm).signals
