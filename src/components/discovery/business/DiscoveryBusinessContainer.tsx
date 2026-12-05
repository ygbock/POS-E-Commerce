import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  Building2,
  MapPin,
  Clock,
  Wrench,
  FileText,
  MessageSquare,
  Star,
  ShieldCheck,
  TrendingUp,
  Sliders,
  Plus,
  RefreshCw,
  AlertCircle,
  Sparkles,
  UserCheck,
  ChevronDown,
  LayoutDashboard,
  ExternalLink,
  Users,
  BarChart3,
  Settings,
  ShoppingBag,
  Package,
  ClipboardList,
} from 'lucide-react';
import { discoveryApi, DiscoveryApiError } from '../../../services/discoveryApi';
import type { DiscoveryBusiness } from '../../../types/discovery';
import { DiscoveryBusinessDashboard } from './DiscoveryBusinessDashboard';
import { DiscoveryListingEditor } from './DiscoveryListingEditor';
import { DiscoveryLocationsPanel } from './DiscoveryLocationsPanel';
import { DiscoveryHoursEditor } from './DiscoveryHoursEditor';
import { DiscoveryServicesManager } from './DiscoveryServicesManager';
import { DiscoveryQuotesInbox } from './DiscoveryQuotesInbox';
import { DiscoveryContactInbox } from './DiscoveryContactInbox';
import { DiscoveryReviewsPanel } from './DiscoveryReviewsPanel';
import { DiscoveryVerificationPanel } from './DiscoveryVerificationPanel';
import { DiscoveryTrustCenter } from './DiscoveryTrustCenter';
import { DiscoveryAnalyticsPanel } from './DiscoveryAnalyticsPanel';
import { DiscoverySettingsPanel } from './DiscoverySettingsPanel';
import { DiscoverySearchAliasesPanel } from './DiscoverySearchAliasesPanel';
import { DiscoveryStoreConversionModal } from './DiscoveryStoreConversionModal';
import { DiscoveryOnboardingWizard } from './DiscoveryOnboardingWizard';
import { DiscoveryListingManagementWorkspace } from './DiscoveryListingManagementWorkspace';
import { DiscoveryBusinessTeamPanel } from './DiscoveryBusinessTeamPanel';
import { CustomerManagementView } from '../../crm/CustomerManagementView';
import { PurchasingManagement } from '../../purchasing/PurchasingManagement';
import { DiscoveryStoreWorkspace } from './DiscoveryStoreWorkspace';
import { CommerceProvider } from '../../../context/CommerceContext';

interface DiscoveryBusinessContainerProps {
  initialBusinessId?: string;
  initialTab?: string;
  openOnboarding?: boolean;
  onNavigateCustomerDiscovery?: (path: string) => void;
}

type BusinessRole = 'OWNER' | 'MANAGER' | 'STAFF';

const ROLE_TAB_ACCESS: Record<BusinessRole, string[]> = {
  OWNER: ['dashboard','store','listing','submission','locations','hours','services','quotes','contacts','reviews','verification','trust','analytics','customers','purchasing','settings','team','search'],
  MANAGER: ['dashboard','listing','submission','locations','hours','services','quotes','contacts','reviews','analytics','customers','purchasing','search'],
  STAFF: ['dashboard','services','quotes','contacts','reviews','analytics'],
};

const TABS = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, group: 'overview' },
  { id: 'store', label: 'Store', icon: ShoppingBag, group: 'business' },
  { id: 'listing', label: 'Listing', icon: Building2, group: 'business' },
  { id: 'submission', label: 'Submission & Review', icon: ShieldCheck, group: 'business' },
  { id: 'locations', label: 'Locations', icon: MapPin, group: 'business' },
  { id: 'hours', label: 'Hours', icon: Clock, group: 'business' },
  { id: 'services', label: 'Services', icon: Wrench, group: 'customers' },
  { id: 'quotes', label: 'Requests & Quotes', icon: FileText, group: 'customers' },
  { id: 'contacts', label: 'Messages', icon: MessageSquare, group: 'customers' },
  { id: 'reviews', label: 'Reviews', icon: Star, group: 'customers' },
  { id: 'verification', label: 'Verification', icon: ShieldCheck, group: 'growth' },
  { id: 'trust', label: 'Trust', icon: UserCheck, group: 'growth' },
  { id: 'analytics', label: 'Analytics', icon: TrendingUp, group: 'growth' },
  { id: 'customers', label: 'Customers', icon: Users, group: 'operations' },
  { id: 'purchasing', label: 'Purchasing & Suppliers', icon: Package, group: 'operations' },
  { id: 'search', label: 'Search', icon: Sparkles, group: 'growth' },
  { id: 'team', label: 'Team', icon: Users, group: 'team' },
  { id: 'settings', label: 'Settings', icon: Sliders, group: 'settings' },
];

export const DiscoveryBusinessContainer: React.FC<DiscoveryBusinessContainerProps> = ({
  initialBusinessId,
  initialTab = 'dashboard',
  openOnboarding = false,
  onNavigateCustomerDiscovery,
}) => {
  const [activeTab, setActiveTabState] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const urlTab = sp.get('tab');
      if (urlTab && TABS.some((t) => t.id === urlTab)) {
        return urlTab;
      }
      const key = `abacha.discovery.business.tab:${initialBusinessId || 'default'}`;
      const saved = window.localStorage.getItem(key);
      if (saved && TABS.some((t) => t.id === saved)) {
        return saved;
      }
    }
    return initialTab;
  });

  const setActiveTab = (nextTab: string) => {
    setActiveTabState(nextTab);
    if (typeof window !== 'undefined') {
      try {
        const sp = new URLSearchParams(window.location.search);
        if (nextTab === 'dashboard') sp.delete('tab');
        else sp.set('tab', nextTab);
        const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}`;
        if (window.location.pathname + window.location.search !== nextUrl) {
          window.history.replaceState({}, '', nextUrl);
        }
      } catch {
        // ignore
      }
    }
  };
  const [businesses, setBusinesses] = useState<DiscoveryBusiness[]>([]);
  const [selectedBusiness, setSelectedBusiness] = useState<DiscoveryBusiness | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [requestedBusinessMissing, setRequestedBusinessMissing] = useState(false);

  // Modals & sub-flows
  const [isStoreConversionOpen, setIsStoreConversionOpen] = useState<boolean>(false);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState<boolean>(openOnboarding);
  const [onboardingBusinessId, setOnboardingBusinessId] = useState<string | undefined>(openOnboarding ? initialBusinessId : undefined);
  const [hoursSelectedLocId, setHoursSelectedLocId] = useState<string | undefined>(undefined);
  const [onboardingStep, setOnboardingStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (selectedBusiness?.id) {
      window.localStorage.setItem('abacha.discovery.business.selected', selectedBusiness.id);
      window.localStorage.setItem(`abacha.discovery.business.tab:${selectedBusiness.id}`, activeTab);
    }
  }, [activeTab, selectedBusiness?.id]);

  const businessRole = ((selectedBusiness as DiscoveryBusiness & { membership_role?: BusinessRole })?.membership_role || 'OWNER') as BusinessRole;
  const visibleTabs = TABS.filter((tab) => ROLE_TAB_ACCESS[businessRole].includes(tab.id));
  const canManageStore = businessRole === 'OWNER';

  // Load Business list
  const loadBusinesses = async () => {
    setLoading(true);
    setError(null);
    try {
      // Search for businesses owned or list businesses
      const list = await discoveryApi.getMyBusinesses();
      setBusinesses(list || []);

      if (list && list.length > 0) {
        if (initialBusinessId) {
          const found = list.find((b) => b.id === initialBusinessId || b.slug === initialBusinessId);
          if (!found) {
            setSelectedBusiness(null);
            setRequestedBusinessMissing(true);
          } else {
            setRequestedBusinessMissing(false);
            setSelectedBusiness(found);
          }
        } else {
          setRequestedBusinessMissing(false);
          const savedBusinessId = typeof window !== 'undefined' ? window.localStorage.getItem('abacha.discovery.business.selected') : null;
          const saved = savedBusinessId ? list.find((b) => b.id === savedBusinessId) : undefined;
          const nextBusiness = saved || list[0];
          setSelectedBusiness(nextBusiness);
          if (nextBusiness) {
            const urlTab = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null;
            const savedTab = typeof window !== 'undefined'
              ? window.localStorage.getItem(`abacha.discovery.business.tab:${nextBusiness.id}`)
              : null;
            if (urlTab && TABS.some((t) => t.id === urlTab)) {
              setActiveTabState(urlTab);
            } else if (savedTab && TABS.some((t) => t.id === savedTab)) {
              setActiveTabState(savedTab);
            }
          }
        }
      } else {
        setRequestedBusinessMissing(Boolean(initialBusinessId));
        setSelectedBusiness(null);
      }
    } catch (err: unknown) {
      if (err instanceof DiscoveryApiError) {
        setError(err.message);
      } else {
        setError('Failed to load discovery business accounts.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBusinesses();
  }, [initialBusinessId]);

  useEffect(() => {
    setIsOnboardingOpen(openOnboarding);
    setOnboardingBusinessId(openOnboarding ? initialBusinessId : undefined);
  }, [openOnboarding, initialBusinessId]);

  useEffect(() => {
    if (!ROLE_TAB_ACCESS[businessRole].includes(activeTab)) {
      setActiveTab('dashboard');
    }
  }, [activeTab, businessRole]);

  const handleOpenOnboardingStep = (step: number) => {
    if (!selectedBusiness) return;
    if (selectedBusiness.listing_status === 'DRAFT') {
      setOnboardingStep(Math.min(6, Math.max(1, step)) as 1 | 2 | 3 | 4 | 5 | 6);
      setOnboardingBusinessId(selectedBusiness.id);
      setIsOnboardingOpen(true);
      return;
    }
    // Submitted/rejected/published businesses use their lifecycle-specific management panels.
    const tabByStep: Record<number, string> = {
      2: 'listing',
      3: 'listing',
      4: 'locations',
      5: 'services',
      6: 'submission',
    };
    setActiveTab(tabByStep[step] || 'submission');
  };

  const handleBusinessCreated = (newBiz: DiscoveryBusiness) => {
    setBusinesses((prev) => {
      const exists = prev.some((b) => b.id === newBiz.id);
      if (exists) {
        return prev.map((b) => (b.id === newBiz.id ? newBiz : b));
      }
      return [newBiz, ...prev];
    });
    setSelectedBusiness(newBiz);
    setIsOnboardingOpen(false);
    setActiveTab('dashboard');
  };

  const handleBusinessUpdated = (updated: DiscoveryBusiness) => {
    setSelectedBusiness(updated);
    setBusinesses((prev) =>
      prev.map((b) => (b.id === updated.id ? updated : b))
    );
  };

  const handleNavigateToHoursForLocation = (locationId: string) => {
    setHoursSelectedLocId(locationId);
    setActiveTab('hours');
  };

  const handleViewPublicCard = () => {
    if (selectedBusiness && onNavigateCustomerDiscovery) {
      onNavigateCustomerDiscovery(`/discover/${selectedBusiness.slug}`);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[400px] flex flex-col items-center justify-center text-slate-400 text-xs gap-3">
        <RefreshCw className="w-6 h-6 animate-spin text-indigo-600" />
        <span>Loading Discovery Management Console...</span>
      </div>
    );
  }

  if (isOnboardingOpen || (!selectedBusiness && businesses.length === 0)) {
    return (
      <div className="py-8 px-4 max-w-4xl mx-auto">
        <DiscoveryOnboardingWizard
          initialBusinessId={onboardingBusinessId}
          initialStep={onboardingStep}
          onSuccess={handleBusinessCreated}
          onCancel={businesses.length > 0 ? () => {
            setIsOnboardingOpen(false);
            setOnboardingBusinessId(undefined);
          } : undefined}
        />
      </div>
    );
  }

  if (requestedBusinessMissing) {
    return (
      <div className="mx-auto my-8 sm:my-16 max-w-lg px-3.5 sm:px-4">
        <div className="rounded-2xl sm:rounded-3xl border border-red-200 bg-white p-6 sm:p-8 text-center shadow-sm dark:border-red-900 dark:bg-slate-900">
          <AlertCircle className="mx-auto mb-4 h-10 w-10 text-red-500" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Business unavailable</h3>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            This business does not belong to your merchant workspace, no longer exists, or you do not have permission to manage it.
          </p>
          <button
            type="button"
            onClick={() => window.location.assign('/business')}
            className="mt-6 min-h-[44px] w-full sm:w-auto rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white cursor-pointer"
          >
            Back to business portal
          </button>
        </div>
      </div>
    );
  }

  if (!selectedBusiness) {
    return (
      <div className="mx-auto my-8 sm:my-12 max-w-md px-3.5 sm:px-4">
        <div className="text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl p-6 sm:p-8 shadow-sm">
          <Building2 className="w-12 h-12 text-indigo-600 mx-auto mb-4" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            No Discovery Business Found
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            Create your business listing to start getting discovered by local buyers and clients across Sierra Leone.
          </p>
          <button
            type="button"
            onClick={() => {
              setOnboardingBusinessId(undefined);
              setIsOnboardingOpen(true);
            }}
            className="mt-6 min-h-[44px] w-full sm:w-auto px-6 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/30 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Get Listed Now</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6 max-w-7xl mx-auto px-3.5 sm:px-5 lg:px-6 pt-3 sm:pt-4 pb-20 sm:pb-16">
      {/* Top Bar: Business Selector & Mode Indicator */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl p-3.5 sm:px-6 sm:py-4 shadow-sm">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="p-2.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 shrink-0">
            <Building2 className="w-5 h-5" />
          </div>

          <div className="min-w-0 flex-1">
            <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">
              Active Discovery Business
            </span>
            <div className="relative flex items-center mt-0.5 max-w-full">
              <select
                aria-label="Select active business"
                value={selectedBusiness.id}
                onChange={(e) => {
                  const b = businesses.find((x) => x.id === e.target.value);
                  if (b) setSelectedBusiness(b);
                }}
                className="appearance-none w-full max-w-full truncate pr-7 min-h-[38px] text-sm font-bold text-slate-900 dark:text-white bg-transparent border-none focus:outline-none cursor-pointer"
              >
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.business_mode})
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-slate-400 absolute right-1 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full md:w-auto shrink-0">
          {typeof window !== 'undefined' && window.location.pathname !== '/business' && (
            <button
              type="button"
              onClick={() => window.location.assign('/business')}
              aria-label="Back to Merchant Portal"
              className="min-h-[44px] sm:min-h-[38px] px-3 sm:px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Merchant Portal</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setOnboardingBusinessId(undefined);
              setIsOnboardingOpen(true);
            }}
            className="min-h-[44px] sm:min-h-[38px] px-3 sm:px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span className="truncate">Add Business</span>
          </button>
          {selectedBusiness.business_mode === 'DISCOVERY_AND_STORE' && selectedBusiness.tenant_slug && (
            <button
              type="button"
              onClick={() => window.location.assign(`/store/${encodeURIComponent(selectedBusiness.tenant_slug as string)}`)}
              className="lg:hidden col-span-2 sm:col-span-1 min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
              <span>Open Storefront</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            </button>
          )}
        </div>
      </div>

      {/* Mobile/Tablet Horizontal Sub-Navigation (visible below lg) */}
      <nav className="lg:hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs dark:border-slate-800 dark:bg-slate-900 animate-in fade-in" aria-label="Mobile business workspace">
        <div className="flex flex-row items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 px-1 scroll-smooth snap-x snap-mandatory">
          {visibleTabs.map((tab) => {
            const TabIcon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition whitespace-nowrap shrink-0 snap-center active:scale-95 duration-100 cursor-pointer min-h-[44px] ${
                  active
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/80'
                }`}
              >
                <TabIcon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Desktop Grouped Navigation (hidden below lg) */}
      <nav className="hidden lg:block rounded-3xl border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-800 dark:bg-slate-900 animate-in fade-in" aria-label="Desktop business workspace">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setActiveTab('dashboard')} className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold transition ${activeTab === 'dashboard' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'} cursor-pointer min-h-[38px]`}>
            <LayoutDashboard className="h-4 w-4" /> Overview
          </button>
          {[
            ['Business', 'business', Building2],
            ['Customers', 'customers', Users],
            ['Growth', 'growth', BarChart3],
            ['Operations', 'operations', ClipboardList],
          ].map(([label, group, Icon]) => {
            const groupTabs = visibleTabs.filter((tab) => tab.group === group);
            if (!groupTabs.length) return null;
            const activeInGroup = groupTabs.some((tab) => tab.id === activeTab);
            return (
              <details key={String(group)} className="relative">
                <summary className={`list-none cursor-pointer rounded-2xl px-4 py-2.5 text-xs font-bold transition inline-flex items-center gap-2 ${activeInGroup ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'} min-h-[38px]`}>
                  <Icon className="h-4 w-4" /> {String(label)} <ChevronDown className="h-3.5 w-3.5" />
                </summary>
                <div className="absolute left-0 top-full z-30 mt-2 min-w-56 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                  {groupTabs.map((tab) => {
                    const TabIcon = tab.icon;
                    return <button key={tab.id} type="button" onClick={() => setActiveTab(tab.id)} className={`flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${activeTab === tab.id ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'} cursor-pointer min-h-[36px]`}>
                      <TabIcon className="h-4 w-4" /> {tab.label}
                    </button>;
                  })}
                </div>
              </details>
            );
          })}
          {visibleTabs.some((tab) => tab.group === 'team') && <button type="button" onClick={() => setActiveTab('team')} className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold transition ${activeTab === 'team' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'} cursor-pointer min-h-[38px]`}><Users className="h-4 w-4" /> Team</button>}
          {visibleTabs.some((tab) => tab.group === 'settings') && <button type="button" onClick={() => setActiveTab('settings')} className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold transition ${activeTab === 'settings' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'} cursor-pointer min-h-[38px]`}><Settings className="h-4 w-4" /> Settings</button>}
          {selectedBusiness.business_mode === 'DISCOVERY_AND_STORE' && selectedBusiness.tenant_slug && (
            <button type="button" onClick={() => window.location.assign(`/store/${encodeURIComponent(selectedBusiness.tenant_slug as string)}`)} className="ml-auto inline-flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300 cursor-pointer min-h-[38px]">
              <ShoppingBag className="h-4 w-4" /> Open Store <ExternalLink className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </nav>

      {/* Tab Contents */}
      <CommerceProvider>
        <div className="mt-4 sm:mt-6">
          {activeTab === 'dashboard' && (
            <DiscoveryBusinessDashboard
              business={selectedBusiness}
              businessRole={businessRole}
              onNavigateTab={(tab) => setActiveTab(tab)}
              onOpenOnboardingStep={handleOpenOnboardingStep}
              onOpenStoreConversion={() => canManageStore && setIsStoreConversionOpen(true)}
              onViewPublicListing={handleViewPublicCard}
            />
          )}

          {activeTab === 'submission' && (
            <DiscoveryListingManagementWorkspace
              business={selectedBusiness}
              onUpdate={handleBusinessUpdated}
              onNavigateTab={(tab) => setActiveTab(tab)}
              onOpenPreview={handleViewPublicCard}
            />
          )}

          {activeTab === 'store' && selectedBusiness.business_mode === 'DISCOVERY_AND_STORE' && (
            <DiscoveryStoreWorkspace business={selectedBusiness} />
          )}

          {activeTab === 'listing' && (
            <DiscoveryListingEditor
              business={selectedBusiness}
              onUpdate={handleBusinessUpdated}
              onOpenStoreConversion={() => setIsStoreConversionOpen(true)}
            />
          )}

          {activeTab === 'locations' && (
            <DiscoveryLocationsPanel
              business={selectedBusiness}
              onSelectHoursLocation={handleNavigateToHoursForLocation}
            />
          )}

          {activeTab === 'hours' && (
            <DiscoveryHoursEditor
              business={selectedBusiness}
              initialLocationId={hoursSelectedLocId}
            />
          )}

          {activeTab === 'services' && (
            <DiscoveryServicesManager business={selectedBusiness} />
          )}

          {activeTab === 'quotes' && (
            <DiscoveryQuotesInbox business={selectedBusiness} />
          )}

          {activeTab === 'contacts' && (
            <DiscoveryContactInbox business={selectedBusiness} />
          )}

          {activeTab === 'reviews' && (
            <DiscoveryReviewsPanel business={selectedBusiness} />
          )}

          {activeTab === 'verification' && (
            <DiscoveryVerificationPanel
              business={selectedBusiness}
              onUpdate={handleBusinessUpdated}
            />
          )}

          {activeTab === 'trust' && (
            <DiscoveryTrustCenter
              business={selectedBusiness}
              onNavigateToVerification={() => setActiveTab('verification')}
            />
          )}

          {activeTab === 'analytics' && (
            <DiscoveryAnalyticsPanel business={selectedBusiness} />
          )}

          {activeTab === 'settings' && (
            <DiscoverySettingsPanel business={selectedBusiness} />
          )}

          {activeTab === 'customers' && <CustomerManagementView />}

          {activeTab === 'purchasing' && <PurchasingManagement />}

          {activeTab === 'team' && (
            <DiscoveryBusinessTeamPanel businessId={selectedBusiness.id} />
          )}

          {activeTab === 'search' && (
            <DiscoverySearchAliasesPanel business={selectedBusiness} />
          )}
        </div>
      </CommerceProvider>

      {/* Store Conversion Modal */}
      {isStoreConversionOpen && (
        <DiscoveryStoreConversionModal
          business={selectedBusiness}
          isOpen={isStoreConversionOpen}
          onClose={() => setIsStoreConversionOpen(false)}
          onConverted={handleBusinessUpdated}
        />
      )}
    </div>
  );
};
