import { BookOpen, Building2, ChartLine, Flame, FlaskConical, Layers, Network, Newspaper, PieChart, Zap, type LucideIcon } from 'lucide-react'

/** 十个投资分类的图标，左侧菜单与投资首页共用 */
export const DESK_ICONS: Record<string, LucideIcon> = {
  plan: PieChart, company: Building2, industry: Network, midterm: Flame, shortterm: Zap, market: ChartLine,
  news: Newspaper, funds: Layers, lab: FlaskConical, library: BookOpen,
}
