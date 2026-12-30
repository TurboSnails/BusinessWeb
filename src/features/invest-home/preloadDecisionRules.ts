import { loadDataJson } from '../../utils/dataJson'

// 与路由 JS 同时开始，页面的正式校验、重试与共享缓存仍由原读取器负责。
export function preloadDecisionRules() {
  for (const name of ['combined-strategy.json', 'macro-posture-recent.json', 'macro-posture.json']) {
    void loadDataJson(name, { priority: 'high', timeoutMs: name === 'macro-posture-recent.json' ? 20000 : 15000 }).catch(() => {})
  }
}
