import { Separator } from '@/components/ui/separator'
import { OptionList } from '@/components/settings/OptionList'
import { SectionHeader } from '@/components/settings/SettingsParts'

export function ListsSection() {
  return (
    <div className="space-y-6 max-w-3xl">
      <SectionHeader title="Lists">
        The values offered for priority, area and status. Their order is the order everywhere, including reports.
        One status can be marked Done (Mark Complete uses it) and one On hold (projects with it are snoozed).
      </SectionHeader>
      <OptionList type="priority" title="Priority Values" />
      <Separator />
      <OptionList type="product_area" title="Areas" />
      <Separator />
      <OptionList type="project_status" title="Status Values" />
    </div>
  )
}
