import { Link } from 'react-router-dom'
import Pulse from './Pulse'
import '../styles/daily-analysis.css'

// 历史旧版（已归档）：实时行情原先经公共 CORS 代理取数，代理已失效，Pulse 的 analysis 视图不再发行情请求。
export default function DailyAnalysisLegacy(): JSX.Element {
  return <Pulse view="analysis" notice={<div className="daily-legacy-note" role="note"><span>历史旧版的实时行情已停用，请用每日分析新版。这里只保留原有手工复盘、导入导出、消息源与云同步。</span><Link className="tool-btn" to="/daily-analysis">打开每日分析新版</Link></div>} />
}
