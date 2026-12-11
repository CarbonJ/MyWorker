/** An on/off chip for "include this value" filters (report presets, the export dialog). */
export function FilterChip({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onToggle}
      className={`px-2.5 py-1 text-xs rounded-full border transition-colors ${on
        ? 'bg-foreground text-background border-foreground'
        : 'bg-background text-muted-foreground line-through hover:text-foreground'}`}
    >
      {label}
    </button>
  )
}
