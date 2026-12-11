import { useState } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Choice, Group, SectionHeader } from '@/components/settings/SettingsParts'
import { loadUpcomingBusinessDays, UPCOMING_BUSINESS_DAYS_KEY } from '@/lib/utils'
import { loadNormalLoadSetting, NORMAL_LOAD_KEY } from '@/lib/calendarLoad'
import {
  loadQuietDays, loadReviewCycleDays, QUIET_DAYS_KEY, QUIET_DAYS_OPTIONS, REVIEW_CYCLE_KEY, REVIEW_CYCLE_OPTIONS,
} from '@/lib/projectReview'
import { loadPerformanceYearStartMonth, PY_START_MONTH_KEY, quarterOf } from '@/lib/quarters'

const AREA_BTN_PROJECTS_KEY = 'myworker:area-filter-buttons-projects'
const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2026, i, 1, 12).toLocaleDateString(undefined, { month: 'long' }))
const CYCLE_LABEL: Record<number, string> = { 7: 'Weekly', 14: 'Every 2 weeks', 30: 'Monthly' }

export function PlanningSection() {
  // Area filter buttons on Projects screen — defaults to true (enabled)
  const [areaFilterButtonsProjects, setAreaFilterButtonsProjects] = useState(
    () => localStorage.getItem(AREA_BTN_PROJECTS_KEY) !== 'false'
  )
  const toggleAreaFilterButtonsProjects = (checked: boolean) => {
    setAreaFilterButtonsProjects(checked)
    localStorage.setItem(AREA_BTN_PROJECTS_KEY, String(checked))
  }
  const [dueFilterShowAll, setDueFilterShowAll] = useState(
    () => localStorage.getItem('myworker:due-filter-show-all') === 'true'
  )
  const [upcomingBusinessDays, setUpcomingBusinessDays] = useState(loadUpcomingBusinessDays)
  // Calendar "normal" daily load: '' = Auto
  const [normalLoad, setNormalLoad] = useState(() => {
    const n = loadNormalLoadSetting()
    return n === null ? '' : String(n)
  })
  const saveNormalLoad = (raw: string) => {
    const n = Number(raw)
    const clean = raw.trim() !== '' && Number.isFinite(n) && n > 0 ? String(Math.round(n * 10) / 10) : ''
    setNormalLoad(clean)
    if (clean) localStorage.setItem(NORMAL_LOAD_KEY, clean)
    else localStorage.removeItem(NORMAL_LOAD_KEY)
  }

  // The same settings as the Dashboard's own controls
  const [reviewCycle, setReviewCycle] = useState(loadReviewCycleDays)
  const [quietDays, setQuietDays] = useState(loadQuietDays)
  const [pyStart, setPyStart] = useState(loadPerformanceYearStartMonth)
  const now = new Date()
  const thisPy = quarterOf(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-15`, 'performance', pyStart)

  return (
    <div className="space-y-6 max-w-2xl">
      <SectionHeader title="Planning">Filters, working days, the Dashboard's review rules and the performance year.</SectionHeader>

      <Group title="Projects screen and Calendar">
        <div className="flex flex-col gap-3 pl-1">
          <div className="flex items-center gap-2">
            <Checkbox
              id="area-filter-buttons-projects"
              checked={areaFilterButtonsProjects}
              onCheckedChange={v => toggleAreaFilterButtonsProjects(v === true)}
            />
            <label htmlFor="area-filter-buttons-projects" className="text-sm cursor-pointer select-none text-muted-foreground">
              Show area filter as buttons on the Projects screen
            </label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="due-filter-show-all"
              checked={dueFilterShowAll}
              onCheckedChange={v => {
                const next = v === true
                setDueFilterShowAll(next)
                localStorage.setItem('myworker:due-filter-show-all', String(next))
                window.dispatchEvent(new Event('myworker:gui-settings-changed'))
              }}
            />
            <label htmlFor="due-filter-show-all" className="text-sm cursor-pointer select-none text-muted-foreground">
              Show all tasks (not just due/overdue) in Due/Overdue filter mode
            </label>
          </div>
          <div className="flex items-start gap-2">
            <Checkbox
              id="upcoming-business-days"
              className="mt-0.5"
              checked={upcomingBusinessDays}
              onCheckedChange={v => {
                const next = v === true
                setUpcomingBusinessDays(next)
                localStorage.setItem(UPCOMING_BUSINESS_DAYS_KEY, String(next))
              }}
            />
            <label htmlFor="upcoming-business-days" className="text-sm cursor-pointer select-none text-muted-foreground">
              Business days only (Mon–Fri)
              <span className="block text-xs text-muted-foreground/70">
                Used by the Tomorrow / 3 days / Week filters, date-picker shortcuts and the Calendar,
                which then shows Mon–Fri only (weekend due dates appear on the Friday before).
                Off: every day counts and the Calendar shows weekends.
              </span>
            </label>
          </div>
          <div className="flex items-start gap-2">
            <label htmlFor="calendar-normal-load" className="text-sm text-muted-foreground space-y-1">
              <span className="block">Calendar — normal items due per day</span>
              <span className="flex items-center gap-2">
                <Input
                  id="calendar-normal-load"
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={normalLoad}
                  placeholder="Auto"
                  onChange={e => setNormalLoad(e.target.value)}
                  onBlur={e => saveNormalLoad(e.target.value)}
                  className="h-8 w-24"
                />
                {normalLoad && (
                  <button type="button" onClick={() => saveNormalLoad('')} className="text-xs text-blue-600 dark:text-blue-400 hover:underline">
                    Use Auto
                  </button>
                )}
              </span>
              <span className="block text-xs text-muted-foreground/70">
                Days are shaded Free / Light / Normal / Busy / Overloaded against this. Auto uses your
                average over the next 8 weeks.
              </span>
            </label>
          </div>
        </div>
      </Group>

      <Group title="Dashboard" hint="The same settings as the Dashboard's controls; changing either changes both.">
        <div className="space-y-1.5">
          <span className="text-xs text-muted-foreground">Weekly Review cycle (how often each project comes up for review)</span>
          <Choice label="Review cycle" value={reviewCycle}
            options={REVIEW_CYCLE_OPTIONS.map(d => [d, CYCLE_LABEL[d] ?? `${d} days`] as const)}
            onChange={d => { setReviewCycle(d); localStorage.setItem(REVIEW_CYCLE_KEY, String(d)) }} />
        </div>
        <div className="space-y-1.5">
          <span className="text-xs text-muted-foreground">Quiet after (no activity for this long puts a project in Needs attention)</span>
          <Choice label="Quiet after" value={quietDays}
            options={QUIET_DAYS_OPTIONS.map(d => [d, `${d} days`] as const)}
            onChange={d => { setQuietDays(d); localStorage.setItem(QUIET_DAYS_KEY, String(d)) }} />
        </div>
      </Group>

      <Group title="Performance year" hint="The Archive groups completed projects by calendar or performance-year quarter. A performance year is named for the year it ends in.">
        <label className="flex items-center gap-2 text-sm">
          <span className="text-xs text-muted-foreground">Starts on 1</span>
          <select
            aria-label="Performance year start month"
            value={pyStart}
            onChange={e => { const m = Number(e.target.value); setPyStart(m); localStorage.setItem(PY_START_MONTH_KEY, String(m)) }}
            className="h-8 rounded-md border bg-background px-2 text-sm"
          >
            {MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
          </select>
        </label>
        <p className="text-sm">Now: <span className="font-medium">{thisPy.label}</span> <span className="text-muted-foreground">({thisPy.range})</span></p>
      </Group>
    </div>
  )
}
