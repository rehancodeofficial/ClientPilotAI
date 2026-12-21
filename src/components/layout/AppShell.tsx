import { useEffect } from 'react'
import { Outlet } from 'react-router-dom'
import { Sidebar, BottomNav } from './Sidebar'
import { TopBar } from './TopBar'
import { AppBanners } from '../billing/AppBanners'
import { LeadDetailPanel } from '../leads/LeadDetailPanel'
import { useAppStore } from '@/store/useAppStore'
import { getProposals, getAllLeads } from '@/lib/apiClient'
import { loadScoring } from '@/api/scoring'

export function AppShell() {
  const initRealtime = useAppStore(s => s.initRealtime)
  const setProposals = useAppStore(s => s.setProposals)
  const setLeads = useAppStore(s => s.setLeads)

  useEffect(() => {
    const cleanup = initRealtime()

    // Pre-fetch workspace leads and proposals
    getProposals().then(setProposals).catch(console.error)
    getAllLeads().then(setLeads).catch(console.error)
    // Workspace score criteria; re-scores leads when they arrive.
    loadScoring().catch(console.error)

    return () => cleanup()
  }, [initRealtime, setProposals, setLeads])

  // The signed-in app uses its own flatter surface tokens (see .app-ui in
  // index.css). Set on <html> so portals and modals pick them up too.
  useEffect(() => {
    document.documentElement.classList.add('app-ui')
    return () => document.documentElement.classList.remove('app-ui')
  }, [])

  return (
    <div className="flex h-dvh overflow-hidden bg-(--bg)">
      <Sidebar />
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <TopBar />
        <AppBanners />
        <main className="flex-1 overflow-y-auto overflow-x-hidden">
          <Outlet />
        </main>
        <BottomNav />
      </div>
      <LeadDetailPanel />
    </div>
  )
}
