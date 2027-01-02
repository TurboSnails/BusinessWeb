"""python -m labkit <命令>。只做参数解析与打印，流程在 study.py。

退出码：0 正常，1 输入或环境错误，2 已冻结内容被改写，3 护栏拒绝，4 复算不一致。
"""

from __future__ import annotations

import argparse
import shlex
import signal
import sys
import tempfile
from collections.abc import Sequence
from pathlib import Path

from .errors import EXIT_OK, EXIT_REFUSED, LabError
from .registry import LEDGER, MARKETS, Lab

FLOW = "search → new → lock → check → register → freeze → run → replicate → judge → forward"
SHOW = 20
PRIVATE_HINT = "不许转发原文件的数据（例如 Ken French）锁定时写 --redistributable no；许可没查清写 unknown。两种都只存本机，不进 git"


def _csv(text: str) -> list[str]:
    return [x.strip() for x in text.replace("，", ",").split(",") if x.strip()]


def _parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="python -m labkit", description=f"研究流程：{FLOW}",
                                epilog="退出码：0 正常，1 输入或环境错误，2 已冻结内容被改写，3 护栏拒绝，4 复算不一致")
    sub = p.add_subparsers(dest="command", required=True, metavar="命令")

    def add(name: str, help: str, study: bool = True) -> argparse.ArgumentParser:
        c = sub.add_parser(name, help=help, description=help)
        if study:
            c.add_argument("study", help="研究目录名、路径或登记编号")
        return c

    c = add("search", "查一个想法有没有试过", study=False)
    c.add_argument("words", nargs="+", help="关键词，多个词要同时出现")
    c.add_argument("--limit", type=int, default=SHOW, help=f"最多显示几条，默认 {SHOW}")

    c = add("new", "查重并生成研究目录（不写登记簿）", study=False)
    c.add_argument("slug", help="目录名，小写英文加横线；不写日期，会自动加")
    c.add_argument("--title", required=True, help="中文题目，一句话说清")
    c.add_argument("--market", required=True, choices=list(MARKETS))
    c.add_argument("--kind", required=True, choices=["confirm", "explore"], help="已用数据上的确认占名额；探索最高只到线索")
    c.add_argument("--fresh-data", action="store_true", help="标记首次计算的数据；请在预注册中说明依据")
    c.add_argument("--engine", required=True, choices=["labkit", "custom"], help="labkit = 目标权重策略；custom = 自带计算脚本")
    c.add_argument("--method", required=True, help="方法短名，例如 macro-timing；查冷却期用")
    c.add_argument("--data", required=True, help="标的与区间，写进登记簿")
    c.add_argument("--confirm", type=int, help="确认候选数")
    c.add_argument("--explore", type=int, help="探索候选数")
    c.add_argument("--factor-data", action="store_true", help="会用 factor-data 行情（预注册改叫 PREREG.md）")
    c.add_argument("--not-variant-of", type=_csv, default=[], metavar="L-xxx,L-yyy", help="读过，确认不是同一个想法")
    c.add_argument("--exception", type=_csv, default=[], metavar="L-xxx,quota", help="明知冲突或超名额仍要做")
    c.add_argument("--reason", default="", help="上面两项的理由")

    c = add("lock", "锁定一个输入文件，或引用 factor-data 的一个市场")
    c.add_argument("file", nargs="?", type=Path)
    c.add_argument("--name", help="研究里用的名字，默认同文件名")
    c.add_argument("--source-url", help="下载地址或整理方法")
    c.add_argument("--fetched-at", help="抓取时刻，带时区，例如 2026-12-29T18:30:00+08:00")
    c.add_argument("--license", help="许可，不知道写 unknown")
    c.add_argument("--redistributable", choices=["yes", "no", "unknown"], help=PRIVATE_HINT)
    c.add_argument("--factor-market", choices=["cn", "hk", "us"], help="引用 factor-data，不用给文件")

    add("check", "冻结前检查：体检、前视、许可、个人信息；不显示任何收益")
    add("register", "取正式编号并写进登记簿")
    add("freeze", "冻结预注册、输入与代码")
    add("amend", "冻结后要改代码：写明理由并重新冻结").add_argument("--reason", required=True)
    add("run", "跑主计算与稳健性变体")
    add("replicate", "跑第二份独立计算并逐项比较")
    add("judge", "按冻结的门槛出等级")
    c = add("forward", "用新数据继续前推")
    c.add_argument("--data-dir", required=True, type=Path, help="放最新数据的目录，文件名与输入锁相同")
    c.add_argument("--start", help="首次前推的起始日期，默认今天；续写时不用给")

    c = add("verify", "这台电脑算出来的和登记的一不一样，还缺什么；换电脑后、开工前先跑", study=False)
    c.add_argument("studies", nargs="*", metavar="研究", help="只重算这几份；不写就重算最近判定的几份")
    c = add("pack", "把不进 git 的研究数据打成一个文件，带到另一台电脑", study=False)
    c.add_argument("--out", required=True, type=Path, help="仓库外面的目录或 .tar 文件名")
    c.add_argument("--force", action="store_true", help="有的组比清单少了文件，仍要打包并照现状改清单")
    c = add("unpack", "把数据包放回原位，逐个核对哈希", study=False)
    c.add_argument("file", type=Path)
    c.add_argument("--force", action="store_true", help="覆盖本机内容不同的文件")

    c = add("profile", "测一条命令或一个脚本的耗时与内存", study=False)
    c.add_argument("--tool", choices=["pyinstrument", "memray", "viztracer"], default="pyinstrument")
    c.add_argument("--out", type=Path, help="报告放哪，默认新建临时目录")
    c.add_argument("target", nargs="+", help="写在 -- 后面：labkit 的命令，或 脚本.py 加参数")
    return p


def _next(text: str) -> None:
    print(f"\n下一步：{text}")


def _remind(names: Sequence[str]) -> None:
    from .study import unfrozen_note

    for x in unfrozen_note(names):
        print(f"提醒 {x}")


def _commit(paths: Sequence[str], message: str) -> str:
    where = shlex.join(paths)
    return f"git add -- {where} && git commit -m {shlex.quote(message)} -- {where}"


def main(argv: Sequence[str] | None = None, *, lab: Lab | None = None, kernel=None) -> int:
    args = _parser().parse_args(argv)
    if lab is None:                                    # 真正从命令行进来：被终止时也要走 finally，把藏起的结果搬回来
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    from .study import Kernel

    try:
        return globals()[f"_{args.command}"](args, lab or Lab(), kernel or Kernel())
    except LabError as e:
        print(f"没有完成：{e}", file=sys.stderr)
        return e.exit_code


def _search(args, lab, kernel) -> int:
    from . import registry

    query = " ".join(args.words)
    rows, texts = registry.load(lab)
    hits = registry.search(rows, texts, query)
    if not hits:
        print(f"登记簿 {len(rows)} 条里没有同时含「{query}」的研究。换个说法再搜一次，确认真的没做过。")
    for r in hits[:args.limit]:
        print(f"{r['key']}  {r['date']}  {r['market']}  【{r['verdict']}】{r['title'][:80]}")
        print(f"    {r['conclusion'][:120]}")
        if r["links"]:
            print(f"    {r['links'][0]['path']}")
    if len(hits) > args.limit:
        print(f"共 {len(hits)} 条，只列了前 {args.limit} 条；加词缩小范围，或用 --limit 看更多。")
    _next("没人做过就立项：new <目录名> --title … --market … --kind … --engine … --method … --data …")
    return EXIT_OK


def _new(args, lab, kernel) -> int:
    from . import study as S

    study, s = S.new(lab, args.slug, title=args.title, market=args.market, kind=args.kind, engine=args.engine, method=args.method,
                     data=args.data, confirm=args.confirm, explore=args.explore, not_variant_of=args.not_variant_of,
                     exception=args.exception, reason=args.reason, factor_data=args.factor_data, seen_data=not args.fresh_data)
    print(f"已建 {study.rel}，暂定编号 {study.id}（register 时才定下来）")
    if s.nearest:
        print("最接近的旧研究：")
        for r in s.nearest:
            print(f"  {r['id']}  {r['date']}  {r['market']}  【{r['verdict']}】{r['title'][:60]}")
    print(f"本季度这个市场的确认名额：上限 {s.quota}，本流程登记的已用 {s.used}，旧行里读得出的 {s.used_old}")
    if s.unclear and study.meta["confirm"]:
        print(f"另有 {len(s.unclear)} 条旧行读不出确认数，需人工确认：{'、'.join(r['id'] for r in s.unclear[:8])}{' 等' if len(s.unclear) > 8 else ''}")
    _next(f"用 lock {study.dir.name} <文件> 锁定数据；填好 {study.plan.name}、{study.entry.name} 和 study.json 的 data，再跑 check\n"
          f"  {PRIVATE_HINT}")
    return EXIT_OK


def _lock(args, lab, kernel) -> int:
    from . import inputs
    from . import study as S

    study = S.open_study(lab, args.study)
    if args.factor_market:
        with S.study_lock(study):
            inputs.ref_market(study.dir, args.factor_market)
        print(f"已保存 factor-data/{args.factor_market} 快照；代码里用 labkit.inputs.load_prices 读")
    else:
        need = {"文件": args.file, "--source-url": args.source_url, "--fetched-at": args.fetched_at, "--license": args.license,
                "--redistributable": args.redistributable}
        missing = [k for k, v in need.items() if not v]
        if missing:
            raise LabError(f"还缺 {'、'.join(missing)}；每个输入都要写清出处、抓取时刻和许可")
        flag = {"yes": True, "no": False, "unknown": "unknown"}[args.redistributable]
        name = args.name or args.file.name
        with S.study_lock(study):
            entry = inputs.lock_file(study.dir, name, args.file, source_url=args.source_url, fetched_at=args.fetched_at,
                                     license=args.license, redistributable=flag)
        place = "研究目录 inputs/（会进 git）" if entry["stored"] == "inputs" else "本机快照（不进 git）"
        print(f"已锁定 {name}：{entry['bytes']} 字节，放在{place}")
        if study.private:
            print("有输入不可转发或许可未知：逐日序列只会写到 local/，不进 git")
    _next(f"还有别的数据就继续 lock；都锁好后跑 check {study.dir.name}")
    return EXIT_OK


def _check(args, lab, kernel) -> int:
    from . import study as S

    study = S.open_study(lab, args.study)
    report = S.check(study, kernel)
    print(report.text())
    if report.problems:
        _next(f"逐条改好，再跑 check {study.dir.name}")
        return EXIT_REFUSED
    _next(S.next_step(study))
    return EXIT_OK


def _register(args, lab, kernel) -> int:
    from . import study as S

    study = S.open_study(lab, args.study)
    id = S.register(study)
    print(f"登记编号 {id}，已写进 {LEDGER}（没有替你提交）")
    others = S.foreign_ledger_lines(study)
    if others:
        print(f"注意：登记簿里还有 {others} 行别人没提交的改动，下面的命令会把它们一起提交；先 git diff 看一眼")
    _next(f"提交后再冻结\n  {_commit([study.rel, LEDGER], f'research({id}): 预登记 {study.meta['title']}')}\n  freeze {study.dir.name}")
    return EXIT_OK


def _freeze(args, lab, kernel) -> int:
    from . import study as S

    study = S.open_study(lab, args.study)
    record = S.freeze(study, kernel)
    print(f"已冻结 {len(record['protected'])} 个文件。之后改动它们，run 会拒绝")
    _next(f"提交冻结记录再运行\n  {_commit([f'{study.rel}/FREEZE.json'], f'research({study.id}): 冻结')}\n  run {study.dir.name}")
    return EXIT_OK


def _amend(args, lab, kernel) -> int:
    from . import study as S

    study = S.open_study(lab, args.study)
    path = S.amend(study, kernel, reason=args.reason)
    print(f"已写 {path.name} 并重新冻结；旧结果还在 runs/，判定书会列出这次改动")
    paths = [f"{study.rel}/{path.name}", f"{study.rel}/FREEZE.json"]
    _next(f"提交后重跑\n  {_commit(paths, f'research({study.id}): 修订 {path.stem}')}\n  run {study.dir.name}")
    return EXIT_OK


def _run(args, lab, kernel) -> int:
    from . import study as S

    study = S.open_study(lab, args.study)
    r = S.run(study, kernel)
    print(f"第 {r['n']} 次运行完成，结果在 {study.rel}/runs/{r['n']}/results.json")
    if r["previous"]:
        why = f"差异来自内核或依赖更新（{'、'.join(Path(x).name for x in r['kernel_changed'][:4])}）" if r["kernel_changed"] else \
            "内核与冻结的文件都没变；多半是随机数没固定种子，或代码读了研究目录以外的东西。查清之前别往下走"
        print(f"与第 {r['previous']} 次{'逐字节相同' if r['identical'] else f'不同：{why}'}")
    _remind(r["unfrozen"])
    if study.private:
        print("输入许可不允许转发：逐日序列在 local/，不进 git")
    _next(f"另找一个没看过主实现的人（或 agent）照预注册写好 replicate.py，再跑 replicate {study.dir.name}")
    return EXIT_OK


def _replicate(args, lab, kernel) -> int:
    from . import study as S

    study = S.open_study(lab, args.study)
    r = S.replicate(study)
    coverage = r["coverage"]
    columns = "、".join(coverage["nav_columns"])
    scope = f"和逐日净值（{columns}）" if columns else ""
    print(f"已核对 {len(r['compared'])} 个汇总数{scope}，最大差 {r['max_diff']:.3g}，允许 {r['tol']:g}")
    missing = [*coverage["missing_metrics"], *coverage["missing_columns"]]
    if missing:
        print("  未核对 " + "、".join(missing))
        if coverage["required_for_pass"]:
            print("  通过类判定前须补齐上述复算并重新运行 replicate。")
    _next(f"judge {study.dir.name}")
    return EXIT_OK


def _judge(args, lab, kernel) -> int:
    from . import study as S

    study = S.open_study(lab, args.study)
    verdict = S.judge(study, kernel)
    provisional = S.provisional_holm(verdict)
    print(f"{'暂定等级' if provisional else '等级'}：{verdict.grade}。{S.GRADE_MEANING[verdict.grade]}")
    for r in verdict.results:
        if not r.passed:
            label = "待定" if S.pending_holm_check(r) else "未过"
            print(f"  {label}：{r.check.label}" + (f"（{r.note}）" if r.note else ""))
    print(f"判定书 {study.rel}/RESULTS.md；把末尾「说明（人写）」补完")
    commit = S.prereg_commit(study)[:9]
    _next(f"把登记簿 {study.id} 行的「待提交」改成 `{commit}`，「待算」改成下面这句，再提交研究目录和登记簿\n"
          f"  {S.ledger_conclusion(study, verdict)}")
    return EXIT_OK


def _forward(args, lab, kernel) -> int:
    from . import study as S

    study = S.open_study(lab, args.study)
    advanced, checked = S.forward(study, kernel, data_dir=args.data_dir, start=args.start)
    print(f"推进到 {advanced.last_date or '（还没有可处理的交易日）'}，新增 {len(advanced.new_days)} 天、{len(advanced.new_decisions)} 次决策")
    if advanced.late_decisions:
        print(f"补录的决策（晚于成交时点才算出，不计入前推判定）：{'、'.join(advanced.late_decisions)}")
    if checked.revisions:
        print("数据修订（来源改了旧数据，历史记录不动）：" + "、".join(f"{x['date']} {x['what']}" for x in checked.revisions[:10]))
    if checked.rule_changes:
        print("数据没变而决策变了，规则被改过：" + "、".join(f"{x['date']} {x['what']}" for x in checked.rule_changes))
        _next("把策略改回冻结时的样子；要改规则就另立一项研究")
        return checked.exit_code
    if not checked.revisions:
        print("从头重放与已写入的记录一致，没有发现改动")
    if checked.unchecked:
        print(f"规则核对过 {checked.checked} 次决策；另有 {checked.unchecked} 次因旧数据被改过没法核对，规则有没有变只能看代码哈希")
    _next(f"提交前推记录；下次有新数据再跑 forward {study.dir.name} --data-dir …")
    return checked.exit_code


def _verify(args, lab, kernel) -> int:
    from .machine import verify

    report = verify(lab, kernel, refs=args.studies)
    print(report.text)
    if report.exit_code == EXIT_OK:
        _next("search <关键词> 查想法有没有试过")
    return report.exit_code


def _pack(args, lab, kernel) -> int:
    from .machine import INVENTORY, pack

    got = pack(lab, args.out, force=args.force)
    print(f"已打包 {got.files} 个文件，{got.bytes / 1e9:.2f} GB：{got.path}")
    print("里面有不许转发的数据：自己拷过去，不要放到公开的地方，也不要放进仓库")
    if got.unsaved:
        print(f"注意：研究目录里有 {len(got.unsaved)} 个改动还没提交，不在包里：{'、'.join(got.unsaved[:5])}")
    _next(f"提交并推送清单 {INVENTORY}；到另一台电脑 clone 仓库、装好依赖后跑 unpack <数据包>，再跑 verify")
    return EXIT_OK


def _unpack(args, lab, kernel) -> int:
    from .machine import unpack

    got = unpack(lab, args.file, force=args.force)
    print(f"放好了：新写 {got['written']} 个，原本就相同 {got['skipped_identical']} 个")
    _next("verify")
    return EXIT_OK


def _profile(args, lab, kernel) -> int:
    from .prof import profile

    code, report = profile(args.tool, args.target, args.out or Path(tempfile.mkdtemp(prefix="labkit-prof-")))
    print(f"报告：{report}")
    _next("打开报告看最耗时或最占内存的几行，改完再测一次对比")
    return code
