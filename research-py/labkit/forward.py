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
from collections.abc import Callable, Mapping, Sequence
from dataclasses import asdict, dataclass, field, is_dataclass, replace
from pathlib import Path
from typing import Any

import pandas as pd

from .align import _cutoffs
from .engine import Book, Engine, init_state, state_from_json, state_to_json
from .errors import EXIT_FROZEN, EXIT_OK, CalendarUnknown, FrozenViolation, Refused
from .schedule import day, position
from .types import DECISION_COLUMNS, DayRow, EngineState, Panel, RunConfig, Strategy, StudySpec

STATE, DECISIONS, DAILY = "state.json", "decisions.jsonl", "daily.csv"
DAILY_COLUMNS = ("date", "nav", "ret", "cost", "cash_weight", "weights", "flags", "fills", "late", "recorded_at")
NAV_TOL = 1e-9
SessionInputs = Callable[[pd.Timestamp], tuple[Strategy, Panel, RunConfig]]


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
def _frozen(strategy: Strategy, panel: Panel, cfg: RunConfig, start, freeze_sha256: str | None) -> dict[str, Any]:
    if not is_dataclass(cfg.costs):
        raise ValueError(f"成本模型 {type(cfg.costs).__qualname__} 不是 dataclass，记不下费率，中途改了也查不出来；"
                         "前推请给它加上 @dataclass(frozen=True)")
    return json.loads(_json({
        **({"freeze_sha256": freeze_sha256} if freeze_sha256 is not None else {}),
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
def prepare_panel(spec: StudySpec, raw: Mapping[str, pd.DataFrame], now: pd.Timestamp,
                  clock: Mapping[str, str | int]) -> tuple[Panel, pd.Timestamp]:
    """只把截至最后一个已有行情的收盘时点可知的数据交给前推。日历保留到将来以判断成交日。"""
    from .lookahead import CALENDAR, _check_tables, check_calendar_table, truncate

    check_calendar_table(raw)
    if pd.isna(now) or now.tzinfo is None:
        raise ValueError("前推时钟须为带时区的有效时间")
    local = now.tz_convert(str(clock["tz"])).tz_localize(None)
    close_time = pd.Timedelta(int(clock["close_time_ns"]), unit="ns")
    # 先按冻结的市场时钟裁掉未发布的行，再调用研究代码，避免未来公告连可用日都无法对齐。
    calendar = (pd.DatetimeIndex(raw[CALENDAR].iloc[:, 0]) if CALENDAR in raw
                else pd.date_range(local.normalize() - pd.Timedelta(1, "D"), periods=2))
    _check_tables(raw, spec.raw_time, calendar)
    end = int(_cutoffs(calendar, close_time).searchsorted(local, side="right"))
    if not end:
        raise Refused("新数据里还没有已收盘的交易日，等收盘或补齐历史数据后再前推")
    available = truncate(raw, spec.raw_time, calendar[end - 1], close_time)
    sizes = {name: len(table) for name, table in available.items()}
    panel = spec.build_panel(available)
    del available
    if panel.meta.tz != clock["tz"] or panel.meta.close_time != close_time:
        raise Refused("前推市场时区或收盘时间与冻结记录不符")
    closes = _cutoffs(panel.calendar, close_time)
    end = int(closes.searchsorted(local, side="right"))
    if not end or panel.close.empty or panel.close.index[0] > panel.calendar[end - 1]:
        raise Refused("新数据里还没有已收盘的行情，等收盘或补齐历史数据后再前推")
    last_price = panel.close.index.searchsorted(panel.calendar[end - 1], side="right") - 1
    cut = panel.close.index[last_price]
    # 行情滞后时从 parse 原表重新裁切。首次建面板可能已经原地填充或删列。
    visible = truncate(raw, spec.raw_time, cut, panel.meta.close_time)
    if panel.close.index[-1] != cut or any(len(visible[n]) != sizes[n] for n in raw):
        clipped = spec.build_panel(visible)
        if (clipped.meta.tz != panel.meta.tz or clipped.meta.close_time != panel.meta.close_time
                or not clipped.calendar.equals(panel.calendar)):
            raise Refused("截去尚不可知的数据后交易日历、时区或收盘时间发生变化，请核对日历来源")
        if clipped.close.empty or clipped.close.index[-1] != cut:
            raise Refused(f"截去尚不可知的数据后，末笔行情不在 {cut.date()}，请核对可知时间和价格来源")
        panel = clipped
    if any(f.hindsight for f in panel.features.values()):
        raise Refused("前推特征标了 hindsight（事后才知道），不能写入前推记录")
    return panel, local


def session_inputs(spec: StudySpec, raw: Mapping[str, pd.DataFrame], panel: Panel, cfg: RunConfig) -> SessionInputs:
    """用各交易日已知的输入重建面板和配置。行情已知的最后一天复用准备好的面板。"""
    from .lookahead import truncate

    close = panel.meta.close_time
    calendar = panel.calendar.copy(deep=True)
    prepared = panel.close.index[-1], panel, cfg

    def at(cut: pd.Timestamp) -> tuple[Strategy, Panel, RunConfig]:
        nonlocal prepared
        if cut == prepared[0]:
            if not prepared[1].calendar.equals(calendar):
                raise Refused(f"{cut.date()} 的交易日历在前推中被改动")
            return spec.strategy(), prepared[1], prepared[2]
        current = spec.build_panel(truncate(raw, spec.raw_time, cut, close))
        if not current.calendar.equals(calendar):
            raise Refused(f"{cut.date()} 按当日可知数据重建后交易日历变化；请使用独立交易日历")
        if current.close.empty:
            raise Refused(f"{cut.date()} 按当日可知数据重建后没有行情")
        if current.close.index[-1] > cut or any(f.hindsight for f in current.features.values()):
            raise Refused(f"{cut.date()} 的前推面板含当时不可知的行情或特征")
        if current.close.index[-1] < cut:
            # 处在已经收盘的历史区间内。整日缺价也按引擎的缺价规则记账，不填任何价格。
            current = replace(current, close=current.close.reindex(current.close.index.append(pd.DatetimeIndex([cut]))))
        config = spec.config(current)
        prepared = cut, current, config
        return spec.strategy(), current, config

    return at


def _engine_at(pos: int, engine: Engine, log: _Log, at: SessionInputs | None) -> Engine:
    if at is None:
        return engine
    strategy, panel, cfg = at(engine.m.calendar[pos])
    frozen = log.frozen
    _same_setup(log, _frozen(strategy, panel, cfg, frozen["start"], frozen.get("freeze_sha256")))
    return Engine(panel, cfg, strategy=strategy)


def advance(dir: Path, strategy: Strategy, panel: Panel, cfg: RunConfig, *, start, now,
            freeze_sha256: str | None = None, at: SessionInputs | None = None) -> ForwardReport:
    """处理到 now 为止已收盘、且面板里有行情的交易日。首次调用建档，之后续写。

    中途出错（日历未知、缺价等）时，先把已算完的日子存好再抛出，下次从停下的地方继续。
    补录的决策照常成交并记账；daily.csv 的 late 列标出受它影响的日子，判定时剔除。
    正式前推传入逐日输入提供器；直接传面板的调用由调用方保证面板的点时性。
    """
    now = pd.Timestamp(now)
    if pd.isna(now):
        raise ValueError("now 不能为空，无法判断收盘和补录时间")
    if now.tzinfo is not None:
        now = now.tz_convert(panel.meta.tz).tz_localize(None)
    cal = panel.calendar
    closes = _cutoffs(cal, panel.meta.close_time)
    frozen = _frozen(strategy, panel, cfg, start, freeze_sha256)
    log = _Log.load(Path(dir))
    if log is None:
        log = _Log(Path(dir), frozen, init_state())
    _same_setup(log, frozen)
    if log.updated_at is not None and now < pd.Timestamp(log.updated_at):
        raise ValueError(f"now={now} 早于上次写入时间 {log.updated_at}")

    first = position(day(start), cal)
    for pos, line in enumerate(log.lines[DAILY][1:], first):
        prior = line.split(",", 1)[0]
        if pos >= len(cal) or prior != str(cal[pos].date()):
            raise FrozenViolation(f"交易日历与已写入的 {prior} 不符，不能跳过或插入旧交易日，请核对日历")
    engine = Engine(panel, cfg, strategy=strategy)
    closed = min(int(closes.searchsorted(now, side="right")) - 1, engine.m.last_row)
    new_days: list[str] = []
    new_decisions: dict[str, bool] = {}
    recorded = {d["decided_on"]: d for d in log.decisions()}
    late_of = {k: d["late"] for k, d in recorded.items()}
    for order in log.state.pending:
        if order.only or late_of[order.decided_on]:
            continue
        # 已记账的交易日完全一样，尚未成交的下一个交易日仍可能因日历修订而提前。
        fill = engine.fill_pos(order.decided_on)
        written = pd.Timestamp(recorded[order.decided_on]["recorded_at"])
        if fill is not None and written >= closes[max(fill, first)]:
            raise FrozenViolation(f"{order.decided_on} 的成交时间已提前到留档时或之前，原按时标记与补录规则冲突，请核对日历")

    def record(pos: int, decision: dict[str, Any] | None) -> None:
        if decision is None:
            raise Refused(f"前推首次决策日 {cal[pos].date()} 所需历史不足，不能跳过，请补齐 lookback 所需的行情和字段")
        name = str(decision["decided_on"].date())
        fill = engine.fill_pos(name)
        if fill is None and now.normalize() > cal[-1]:
            raise CalendarUnknown(f"{name} 的决策算不出成交日：交易日历止于 {cal[-1].date()}，现在已是 {now.date()}，"
                                  "无法判断它算不算补录；请把日历补长到今天以后再跑")
        # start 之前的决策最早在 start 收盘成交
        late = fill is not None and now >= closes[max(fill, first)]
        new_decisions[name] = late_of[name] = bool(late)
        row = {k: decision[k] for k in DECISION_COLUMNS} | {"decided_on": name, "recorded_at": str(now), "late": bool(late),
                                                            "reads": decision["reads"], "state_hash": decision["state_hash"]}
        log.fresh[DECISIONS].append(_json(row))

    stopped: Exception | None = None
    try:
        book = Book(log.state, engine.m)
        if log.state.date is None:
            for pos in engine.warmup(first):
                if pos > closed or (log.warmed_to is not None and cal[pos] <= day(log.warmed_to)):
                    continue
                if engine.source.is_due(pos):
                    current = _engine_at(pos, engine, log, at)
                    if at is not None:
                        book = Book(log.state, current.m)
                    record(pos, current.decide(book, pos))
                    log.state = book.to_state(current.m)
                log.warmed_to = str(cal[pos].date())
        for pos in range(first if book.pos is None else book.pos + 1, closed + 1):
            waiting = {o.decided_on for o in log.state.pending}
            current = _engine_at(pos, engine, log, at)
            if at is not None:
                book = Book(log.state, current.m)
            row = current.advance(book, pos)
            if row.decision is not None or (not late_of and engine.source.is_due(pos)):
                record(pos, row.decision)
            log.state = book.to_state(current.m)
            name = str(row.date.date())
            if row.decision and row.decision["target"] is not None:
                waiting.add(name)
            executed = waiting - {o.decided_on for o in log.state.pending if not o.only}
            before = log.late_position
            if executed:
                # 按时的替代单仍有顺延时，旧补录持仓可能还没卖掉。完整成交当天也有旧仓损益。
                partial = any(o.only for o in log.state.pending)
                log.late_position = late_of[max(executed)] or (before and partial)
            log.fresh[DAILY].append(_daily_line(row, before or log.late_position, now))
            new_days.append(name)
    except Exception as e:                         # 任何错误都先存进度，免得已按时算出的决策下次变成补录
        stopped = e
    if any(log.fresh.values()) or (stopped is None and log.updated_at is None):
        log.save(str(now))
    if stopped is not None:
        raise stopped
    return ForwardReport(log.state.date, tuple(new_days), tuple(new_decisions),
                         tuple(d for d, late in new_decisions.items() if late))


def _daily_line(row: DayRow, late: bool, now: pd.Timestamp) -> str:
    fills = [{**f, "decided_on": str(f["decided_on"].date()), "filled_on": str(f["filled_on"].date())} for f in row.fills]
    return _csv_line([str(row.date.date()), repr(float(row.nav)), repr(float(row.ret)), repr(float(row.cost)),
                      repr(float(row.cash_weight)), _json(row.weights), ";".join(row.flags), _json(fills), late, now])


# ---------------------------------------------------------------- 整段重放
def replay_check(dir: Path, strategy: Strategy, panel: Panel, cfg: RunConfig, *,
                 freeze_sha256: str | None = None, at: SessionInputs | None = None) -> ForwardReport:
    """用现在的数据和代码从头重放，与已写入的记录比。只读，不改任何文件里的历史行。

    每次决策都存了「依次请求了什么、读到内容的哈希」。策略是确定的，所以第一处不同就能定性：
    请求相同、内容不同是数据修订，这次决策的规则就核对不了；此前内容都相同而决策或策略状态不同，是规则改动。
    只是请求的东西变了、决策和状态都没变，不报。规则改动会连带影响之后的持仓与状态，所以查到第一处就停。
    """
    log = _Log.load(Path(dir))
    if log is None:
        raise ValueError(f"{Path(dir).name} 里没有前推记录")
    start = log.frozen["start"]
    _same_setup(log, _frozen(strategy, panel, cfg, start, freeze_sha256))
    engine, cal = Engine(panel, cfg, strategy=strategy), panel.calendar
    state, first = init_state(), position(day(start), cal)
    book = Book(state, engine.m)
    until = log.state.date or log.warmed_to
    last = -1 if until is None else position(day(until), cal)
    replayed, rows = [], []
    for p in range(engine.warmup(first).start, last + 1):
        if p < first and not engine.source.is_due(p):
            continue
        current = _engine_at(p, engine, log, at)
        if at is not None:
            book = Book(state, current.m)
        if p < first:
            replayed.append(current.decide(book, p))
        else:
            rows.append(current.advance(book, p))
        if at is not None:
            state = book.to_state(current.m)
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
