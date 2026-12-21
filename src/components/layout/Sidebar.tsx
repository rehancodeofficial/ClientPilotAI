import { NavLink, useLocation } from 'react-router-dom'
import { useAppStore } from '@/store/useAppStore'
import { cn } from '@/lib/utils'
import { Icon, type IconName } from './icons'

// ============================================================
// Navigation — one flow: find a business on the map → check its website →
// pitch a fix → track the deal. Shared by the desktop sidebar and the
// header's page title; BottomNav shows the same pages on phones.
// ============================================================

export interface NavItem {
  to: string
  label: string
  icon: IconName
  end?: boolean
}

export interface NavSection {
  label: string
  items: NavItem[]
}

export function navSections(isAdmin: boolean): NavSection[] {
  return [
    {
      label: 'Overview',
      items: isAdmin
        ? [{ to: '/app/admin', label: 'Admin portal', icon: 'shield' }]
        : [
            { to: '/app', label: 'Dashboard', icon: 'dashboard', end: true },
            { to: '/app/results', label: 'Results', icon: 'chart' },
          ],
    },
    {
      label: 'Find',
      items: [
        { to: '/app/discover', label: 'Find businesses', icon: 'map' },
        { to: '/app/leads', label: 'Saved businesses', icon: 'bookmark' },
      ],
    },
    {
      label: 'Win',
      items: [
        { to: '/app/messages', label: 'Outreach', icon: 'send' },
        { to: '/app/proposals', label: 'Proposals', icon: 'file' },
        { to: '/app/pipeline', label: 'Pipeline', icon: 'pipeline' },
        { to: '/app/clients', label: 'Clients', icon: 'briefcase' },
      ],
    },
    {
      label: 'Account',
      items: [
        { to: '/app/settings', label: 'Workspace & team', icon: 'users' },
        { to: '/app/billing', label: 'Billing', icon: 'card' },
        { to: '/app/profile', label: 'Profile', icon: 'user' },
      ],
    },
  ]
}

/** The nav item that matches a path, for the header's page title. */
export function activeNavItem(pathname: string, isAdmin: boolean): NavItem | undefined {
  const items = navSections(isAdmin).flatMap((s) => s.items)
  return items.find((i) => (i.end ? pathname === i.to : pathname.startsWith(i.to)))
}

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <NavLink to="/" end className="flex items-center gap-2.5 min-w-0" aria-label="ClientPilot AI homepage">
      <img src="/logo.png" alt="ClientPilot AI" className="h-8 w-8 rounded-md shrink-0 object-cover" />
      {!collapsed && (
        <span className="text-[15px] font-semibold text-(--text-primary) whitespace-nowrap">
          ClientPilot <span className="text-(--primary-deep) dark:text-(--primary)">AI</span>
        </span>
      )}
    </NavLink>
  )
}

/** The list of links in the desktop sidebar. */
export function NavList({ collapsed = false }: { collapsed?: boolean }) {
  const location = useLocation()
  const isAdmin = useAppStore((s) => s.userRole) === 'admin'

  return (
    <nav aria-label="Main" className="flex flex-col gap-5">
      {navSections(isAdmin).map((section) => (
        <div key={section.label}>
          {collapsed ? (
            <div className="mx-auto mb-2 h-px w-6 bg-(--border-subtle) first:hidden" />
          ) : (
            <p className="px-3 mb-1.5 text-[11px] font-medium uppercase tracking-wider text-(--text-muted)">
              {section.label}
            </p>
          )}
          <ul className="flex flex-col gap-0.5">
            {section.items.map((item) => {
              const active = item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    title={collapsed ? item.label : undefined}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'group relative flex items-center rounded-md text-sm transition-colors',
                      collapsed ? 'h-10 w-10 mx-auto justify-center' : 'h-10 gap-3 px-3',
                      active
                        ? 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary) font-medium'
                        : 'text-(--text-secondary) hover:bg-(--surface-raised) hover:text-(--text-primary)'
                    )}
                  >
                    {active && !collapsed && (
                      <span className="absolute left-0 top-2 bottom-2 w-0.75 rounded-r bg-(--primary)" aria-hidden />
                    )}
                    <Icon name={item.icon} className="shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </NavLink>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}

/** Desktop sidebar (≥1024px). Below that, BottomNav. */
export function Sidebar() {
  const collapsed = useAppStore((s) => s.sidebarCollapsed)
  const toggle = useAppStore((s) => s.toggleSidebar)

  return (
    <aside
      className={cn(
        'hidden lg:flex flex-col shrink-0 h-screen bg-(--surface) border-r border-(--border-subtle) transition-[width] duration-200',
        collapsed ? 'w-18' : 'w-62'
      )}
    >
      <div className={cn('h-16 shrink-0 flex items-center border-b border-(--border-subtle)', collapsed ? 'justify-center' : 'px-5')}>
        <Brand collapsed={collapsed} />
      </div>

      <div className={cn('flex-1 overflow-y-auto py-5', collapsed ? 'px-2' : 'px-3')}>
        <NavList collapsed={collapsed} />
      </div>

      <div className="shrink-0 border-t border-(--border-subtle) p-3">
        <button
          onClick={toggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className={cn(
            'flex items-center h-9 rounded-md text-sm text-(--text-muted) hover:text-(--text-primary) hover:bg-(--surface-raised) transition-colors cursor-pointer',
            collapsed ? 'w-10 mx-auto justify-center' : 'w-full gap-3 px-3'
          )}
        >
          <Icon name="chevronLeft" className={cn('shrink-0 transition-transform', collapsed && 'rotate-180')} />
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>
    </aside>
  )
}

/**
 * Bottom tab bar for phones and tablets (<1024px): every main page one tap
 * away. Workspace, profile and log out live in the header's avatar menu.
 */
export function BottomNav() {
  const location = useLocation()
  const isAdmin = useAppStore((s) => s.userRole) === 'admin'
  const tabs: NavItem[] = [
    isAdmin
      ? { to: '/app/admin', label: 'Admin', icon: 'shield' }
      : { to: '/app', label: 'Home', icon: 'dashboard', end: true },
    { to: '/app/discover', label: 'Find', icon: 'map' },
    { to: '/app/leads', label: 'Saved', icon: 'bookmark' },
    { to: '/app/messages', label: 'Outreach', icon: 'send' },
    { to: '/app/proposals', label: 'Proposals', icon: 'file' },
    { to: '/app/pipeline', label: 'Pipeline', icon: 'pipeline' },
    { to: '/app/clients', label: 'Clients', icon: 'briefcase' },
  ]

  return (
    <nav
      aria-label="Main"
      className="lg:hidden shrink-0 relative z-20 bg-(--surface)/95 backdrop-blur-md border-t border-(--border-subtle) shadow-[0_-4px_16px_-8px_rgba(15,26,20,0.12)] pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="grid grid-cols-7 h-17 min-[360px]:px-1">
        {tabs.map((item) => {
          const active = item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)
          return (
            <li key={item.to} className="min-w-0">
              <NavLink
                to={item.to}
                end={item.end}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'group h-full flex flex-col items-center justify-center gap-1 rounded-xl outline-none select-none [-webkit-tap-highlight-color:transparent]',
                  'focus-visible:ring-2 focus-visible:ring-(--primary)/50 focus-visible:ring-inset',
                  active ? 'text-(--primary-deep) dark:text-(--primary)' : 'text-(--text-muted)'
                )}
              >
                <span
                  className={cn(
                    'flex items-center justify-center h-8 w-10 min-[400px]:w-12 sm:w-14 rounded-full transition-all duration-200 ease-out',
                    active
                      ? 'bg-(--primary-soft) scale-100'
                      : 'group-hover:bg-(--surface-raised) group-active:scale-90'
                  )}
                >
                  <Icon name={item.icon} size={21} strokeWidth={active ? 2.2 : 1.8} />
                </span>
                <span
                  className={cn(
                    'text-[10px] min-[360px]:text-[10.5px] sm:text-[11px] tracking-tight min-[360px]:tracking-normal leading-none truncate max-w-full transition-colors',
                    active ? 'font-semibold' : 'font-medium group-hover:text-(--text-primary)'
                  )}
                >
                  {item.label}
                </span>
              </NavLink>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
