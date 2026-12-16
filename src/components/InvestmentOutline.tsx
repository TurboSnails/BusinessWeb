import AnchorNav, { type AnchorNavItem } from './ui/AnchorNav'
import '../styles/investment-outline.css'

export default function InvestmentOutline({ label, items }: { label: string; items: readonly AnchorNavItem[] }) {
  return <AnchorNav classPrefix="invest-outline" label={label} items={items} />
}
