import { NavLink, useLocation } from 'react-router-dom'
import { useAppStore } from '@/store/useAppStore'
import { cn } from '@/lib/utils'
import { Icon, type IconName } from './icons'

// ============================================================
// Navigation — one flow: find a business on the map → check its website →
// pitch a fix → track the deal. Shared by the desktop sidebar, the mobile
// drawer and the header's page title.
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
        : [{ to: '/app', label: 'Dashboard', icon: 'dashboard', end: true }],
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
      ],
    },
    {
      label: 'Account',
      items: [
        { to: '/app/settings', label: 'Workspace & team', icon: 'users' },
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

/** The list of links, used as-is by the desktop sidebar and the mobile drawer. */
export function NavList({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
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
                    onClick={onNavigate}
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

/** Desktop sidebar (≥1024px). Below that the header's menu button opens the drawer. */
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

/** Slide-out navigation for phones and tablets. */
export function MobileNav({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <div className={cn('lg:hidden fixed inset-0 z-1000', open ? 'pointer-events-auto' : 'pointer-events-none')} aria-hidden={!open}>
      <div
        onClick={onClose}
        className={cn('absolute inset-0 bg-black/40 transition-opacity duration-200', open ? 'opacity-100' : 'opacity-0')}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Navigation"
        className={cn(
          'absolute inset-y-0 left-0 w-[min(18rem,85vw)] flex flex-col bg-(--surface) border-r border-(--border-subtle) shadow-xl transition-transform duration-200 ease-out',
          open ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="h-14 shrink-0 flex items-center justify-between pl-4 pr-2 border-b border-(--border-subtle)">
          <Brand />
          <button
            onClick={onClose}
            aria-label="Close menu"
            className="h-11 w-11 flex items-center justify-center rounded-md text-(--text-secondary) hover:bg-(--surface-raised)"
          >
            <Icon name="close" size={20} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <NavList onNavigate={onClose} />
        </div>
      </aside>
    </div>
  )
}
