# 用法：python3 build_site.py outputs ../../../src/features/strategy-lab/data/objective-rescore.json
# 把 score.py 与三个持仓脚本的输出合成：outputs/portfolio-stress.json（持仓部分）和站内数据文件。
# 只搬数字、不重算；持仓数字与 score.py 里手填的三行逐位核对，不一致就报错。
import json, re, sys

OUT, SITE = sys.argv[1], sys.argv[2]
scored = json.load(open(f'{OUT}/scored.json', encoding='utf-8'))
dd = json.load(open(f'{OUT}/dd.json', encoding='utf-8'))
st = json.load(open(f'{OUT}/stress.json', encoding='utf-8'))
pb = json.load(open(f'{OUT}/purebeta.json', encoding='utf-8'))


def num(x):
    try:
        return float(str(x).replace('%', '').replace('−', '-').strip())
    except Exception:
        return None


def r1(x):
    return round(x, 1)


def verdict_text(v):
    v = (v or '').strip()
    m = re.search(r"'verdict':\s*'([^']+)'", v)
    return m.group(1) if m else (v or '—')


cands = []
seen = set()
for o in scored:
    if o.get('status') is None:
        continue
    c, d = num(o['cagr']), num(o['mdd'])
    row = {
        'study': o['study'],
        'key': o['cand_key'],
        'label': o['cand_label'],
        'market': o['market'],
        'window': [o['window_start'], o['window_end']],
        'cagr': round(c, 2),
        'mdd': round(d, 2),
        'hold': {'label': o['hold_label'], 'cagr': round(num(o['hold_cagr']), 2), 'mdd': round(num(o['hold_mdd']), 2)},
        'dR': o['dR'],
        'dD': o['dD'],
        'status': o['status'],
        'verdict': verdict_text(o.get('original_verdict')),
    }
    ref = (row['study'], row['key'])
    if '/' in ref[0] or ref in seen:
        raise ValueError(f'每个候选必须唯一归属一项研究: {ref}')
    seen.add(ref)
    if o.get('pass_inc') is not None:
        row['comparison'] = {
            'label': o['incumbent_label'], 'cagr': num(o['incumbent_cagr']), 'mdd': num(o['incumbent_mdd']),
            'dR': o['dR_inc'], 'dD': o['dD_inc'], 'pass': o['pass_inc'],
        }
    wc = num(o.get('worst_crisis_mdd'))
    if wc is not None:
        row['worstDd2008'] = round(wc, 2)
        row['worstDd2008Basis'] = 'crisis' if o.get('covers_2008') == 'Y' else 'replay'
    elif o.get('covers_2008') == 'Y':
        # 没有单列 2008 段时，用含 2008 的整段最深回撤（不浅于 2008 那一次）
        row['worstDd2008'] = round(d, 2)
        row['worstDd2008Basis'] = 'window'
    cands.append(row)

passes = [c for c in cands if c['status'] == 'pass']
counts = {
    'rows': len(scored),
    'scorable': len(cands),
    'pass': len(passes),
    'guard': sum(c['status'] == 'guard' for c in cands),
    'fail': sum(c['status'] == 'fail' for c in cands),
    'unscorable': len(scored) - len(cands),
    'passMoreAndShallower': sum(c['dR'] > 0 and c['dD'] <= 0 for c in passes),
    'passSlightlyLessButShallower': sum(c['dR'] <= 0 and c['dD'] <= 0 for c in passes),
    'passDeeperButMore': sum(c['dD'] > 0 for c in passes),
}
assert counts['pass'] + counts['guard'] + counts['fail'] == counts['scorable']
assert counts['passMoreAndShallower'] + counts['passSlightlyLessButShallower'] + counts['passDeeperButMore'] == counts['pass']

# ---- 持仓 ----
real, spy = dd['real']['portfolio'], dd['real']['spy']
beta_w = pb['windows'][0]
manual = {o['cand_key']: o for o in scored if o['study'] == '现组合'}
for key, p, b in [('real', real, spy), ('beta', beta_w['portfolio'], beta_w['spy'])]:
    m = manual[key]
    got = (r1(p['cagr']), r1(p['mdd']), r1(b['cagr']), r1(b['mdd']))
    want = (num(m['cagr']), num(m['mdd']), num(m['hold_cagr']), num(m['hold_mdd']))
    assert got == want, (key, got, want)


def judge(p, b):
    dR = r1(p['cagr']) - r1(b['cagr'])
    dD = abs(r1(p['mdd'])) - abs(r1(b['mdd']))
    ok = dR > dD and dR >= -1
    return {'dR': round(dR, 1), 'dD': round(dD, 1), 'status': 'pass' if ok else ('guard' if dR > dD else 'fail')}


ids = {'2008 金融危机': 'gfc2008', '2000-02 科网泡沫': 'dotcom', '2020 疫情': 'covid2020', '2022 加息熊市': 'hike2022'}
crises = [
    {'id': ids[x['label'].strip()], 'label': x['label'].strip(), 'start': x['start'], 'end': x['end'], 'mdd': r1(x['mdd']), 'spy': r1(x['spy']), 'qqq': r1(x['qqq'])}
    for x in st['replays'] if x['label'].strip() in ids
]
by = {c['id']: c for c in crises}
risky = dd['riskyShare']
sizing = []
for share in [1.0, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3]:
    sizing.append({
        'share': share,
        'dd2008': r1(by['gfc2008']['mdd'] * share / risky),
        'dd2000': r1(by['dotcom']['mdd'] * share / risky),
    })

owner = {
    'pricesAsOf': '2026-12-04',
    'riskyShare': risky,
    'cashWeight': dd['cashWeight'],
    'weights': dd['weights'],
    'real': {'window': ['2021-09', '2026-12-04'], 'portfolio': {k: r1(v) for k, v in real.items()}, 'spy': {k: r1(v) for k, v in spy.items()},
             'qqq': {k: r1(v) for k, v in dd['real']['qqq'].items()}, **judge(real, spy)},
    'pureBeta': {'window': ['2001-08', '2026-12-04'], 'portfolio': {k: r1(v) for k, v in beta_w['portfolio'].items()},
                 'spy': {k: r1(v) for k, v in beta_w['spy'].items()}, 'qqq': {k: r1(v) for k, v in beta_w['qqq'].items()}, **judge(beta_w['portfolio'], beta_w['spy'])},
    'crises': crises,
    'simultaneousWorst': r1(st['simultaneousWorst']),
    'sizing': sizing,
}
json.dump({**owner, 'betas': st['betas'], 'pureBetaProxies': pb['proxies'], 'ownWorst': st['ownWorst'], 'allReplays': st['replays'], 'pureBetaWindows': pb['windows']},
          open(f'{OUT}/portfolio-stress.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

site = {
    'asOf': '2026-12-06',
    'ledger': 'L-142',
    'guardrailPp': 1,
    'counts': counts,
    'candidates': cands,
    'owner': owner,
}
with open(SITE, 'w', encoding='utf-8') as fh:
    json.dump(site, fh, ensure_ascii=False, indent=1)
    fh.write('\n')
print(json.dumps(counts, ensure_ascii=False))
print('owner real', owner['real']['dR'], owner['real']['dD'], owner['real']['status'], '| pure beta', owner['pureBeta']['dR'], owner['pureBeta']['dD'], owner['pureBeta']['status'])
print('crises', [(c['id'], c['mdd']) for c in crises], 'simultaneous', owner['simultaneousWorst'])
print('sizing', sizing)
