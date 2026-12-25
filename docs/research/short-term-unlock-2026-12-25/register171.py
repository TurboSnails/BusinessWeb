"""Append-only, idempotent registration of primary and post-hoc diagnostics."""
from l171 import HERE,PATHS,ROOT,H,RULES,guard,json,sha256


def register():
    main=json.loads((HERE/'results.json').read_text())
    digest=sha256(b''.join(p.read_bytes() for p in PATHS)).hexdigest()
    assert digest==main['sha256'] and list(main['results'])==RULES
    rows=[(k,v,'screen',digest) for k,v in main['results'].items()]
    extra=sha256((HERE/'audit171.py').read_bytes()).hexdigest()
    for k,v in json.loads((HERE/'audit.json').read_text()).items():
        rows.append((k+'_age',v['matches'],'audit',extra))
        for key,a in v['accounts'].items():
            if key!='delay0_slip1':
                rows.append((k+'_'+key,a,'audit',extra))
    ledger=guard.TrialLedger()
    with ledger.locked():
        prior={x['factor']:x for x in ledger.read('cn') if x.get('family')=='L171-unlock'}
        for key,value,which,digest in rows:
            factor='L171_'+key
            if factor in prior:
                assert prior[factor]['stats']==value and prior[factor]['source_hash']==digest
                continue
            params=dict(rule=key,which=which)
            cfg=dict(plan=str((HERE/'PLAN.md').relative_to(ROOT)),hold=H,market='cn')
            ledger.append('cn',dict(event='evaluate',mode='explore',factor=factor,family='L171-unlock',
                motivation='实际解禁后价格压力与承接',source_hash=digest,params=params,
                params_hash=guard.stable_hash(params,64),config=cfg,config_hash=guard.stable_hash(cfg,64),
                trial_id=factor+'-'+guard.stable_hash([params,cfg]),stats=value,
                note='L-171 探索。上市年龄匹配和账户延后及滑点压力只属事后核查。'),_locked=True)
    print('verified',len(rows))


if __name__=='__main__':
    register()
