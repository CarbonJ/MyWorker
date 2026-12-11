/** Building blocks shared by the Settings sections. */
import type { ReactNode } from 'react'

/** A section's heading and intro (the right-hand side of Settings). */
export function SectionHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="space-y-1">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children && <p className="text-sm text-muted-foreground max-w-2xl">{children}</p>}
    </header>
  )
}

/** One setting or group of related settings, in a bordered box. */
export function Group({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <h3 className="font-medium text-sm">{title}</h3>
      <div className="border rounded-md p-3 space-y-3">
        {children}
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  )
}

/** A row of mutually exclusive buttons. */
export function Choice<T extends string | number>({ value, options, onChange, label }: {
  value: T
  options: readonly (T | readonly [T, string])[]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={label}>
      {options.map(o => {
        const [v, text] = Array.isArray(o) ? o as readonly [T, string] : [o as T, String(o)]
        return (
          <button
            key={String(v)}
            type="button"
            role="radio"
            aria-checked={value === v}
            onClick={() => onChange(v)}
            className={`px-2 py-0.5 rounded text-xs border transition-colors ${value === v ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent'}`}
          >
            {text}
          </button>
        )
      })}
    </div>
  )
}
