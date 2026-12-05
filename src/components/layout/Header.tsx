import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  AlertTriangle,
  Info,
  RefreshCw,
  Search,
  Layers,
  ChevronDown,
  Menu,
  X,
  Sun,
  Moon,
  LogOut,
  Settings,
  Building2,
} from 'lucide-react';
import { useCommerce } from '../../context/CommerceContext';
import { AppNotification, supportApi } from '../../services/supportApi';
import { isPlatformRole } from '../platform/platformAccess';
import { authClient } from '../../services/authClient';

interface HeaderProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onOpenSearch: () => void;
  onToggleMobileSidebar?: () => void;
  isMobileSidebarOpen?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  setActiveTab,
  onOpenSearch,
  onToggleMobileSidebar,
  isMobileSidebarOpen = false,
}) => {
  const {
    currentRole,
    notifications,
    markNotificationAsRead,
    clearAllNotifications,
    resetToDefaultData,
    isDarkMode,
    toggleTheme,
  } = useCommerce();

  const [showNotifs, setShowNotifs] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [liveNotifications, setLiveNotifications] = useState<AppNotification[] | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const notifsContainerRef = useRef<HTMLDivElement>(null);
  const profileContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    void supportApi.listNotifications().then((items) => {
      if (active) setLiveNotifications(items);
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!showNotifs && !showProfileMenu) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (showNotifs && notifsContainerRef.current && !notifsContainerRef.current.contains(target)) {
        setShowNotifs(false);
      }
      if (showProfileMenu && profileContainerRef.current && !profileContainerRef.current.contains(target)) {
        setShowProfileMenu(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowNotifs(false);
        setShowProfileMenu(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showNotifs, showProfileMenu]);

  const notificationItems = liveNotifications ?? notifications.map((n) => ({
    id: n.id,
    title: n.title,
    message: n.message,
    severity: n.severity === 'ERROR' ? 'ERROR' : n.severity === 'WARNING' ? 'WARNING' : n.severity === 'SUCCESS' ? 'SUCCESS' : 'INFO',
    read_at: n.isRead ? n.timestamp : null,
    created_at: n.timestamp,
    notification_type: 'LEGACY',
  } as AppNotification));
  const unreadCount = notificationItems.filter((n) => !n.read_at).length;

  const isPlatform = isPlatformRole(currentRole);

  const authUser = authClient.getUser();
  const displayName = authUser?.name?.trim() || authUser?.email?.split('@')[0] || 'Account';
  const displayEmail = authUser?.email?.trim() || '';
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('') || 'U';

  const platformTabTitles: Record<string, string> = {
    'platform-dashboard': 'Control Plane Dashboard',
    tenants: 'Tenant Organizations',
    subscriptions: 'Plans & Subscriptions',
    support: 'Support & Tenant Operations',
    security: 'Security & Audit Logs',
    'discovery-moderation': 'Discovery Trust & Moderation',
    'discovery-categories': 'Category Governance',
    'discovery-locations': 'Search Locations (Regions, Districts & Cities)',
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await authClient.logout();
      window.location.reload();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <header className="h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 sticky top-0 z-40 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 shadow-xs flex-shrink-0 transition-colors">
      {/* Left: Mobile Drawer Toggle + Search / Platform Context */}
      <div className="flex items-center gap-2 sm:gap-3.5 min-w-0 flex-1">
        <button
          id="btn-mobile-sidebar-toggle"
          type="button"
          onClick={onToggleMobileSidebar}
          className="lg:hidden inline-flex items-center justify-center min-h-[44px] min-w-[44px] w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-95 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 flex-shrink-0 cursor-pointer"
          title={isMobileSidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-label={isMobileSidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
        >
          {isMobileSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>

        {isPlatform ? (
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/70 text-indigo-700 dark:text-indigo-300 text-xs font-bold tracking-tight flex-shrink-0">
              <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 flex-shrink-0" />
              <span>Control Plane</span>
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                {platformTabTitles[activeTab] || 'Platform Administration'}
              </h2>
              <p className="hidden md:block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Global SaaS governance, tenant operations &amp; marketplace moderation
              </p>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 sm:gap-2.5 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200/60 dark:hover:bg-slate-800 focus-within:bg-white dark:focus-within:bg-slate-900 focus-within:ring-2 focus-within:ring-blue-500/20 focus-within:border-blue-500 transition-all px-3 sm:px-4 min-h-[44px] sm:min-h-[40px] rounded-xl flex-1 min-w-0 max-w-[180px] sm:max-w-sm md:max-w-md lg:max-w-lg border border-slate-200/70 dark:border-slate-700/80">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 flex-shrink-0" aria-hidden="true" />
            <input
              type="text"
              readOnly
              placeholder="Search SKU or product..."
              aria-label="Search SKU or product"
              onClick={onOpenSearch}
              className="bg-transparent border-none text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none w-full min-w-0 cursor-pointer"
            />
            <kbd className="hidden sm:inline-block text-[10px] bg-white dark:bg-slate-700 px-1.5 py-0.5 rounded text-slate-400 dark:text-slate-300 border border-slate-200 dark:border-slate-600 font-mono shadow-xs flex-shrink-0">
              ⌘K
            </kbd>
          </div>
        )}
      </div>

      {/* Right Controls: Theme Toggle, Notifications, User Profile Dropdown */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 flex-shrink-0">
        {/* Global Theme Toggle Button */}
        <button
          id="btn-theme-toggle"
          type="button"
          onClick={toggleTheme}
          className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] p-2 rounded-xl text-slate-500 hover:text-slate-800 dark:text-amber-400 dark:hover:text-amber-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all border border-transparent dark:border-slate-800 cursor-pointer flex items-center justify-center"
          title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {isDarkMode ? <Sun className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400" /> : <Moon className="w-4 h-4 sm:w-5 sm:h-5 text-slate-600" />}
        </button>

        {/* Notification Bell */}
        <div ref={notifsContainerRef} className="relative">
          <button
            id="btn-notifications-toggle"
            type="button"
            onClick={() => {
              setShowNotifs((prev) => !prev);
              setShowProfileMenu(false);
            }}
            aria-expanded={showNotifs}
            aria-haspopup="menu"
            aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications & Alerts'}
            className="relative min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-center cursor-pointer"
            title="Notifications & Alerts"
          >
            <Bell className="w-4 h-4 sm:w-5 sm:h-5" />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 bg-red-500 text-white text-[10px] font-bold min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center ring-2 ring-white dark:ring-slate-900 ui-number">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          {showNotifs && (
            <div
              role="menu"
              aria-label="System Alerts and Notifications"
              className="fixed inset-x-3 top-[4.25rem] sm:absolute sm:inset-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 py-2 z-50 animate-in fade-in zoom-in-95"
            >
              <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">System Alerts &amp; Notifications</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 ui-number">{unreadCount} unread alerts</p>
                </div>
                {notificationItems.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await supportApi.markAllNotificationsRead();
                        setLiveNotifications((prev) =>
                          prev ? prev.map((item) => ({ ...item, read_at: item.read_at || new Date().toISOString() })) : prev
                        );
                      } catch {
                        clearAllNotifications();
                      }
                    }}
                    className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline transition-colors font-semibold shrink-0 cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>

              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 custom-scrollbar">
                {notificationItems.length === 0 ? (
                  <div className="py-8 text-center text-slate-400 dark:text-slate-500 text-xs">
                    No notifications right now
                  </div>
                ) : (
                  notificationItems.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        void supportApi
                          .markNotificationRead(n.id)
                          .then(() =>
                            setLiveNotifications((prev) =>
                              prev ? prev.map((item) => (item.id === n.id ? { ...item, read_at: new Date().toISOString() } : item)) : prev
                            )
                          )
                          .catch(() => markNotificationAsRead(n.id));
                        if (n.entity_type === 'SUPPORT_TICKET') {
                          setActiveTab('support');
                          setShowNotifs(false);
                        }
                      }}
                      className={`w-full text-left p-3 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors flex items-start gap-2.5 ${
                        n.read_at ? 'opacity-75 bg-white dark:bg-slate-900' : 'bg-blue-50/50 dark:bg-blue-950/30'
                      }`}
                    >
                      <div className="mt-0.5 shrink-0">
                        {n.severity === 'ERROR' && <AlertTriangle className="w-4 h-4 text-red-500" />}
                        {n.severity === 'WARNING' && <AlertTriangle className="w-4 h-4 text-amber-500" />}
                        {n.severity === 'SUCCESS' && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                        {n.severity !== 'ERROR' && n.severity !== 'WARNING' && n.severity !== 'SUCCESS' && (
                          <Info className="w-4 h-4 text-blue-500" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">{n.title}</span>
                          <span className="text-[10px] text-slate-400 dark:text-slate-500 flex-shrink-0 ui-number">
                            {new Date(n.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-400 text-[11px] mt-0.5 leading-snug line-clamp-2">{n.message}</p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* User Profile Dropdown (contains Sign Out) */}
        <div ref={profileContainerRef} className="relative">
          <button
            id="btn-user-profile"
            type="button"
            onClick={() => {
              setShowProfileMenu((prev) => !prev);
              setShowNotifs(false);
            }}
            aria-haspopup="menu"
            aria-expanded={showProfileMenu}
            aria-controls="user-profile-menu"
            aria-label={`User profile menu for ${displayName}`}
            className="min-h-[44px] sm:min-h-[40px] inline-flex items-center gap-2 pl-1.5 pr-2 sm:pl-1.5 sm:pr-3 py-1 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800/70 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
          >
            <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 text-white text-xs font-bold flex items-center justify-center flex-shrink-0 shadow-xs">
              {initials}
            </span>
            <span className="hidden sm:inline text-xs font-semibold text-slate-800 dark:text-slate-100 max-w-[130px] md:max-w-[160px] truncate">
              {displayName}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 flex-shrink-0 transition-transform duration-200 ${
                showProfileMenu ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {showProfileMenu && (
            <div
              id="user-profile-menu"
              role="menu"
              aria-label="User account actions"
              className="fixed inset-x-3 top-[4.25rem] sm:absolute sm:inset-auto sm:right-0 sm:top-full sm:mt-2 sm:w-64 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 py-2 z-50 animate-in fade-in zoom-in-95"
            >
              {/* User Identity Summary */}
              <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3">
                <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white text-xs font-bold flex items-center justify-center flex-shrink-0">
                  {initials}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{displayName}</p>
                  {displayEmail ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{displayEmail}</p>
                  ) : null}
                </div>
              </div>

              {!isPlatform && (
                <div className="py-1 border-b border-slate-100 dark:border-slate-800">
                  {(currentRole === 'Business Owner' || authUser?.role === 'business_owner') && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowProfileMenu(false);
                        window.location.assign('/business');
                      }}
                      className="w-full text-left px-4 py-2.5 min-h-[44px] text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <Building2 className="w-4 h-4 text-indigo-500 flex-shrink-0" />
                      <span>Merchant Portal</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActiveTab('settings');
                      setShowProfileMenu(false);
                    }}
                    className="w-full text-left px-4 py-2.5 min-h-[44px] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <Settings className="w-4 h-4 text-slate-400 flex-shrink-0" />
                    <span>Workspace Settings</span>
                  </button>

                  {import.meta.env.DEV && (
                    <button
                      id="btn-reset-demo"
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowProfileMenu(false);
                        if (confirm('Reset system data to initial baseline seed data?')) {
                          resetToDefaultData();
                        }
                      }}
                      className="w-full text-left px-4 py-2.5 min-h-[44px] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4 text-slate-400 flex-shrink-0" />
                      <span>Reset Seed Data</span>
                    </button>
                  )}
                </div>
              )}

              <div className="pt-1 px-1.5">
                <button
                  id="btn-logout"
                  type="button"
                  role="menuitem"
                  disabled={loggingOut}
                  onClick={() => void handleLogout()}
                  className="w-full text-left px-3 py-2.5 min-h-[44px] rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-60 flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4 flex-shrink-0" />
                  <span>{loggingOut ? 'Signing out…' : 'Sign out'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
