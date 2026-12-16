import { useState, useEffect, useRef } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { useTheme } from 'next-themes'
import { useLocation, useNavigate } from 'react-router-dom'
import { NotificationBell } from './NotificationPanel'
import { GlobalSearchModal } from './GlobalSearchModal'
import { activeNavItem } from './Sidebar'
import { Icon } from './icons'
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
  const avatarUrl = useAppStore((s) => s.avatarUrl)
  const workspaceName = useAppStore((s) => s.workspaceName)
  const setWorkspaceName = useAppStore((s) => s.setWorkspaceName)
  const clearAuth = useAppStore((s) => s.clearAuth)
  const navigate = useNavigate()
  const location = useLocation()
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  const accountName = userEmail ? userEmail.split('@')[0] : 'Account'
  const initials = (userEmail ? userEmail.replace(/[^a-zA-Z]/g, '') : 'AC').slice(0, 2).toUpperCase() || 'AC'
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

  // Account menu closes on outside click, Escape and navigation.
  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])
  useEffect(() => { setMenuOpen(false) }, [location.pathname])

  const handleLogout = async () => {
    try {
      let rawApiUrl = (import.meta.env.VITE_API_URL || '/api').trim()
      if (rawApiUrl.startsWith('http')) {
        if (rawApiUrl.endsWith('/')) rawApiUrl = rawApiUrl.slice(0, -1)
        if (!rawApiUrl.endsWith('/api')) rawApiUrl += '/api'
      } else if (!rawApiUrl.startsWith('/api')) {
        rawApiUrl = '/api'
      }
      await fetch(`${rawApiUrl}/auth/logout`, { method: 'POST' }).catch(() => {})
    } finally {
      clearAuth()
      navigate('/')
    }
  }

  const avatar = (size: string) =>
    avatarUrl ? (
      <img src={avatarUrl} alt="" className={cn(size, 'rounded-full object-cover shrink-0 bg-(--surface-raised)')} />
    ) : (
      <span className={cn(size, 'rounded-full shrink-0 flex items-center justify-center bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary) text-xs font-semibold')}>
        {initials}
      </span>
    )

  return (
    <>
      <header className="h-14 lg:h-16 shrink-0 flex items-center gap-2 sm:gap-3 px-2 sm:px-4 lg:px-6 bg-(--surface) border-b border-(--border-subtle) z-10">
        {/* Left: menu (below lg) + page title */}
        <button onClick={onOpenMenu} className={cn(iconBtn, 'lg:hidden h-11 w-11')} aria-label="Open menu">
          <Icon name="menu" size={22} />
        </button>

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

          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Account menu"
              className="flex items-center gap-2 h-11 lg:h-10 pl-1 pr-1 lg:pr-2 ml-1 rounded-md hover:bg-(--surface-raised) transition-colors cursor-pointer"
            >
              {avatar('h-8 w-8')}
              <span className="hidden xl:block text-left max-w-32">
                <span className="block text-sm font-medium text-(--text-primary) truncate leading-tight">{accountName}</span>
                <span className="block text-xs text-(--text-muted) leading-tight">{userRole === 'admin' ? 'Administrator' : 'Member'}</span>
              </span>
              <Icon name="chevronDown" size={16} className="hidden lg:block text-(--text-muted)" />
            </button>

            {menuOpen && (
              <div role="menu" className="absolute right-0 top-[calc(100%+6px)] w-60 rounded-lg border border-(--border-subtle) bg-(--surface) shadow-lg py-1.5 z-50">
                <div className="px-3 py-2.5 flex items-center gap-3 border-b border-(--border-subtle) mb-1">
                  {avatar('h-9 w-9')}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-(--text-primary) truncate">{accountName}</p>
                    <p className="text-xs text-(--text-muted) truncate">{userEmail}</p>
                  </div>
                </div>
                <MenuItem icon="user" label="Profile" onClick={() => navigate('/app/profile')} />
                <MenuItem icon="users" label="Workspace & team" onClick={() => navigate('/app/settings')} />
                <MenuItem
                  icon={isDark ? 'sun' : 'moon'}
                  label={isDark ? 'Light mode' : 'Dark mode'}
                  onClick={() => setTheme(isDark ? 'light' : 'dark')}
                  className="sm:hidden"
                />
                <div className="my-1 h-px bg-(--border-subtle)" />
                <MenuItem icon="logout" label="Log out" onClick={handleLogout} className="text-(--danger) hover:text-(--danger)" />
              </div>
            )}
          </div>
        </div>
      </header>

      <GlobalSearchModal isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
    </>
  )
}

function MenuItem({ icon, label, onClick, className }: { icon: Parameters<typeof Icon>[0]['name']; label: string; onClick: () => void; className?: string }) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      className={cn(
        'w-full flex items-center gap-3 px-3 h-10 text-sm text-(--text-secondary) hover:bg-(--surface-raised) hover:text-(--text-primary) transition-colors cursor-pointer',
        className
      )}
    >
      <Icon name={icon} size={17} />
      {label}
    </button>
  )
}
