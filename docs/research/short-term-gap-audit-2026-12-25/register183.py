"""Record this diagnostic once, without using a confirmation slot."""
from roster183 import HERE,BASE,ROOT,json,H,OLD
from factorlab import guard
import hashlib

def register():
    files=[HERE/x for x in ['PLAN.md','roster183.py','roster.csv','notices183.py','notices.json.gz',
         'match183.py','audit183.py','stats183.py','pdf183.py','check183.py','correction183.py']]
    files+=[BASE/x for x in ('scan.py','audit.py','account.py')]+[OLD/'engine.py']
    source=hashlib.sha256(b''.join(p.read_bytes() for p in files)).hexdigest()
    cfg=dict(plan=str((HERE/'PLAN.md').relative_to(ROOT)),hold=H,market='cn')
    params=dict(rule='L162_gap_strict',which='audit')
    results=json.loads((HERE/'results.json').read_text())
    stats=dict(days=results['matched']['days'],matched=results['matched']['n'],
               mean=results['matched']['diff_net0']['mean'],audit=results['records'],
               profit=results['account']['pnl'])
    factor='L183_gap_audit'
    ledger=guard.TrialLedger()
    with ledger.locked():
        prior=[r for r in ledger.read('cn') if r.get('factor')==factor]
        if prior:
            assert len(prior)==1 and prior[0]['stats']==stats and prior[0]['source_hash']==source
            return
        ledger.append('cn',dict(event='evaluate',mode='explore',factor=factor,family='L183-gap',
                motivation='旧财报跳空与同日同形态比较并复核原公告及模拟订单',source_hash=source,params=params,
                params_hash=guard.stable_hash(params,64),config=cfg,config_hash=guard.stable_hash(cfg,64),
                trial_id=factor+'-'+guard.stable_hash([params,cfg]),stats=stats,
                note='L-183 旧史事后诊断，发现首版回填，不新增交易候选。'),_locked=True)

if __name__=='__main__':register()
