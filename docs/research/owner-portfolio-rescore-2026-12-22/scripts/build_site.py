"""用法：python3 scripts/build_site.py outputs/rescore.json ../../../src/features/investment-plan/ownerRescore.json
只搬页面用得到的字段，不重算。"""
import json, sys
x = json.load(open(sys.argv[1], encoding='utf-8'))
keep = ('pricesAsOf', 'holdings', 'cashUsd', 'riskyShare', 'cashWeight', 'weights', 'real', 'pureBeta', 'simultaneousWorst', 'sizing', 'common')
site = {k: x[k] for k in keep}
site['crises'] = [{k: c[k] for k in ('id', 'label', 'start', 'end', 'mdd', 'spy', 'qqq')} for c in x['crises']]
with open(sys.argv[2], 'w', encoding='utf-8') as fh:
    json.dump(site, fh, ensure_ascii=False, indent=1)
    fh.write('\n')
