import { reportBase, type CandidateReview } from './candidateReviews'
import './candidate-findings.css'

export function CandidateFindings({ id, review }: { id: string; review: CandidateReview }) {
  return <div className="rr-findings">
    <strong>分项判定</strong>
    <ul aria-label={id + ' 分项判定'}>
      {review.parts.map(([name, verdict, note]) => (
        <li key={name}>{name} · <strong>{verdict}</strong>{note && <span>{note}</span>}</li>
      ))}
    </ul>
    <div className="rr-findings__links">
      <a href={reportBase + review.report} target="_blank" rel="noreferrer">核对分项报告</a>
      {review.references?.map(([label, path]) => (
        <a key={path} href={reportBase + path} target="_blank" rel="noreferrer">{label}</a>
      ))}
    </div>
  </div>
}
