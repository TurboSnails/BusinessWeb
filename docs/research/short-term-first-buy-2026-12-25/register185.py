"""Idempotent L-185 registration. Five explorations plus descriptive audits."""
from l185 import HERE,ROOT,BASE,EARLIER,OLD,VOL,guard,hashlib,json,H,RULES

def register():
    paths=[HERE/q for q in ('PLAN.md','CLARIFY.md','fetch185.py','docs185.py','parse185.py','verify185.py',
          'titles.json.gz','checks.json','l185.py','direction185.py','within185.py','attribution185.py')]
    paths.extend([BASE/'l171.py',EARLIER/'scan.py',EARLIER/'account.py',OLD/'engine.py',VOL/'l173.py'])
    source=hashlib.sha256(b''.join(p.read_bytes() for p in paths)).hexdigest()
    tests=json.loads((HERE/'results.json').read_text())['tests']
    rows={k:{t:r[t] for t in ('n','dates','net','holm','watch')} for k,r in tests.items()}
    rows['patterns']=json.loads((HERE/'direction.json').read_text())
    rows['within']=json.loads((HERE/'within.json').read_text())
    ledger=guard.TrialLedger()
    with ledger.locked():
        prior={r['factor']:r for r in ledger.read('cn') if r.get('family')=='L185-first-repurchase'}
        for k,stats in rows.items():
            name='L185_'+k
            cfg=dict(market='cn',hold=None if k=='patterns' else H,plan=str((HERE/'PLAN.md').relative_to(ROOT)))
            params=dict(rule=k,kind='screen' if k in RULES else 'diagnostic')
            if name in prior:
                assert prior[name]['stats']==stats and prior[name]['source_hash']==source
                continue
            ledger.append('cn',dict(event='evaluate',mode='explore',factor=name,family='L185-first-repurchase',
                motivation='首次实际回购披露、公告后十日价格和真实买入日量价形态',source_hash=source,
                params=params,params_hash=guard.stable_hash(params,64),config=cfg,
                config_hash=guard.stable_hash(cfg,64),trial_id=name+'-'+guard.stable_hash([params,cfg]),
                stats=stats,note='L-185 五项交易探索。patterns 和 within 为描述性核查，不增加候选。'),_locked=True)
if __name__=='__main__':register()
