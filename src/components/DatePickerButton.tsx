/**
 * DatePickerButton — a button that shows a date (or a placeholder) and opens
 * the app's calendar, with Today / next-day shortcuts and a clear (×).
 * Used where a native date field would show today's date while empty.
 */

import { useState } from 'react'
import { CalendarIcon, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn, fmtDate, localToday, nextDayShortcut, toLocalDateString } from '@/lib/utils'

export function DatePickerButton({ value, onChange, placeholder = 'No date', className, id }: {
  /** Local YYYY-MM-DD, or '' for none */
  value: string
  onChange: (date: string) => void
  placeholder?: string
  className?: string
  id?: string
}) {
  const [open, setOpen] = useState(false)
  const pick = (date: string) => { onChange(date); setOpen(false) }
  const shortcut = 'text-xs text-muted-foreground hover:text-foreground flex-1 text-center'

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" className={cn('w-full justify-start text-left font-normal px-3', className)}>
          <CalendarIcon className="h-4 w-4 shrink-0 opacity-50" />
          {value ? fmtDate(value) : <span className="text-muted-foreground truncate">{placeholder}</span>}
          {value && (
            <span role="button" aria-label="Clear date" className="ml-auto text-muted-foreground hover:text-foreground"
              onClick={e => { e.stopPropagation(); onChange('') }}>
              <X className="h-3.5 w-3.5" />
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar mode="single" selected={value ? new Date(`${value}T12:00:00`) : undefined}
          onSelect={d => pick(d ? toLocalDateString(d) : '')} initialFocus />
        <div className="border-t px-3 py-2 flex gap-2">
          <button type="button" className={shortcut} onClick={() => pick('')}>Clear</button>
          <button type="button" className={shortcut} onClick={() => pick(localToday())}>Today</button>
          <button type="button" className={shortcut} onClick={() => pick(nextDayShortcut().date)}>{nextDayShortcut().label}</button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
