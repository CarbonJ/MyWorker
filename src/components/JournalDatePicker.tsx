/**
 * The Journal's date, as a button that opens a calendar for jumping straight to
 * any past day. Days with a Journal entry are marked with a dot; the month and
 * year menus reach far-back days quickly. Future days can't be picked (the
 * Journal only opens today or earlier).
 */

import { useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { getJournalDates } from '@/db/journal'
import { loadFailed } from '@/lib/loadFailed'
import { localToday, toLocalDateString } from '@/lib/utils'
import { loadWeekStartDay } from '@/lib/week'

const asDate = (d: string) => new Date(`${d}T12:00:00`)

export function JournalDatePicker({ date, label, onChange }: {
  /** Local YYYY-MM-DD */
  date: string
  /** The date as shown on the button */
  label: string
  onChange: (date: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [entryDates, setEntryDates] = useState<string[]>([])
  // Always opens on the month of the day shown, not the month last browsed
  const [month, setMonth] = useState(() => asDate(date))

  const onOpenChange = (next: boolean) => {
    if (next) setMonth(asDate(date))
    setOpen(next)
    // Fresh each time, so a day written since the last look is marked
    if (next) getJournalDates().then(setEntryDates).catch(loadFailed('the Journal dates'))
  }

  const pick = (d: string) => { onChange(d); setOpen(false) }
  const today = asDate(localToday())
  const earliest = entryDates.length > 0 ? asDate(entryDates[0]) : today
  // Menus reach back to the first entry, and at least five years
  const startMonth = new Date(Math.min(earliest.getFullYear(), today.getFullYear() - 5), 0, 1)

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button type="button" title="Pick a date"
          className="text-sm font-medium px-2 h-7 min-w-[14rem] rounded-md inline-flex items-center justify-center gap-1.5 hover:bg-accent">
          <CalendarDays className="h-3.5 w-3.5 opacity-50" />
          {label}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="center">
        <Calendar
          mode="single"
          required
          selected={asDate(date)}
          month={month}
          onMonthChange={setMonth}
          onSelect={d => { if (d) pick(toLocalDateString(d)) }}
          captionLayout="dropdown"
          startMonth={startMonth}
          endMonth={today}
          disabled={{ after: today }}
          weekStartsOn={loadWeekStartDay()}
          modifiers={{ hasEntry: entryDates.map(asDate) }}
          modifiersClassNames={{
            hasEntry: "journal-has-entry [&>button]:relative [&>button]:after:content-[''] [&>button]:after:absolute [&>button]:after:bottom-1 [&>button]:after:left-1/2 [&>button]:after:-translate-x-1/2 [&>button]:after:h-1 [&>button]:after:w-1 [&>button]:after:rounded-full [&>button]:after:bg-current [&>button]:after:opacity-70",
          }}
        />
        <div className="border-t px-3 py-2 flex items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1 w-1 rounded-full bg-current opacity-70" /> has a Journal entry
          </span>
          <button type="button" className="ml-auto hover:text-foreground" onClick={() => pick(localToday())}>Today</button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
