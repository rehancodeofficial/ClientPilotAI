import { useState, useEffect } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { useTheme } from 'next-themes'
import { Link, useLocation } from 'react-router-dom'
import { NotificationBell } from './NotificationPanel'
import { GlobalSearchModal } from './GlobalSearchModal'
import { activeNavItem } from './Sidebar'
import { Icon } from './icons'
import { AccountMenu } from './AccountMenu'
import { cn } from '@/lib/utils'

const iconBtn =
  'h-10 w-10 shrink-0 flex items-center justify-center rounded-md text-(--text-secondary) hover:text-(--text-primary) hover:bg-(--surface-raised) transition-colors cursor-pointer'

export function TopBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { theme, resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => { setMounted(true) }, [])
  const isDark = mounted && (resolvedTheme === 'dark' || theme === 'dark')

  const userRole = useAppStore((s) => s.userRole)
  const userEmail = useAppStore((s) => s.userEmail)
  const workspaceName = useAppStore((s) => s.workspaceName)
  const setWorkspaceName = useAppStore((s) => s.setWorkspaceName)
  const location = useLocation()
  const [isSearchOpen, setIsSearchOpen] = useState(false)

  const accountName = userEmail ? userEmail.split('@')[0] : 'Account'
  const pageTitle = activeNavItem(location.pathname, userRole === 'admin')?.label ?? 'ClientPilot AI'

  // Fetch the workspace name once if the store does not have it yet.
  useEffect(() => {
    if (!workspaceName) {
      import('@/api/client').then(({ apiGet }) => {
        apiGet<{ workspace: { name?: string } }>('/workspace')
          .then((res) => { if (res?.workspace?.name) setWorkspaceName(res.workspace.name) })
          .catch(() => {})
      })
    }
  }, [workspaceName, setWorkspaceName])

  const displayWorkspace = workspaceName || (userEmail ? `${accountName}'s workspace` : 'Workspace')

  // ⌘K / Ctrl+K opens search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        setIsSearchOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <>
      <header className="h-14 lg:h-16 shrink-0 flex items-center gap-2 sm:gap-3 px-2 sm:px-4 lg:px-6 bg-(--surface) border-b border-(--border-subtle) z-10">
        {/* Left: menu (below lg) + page title */}
        <button onClick={onOpenMenu} className={cn(iconBtn, 'lg:hidden h-11 w-11')} aria-label="Open menu">
          <Icon name="menu" size={22} />
        </button>

        <Link to={userRole === 'admin' ? '/app/admin' : '/app'} className="lg:hidden shrink-0" aria-label="ClientPilot AI home">
          <img src="/logo.png" alt="ClientPilot AI" className="h-8 w-8 rounded-md object-cover" />
        </Link>

        <div className="min-w-0 flex-1 lg:flex-none lg:w-56 xl:w-64">
          <p className="hidden lg:block text-xs text-(--text-muted) truncate">{displayWorkspace}</p>
          <h1 className="text-base lg:text-[15px] font-semibold text-(--text-primary) truncate leading-tight">{pageTitle}</h1>
        </div>

        {/* Center: search (field on md+, icon on phones) */}
        <div className="hidden md:flex flex-1 justify-center">
          <button
            onClick={() => setIsSearchOpen(true)}
            className="w-full max-w-md h-10 flex items-center gap-2.5 px-3 rounded-md border border-(--border) bg-(--bg) text-sm text-(--text-muted) hover:border-(--text-muted) transition-colors cursor-pointer"
          >
            <Icon name="search" size={16} />
            <span className="flex-1 text-left truncate">Search businesses and proposals</span>
            <kbd className="hidden lg:inline text-[11px] font-mono px-1.5 py-0.5 rounded border border-(--border) text-(--text-muted)">⌘K</kbd>
          </button>
        </div>

        {/* Right: actions */}
        <div className="flex items-center gap-1 sm:gap-1.5 ml-auto md:ml-0">
          <button onClick={() => setIsSearchOpen(true)} className={cn(iconBtn, 'md:hidden h-11 w-11')} aria-label="Search">
            <Icon name="search" size={20} />
          </button>

          <NotificationBell />

          <button
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            className={cn(iconBtn, 'hidden sm:flex')}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Light mode' : 'Dark mode'}
          >
            <Icon name={isDark ? 'sun' : 'moon'} />
          </button>

          <AccountMenu showName showTheme />
        </div>
      </header>

      <GlobalSearchModal isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
    </>
  )
}

