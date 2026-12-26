#!/usr/bin/env python3
"""专题笔记覆盖层的共享查找表：src/data/noteOverrides.json。

公司页（情景价位卡、头部评级、决策信号汇总）只读这一份，数字不在前端再写一遍。三个来源原样读取、不改：
- scripts/review-hk-valuation-2026-10-20.py 的 NOTE_OVERRIDES（港股估值层）
- scripts/review-adr-valuation-2026-10-20.py 的 ADR_NOTE_OVERRIDES（美股非标普估值层）
- scripts/future-trends-picks/notes.py 的 NOTE_OVERRIDES（主题研究排序）
两个估值脚本运行时会读冻结快照并写文件，这里用 ast 只取字典字面量，不执行脚本；notes.py 是纯数据模块，直接导入。

合并口径：
- 同一家公司估值层（港股 / ADR）字段优先，缺的字段（多为评级）取 notes.py。两边情景价不一致时报错退出。
- notes.py 的键可写多地上市「688981 / 0981.HK」；情景价只对 sym 指向的那一地成立（缺省为唯一代码），
  其余代码只带评级并写明情景所在的上市地。只对某一组生效的「代码@组」：同一代码有两个以上组键时视为不唯一，跳过。
- A 股、港股按代码直接输出；美股代码只输出有 ADR 研究页的（src/data/details/adr.ts），日股、瑞士等跳过。
  不读每日更新的公司索引，--check 只随三个来源变化。

用法：python3 scripts/build-note-overrides.py         # 重写 src/data/noteOverrides.json
      python3 scripts/build-note-overrides.py --check # 与已提交文件不一致时退出 1（scripts/note-overrides.test.mjs 用）
新笔记出来时改上面三个来源，再跑本脚本；不要手改 JSON。
"""
import ast
import importlib.util
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src/data/noteOverrides.json'
HK_SCRIPT = 'scripts/review-hk-valuation-2026-10-20.py'
ADR_SCRIPT = 'scripts/review-adr-valuation-2026-10-20.py'
NOTES_MODULE = 'scripts/future-trends-picks/notes.py'
CURRENCY = {'cn': 'CNY', 'hk': 'HKD', 'us': 'USD', 'adr': 'USD', 'ndx': 'USD'}
SYM = {'CNY': '', 'HKD': 'HK$', 'USD': 'US$'}
# 笔记之后又按最新财报逐家重算过的：公司页、公司库只认新结论，笔记留档不再套用（键 → 新结论日期）
SUPERSEDED = {'cn:603596': '2026-12-25', 'cn:688981': '2026-12-25', 'hk:00981': '2026-12-25', 'hk:09880': '2026-12-17',
              'hk:01347': '2026-12-25', 'cn:688347': '2026-12-25',
              'cn:002920': '2026-12-26', 'cn:600276': '2026-12-26', 'cn:300124': '2026-12-26'}


def literal(path, name):
    """取脚本里 `name = {...}` 的字面量，不执行脚本。"""
    tree = ast.parse((ROOT / path).read_text(encoding='utf-8'))
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == name for t in node.targets):
            return ast.literal_eval(node.value)
    raise SystemExit(f'{path} 里没有 {name}')


def load_notes():
    spec = importlib.util.spec_from_file_location('ft_notes', ROOT / NOTES_MODULE)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def company_pages():
    """美股代码分不出市场（adr / us / ndx），只认 ADR 研究页源文件里的代码；不读每日更新的公司索引，结果只随来源变。"""
    tickers = set()
    for path in ('src/data/details/adr.ts', 'src/data/details/adrValuation.ts'):
        tickers |= set(re.findall(r'(?m)^@adr:([A-Z][A-Z.]*)\s*$', (ROOT / path).read_text(encoding='utf-8')))
    return tickers


def page_key(code, adr):
    """notes.py / 估值层写法 → 公司页 market:code。A 股、港股按代码直接映射（没有页面的键不会被读到）；
    美股代码只映射到 ADR 研究页，其余（日股、瑞士、没有 ADR 研究页的美股）返回 None。"""
    if re.fullmatch(r'\d{6}', code):
        return f'cn:{code}'
    m = re.fullmatch(r'(\d{1,5})\.HK', code)
    if m:
        return f'hk:{m.group(1).zfill(5)}'
    if re.fullmatch(r'\d{5}', code):
        return f'hk:{code}'
    if code in adr:
        return f'adr:{code}'
    return None


def sym_key(sym, pages):
    """notes.py 的行情代码（hk00981 / usONC / sh688981）→ 公司页键。"""
    if not sym:
        return None
    if sym.startswith('hk'):
        return page_key(sym[2:], pages)
    if sym.startswith('us'):
        return page_key(sym[2:], pages)
    if sym[:2] in ('sh', 'sz'):
        return page_key(sym[2:], pages)
    return page_key(sym, pages)


def listing_name(target, sym):
    """情景所在上市地的读者写法：H 股 0981.HK / ONC。"""
    code = target.split(':')[1] if target else (sym or '')[2:]
    if re.fullmatch(r'\d{5}', code):
        return f'H 股 {code[1:] if code.startswith("0") else code}.HK'
    if re.fullmatch(r'\d{6}', code):
        return f'A 股 {code}'
    return code or '另一地上市'


def money(cur, v):
    return f"{SYM.get(cur, '')}{v:g}{' 元' if cur == 'CNY' else ''}"


def build():
    hk = literal(HK_SCRIPT, 'NOTE_OVERRIDES')
    hk_date = literal(HK_SCRIPT, 'NOTE_DATE')
    adr = literal(ADR_SCRIPT, 'ADR_NOTE_OVERRIDES')
    notes = load_notes()
    if hk_date != notes.NOTE_DATE:
        raise SystemExit(f'笔记日期不一致：{HK_SCRIPT} {hk_date} / {NOTES_MODULE} {notes.NOTE_DATE}')
    pages = company_pages()
    items = {}

    # 1) notes.py（主题研究排序）
    by_code = {}
    for raw_key, ov in notes.NOTE_OVERRIDES.items():
        base_key, _, group = raw_key.partition('@')
        for code in [c.strip() for c in base_key.split('/')]:
            by_code.setdefault(code, []).append((raw_key, group, ov))
    for code, entries in by_code.items():
        if len(entries) > 1:
            continue  # 同一代码在不同组评级不同（如 TSLA 机器人 / 智驾），公司页不挑一组
        raw_key, group, ov = entries[0]
        if not ov.get('tier'):
            continue  # 笔记只作参考、不评级
        key = page_key(code, pages)
        if not key:
            continue
        market = key.split(':')[0]
        codes = [c.strip() for c in raw_key.partition('@')[0].split('/')]
        target = sym_key(ov.get('sym'), pages) if ov.get('sym') else (key if len(codes) == 1 else None)
        note_path, note_title = notes.NOTES[ov['note']]
        scen = ov.get('scen')
        cur = CURRENCY[market]
        applies = scen is not None and target == key and not ov.get('alt')
        where = ov.get('alt') or listing_name(target, ov.get('sym'))
        # 多地上市键里非情景所在地的 A 股：笔记写明评级只指 H 股 / ADS（A 股溢价大、不买），本页不套用笔记评级
        rating = ov['tier']
        if len(codes) > 1 and market == 'cn' and target != key:
            rating = None
            scope = f"专题笔记评级「{ov['tier']}」与情景价只指 {where}，本页 A 股不套用"
        elif scen is None:
            scope = '专题笔记不估值，不给情景价与买入价'
        elif applies:
            scope = None
        else:
            scope = f'笔记情景价与 2:1 门槛只对 {where} 成立，本页不套用'
        items[key] = {
            'market': market, 'code': key.split(':')[1],
            'note': note_path, 'noteTitle': note_title, 'noteDate': notes.NOTE_DATE,
            'rating': rating,
            'scenarios': list(scen) if applies else None,
            'currency': cur,
            'bar': f"≤{money(cur, ov['zone'])}" if applies and ov.get('zone') is not None else None,
            'barValue': ov['zone'] if applies and ov.get('zone') is not None else None,
            'method': None,
            'reason': ov.get('reason'),
            'scope': scope,
            'sources': [f'{NOTES_MODULE} NOTE_OVERRIDES[{raw_key!r}]'],
        }

    # 2) 估值层（港股 / ADR）字段优先
    def merge(key, layer, label, ov, rating_key='rating'):
        if not key:
            return
        market, code = key.split(':')
        cur = CURRENCY[market]
        prev = items.get(key)
        scen = list(ov['scenarios']) if ov.get('scenarios') else None
        if prev and prev['scenarios'] and scen and [round(x, 2) for x in prev['scenarios']] != [round(x, 2) for x in scen]:
            raise SystemExit(f'{key} 情景价不一致：{label} {scen} / notes.py {prev["scenarios"]}')
        zone = ov.get('zone')
        bar_m = re.search(r'≤\s*(HK\$|US\$|\$)?([\d.]+)', zone or '')
        bar_value = None
        if bar_m and ((cur == 'HKD' and bar_m.group(1) == 'HK$') or (cur == 'USD' and bar_m.group(1) in ('US$', '$'))):
            bar_value = float(bar_m.group(2))
        if not bar_value and zone and cur == 'HKD':
            h = re.search(r'HK\$([\d.]+)', zone)
            bar_value = float(h.group(1)) if h else None
        out = dict(prev) if prev else {
            'market': market, 'code': code, 'note': ov['note'], 'noteTitle': None, 'noteDate': hk_date,
            'rating': None, 'scenarios': None, 'currency': cur, 'bar': None, 'barValue': None,
            'method': None, 'reason': None, 'scope': None, 'sources': [],
        }
        out.update({
            'note': ov['note'], 'scenarios': scen or out['scenarios'], 'scope': None if scen else out['scope'],
            'method': ov.get('method') or out['method'],
            'bar': (f'≤{money(cur, bar_value)}' if bar_value else out['bar']),
            'barValue': bar_value or out['barValue'],
            'barText': zone,
            'sources': out['sources'] + [f'{layer} {label}[{code!r}]'],
        })
        if ov.get(rating_key):
            out['rating'] = ov[rating_key]
            out['reason'] = ov.get('ratingReason') or out['reason']
        if not out['reason']:
            out['reason'] = ov.get('why') or ov.get('epsFix')
        items[key] = out

    for code, ov in hk.items():
        merge(page_key(code, pages), HK_SCRIPT, 'NOTE_OVERRIDES', ov)
    for code, ov in adr.items():
        merge(page_key(code, pages), ADR_SCRIPT, 'ADR_NOTE_OVERRIDES', ov)

    for key, it in items.items():
        it.setdefault('barText', None)
        if not it['rating'] and not it['scope']:
            raise SystemExit(f'{key} 没有笔记评级（估值层与 notes.py 都没写）')
        if it['scenarios'] and not (it['scenarios'][0] <= it['scenarios'][1] <= it['scenarios'][2]):
            raise SystemExit(f'{key} 情景价不单调')
    ordered = {k: {f: items[k][f] for f in (
        'market', 'code', 'rating', 'scenarios', 'currency', 'bar', 'barValue', 'barText', 'scope',
        'method', 'reason', 'note', 'noteTitle', 'noteDate', 'sources')} for k in sorted(items)}
    for key, day in SUPERSEDED.items():
        ordered[key]['superseded'] = day
    return {
        'schemaVersion': 1,
        'noteDate': hk_date,
        'generatedBy': 'scripts/build-note-overrides.py',
        'sources': [HK_SCRIPT, ADR_SCRIPT, NOTES_MODULE],
        'items': ordered,
    }


def main():
    text = json.dumps(build(), ensure_ascii=False, indent=1) + '\n'
    if '--check' in sys.argv:
        current = OUT.read_text(encoding='utf-8') if OUT.exists() else ''
        if current != text:
            print(f'{OUT.relative_to(ROOT)} 与三个覆盖来源不一致，请运行 python3 scripts/build-note-overrides.py', file=sys.stderr)
            sys.exit(1)
        print(f'{OUT.relative_to(ROOT)} 与覆盖来源一致')
        return
    OUT.write_text(text, encoding='utf-8')
    print(f'wrote {OUT.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
