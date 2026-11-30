// 【本站新增】Worker 单元测试的独立配置：主站 vitest 只收 src/ 下的测试，Worker 测试原先在 CI 里没人跑。
// 用法：npm run test:train-worker（在 train/ 下运行：朋友的测试按他仓库根目录读 schema.sql 等相对路径，train/ 对应他的仓库根）。
import { defineConfig } from 'vitest/config'

export default defineConfig({
  root: import.meta.dirname,
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
})
