import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { ColorPicker } from '@/components/settings/ColorPicker'
import { Choice, Group, SectionHeader } from '@/components/settings/SettingsParts'
import { TEXT_COLOR_HEX, buttonStyle, workItemStyle } from '@/lib/guiSettings'
import { DEFAULT_APP_NAME, getAppName, setAppName } from '@/lib/appName'
import { getThemeMode, setThemeMode, THEME_EVENT, type ThemeMode } from '@/lib/theme'
import { APP_DATE_FORMAT_KEY, DATE_FORMATS, TIME_FORMAT_KEY, formatTime, formatYmd, loadAppDateFormat, loadTimeFormat, type DateFormat, type TimeFormat } from '@/lib/dateFormat'
import { WEEK_START_KEY, loadWeekStartDay, type WeekStartDay } from '@/lib/week'
import { getTextSize, setTextSize, type TextSize } from '@/lib/textSize'
import { resetScreenLayouts } from '@/lib/screenLayouts'
import { askConfirm } from '@/lib/confirm'
import { localToday } from '@/lib/utils'

export function GeneralSection() {
  const [appName, setAppNameDraft] = useState(() => getAppName() === DEFAULT_APP_NAME ? '' : getAppName())
  const [theme, setTheme] = useState<ThemeMode>(getThemeMode)
  useEffect(() => {
    // The nav bar's toggle changes it too
    const sync = () => setTheme(getThemeMode())
    window.addEventListener(THEME_EVENT, sync)
    return () => window.removeEventListener(THEME_EVENT, sync)
  }, [])
  const [dateFormat, setDateFormat] = useState<DateFormat>(loadAppDateFormat)
  const changeDateFormat = (f: DateFormat) => {
    setDateFormat(f)
    localStorage.setItem(APP_DATE_FORMAT_KEY, f)
    window.dispatchEvent(new Event('myworker:gui-settings-changed'))
  }

  const [timeFormat, setTimeFormat] = useState<TimeFormat>(loadTimeFormat)
  const changeTimeFormat = (f: TimeFormat) => {
    setTimeFormat(f)
    localStorage.setItem(TIME_FORMAT_KEY, f)
    window.dispatchEvent(new Event('myworker:gui-settings-changed'))
  }
  const [weekStart, setWeekStart] = useState<WeekStartDay>(loadWeekStartDay)
  const changeWeekStart = (d: WeekStartDay) => {
    setWeekStart(d)
    localStorage.setItem(WEEK_START_KEY, d === 0 ? 'sunday' : 'monday')
    window.dispatchEvent(new Event('myworker:gui-settings-changed'))
  }
  const [textSize, setTextSizeState] = useState<TextSize>(getTextSize)

  const [guiButtonColor,   setGuiButtonColor]   = useState(() => localStorage.getItem('myworker:gui-button-color')         ?? '')
  const [guiButtonOpacity, setGuiButtonOpacity] = useState(() => Number(localStorage.getItem('myworker:gui-button-opacity') ?? '20'))

  // Work Item font settings
  const [workItemSize,   setWorkItemSize]   = useState(() => Number(localStorage.getItem('myworker:workitem-size')   ?? '14'))
  const [workItemWeight, setWorkItemWeight] = useState(() => localStorage.getItem('myworker:workitem-weight')        ?? 'medium')
  const [workItemItalic, setWorkItemItalic] = useState(() => localStorage.getItem('myworker:workitem-italic')        === 'true')
  const [workItemColor,  setWorkItemColor]  = useState(() => localStorage.getItem('myworker:workitem-color')         ?? '')

  useEffect(() => {
    localStorage.setItem('myworker:gui-button-color', guiButtonColor)
    window.dispatchEvent(new Event('myworker:gui-settings-changed'))
  }, [guiButtonColor])
  useEffect(() => {
    localStorage.setItem('myworker:gui-button-opacity', String(guiButtonOpacity))
    window.dispatchEvent(new Event('myworker:gui-settings-changed'))
  }, [guiButtonOpacity])
  useEffect(() => {
    localStorage.setItem('myworker:workitem-size', String(workItemSize))
    window.dispatchEvent(new Event('myworker:gui-settings-changed'))
  }, [workItemSize])
  useEffect(() => {
    localStorage.setItem('myworker:workitem-weight', workItemWeight)
    window.dispatchEvent(new Event('myworker:gui-settings-changed'))
  }, [workItemWeight])
  useEffect(() => {
    localStorage.setItem('myworker:workitem-italic', String(workItemItalic))
    window.dispatchEvent(new Event('myworker:gui-settings-changed'))
  }, [workItemItalic])
  useEffect(() => {
    localStorage.setItem('myworker:workitem-color', workItemColor)
    window.dispatchEvent(new Event('myworker:gui-settings-changed'))
  }, [workItemColor])

  const resetLayouts = async () => {
    if (!(await askConfirm(
      'Filters, sort orders, column widths and split positions go back to their defaults on every screen. Saved views, settings and your data are not changed.',
      { title: 'Reset screen layouts?', confirmLabel: 'Reset' },
    ))) return
    const n = resetScreenLayouts()
    toast.success(n ? 'Screen layouts reset' : 'Nothing to reset: every screen already uses its defaults')
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <SectionHeader title="General">How the app looks in this browser.</SectionHeader>

      <Group title="Theme">
        <Choice label="Theme" value={theme} onChange={m => { setThemeMode(m); setTheme(m) }}
          options={[['light', 'Light'], ['dark', 'Dark'], ['system', 'Follow system']] as const} />
      </Group>

      <Group title="Date format" hint="Used on every screen. Reports have their own format under Reports.">
        <Choice label="Date format" value={dateFormat} onChange={changeDateFormat} options={DATE_FORMATS} />
        <p className="text-sm">Today: <span className="font-medium tabular-nums">{formatYmd(localToday(), dateFormat)}</span></p>
      </Group>

      <Group title="Time format" hint="Work log entries, the Daily Digest, Weekly and Monthly reports, the Trash and the problem log.">
        <Choice label="Time format" value={timeFormat} onChange={changeTimeFormat}
          options={[['12h', '12-hour'], ['24h', '24-hour']] as const} />
        <p className="text-sm">Now: <span className="font-medium tabular-nums">{formatTime(new Date(), timeFormat)}</span></p>
      </Group>

      <Group title="Week starts on" hint="Sets the Calendar's columns, the Weekly report, when a weekly update is due again and the metrics' “this week” change. With business days on, the Calendar still shows Monday to Friday.">
        <Choice label="Week starts on" value={weekStart} onChange={changeWeekStart}
          options={[[1, 'Monday'], [0, 'Sunday']] as const} />
      </Group>

      <Group title="Text size" hint="Scales text and spacing across the app. Note text has its own size under Editor.">
        <Choice label="Text size" value={textSize} onChange={s => { setTextSize(s); setTextSizeState(s) }}
          options={[['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']] as const} />
      </Group>

      {/* Display name */}
      <div className="space-y-2">
        <h3 className="font-medium text-sm">Display Name</h3>
        <div className="border rounded-md p-3 space-y-1.5">
          <Input
            value={appName}
            onChange={e => setAppNameDraft(e.target.value)}
            onBlur={() => setAppName(appName)}
            onKeyDown={e => { if (e.key === 'Enter') setAppName(appName) }}
            placeholder={DEFAULT_APP_NAME}
            maxLength={40}
            className="h-8 text-sm"
            aria-label="Display name"
          />
          <p className="text-xs text-muted-foreground">
            Shown in the browser tab, nav bar and an installed app's window, e.g. "Work Notebook" for screen shares. Leave empty for {DEFAULT_APP_NAME}.
          </p>
        </div>
      </div>

      {/* Button Color */}
      <div className="space-y-2">
        <h3 className="font-medium text-sm">Button Color</h3>
        <div className="border rounded-md p-3 space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground w-16 shrink-0">Color</span>
            <ColorPicker value={guiButtonColor} onChange={setGuiButtonColor} />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground w-16 shrink-0">Opacity</span>
            <input
              type="range"
              min="0"
              max="100"
              value={guiButtonOpacity}
              onChange={e => setGuiButtonOpacity(Number(e.target.value))}
              className="flex-1 cursor-pointer accent-primary h-1.5"
            />
            <span className="text-xs text-muted-foreground w-8 text-right tabular-nums">{guiButtonOpacity}%</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground w-16 shrink-0">Preview</span>
            <div className="flex gap-2 items-center">
              <span className="h-6 px-3 rounded text-[10px] border bg-primary text-primary-foreground flex items-center leading-none">
                Default
              </span>
              <span
                className="h-6 px-3 rounded text-[10px] border bg-primary text-primary-foreground flex items-center leading-none"
                style={buttonStyle(guiButtonColor, guiButtonOpacity)}
              >
                Colored
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Work Item Style */}
      <div className="space-y-2">
        <h3 className="font-medium text-sm">Work Item Style</h3>
        <div className="border rounded-md p-3 space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground w-16 shrink-0">Size</span>
            <input
              type="range"
              min="11"
              max="20"
              step="1"
              value={workItemSize}
              onChange={e => setWorkItemSize(Number(e.target.value))}
              className="flex-1 cursor-pointer accent-primary h-1.5"
            />
            <span className="text-xs text-muted-foreground w-8 text-right tabular-nums">{workItemSize}px</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground w-16 shrink-0">Weight</span>
            <div className="flex gap-1">
              {(['normal', 'medium', 'semibold', 'bold'] as const).map(w => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWorkItemWeight(w)}
                  className={`px-2 py-0.5 rounded text-xs border transition-colors capitalize ${workItemWeight === w ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent'}`}
                >
                  {w}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground w-16 shrink-0">Style</span>
            <button
              type="button"
              onClick={() => setWorkItemItalic(!workItemItalic)}
              className={`px-2 py-0.5 rounded text-xs border italic transition-colors ${workItemItalic ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent'}`}
            >
              Italic
            </button>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground w-16 shrink-0">Color</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="Default (theme color)"
                onClick={() => setWorkItemColor('')}
                className={`w-4 h-4 rounded-full border border-dashed border-slate-400 bg-transparent flex items-center justify-center text-slate-400 text-[9px] leading-none ${workItemColor === '' ? 'ring-2 ring-offset-1 ring-foreground' : 'opacity-60 hover:opacity-100'}`}
              >
                ×
              </button>
              {Object.entries(TEXT_COLOR_HEX).map(([name, hex]) => (
                <button
                  key={name}
                  type="button"
                  title={name.charAt(0).toUpperCase() + name.slice(1)}
                  onClick={() => setWorkItemColor(name)}
                  className={`w-4 h-4 rounded-full border-2 transition-all ${workItemColor === name ? 'ring-2 ring-offset-1 ring-foreground scale-110' : 'opacity-70 hover:opacity-100 border-transparent'}`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground w-16 shrink-0">Preview</span>
            <span
              className="truncate"
              style={workItemStyle({ workItemSize, workItemWeight, workItemItalic, workItemColor })}
            >
              My Work Item Title
            </span>
          </div>
        </div>
      </div>

      <Group title="Screen layouts" hint="Clears the filters, sort orders, column widths and split positions that screens remember. Saved views, settings and data stay.">
        <Button variant="outline" size="sm" onClick={resetLayouts}>Reset screen layouts…</Button>
      </Group>
    </div>
  )
}
