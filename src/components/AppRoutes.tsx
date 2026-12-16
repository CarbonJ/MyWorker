import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import Prime from '@/pages/Prime'
import ProjectDetail from '@/pages/ProjectDetail'
import ReportingView from '@/pages/ReportingView'
import ArchiveView from '@/pages/ArchiveView'
import Settings from '@/pages/Settings'
import JournalView from '@/pages/JournalView'
import WeeklyReportView from '@/pages/WeeklyReportView'
import MonthlyReportView from '@/pages/MonthlyReportView'
import SearchPage from '@/pages/SearchPage'
import ContactsPage from '@/pages/ContactsPage'
import NotebookPage from '@/pages/NotebookPage'
import TagsPage from '@/pages/TagsPage'
import TrashPage from '@/pages/TrashPage'
import CalendarPage from '@/pages/CalendarPage'
import DataHealthPage from '@/pages/DataHealthPage'
import ReportsPage from '@/pages/ReportsPage'

/** /digest?date=… → /journal?date=… */
function DigestRedirect() {
  const { search } = useLocation()
  return <Navigate replace to={`/journal${search}`} />
}

/**
 * The app's route table. Rendered both by the main content area (under the outer
 * BrowserRouter) and inside the pinned reference pane's own MemoryRouter, so the
 * pinned pane can show — and independently navigate — any view.
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Prime />} />
      <Route path="/projects/:id" element={<ProjectDetail />} />
      <Route path="/reporting" element={<ReportingView />} />
      <Route path="/reports" element={<ReportsPage />} />
      <Route path="/health" element={<DataHealthPage />} />
      <Route path="/journal" element={<JournalView />} />
      {/* The Journal was called the Daily Digest before 4.4.0 (old links, pinned panes) */}
      <Route path="/digest" element={<DigestRedirect />} />
      <Route path="/weekly" element={<WeeklyReportView />} />
      <Route path="/monthly" element={<MonthlyReportView />} />
      <Route path="/archive" element={<ArchiveView />} />
      <Route path="/contacts" element={<ContactsPage />} />
      <Route path="/notebook" element={<NotebookPage />} />
      <Route path="/tags" element={<TagsPage />} />
      <Route path="/calendar" element={<CalendarPage />} />
      <Route path="/trash" element={<TrashPage />} />
      <Route path="/search" element={<SearchPage />} />
      <Route path="/settings" element={<Settings />} />
    </Routes>
  )
}
