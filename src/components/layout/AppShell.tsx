import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Sidebar, MobileNav } from './Sidebar'
import { TopBar } from './TopBar'
import { LeadDetailPanel } from '../leads/LeadDetailPanel'
import { useAppStore } from '@/store/useAppStore'
import { getProposals, getAllLeads } from '@/lib/apiClient'

export function AppShell() {
  const initRealtime = useAppStore(s => s.initRealtime)
  const setProposals = useAppStore(s => s.setProposals)
  const setLeads = useAppStore(s => s.setLeads)
  const location = useLocation()
  const [navOpen, setNavOpen] = useState(false)

  useEffect(() => {
    const cleanup = initRealtime()

    // Pre-fetch workspace leads and proposals
    getProposals().then(setProposals).catch(console.error)
    getAllLeads().then(setLeads).catch(console.error)

    return () => cleanup()
  }, [initRealtime, setProposals, setLeads])

  // The signed-in app uses its own flatter surface tokens (see .app-ui in
  // index.css). Set on <html> so portals and modals pick them up too.
  useEffect(() => {
    document.documentElement.classList.add('app-ui')
    return () => document.documentElement.classList.remove('app-ui')
  }, [])

  // Mobile menu: close on navigation and Escape, lock page scroll while open.
  useEffect(() => { setNavOpen(false) }, [location.pathname])
  useEffect(() => {
    if (!navOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setNavOpen(false) }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [navOpen])

  return (
    <div className="flex h-dvh overflow-hidden bg-(--bg)">
      <Sidebar />
      <MobileNav open={navOpen} onClose={() => setNavOpen(false)} />
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <TopBar onOpenMenu={() => setNavOpen(true)} />
        <main className="flex-1 overflow-y-auto overflow-x-hidden">
          <Outlet />
        </main>
      </div>
      <LeadDetailPanel />
    </div>
  )
}
