export function buildAllReturnBenchmarks(bundleText: string): Record<string, {
  id: string
  code: string
  name: string
  currency: string
  prices: [string, number][]
  source: string
  asOf: string
  skipped: number
}>
export function returnBenchmarksPlugin(options?: {bundlePath?: string}): import('vite').Plugin
