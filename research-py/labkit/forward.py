"""前推：从保存的状态继续，每个交易日追加一行。记账、决策与回测走同一个 Engine。

目录里三个文件：`state.json`（引擎状态、冻结的设置、每一行的哈希）、`decisions.jsonl`、`daily.csv`。
写入时先换 state.json（内含本次新增的行），再换两个数据文件；中途断电，下次按 state.json 补齐。
除此以外，已写入的行有任何改动、增删都抛 FrozenViolation，不覆盖。
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import re
from collections.abc import Sequence
from dataclasses import asdict, dataclass, field, is_dataclass
from pathlib import Path
from typing import Any

import pandas as pd

from .engine import Book, Engine, init_state, state_from_json, state_to_json
from .errors import EXIT_FROZEN, EXIT_OK, CalendarUnknown, FrozenViolation
from .schedule import day, position
from .types import DECISION_COLUMNS, DayRow, EngineState, Panel, RunConfig, Strategy

STATE, DECISIONS, DAILY = "state.json", "decisions.jsonl", "daily.csv"
DAILY_COLUMNS = ("date", "nav", "ret", "cost", "cash_weight", "weights", "flags", "fills", "late", "recorded_at")
NAV_TOL = 1e-9


@dataclass(frozen=True)
class ForwardReport:
    """revisions 是数据修订（退出码 0），rule_changes 是规则改动（退出码 2）；每条含 date 与 what。

    读到的内容一变，就分不清决策是数据还是规则引起的。所以 rule_changes 为空只对 checked 次决策有效；
    复权价整体变动后，读历史价的策略可能一次都核对不了，这时只能靠源码哈希。
    """

    last_date: str | None                          # 已处理到的交易日
    new_days: tuple[str, ...] = ()
    new_decisions: tuple[str, ...] = ()
    late_decisions: tuple[str, ...] = ()           # 本次写入里晚于成交时点的，不计入前推判定
    revisions: tuple[dict[str, str], ...] = ()
    rule_changes: tuple[dict[str, str], ...] = ()
    checked: int = 0                               # 整段核对时，规则核对过的决策次数
    unchecked: int = 0                             # 因数据修订没法核对规则的决策次数

    @property
    def exit_code(self) -> int:
        return EXIT_FROZEN if self.rule_changes else EXIT_OK


# ---------------------------------------------------------------- 文件
def _hash(line: str) -> str:
    return hashlib.sha256(line.encode()).hexdigest()[:16]


def _csv_line(values: Sequence[Any]) -> str:
    out = io.StringIO()
    csv.writer(out, lineterminator="").writerow(values)
    return out.getvalue()


def _json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, allow_nan=False)


def _replace_file(path: Path, text: str) -> None:
    tmp = path.with_name(path.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


@dataclass
class _Log:
    """一个前推目录。lines 是已写入的全部行，fresh 是本次新增、还没落盘的行。"""

    folder: Path
    frozen: dict[str, Any]
    state: EngineState
    warmed_to: str | None = None                   # start 之前的预备决策处理到哪天
    late_position: bool = False                    # 当前持仓是否来自补录的决策
    updated_at: str | None = None
    lines: dict[str, list[str]] = field(default_factory=lambda: {DECISIONS: [], DAILY: [_csv_line(DAILY_COLUMNS)]})
    fresh: dict[str, list[str]] = field(default_factory=lambda: {DECISIONS: [], DAILY: []})

    @classmethod
    def load(cls, folder: Path) -> _Log | None:
        path = folder / STATE
        if not path.exists():
            left = [n for n in (DECISIONS, DAILY) if (folder / n).exists()]
            if left:
                raise FrozenViolation(f"有 {'、'.join(left)} 却没有 {STATE}；请从版本库恢复，不要重新开始")
            return None
        try:
            saved = json.loads(path.read_text(encoding="utf-8"))
            if saved.pop("hash") != _hash(_json(saved)):
                raise ValueError("内容与写入时的哈希不符")
        except (ValueError, KeyError, TypeError, AttributeError) as e:
            raise FrozenViolation(f"{STATE} 损坏或被改过（{type(e).__name__}：{e}）；请从版本库恢复，不要手工修改") from None
        log = cls(folder, saved["frozen"], state_from_json(_json(saved["engine"])), saved["warmed_to"],
                  saved["late_position"], saved["updated_at"])
        for name in (DECISIONS, DAILY):
            log.lines[name] = log._read(name, saved["lines"][name], saved["last_write"][name])
        return log

    def _read(self, name: str, hashes: list[str], last_write: list[str]) -> list[str]:
        path = self.folder / name
        lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
        if last_write and [_hash(x) for x in lines] == hashes[:len(hashes) - len(last_write)]:
            lines += last_write                    # 上次换完 state.json 就中断了
            _replace_file(path, "".join(x + "\n" for x in lines))
        for i in range(max(len(lines), len(hashes))):
            if i >= len(lines) or i >= len(hashes) or _hash(lines[i]) != hashes[i]:
                found = re.search(r"\d{4}-\d{2}-\d{2}", lines[i]) if i < len(lines) else None
                what = "被删除" if i >= len(lines) else "是多出来的" if i >= len(hashes) else "与写入时不同"
                raise FrozenViolation(f"{name} 第 {i + 1} 行{f'（{found[0]}）' if found else ''}{what}；"
                                      "前推记录只能追加，请从版本库恢复")
        return lines

    def save(self, now: str) -> None:
        self.folder.mkdir(parents=True, exist_ok=True)
        self.updated_at = now
        for name, new in self.fresh.items():
            self.lines[name] += new
        # 首次建档时表头也算本次写入
        last_write = {n: self.lines[n] if not (self.folder / n).exists() else new for n, new in self.fresh.items()}
        content = {
            "frozen": self.frozen, "engine": json.loads(state_to_json(self.state)), "warmed_to": self.warmed_to,
            "late_position": self.late_position, "updated_at": now, "last_write": last_write,
            "lines": {n: [_hash(x) for x in lines] for n, lines in self.lines.items()}}
        content["hash"] = _hash(_json(content))
        _replace_file(self.folder / STATE, json.dumps(content, ensure_ascii=False, indent=1) + "\n")
        for name, lines in self.lines.items():
            if last_write[name] or not (self.folder / name).exists():
                _replace_file(self.folder / name, "".join(x + "\n" for x in lines))
        self.fresh = {DECISIONS: [], DAILY: []}

    def decisions(self) -> list[dict[str, Any]]:
        return [json.loads(x) for x in self.lines[DECISIONS] + self.fresh[DECISIONS]]


# ---------------------------------------------------------------- 冻结的设置
def _frozen(strategy: Strategy, panel: Panel, cfg: RunConfig, start) -> dict[str, Any]:
    if not is_dataclass(cfg.costs):
        raise ValueError(f"成本模型 {type(cfg.costs).__qualname__} 不是 dataclass，记不下费率，中途改了也查不出来；"
                         "前推请给它加上 @dataclass(frozen=True)")
    return json.loads(_json({
        "name": strategy.name, "version": strategy.version, "fields": strategy.fields, "features": strategy.features,
        "lookback": strategy.lookback, "schedule": asdict(strategy.schedule), "fill": asdict(cfg.fill),
        "costs": repr(cfg.costs), "hold": cfg.hold, "charge_initial": cfg.charge_initial, "seed": cfg.seed,
        "allow_leverage_reason": cfg.allow_leverage_reason, "start": str(day(start).date()), "basis": panel.meta.basis,
        "ccy": panel.meta.ccy, "tz": panel.meta.tz, "close_time": str(panel.meta.close_time)}))


def _same_setup(log: _Log, now: dict[str, Any]) -> None:
    changed = [f"{k}：{log.frozen.get(k)} → {now.get(k)}" for k in {**log.frozen, **now} if log.frozen.get(k) != now.get(k)]
    if changed:
        raise FrozenViolation(f"前推设置与建档时不同（{'；'.join(changed)}）；改规则请另开一个前推目录")


# ---------------------------------------------------------------- 续写
def advance(dir: Path, strategy: Strategy, panel: Panel, cfg: RunConfig, *, start, now) -> ForwardReport:
    """处理到 now 为止已收盘、且面板里有行情的交易日。首次调用建档，之后续写。

    中途出错（日历未知、缺价等）时，先把已算完的日子存好再抛出，下次从停下的地方继续。
    补录的决策照常成交并记账，与回测一致；daily.csv 的 late 列标出受它影响的日子，判定时剔除。
    """
    now = pd.Timestamp(now)
    if now.tzinfo is not None:
        now = now.tz_convert(panel.meta.tz).tz_localize(None)
    frozen = _frozen(strategy, panel, cfg, start)
    log = _Log.load(Path(dir))
    if log is None:
        log = _Log(Path(dir), frozen, init_state())
    _same_setup(log, frozen)
    if log.updated_at is not None and now < pd.Timestamp(log.updated_at):
        raise ValueError(f"now={now} 早于上次写入时间 {log.updated_at}")

    engine = Engine(panel, cfg, strategy=strategy)
    cal, close_time = panel.calendar, panel.meta.close_time
    book, first = Book(log.state, engine.m), position(day(start), cal)
    closed = min(int((cal + close_time).searchsorted(now, side="right")) - 1, engine.m.last_row)
    new_days: list[str] = []
    new_decisions: dict[str, bool] = {}

    def record(decision: dict[str, Any]) -> None:
        name = str(decision["decided_on"].date())
        fill = engine.fill_pos(name)
        if fill is None and now.normalize() > cal[-1]:
            raise CalendarUnknown(f"{name} 的决策算不出成交日：交易日历止于 {cal[-1].date()}，现在已是 {now.date()}，"
                                  "无法判断它算不算补录；请把日历补长到今天以后再跑")
        # start 之前的决策最早在 start 收盘成交
        late = fill is not None and now >= cal[max(fill, first)] + close_time
        new_decisions[name] = bool(late)
        row = {k: decision[k] for k in DECISION_COLUMNS} | {"decided_on": name, "recorded_at": str(now), "late": bool(late),
                                                            "reads": decision["reads"], "state_hash": decision["state_hash"]}
        log.fresh[DECISIONS].append(_json(row))

    stopped: Exception | None = None
    try:
        if book.pos is None:
            for pos in engine.warmup(first):
                if pos > closed or (log.warmed_to is not None and cal[pos] <= day(log.warmed_to)):
                    continue
                if engine.source.is_due(pos) and (decision := engine.decide(book, pos)) is not None:
                    record(decision)
                log.warmed_to, log.state = str(cal[pos].date()), book.to_state(engine.m)
        for pos in range(first if book.pos is None else book.pos + 1, closed + 1):
            waiting = _whole_orders(log.state)
            row = engine.advance(book, pos)
            if row.decision is not None:
                record(row.decision)
            log.state = book.to_state(engine.m)
            name = str(row.date.date())
            started = (waiting | ({name} if row.decision and row.decision["target"] is not None else set())
                       ) - _whole_orders(log.state)
            before = log.late_position
            if started:                             # 今天开始成交的最近一次决策，决定之后的持仓算不算补录
                late_of = {d["decided_on"]: d["late"] for d in log.decisions()}
                log.late_position = late_of[max(started)]
            log.fresh[DAILY].append(_daily_line(row, before or log.late_position, now))
            new_days.append(name)
    except Exception as e:                         # 任何错误都先存进度，免得已按时算出的决策下次变成补录
        stopped = e
    if any(log.fresh.values()) or log.updated_at is None:
        log.save(str(now))
    if stopped is not None:
        raise stopped
    return ForwardReport(log.state.date, tuple(new_days), tuple(new_decisions),
                         tuple(d for d, late in new_decisions.items() if late))


def _whole_orders(state: EngineState) -> set[str]:
    """还没开始成交的挂单（部分顺延的不算）。"""
    return {o.decided_on for o in state.pending if not o.only}


def _daily_line(row: DayRow, late: bool, now: pd.Timestamp) -> str:
    fills = [{**f, "decided_on": str(f["decided_on"].date()), "filled_on": str(f["filled_on"].date())} for f in row.fills]
    return _csv_line([str(row.date.date()), repr(float(row.nav)), repr(float(row.ret)), repr(float(row.cost)),
                      repr(float(row.cash_weight)), _json(row.weights), ";".join(row.flags), _json(fills), late, now])


# ---------------------------------------------------------------- 整段重放
def replay_check(dir: Path, strategy: Strategy, panel: Panel, cfg: RunConfig) -> ForwardReport:
    """用现在的数据和代码从头重放，与已写入的记录比。只读，不改任何文件里的历史行。

    每次决策都存了「依次请求了什么、读到内容的哈希」。策略是确定的，所以第一处不同就能定性：
    请求相同、内容不同是数据修订，这次决策的规则就核对不了；此前内容都相同而决策或策略状态不同，是规则改动。
    只是请求的东西变了、决策和状态都没变，不报。规则改动会连带影响之后的持仓与状态，所以查到第一处就停。
    """
    log = _Log.load(Path(dir))
    if log is None:
        raise ValueError(f"{Path(dir).name} 里没有前推记录")
    start = log.frozen["start"]
    _same_setup(log, _frozen(strategy, panel, cfg, start))
    engine, cal = Engine(panel, cfg, strategy=strategy), panel.calendar
    book, first = Book(init_state(), engine.m), position(day(start), cal)
    until = log.state.date or log.warmed_to
    last = -1 if until is None else position(day(until), cal)
    replayed = [engine.decide(book, p) for p in engine.warmup(first) if p <= last and engine.source.is_due(p)]
    rows = [engine.advance(book, p) for p in range(first, last + 1)]
    new = {str(d["decided_on"].date()): d for d in (*replayed, *(r.decision for r in rows)) if d is not None}
    old = {d["decided_on"]: d for d in log.decisions()}

    revisions: list[dict[str, str]] = []
    checked = 0
    for date in sorted({*old, *new}):
        if date not in old or date not in new:      # 日程已冻结，决策日增减只能来自日历或历史起点变化
            revisions.append({"date": date, "what": "calendar"})
            continue
        a, b = old[date], new[date]
        same_answer = a["target"] == b["target"] and a["state_hash"] == b["state_hash"]
        reads = zip([tuple(r) for r in a["reads"]], b["reads"])
        changed = next(((x, y) for x, y in reads if x != y), None)
        if changed and changed[0][0] == changed[1][0]:
            revisions.append({"date": date, "what": changed[0][0]})
        elif not same_answer:
            return ForwardReport(log.state.date, revisions=tuple(revisions), rule_changes=({"date": date, "what": "decision"},),
                                 checked=checked + 1, unchecked=len(revisions))
        else:
            checked += 1
    unchecked = len(revisions)
    kept = [line for line in csv.DictReader(log.lines[DAILY])]
    moved = next((line["date"] for line, row in zip(kept, rows) if abs(row.nav / float(line["nav"]) - 1) > NAV_TOL), None)
    if moved:
        revisions.append({"date": moved, "what": "nav"})
    return ForwardReport(log.state.date, revisions=tuple(revisions), checked=checked, unchecked=unchecked)
