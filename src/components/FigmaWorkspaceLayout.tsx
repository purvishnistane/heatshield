import { useState, type ComponentType, type ReactNode } from 'react';
import {
  Bell,
  ChevronRight,
  LogOut,
  Menu,
  Shield,
  X,
} from 'lucide-react';

export interface WorkspaceNavItem {
  id: string;
  label: string;
  group: 'Operations' | 'Intelligence' | 'Governance';
  icon: ComponentType<{ className?: string }>;
}

interface FigmaWorkspaceLayoutProps {
  children: ReactNode;
  activeTab: string;
  onSelectTab: (tabId: string) => void;
  navItems: WorkspaceNavItem[];
  userName: string;
  userEmail: string;
  userRole: string;
  onLogout: () => void;
  activeAlertsCount: number;
  canDispatchAlerts?: boolean;
}

const NAV_GROUPS: Array<WorkspaceNavItem['group']> = ['Operations', 'Intelligence', 'Governance'];

export function FigmaWorkspaceLayout({
  children,
  activeTab,
  onSelectTab,
  navItems,
  userName,
  userEmail,
  userRole,
  onLogout,
  activeAlertsCount,
  canDispatchAlerts = true,
}: FigmaWorkspaceLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeItem = navItems.find((item) => item.id === activeTab);
  const activeLabel = activeItem?.label ?? 'Command Overview';
  const activeGroup = activeItem?.group ?? 'Operations';

  const initials = (userName || userEmail || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');

  const renderNavGroups = (onAfterSelect?: () => void) => (
    <div className="space-y-6">
      {NAV_GROUPS.map((groupName) => {
        const groupItems = navItems.filter((item) => item.group === groupName);
        if (groupItems.length === 0) return null;

        return (
          <div key={groupName}>
            <div className="px-3 pb-1.5 text-[11px] font-semibold tracking-wide text-stone-400">
              {groupName}
            </div>
            <div className="space-y-0.5">
              {groupItems.map((item) => {
                const Icon = item.icon;
                const isActive = item.id === activeTab;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      onAfterSelect?.();
                    }}
                    className={`group flex w-full items-center justify-between rounded-xl px-3 py-2 text-[13px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                      isActive
                        ? 'bg-white/85 text-stone-900 font-semibold shadow-xs ring-1 ring-stone-200/70'
                        : 'text-stone-600 hover:bg-white/55 hover:text-stone-900'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon
                        className={`h-4 w-4 shrink-0 transition-colors ${
                          isActive
                            ? 'text-orange-600'
                            : 'text-stone-400 group-hover:text-stone-700'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'alerts' && activeAlertsCount > 0 && (
                      <span className="ml-2 font-mono text-[11px] font-semibold tabular-nums text-red-600">
                        {activeAlertsCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen flex text-stone-900 font-sans selection:bg-orange-100 selection:text-orange-950">
      {/* Desktop Frosted Glass Sidebar */}
      <aside className="glass-sidebar hidden w-64 shrink-0 flex-col justify-between lg:flex">
        <div className="flex flex-col">
          {/* Brand Wordmark */}
          <div className="flex h-16 items-center gap-2.5 border-b border-stone-200/60 px-5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-orange-600 text-white shadow-xs">
              <Shield className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="font-display text-base font-bold tracking-tight text-stone-900 whitespace-nowrap shrink-0">
              HeatShield
            </span>
          </div>

          {/* Primary Navigation */}
          <nav aria-label="Workspace Navigation" className="p-3 pt-5">
            {renderNavGroups()}
          </nav>
        </div>

        {/* User Account Footer */}
        <div className="border-t border-stone-200/60 p-3.5">
          <div className="flex items-center justify-between gap-2 rounded-xl bg-white/50 px-2.5 py-2 ring-1 ring-white/75">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-stone-900 text-xs font-semibold text-white">
                {initials}
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-stone-900">
                  {userName}
                </div>
                <div className="truncate text-[11px] text-stone-500">
                  {userRole}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Sign out"
              aria-label="Sign out"
              className="rounded-lg p-1.5 text-stone-400 transition-colors hover:bg-white hover:text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Frosted Glass Bar (3-Zone Contract) */}
        <header className="glass-topbar sticky top-0 z-30 flex h-16 items-center justify-between gap-8 px-4 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-xl border border-white/80 bg-white/70 p-2 text-stone-700 backdrop-blur-md hover:bg-white lg:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>

            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-xs">
              <span className="hidden text-stone-500 sm:inline whitespace-nowrap">
                HeatShield India
              </span>
              <ChevronRight className="hidden h-3.5 w-3.5 text-stone-400 sm:inline shrink-0" aria-hidden="true" />
              <span className="hidden text-stone-500 md:inline whitespace-nowrap">
                {activeGroup}
              </span>
              <ChevronRight className="hidden h-3.5 w-3.5 text-stone-400 md:inline shrink-0" aria-hidden="true" />
              <h1 className="truncate font-display text-sm font-semibold text-stone-900">
                {activeLabel}
              </h1>
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {canDispatchAlerts && (
              <button
                type="button"
                onClick={() => onSelectTab('alerts')}
                className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors duration-150 hover:bg-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
              >
                <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Dispatch Alert</span>
                {activeAlertsCount > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-orange-100">
                    ({activeAlertsCount})
                  </span>
                )}
              </button>
            )}
          </div>
        </header>

        {/* Mobile Glass Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-stone-900/35 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <div className="relative z-10 flex w-72 max-w-[85vw] flex-col justify-between border-r border-white/80 bg-stone-50/90 backdrop-blur-2xl shadow-xl">
              <div>
                <div className="flex h-16 items-center justify-between border-b border-stone-200/70 px-5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-600 text-white">
                      <Shield className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <span className="font-display text-base font-bold text-stone-900">
                      HeatShield
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Close navigation menu"
                    className="rounded-lg p-1.5 text-stone-500 hover:bg-white/70"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <nav aria-label="Mobile Navigation" className="p-3 pt-4">
                  {renderNavGroups(() => setMobileMenuOpen(false))}
                </nav>
              </div>

              <div className="border-t border-stone-200/70 p-4 flex items-center justify-between">
                <div className="min-w-0 pr-2">
                  <div className="truncate text-xs font-semibold text-stone-900">{userName}</div>
                  <div className="truncate text-[11px] text-stone-500">{userEmail}</div>
                </div>
                <button
                  type="button"
                  onClick={onLogout}
                  aria-label="Sign out"
                  className="rounded-lg border border-stone-200 bg-white/80 p-2 text-stone-600 hover:bg-white"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Workspace Canvas */}
        <main className="flex-1 px-4 py-6 lg:px-8 lg:py-7">
          <div key={activeTab} className="mx-auto max-w-[1380px] animate-figma-enter">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
