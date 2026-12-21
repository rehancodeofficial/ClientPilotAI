/**
 * The administrator console. It looks like the workspace app (same sidebar,
 * header and colours) but has its own pages: admins land here (/admin) and
 * the workspace features are not shown.
 */
import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useTheme } from 'next-themes'
import { useAppStore } from '@/store/useAppStore'
import { cn } from '@/lib/utils'
import { Icon, type IconName } from './icons'
import { AccountMenu } from './AccountMenu'

export const ADMIN_SECTIONS = [
  { to: '/admin', label: 'Overview', icon: 'dashboard' },
  { to: '/admin/users', label: 'Users & plans', icon: 'users' },
  { to: '/admin/usage', label: 'Plan usage', icon: 'chart' },
  { to: '/admin/billing', label: 'Billing', icon: 'card' },
  { to: '/admin/announcements', label: 'Announcements', icon: 'megaphone' },
  { to: '/admin/audit', label: 'Audit log', icon: 'history' },
] as const satisfies ReadonlyArray<{ to: string; label: string; icon: IconName }>

const isActive = (pathname: string, to: string) =>
  to === '/admin' ? pathname === '/admin' || pathname === '/admin/' : pathname.startsWith(to)

function AdminSidebar() {
  const collapsed = useAppStore((s) => s.sidebarCollapsed)
  const toggle = useAppStore((s) => s.toggleSidebar)
  const { pathname } = useLocation()

  return (
    <aside className={cn('hidden lg:flex flex-col shrink-0 h-screen bg-(--surface) border-r border-(--border-subtle) transition-[width] duration-200', collapsed ? 'w-18' : 'w-62')}>
      <div className={cn('h-16 shrink-0 flex items-center border-b border-(--border-subtle)', collapsed ? 'justify-center' : 'px-5')}>
        <NavLink to="/admin" className="flex items-center gap-2.5 min-w-0" aria-label="Admin console">
          <img src="/logo.png" alt="ClientPilot AI" className="h-8 w-8 rounded-md shrink-0 object-cover" />
          {!collapsed && (
            <span className="text-[15px] font-semibold text-(--text-primary) whitespace-nowrap">
              ClientPilot <span className="text-(--primary-deep) dark:text-(--primary)">AI</span>
            </span>
          )}
        </NavLink>
      </div>

      <div className={cn('flex-1 overflow-y-auto py-5', collapsed ? 'px-2' : 'px-3')}>
        <nav aria-label="Admin">
          {!collapsed && <p className="px-3 mb-1.5 text-[11px] font-medium uppercase tracking-wider text-(--text-muted)">Admin console</p>}
          <ul className="flex flex-col gap-0.5">
            {ADMIN_SECTIONS.map((item) => {
              const active = isActive(pathname, item.to)
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.to === '/admin'}
                    title={collapsed ? item.label : undefined}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'group relative flex items-center rounded-md text-sm transition-colors',
                      collapsed ? 'h-10 w-10 mx-auto justify-center' : 'h-10 gap-3 px-3',
                      active
                        ? 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary) font-medium'
                        : 'text-(--text-secondary) hover:bg-(--surface-raised) hover:text-(--text-primary)',
                    )}
                  >
                    {active && !collapsed && <span className="absolute left-0 top-2 bottom-2 w-0.75 rounded-r bg-(--primary)" aria-hidden />}
                    <Icon name={item.icon} className="shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </NavLink>
                </li>
              )
            })}
          </ul>
        </nav>
      </div>

      <div className="shrink-0 border-t border-(--border-subtle) p-3">
        <button
          onClick={toggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className={cn(
            'flex items-center h-9 rounded-md text-sm text-(--text-muted) hover:text-(--text-primary) hover:bg-(--surface-raised) transition-colors cursor-pointer',
            collapsed ? 'w-10 mx-auto justify-center' : 'w-full gap-3 px-3',
          )}
        >
          <Icon name="chevronLeft" className={cn('shrink-0 transition-transform', collapsed && 'rotate-180')} />
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>
    </aside>
  )
}

function AdminTopBar() {
  const { theme, resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => { setMounted(true) }, [])
  const isDark = mounted && (resolvedTheme === 'dark' || theme === 'dark')
  const { pathname } = useLocation()
  const title = ADMIN_SECTIONS.find((s) => isActive(pathname, s.to))?.label ?? 'Admin console'

  return (
    <header className="h-14 lg:h-16 shrink-0 flex items-center gap-2 sm:gap-3 px-2 sm:px-4 lg:px-6 bg-(--surface) border-b border-(--border-subtle) z-10">
      <NavLink to="/admin" className="lg:hidden shrink-0 ml-1" aria-label="Admin console">
        <img src="/logo.png" alt="ClientPilot AI" className="h-8 w-8 rounded-md object-cover" />
      </NavLink>
      <div className="min-w-0 flex-1">
        <p className="hidden lg:block text-xs text-(--text-muted) truncate">Admin console</p>
        <h1 className="text-base lg:text-[15px] font-semibold text-(--text-primary) truncate leading-tight">{title}</h1>
      </div>
      <div className="flex items-center gap-1 sm:gap-1.5 ml-auto">
        <span className="hidden sm:inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-(--primary-soft) text-xs font-medium text-(--primary-deep) dark:text-(--primary)">
          <Icon name="shield" size={13} /> Administrator
        </span>
        <button
          onClick={() => setTheme(isDark ? 'light' : 'dark')}
          className="hidden sm:flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-(--text-secondary) hover:text-(--text-primary) hover:bg-(--surface-raised) transition-colors cursor-pointer"
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          title={isDark ? 'Light mode' : 'Dark mode'}
        >
          <Icon name={isDark ? 'sun' : 'moon'} />
        </button>
        <AccountMenu showName showTheme />
      </div>
    </header>
  )
}

/** Bottom tab bar on phones and tablets, like the workspace app's. */
function AdminBottomNav() {
  const { pathname } = useLocation()
  return (
    <nav aria-label="Admin" className="lg:hidden shrink-0 relative z-20 bg-(--surface)/95 backdrop-blur-md border-t border-(--border-subtle) shadow-[0_-4px_16px_-8px_rgba(15,26,20,0.12)] pb-[env(safe-area-inset-bottom)]">
      <ul className="grid grid-cols-6 h-17">
        {ADMIN_SECTIONS.map((item) => {
          const active = isActive(pathname, item.to)
          return (
            <li key={item.to} className="min-w-0">
              <NavLink
                to={item.to}
                end={item.to === '/admin'}
                aria-current={active ? 'page' : undefined}
                className={cn('group h-full flex flex-col items-center justify-center gap-1 outline-none select-none', active ? 'text-(--primary-deep) dark:text-(--primary)' : 'text-(--text-muted)')}
              >
                <span className={cn('flex items-center justify-center h-8 w-12 rounded-full transition-all', active ? 'bg-(--primary-soft)' : 'group-hover:bg-(--surface-raised)')}>
                  <Icon name={item.icon} size={21} strokeWidth={active ? 2.2 : 1.8} />
                </span>
                <span className={cn('text-[10.5px] leading-none truncate max-w-full', active ? 'font-semibold' : 'font-medium')}>
                  {item.label.split(' ')[0]}
                </span>
              </NavLink>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

export function AdminShell() {
  // Same flatter surface tokens as the workspace app (see .app-ui in index.css).
  useEffect(() => {
    document.documentElement.classList.add('app-ui')
    return () => document.documentElement.classList.remove('app-ui')
  }, [])

  return (
    <div className="flex h-dvh overflow-hidden bg-(--bg)">
      <AdminSidebar />
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <AdminTopBar />
        <main className="flex-1 overflow-y-auto overflow-x-hidden">
          <Outlet />
        </main>
        <AdminBottomNav />
      </div>
    </div>
  )
}
