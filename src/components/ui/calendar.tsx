import * as React from 'react'
import { DayPicker } from 'react-day-picker'
import { cn } from '@/lib/utils'
import { loadWeekStartDay } from '@/lib/week'

export type CalendarProps = React.ComponentProps<typeof DayPicker>

// fixedWeeks: always six rows, so the picker keeps one height from month to month
// and the prev/next buttons don't move under the pointer. Weeks start on the
// day chosen in Settings → General, like the Calendar screen.
function Calendar({ className, classNames, showOutsideDays = true, fixedWeeks = true, weekStartsOn, ...props }: CalendarProps) {
  return (
    <DayPicker
      weekStartsOn={weekStartsOn ?? loadWeekStartDay()}
      showOutsideDays={showOutsideDays}
      fixedWeeks={fixedWeeks}
      className={cn('p-3 w-[17rem]', className)}
      classNames={{
        months: 'relative flex flex-col sm:flex-row gap-2',
        month: 'flex flex-col gap-4',
        month_caption: 'flex justify-center pt-2 pb-2 relative items-center w-full',
        caption_label: 'text-sm font-medium inline-flex items-center gap-1 [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:opacity-50',
        // captionLayout="dropdown": each menu is an invisible <select> over its label
        dropdowns: 'flex items-center gap-3',
        dropdown_root: 'relative inline-flex items-center rounded-md px-1 hover:bg-accent focus-within:ring-1 focus-within:ring-ring',
        dropdown: 'absolute inset-0 w-full cursor-pointer opacity-0',
        // The arrows sit above the month caption (which spans the full width and
        // comes later in the page, so it used to cover their inner half and only
        // the outer edge turned the month). The nav row lets clicks through so
        // the caption's month / year menus still work.
        nav: 'absolute inset-x-0 top-0 z-10 pointer-events-none',
        button_previous: cn(
          'pointer-events-auto absolute left-0 top-0 h-9 w-9 bg-transparent p-0 opacity-50 hover:opacity-100',
          'inline-flex items-center justify-center rounded-md border border-input hover:bg-accent',
        ),
        button_next: cn(
          'pointer-events-auto absolute right-0 top-0 h-9 w-9 bg-transparent p-0 opacity-50 hover:opacity-100',
          'inline-flex items-center justify-center rounded-md border border-input hover:bg-accent',
        ),
        month_grid: 'w-full border-collapse space-y-1',
        weekdays: 'flex',
        weekday: 'text-muted-foreground rounded-md w-8 font-normal text-[0.8rem] text-center',
        week: 'flex w-full mt-2',
        day: cn(
          'relative p-0 text-center text-sm focus-within:relative focus-within:z-20',
          '[&:has([aria-selected])]:bg-accent [&:has([aria-selected].day-outside)]:bg-accent/50',
          '[&:has([aria-selected].day-range-end)]:rounded-r-md',
        ),
        day_button: cn(
          'h-8 w-8 p-0 font-normal rounded-md',
          'hover:bg-accent hover:text-accent-foreground',
          'focus:bg-accent focus:text-accent-foreground focus:outline-none',
          'aria-selected:bg-primary aria-selected:text-primary-foreground aria-selected:hover:bg-primary aria-selected:hover:text-primary-foreground',
        ),
        range_end: 'day-range-end',
        selected: '[&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:hover:bg-primary [&>button]:hover:text-primary-foreground',
        today: '[&>button]:bg-accent [&>button]:text-accent-foreground',
        outside: 'day-outside text-muted-foreground opacity-50 aria-selected:bg-accent/50 aria-selected:text-muted-foreground aria-selected:opacity-30',
        disabled: 'text-muted-foreground opacity-50',
        range_middle: 'aria-selected:bg-accent aria-selected:text-accent-foreground',
        hidden: 'invisible',
        ...classNames,
      }}
      {...props}
    />
  )
}

Calendar.displayName = 'Calendar'

export { Calendar }
