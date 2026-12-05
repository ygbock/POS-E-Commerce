import React, { useState, useEffect } from 'react';
import { DiscoveryHome } from './DiscoveryHome';
import { DiscoverySearchResults } from './DiscoverySearchResults';
import { DiscoveryBusinessProfile } from './DiscoveryBusinessProfile';
import { DiscoveryServiceRequestPage } from './DiscoveryServiceRequestPage';
import { DiscoveryServiceDetailPage } from './DiscoveryServiceDetailPage';
import { DiscoveryServiceRequestsPage } from './DiscoveryServiceRequestsPage';
import { DiscoverySavedBusinessesPage } from './DiscoverySavedBusinessesPage';
import { DiscoveryMyContactInquiriesPage } from './DiscoveryMyContactInquiriesPage';
import { DiscoveryMyClaimsPage } from './DiscoveryMyClaimsPage';
import { DiscoveryBusinessContainer } from './business/DiscoveryBusinessContainer';
import { useDiscoveryRoute } from '../../router/useDiscoveryRoute';
import { authClient } from '../../services/authClient';
import { Store, Compass, LayoutDashboard } from 'lucide-react';

/**
 * DiscoveryMarketplace
 *
 * Single Discovery shell entry point.
 * Seamlessly routes across:
 * 1. Customer Discovery (Home, Search Results, Business Profiles, Service Inquiries)
 * 2. Business Owner Discovery Console (Dashboard, Listings, Locations, Hours, Services, Quotes, Reviews, Verification, Analytics, Store Conversion)
 */
export const DiscoveryMarketplace: React.FC = () => {
  const { route, navigate } = useDiscoveryRoute();
  const [viewMode, setViewModeState] = useState<'customer' | 'business'>(() => {
    if (typeof window !== 'undefined') {
      if (window.location.pathname.startsWith('/business/discovery')) {
        return 'business';
      }
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('mode') === 'business') {
        return 'business';
      }
    }
    return 'customer';
  });

  const setViewMode = (mode: 'customer' | 'business') => {
    setViewModeState(mode);
    if (typeof window !== 'undefined') {
      try {
        if (mode === 'business') {
          if (!window.location.pathname.startsWith('/business/discovery')) {
            window.history.pushState({}, '', '/business/discovery');
          }
        } else if (window.location.pathname.startsWith('/business/discovery')) {
          window.history.pushState({}, '', '/discover');
        }
      } catch {
        // ignore
      }
    }
  };

  useEffect(() => {
    if (route.name.startsWith('business-discovery')) {
      setViewModeState('business');
    }
    if (route.name !== 'discover-business' && route.name !== 'discover-service' && route.name !== 'not-found') {
      try {
        sessionStorage.setItem('abacha.discovery.last_search_path', window.location.pathname + window.location.search);
      } catch { /* ignore */ }
    }
  }, [route]);

  const requireCustomerAuth = (path: string) => {
    if (authClient.getToken() || authClient.getUser()) return true;
    window.location.assign('/login?redirect=' + encodeURIComponent(path));
    return false;
  };

  // Check if current route is a business discovery route
  const isBusinessRoute =
    viewMode === 'business' ||
    route.name.startsWith('business-discovery');

  // Customer sub-routes
  if (!isBusinessRoute) {
    if (route.name === 'discover-search') {
      return (
        <div className="space-y-4">
          <div className="flex justify-end px-4 pt-2">
            <button
              type="button"
              onClick={() => setViewMode('business')}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-300 hover:text-indigo-600 flex items-center gap-1.5 shadow-sm"
            >
              <LayoutDashboard className="w-3.5 h-3.5 text-indigo-600" />
              <span>Business Owner Hub</span>
            </button>
          </div>
          <DiscoverySearchResults onReturnToStore={() => navigate('discover-home')} />
        </div>
      );
    }

    if (route.name === 'discover-service') {
      return (
        <DiscoveryServiceDetailPage
          serviceId={route.serviceId}
          onBack={() => {
            const lastPath = sessionStorage.getItem('abacha.discovery.last_search_path');
            navigate(lastPath || 'discover-home');
          }}
          onRequestService={(service) =>
            navigate('/discover/request-service?serviceId=' + encodeURIComponent(service.id) + '&serviceName=' + encodeURIComponent(service.name))
          }
          onOpenBusiness={(businessId) => navigate('/discover/business/' + encodeURIComponent(businessId))}
        />
      );
    }

    if (route.name === 'discover-business') {
      return (
        <DiscoveryBusinessProfile
          businessId={route.businessId}
          onBack={() => {
            const lastPath = sessionStorage.getItem('abacha.discovery.last_search_path');
            navigate(lastPath || 'discover-home');
          }}
          onRequestService={(service) =>
            navigate(
              '/discover/request-service?serviceId=' +
                encodeURIComponent(service.id) +
                '&serviceName=' +
                encodeURIComponent(service.name)
            )
          }
        />
      );
    }

    if (route.name === 'discover-saved') {
      if (!requireCustomerAuth('/discover/saved')) return null;
      return (
        <DiscoverySavedBusinessesPage
          onBack={() => navigate('discover-home')}
          onOpenBusiness={(businessId) => navigate('/discover/business/' + encodeURIComponent(businessId))}
        />
      );
    }

    if (route.name === 'discover-my-requests') {
      if (!requireCustomerAuth('/discover/my-requests')) return null;
      return (
        <DiscoveryServiceRequestsPage onBack={() => navigate('discover-home')} />
      );
    }

    if (route.name === 'discover-my-inquiries') {
      if (!requireCustomerAuth('/discover/my-inquiries')) return null;
      return <DiscoveryMyContactInquiriesPage onBack={() => navigate('discover-home')} />;
    }

    if (route.name === 'discover-my-claims') {
      if (!requireCustomerAuth('/discover/my-claims')) return null;
      return <DiscoveryMyClaimsPage onBack={() => navigate('discover-home')} />;
    }

    if (route.name === 'discover-request-service') {
      const params = new URLSearchParams(window.location.search);
      return (
        <DiscoveryServiceRequestPage
          serviceName={params.get('serviceName') || undefined}
          serviceId={params.get('serviceId') || undefined}
          onBack={() => navigate('discover-home')}
          onViewRequests={() => navigate('discover-my-requests')}
        />
      );
    }

    return (
      <div className="space-y-4">
        <div className="flex justify-end px-4 pt-2">
          <button
            type="button"
            onClick={() => setViewMode('business')}
            className="px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 flex items-center gap-1.5 shadow-sm transition-colors"
          >
            <LayoutDashboard className="w-3.5 h-3.5 text-indigo-600" />
            <span>Manage My Business Listing</span>
          </button>
        </div>
        <DiscoveryHome />
      </div>
    );
  }

  // Business Owner View
  const getInitialTabFromRoute = () => {
    switch (route.name) {
      case 'business-discovery-listing':
        return 'listing';
      case 'business-discovery-locations':
        return 'locations';
      case 'business-discovery-hours':
        return 'hours';
      case 'business-discovery-services':
        return 'services';
      case 'business-discovery-requests':
        return 'quotes';
      case 'business-discovery-reviews':
        return 'reviews';
      case 'business-discovery-verification':
        return 'verification';
      case 'business-discovery-analytics':
        return 'analytics';
      case 'business-discovery-store-conversion':
        return 'dashboard';
      default:
        return 'dashboard';
    }
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Top Banner to toggle back to customer discovery */}
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 sm:px-5 lg:px-6 pt-3">
        <span className="text-xs font-bold text-slate-500 flex items-center gap-1.5">
          <LayoutDashboard className="w-4 h-4 text-indigo-600 shrink-0" />
          <span>Business Owner Console</span>
        </span>

        <button
          type="button"
          onClick={() => {
            setViewMode('customer');
            navigate('discover-home');
          }}
          className="min-h-[44px] sm:min-h-[38px] w-full sm:w-auto px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
        >
          <Compass className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
          <span>Switch to Marketplace Search</span>
        </button>
      </div>

      <DiscoveryBusinessContainer
        initialTab={getInitialTabFromRoute()}
        onNavigateCustomerDiscovery={(path) => {
          setViewMode('customer');
          navigate(path);
        }}
      />
    </div>
  );
};
