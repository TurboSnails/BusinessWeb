# 用法：python3 score.py inputs outputs
# 按新目标（2026-12-06）给已有研究的候选打分：对持有基准 Δ年化 > Δ回撤（回撤取正值，变浅为负）且 Δ年化 ≥ −1 个百分点。
# 只是描述，不改任何研究原结论。
import csv, sys, glob, json
IN, OUT = sys.argv[1], sys.argv[2]
rows = []
for f in sorted(glob.glob(IN + '/out0*.csv')):
    with open(f, encoding='utf-8') as fh:
        rows += list(csv.DictReader(fh))
def num(x):
    try: return float(str(x).replace('%','').replace('−','-').strip())
    except Exception: return None
MANUAL = [
  dict(file='manual', study='L-007', cand_key='v22', cand_label='宏观攻守 v2.2（现行）', market='us', window_start='1973', window_end='2026', cagr=10.3, mdd=-33.0, hold_label='标普500', hold_cagr=11.1, hold_mdd=-55.3, covers_2008='Y', original_verdict='现行规则', notes='按日净值'),
  dict(file='manual', study='SPEC-CAP80', cand_key='cap80', cand_label='v2.2 + 80% 上限', market='us', window_start='1973', window_end='2026', cagr=9.2, mdd=-27.0, hold_label='标普500', hold_cagr=11.1, hold_mdd=-55.3, covers_2008='Y', original_verdict='已写进说明书', notes=''),
  dict(file='manual', study='现组合', cand_key='real', cand_label='现组合（真实价格，事后挑股）', market='us', window_start='2021-09', window_end='2026-12', cagr=28.3, mdd=-43.6, hold_label='SPY', hold_cagr=11.0, hold_mdd=-24.5, covers_2008='N', worst_crisis_mdd=-60, original_verdict='—', notes='选股有事后成分'),
  dict(file='manual', study='现组合', cand_key='beta', cand_label='现组合（纯 β，无选股能力）', market='us', window_start='2001-08', window_end='2026-12', cagr=11.8, mdd=-66.4, hold_label='SPY', hold_cagr=9.2, hold_mdd=-55.2, covers_2008='Y', original_verdict='—', notes='每只按相近指数×β'),
  dict(file='manual', study='QQQ', cand_key='qqq', cand_label='纳指 100 一直持有', market='us', window_start='2000-01', window_end='2026-12', cagr=8.1, mdd=-83.0, hold_label='SPY', hold_cagr=8.0, hold_mdd=-55.2, covers_2008='Y', original_verdict='—', notes='2001-08 起算则过线（+2.9/−0.9），起点敏感'),
]
rows += [{k: str(v) for k, v in m.items()} for m in MANUAL]
out = []
for r in rows:
    c, d, hc, hd = num(r.get('cagr')), num(r.get('mdd')), num(r.get('hold_cagr')), num(r.get('hold_mdd'))
    ic, idd = num(r.get('incumbent_cagr')), num(r.get('incumbent_mdd'))
    res = dict(r)
    if None not in (c, d, hc, hd):
        dR = c - hc; dD = hd - d  # positive dD = candidate deeper
        ok = dR > dD and dR >= -1.0
        res.update(dR=round(dR,2), dD=round(dD,2), pass_hold=ok, status='pass' if ok else ('guard' if dR > dD else 'fail'))
    else:
        res.update(dR=None, dD=None, pass_hold=None, status=None)
    if None not in (c, d, ic, idd):
        dR2 = c - ic; dD2 = idd - d
        res.update(dR_inc=round(dR2,2), dD_inc=round(dD2,2), pass_inc=(dR2 > dD2 and dR2 >= -1.0))
    else:
        res.update(dR_inc=None, dD_inc=None, pass_inc=None)
    out.append(res)
json.dump(out, open(OUT + '/scored.json', 'w'), ensure_ascii=False, indent=1)
COLS = ['study','cand_key','cand_label','market','window_start','window_end','cagr','mdd','hold_label','hold_cagr','hold_mdd','dR','dD','status','covers_2008','worst_crisis_mdd','original_verdict','incumbent_label','incumbent_cagr','incumbent_mdd','dR_inc','dD_inc','pass_inc','file','notes']
with open(OUT + '/按新目标复算.csv', 'w', encoding='utf-8', newline='') as fh:
    w = csv.DictWriter(fh, fieldnames=COLS, extrasaction='ignore'); w.writeheader()
    for o in out: w.writerow({k: ('' if o.get(k) is None else o.get(k)) for k in COLS})
scorable = [o for o in out if o['pass_hold'] is not None]
print('rows', len(out), 'scorable vs hold', len(scorable), 'pass', sum(o['pass_hold'] for o in scorable), 'guard', sum(o['status'] == 'guard' for o in scorable), 'fail', sum(o['status'] == 'fail' for o in scorable))
inc = [o for o in out if o['pass_inc'] is not None]
print('scorable vs incumbent', len(inc), 'pass', sum(o['pass_inc'] for o in inc))
print('\n== 过线（对持有基准）')
for o in sorted(scorable, key=lambda o: -(o['dR'] - o['dD'])):
    if o['pass_hold']:
        print(f"{o['study']:10s} {o['cand_key']:6s} {o['market']:6s} dR {o['dR']:+6.2f} dD {o['dD']:+6.2f} mdd {o['mdd']:>7s} 08:{o['covers_2008']} | {o['cand_label'][:40]} | {o['original_verdict'][:20]}")
print('\n== 不过线但被护栏挡（主判据过、年化少>1）')
for o in scorable:
    if o['status'] == 'guard':
        print(f"{o['study']:10s} {o['cand_key']:6s} dR {o['dR']:+6.2f} dD {o['dD']:+6.2f} | {o['cand_label'][:40]}")
print('\n== 对现行/被替代规则过线、对持有不过线')
for o in out:
    if o['pass_inc'] and not o['pass_hold']:
        print(f"{o['study']:10s} {o['cand_key']:6s} inc dR {o['dR_inc']:+6.2f} dD {o['dD_inc']:+6.2f} | hold dR {o['dR']} dD {o['dD']} | {o['cand_label'][:40]}")
print('\n== 无法打分')
for o in out:
    if o['pass_hold'] is None and o['pass_inc'] is None:
        print(f"{o['study']:10s} {o.get('file','')[:30]:30s} {o.get('notes','')[:80]}")
