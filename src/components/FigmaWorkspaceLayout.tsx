import { useState, type ComponentType, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  ChevronRight,
  LogOut,
  Menu,
  Mic,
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
  onOpenVoiceAssistant?: () => void;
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
  onOpenVoiceAssistant,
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

  const renderNavGroups = (pillScope: 'desktop' | 'mobile', onAfterSelect?: () => void) => (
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
                  <motion.button
                    key={item.id}
                    type="button"
                    whileHover={{ x: 2 }}
                    whileTap={{ scale: 0.985 }}
                    transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                    onClick={() => {
                      onSelectTab(item.id);
                      onAfterSelect?.();
                    }}
                    className={`group relative flex w-full items-center justify-between rounded-xl px-3 py-2 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                      isActive
                        ? 'text-stone-900 font-semibold'
                        : 'text-stone-600 hover:bg-white/45 hover:text-stone-900'
                    }`}
                  >
                    {isActive && (
                      <motion.div
                        layoutId={`nav-active-pill-${pillScope}`}
                        transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                        className="absolute inset-0 rounded-xl bg-white/85 shadow-xs ring-1 ring-white/95"
                        style={{
                          boxShadow:
                            '0 4px 14px -4px rgba(28, 25, 23, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.95)',
                        }}
                      />
                    )}
                    <span className="relative z-10 flex min-w-0 items-center gap-2.5">
                      <Icon
                        className={`h-4 w-4 shrink-0 transition-transform duration-150 group-hover:scale-105 ${
                          isActive
                            ? 'text-orange-600'
                            : 'text-stone-400 group-hover:text-stone-700'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'alerts' && activeAlertsCount > 0 && (
                      <span className="relative z-10 ml-2 font-mono text-[11px] font-semibold tabular-nums text-red-600">
                        {activeAlertsCount}
                      </span>
                    )}
                  </motion.button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="relative z-10 min-h-screen flex text-stone-900 font-sans selection:bg-orange-100 selection:text-orange-950">
      {/* Desktop Frosted Glass Sidebar */}
      <aside className="glass-sidebar hidden w-64 shrink-0 flex-col justify-between lg:flex">
        <div className="flex flex-col">
          {/* Brand Wordmark */}
          <div className="flex h-16 items-center gap-2.5 border-b border-white/60 px-5">
            <motion.div
              whileHover={{ rotate: -6, scale: 1.06 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 420, damping: 24 }}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-orange-600 text-white shadow-sm"
            >
              <Shield className="h-4 w-4" aria-hidden="true" />
            </motion.div>
            <span className="font-display text-base font-bold tracking-tight text-stone-900 whitespace-nowrap shrink-0">
              HeatShield
            </span>
          </div>

          {/* Primary Navigation */}
          <nav aria-label="Workspace Navigation" className="p-3 pt-5">
            {renderNavGroups('desktop')}
          </nav>
        </div>

        {/* User Account Footer */}
        <div className="border-t border-white/60 p-3.5">
          <div className="glass-subcard flex items-center justify-between gap-2 rounded-xl px-2.5 py-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-stone-900 text-xs font-semibold text-white shadow-xs">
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
            <motion.button
              type="button"
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.94 }}
              onClick={onLogout}
              title="Sign out"
              aria-label="Sign out"
              className="rounded-lg p-1.5 text-stone-400 transition-colors hover:bg-white/80 hover:text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </motion.button>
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
              <motion.h1
                key={activeLabel}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="truncate font-display text-sm font-semibold text-stone-900"
              >
                {activeLabel}
              </motion.h1>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {onOpenVoiceAssistant && (
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={onOpenVoiceAssistant}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 backdrop-blur-md ${
                  activeTab === 'voice-assistant'
                    ? 'border-orange-300/90 bg-orange-50/90 text-orange-900 shadow-xs'
                    : 'border-white/85 bg-white/75 text-stone-800 hover:bg-white'
                }`}
              >
                <Mic className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
                <span>Voice Assistant</span>
              </motion.button>
            )}
            {canDispatchAlerts && (
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => onSelectTab('alerts')}
                className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors duration-150 hover:bg-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
              >
                <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Dispatch Alert</span>
                {activeAlertsCount > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-orange-100">
                    ({activeAlertsCount})
                  </span>
                )}
              </motion.button>
            )}
          </div>
        </header>

        {/* Mobile Glass Drawer */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <div className="fixed inset-0 z-50 flex lg:hidden">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="fixed inset-0 bg-stone-900/35 backdrop-blur-xs"
                onClick={() => setMobileMenuOpen(false)}
                aria-hidden="true"
              />
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={{ type: 'spring', stiffness: 380, damping: 36 }}
                className="relative z-10 flex w-72 max-w-[85vw] flex-col justify-between border-r border-white/85 bg-stone-50/88 backdrop-blur-2xl shadow-2xl"
              >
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
                    {renderNavGroups('mobile', () => setMobileMenuOpen(false))}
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
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Main Workspace Canvas */}
        <main className="flex-1 px-4 py-6 lg:px-8 lg:py-7">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 8, filter: 'blur(4px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: -4, filter: 'blur(2px)' }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="mx-auto max-w-[1380px]"
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
