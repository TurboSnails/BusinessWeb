import { BookOpen, Building2, ChartLine, ClipboardCheck, Compass, Flame, FlaskConical, Layers, PieChart, Zap, type LucideIcon } from 'lucide-react'

/** 投资首页、侧栏、全站目录与静态工具共用。 */
export const DESK_ICONS: Record<string, LucideIcon> = {
  plan: ClipboardCheck, account: PieChart, lab: Compass, market: ChartLine, shortterm: Zap,
  company: Building2, midterm: Flame, funds: Layers, backtest: FlaskConical, library: BookOpen,
}
