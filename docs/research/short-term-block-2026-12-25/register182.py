"""Append only, safe to run again. Does not spend a lockbox confirmation."""
from l182 import HERE,PATHS,ROOT,H,RULES,guard,json,hashlib

def register():
    main=json.loads((HERE/'results.json').read_text())
    digest=hashlib.sha256(b''.join(p.read_bytes() for p in PATHS)).hexdigest()
    assert digest==main['sha256'] and list(main['results'])==RULES
    rows=[(k,v,'screen') for k,v in main['results'].items()]
    rows.extend((k,v,'audit') for k,v in main['directions'].items())
    audits=json.loads((HERE/'prior.json').read_text())
    rows.extend((k+'_prior',audits[k],'timing') for k in ('P0','P2'))
    alt=hashlib.sha256((digest+''.join((HERE/p).read_text() for p in ['prior182.py','DIRECTION.md'])).encode()).hexdigest()
    ledger=guard.TrialLedger()
    with ledger.locked():
        prior={x['factor']:x for x in ledger.read('cn') if x.get('family')=='L182-block'}
        for key,value,kind in rows:
            source=alt if kind=='timing' else digest
            factor='L182_'+key
            if factor in prior:
                assert prior[factor]['stats']==value and prior[factor]['source_hash']==source
                continue
            params=dict(rule=key,which=kind)
            cfg=dict(plan=str((HERE/'PLAN.md').relative_to(ROOT)),hold=H if kind=='screen' else None,market='cn')
            ledger.append('cn',dict(event='evaluate',mode='explore',factor=factor,family='L182-block',
                motivation='大宗交易折溢价、机构专用席位方向和次日跟单收益',source_hash=source,params=params,
                params_hash=guard.stable_hash(params,64),config=cfg,config_hash=guard.stable_hash(cfg,64),
                trial_id=factor+'-'+guard.stable_hash([params,cfg]),stats=value,
                note='L-182 探索。P0 和 P2 及前一日口径仅为席位方向核查，非交易规则。'),_locked=True)
    print('verified',len(rows))

if __name__=='__main__': register()
