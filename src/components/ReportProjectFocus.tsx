/**
 * Project focus in the Weekly and Monthly reports: the project's Outcome and
 * Business Value, and its metrics (total at the end of the period, with what
 * was added during it).
 */

import { formatMetricChange, formatMetricValue } from '@/lib/metrics'
import type { ReportFocus } from '@/lib/reportFocus'

export function ReportProjectFocus({ focus }: { focus: ReportFocus | undefined }) {
  if (!focus) return null
  const { outcome, businessValue, metrics } = focus
  if (!outcome && !businessValue && metrics.length === 0) {
    return <p className="text-xs italic text-amber-700 dark:text-amber-400 mb-2 pl-0.5">No outcome or business value set</p>
  }
  return (
    <div className="text-sm mb-3 pl-0.5 space-y-0.5">
      {outcome && <p><span className="font-medium">Outcome:</span> <span className="text-muted-foreground">{outcome}</span></p>}
      {businessValue && <p><span className="font-medium">Business value:</span> <span className="text-muted-foreground">{businessValue}</span></p>}
      {metrics.length > 0 && (
        <p className="flex flex-wrap gap-x-3 gap-y-0.5">
          <span className="font-medium">Metrics:</span>
          {metrics.map(m => (
            <span key={m.label}>
              <span className="font-semibold">{formatMetricValue(m.total, m.unit)}</span>{' '}
              <span className="text-muted-foreground">{m.label}</span>
              {m.change !== 0 && <span className="text-green-600 dark:text-green-400"> ({formatMetricChange(m.change, m.unit)})</span>}
            </span>
          ))}
        </p>
      )}
    </div>
  )
}
