import { useSearchParams } from 'react-router-dom'
import { SETTINGS_ICONS } from '@/lib/icons'
import { GeneralSection } from '@/components/settings/GeneralSection'
import { ListsSection } from '@/components/settings/ListsSection'
import { PlanningSection } from '@/components/settings/PlanningSection'
import { EditorSection } from '@/components/settings/EditorSection'
import { ReportsSection } from '@/components/settings/ReportsSection'
import { StorageSection } from '@/components/settings/StorageSection'
import { HelpSection } from '@/components/settings/HelpSection'

// ── Settings Page ─────────────────────────────────────────────────────────────
// A list of sections on the left; ?section= opens one directly (e.g. from Data Health).

const SECTIONS = [
  { id: 'general', label: 'General', icon: SETTINGS_ICONS.general, Body: GeneralSection },
  { id: 'lists', label: 'Lists', icon: SETTINGS_ICONS.lists, Body: ListsSection },
  { id: 'planning', label: 'Planning', icon: SETTINGS_ICONS.planning, Body: PlanningSection },
  { id: 'editor', label: 'Editor', icon: SETTINGS_ICONS.editor, Body: EditorSection },
  { id: 'reports', label: 'Reports', icon: SETTINGS_ICONS.reports, Body: ReportsSection },
  { id: 'storage', label: 'Storage & Backups', icon: SETTINGS_ICONS.storage, Body: StorageSection },
  { id: 'help', label: 'Help & About', icon: SETTINGS_ICONS.help, Body: HelpSection },
] as const

/** Links from before the sections (?tab=…) still land in the right place. */
const OLD_TABS: Record<string, string> = { customization: 'general', data: 'storage', markdown: 'editor', license: 'help' }

export default function Settings() {
  const [params, setParams] = useSearchParams()
  const asked = params.get('section') ?? OLD_TABS[params.get('tab') ?? ''] ?? 'general'
  const current = SECTIONS.find(s => s.id === asked) ?? SECTIONS[0]
  const Body = current.Body

  return (
    <div className="max-w-7xl mx-auto px-6 py-8 flex flex-col md:flex-row gap-8">
      <nav aria-label="Settings sections" className="md:w-56 shrink-0 space-y-4">
        <div>
          <h1 className="text-2xl font-semibold">Settings</h1>
          <p className="text-sm text-muted-foreground">v{__APP_VERSION__}</p>
        </div>
        <ul className="flex md:flex-col flex-wrap gap-1">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <li key={id}>
              <button
                type="button"
                aria-current={id === current.id ? 'page' : undefined}
                onClick={() => setParams({ section: id })}
                className={`w-full flex items-center gap-2 rounded-md px-3 py-1.5 text-sm text-left transition-colors ${id === current.id ? 'bg-accent font-medium' : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'}`}
              >
                <Icon className="h-4 w-4 shrink-0" /> {label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <main className="flex-1 min-w-0">
        <Body key={current.id} />
      </main>
    </div>
  )
}
