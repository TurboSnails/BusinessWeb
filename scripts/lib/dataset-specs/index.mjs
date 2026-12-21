// A 股页签族以外的 public/data 文件外壳规则，按家族分文件登记；../dataset-specs.mjs 合并后统一经 specFor() 查找。
// 每个模块导出 exact（{ 'public/data 下相对路径': spec }）与 patterns（[[正则（匹配相对路径）, spec]]）。
// spec 字段与 ../dataset-specs.mjs 里的一致：shape、schemaVersion、frequency、calendar、expectedLagDays、currency、
// units、indent / serialize、derive(载荷) → { asOf, source, status }，可选 rename（载荷键与外壳字段同名时改名，见 preparePayload）。
import * as company from './company.mjs'
import * as cycleReference from './cycle-reference.mjs'
import * as cycleViews from './cycle-views.mjs'
import * as forward from './forward.mjs'
import * as fundamentalQuant from './fundamental-quant.mjs'
import * as macro from './macro.mjs'
import * as narrative from './narrative.mjs'
import * as research from './static.mjs'
import * as strategyKline from './strategy-kline.mjs'
import * as us from './us.mjs'

export const FAMILY_SPECS = [company, cycleReference, cycleViews, forward, fundamentalQuant, macro, narrative, research, strategyKline, us]
