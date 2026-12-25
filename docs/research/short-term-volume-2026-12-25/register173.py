"""Register every price screen and distinguish independent ownership diagnostics."""
from l173 import HERE,ROOT,guard,hashlib,json,PATHS,RULES


def entries():
    a=json.loads((HERE/'results.json').read_text())
    digest=hashlib.sha256(b''.join(p.read_bytes() for p in PATHS)).hexdigest()
    assert digest==a['source'] and list(a['rules'])==RULES
    for key,row in a['rules'].items():
        yield key,digest,'price',row
    src=HERE/'holders'/'holder_direction_l173.py'
    b=json.loads(src.with_suffix('.json').read_text())
    for key in ['P0','P2']:
        yield 'owners_'+key,hashlib.sha256(src.read_bytes()).hexdigest(),'ownership',b[key]
    yield 'owners_blocks',hashlib.sha256(src.read_bytes()+(HERE/'span173.py').read_bytes()).hexdigest(),\
        'posthoc',json.loads((HERE/'span.json').read_text())


def register():
    ledger=guard.TrialLedger()
    with ledger.locked():
        old={r['factor']:r for r in ledger.read('cn') if r.get('family')=='L173-volume'}
        for k,digest,mode,x in entries():
            key='L173_'+k
            cfg=dict(market='cn',plan=str((HERE/'PLAN.md').relative_to(ROOT)),hold=5 if mode=='price' else None)
            params=dict(rule=k,which=mode)
            if key in old:
                assert old[key]['stats']==x and old[key]['source_hash']==digest
                continue
            ledger.append('cn',dict(event='evaluate',mode='explore',factor=key,family='L173-volume',
                motivation='用户提出阴线缩量、阳线放量与建仓假说',source_hash=digest,params=params,
                params_hash=guard.stable_hash(params,64),config=cfg,config_hash=guard.stable_hash(cfg,64),
                trial_id=key+'-'+guard.stable_hash([params,cfg]),stats=x,
                note='L-173。交易主检验 8，持股方向描述 2，事后十日分块核查 1。持股不作交易信号。'),_locked=True)


if __name__=='__main__':
    register()
