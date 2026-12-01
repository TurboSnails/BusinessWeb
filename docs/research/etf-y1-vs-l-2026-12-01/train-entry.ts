// esbuild 入口：原样转出 Train 的信号与回测函数（不改一个字），供 run.mjs 调用。
export { kd10Signals, bullLookup } from '../../../train/notes-site/src/lib/kd10-signals'
export { macdCloseSignals } from '../../../train/notes-site/src/lib/macd-signals'
export { backtestPlan, backtestPlanYearly } from '../../../train/notes-site/src/lib/plan-trades'
export { styleRatio } from '../../../train/notes-site/src/lib/chart-indicators'
