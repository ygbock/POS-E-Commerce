import assert from 'assert';
import fs from 'fs';
import path from 'path';

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf-8');
const expectIncludes = (content: string, needle: string, message: string) =>
  assert.ok(content.includes(needle), message);
const expectNotIncludes = (content: string, needle: string, message: string) =>
  assert.ok(!content.includes(needle), message);

async function main() {
  console.log('\n======================================================');
  console.log(' Inventory & Executive Dashboard — Responsive Check');
  console.log('======================================================\n');

  const stock = read('src/components/inventory/StockManagement.tsx');
  const batches = read('src/components/catalog/BatchLotManagement.tsx');
  const products = read('src/components/catalog/ProductManagement.tsx');
  const exec = read('src/components/dashboard/ExecutiveDashboard.tsx');
  const analytics = read('src/components/dashboard/AdvancedAnalyticsView.tsx');
  const header = read('src/components/layout/Header.tsx');
  const bottomNav = read('src/components/layout/AdminMobileBottomNav.tsx');
  const pos = read('src/components/pos/PosTerminal.tsx');
  const quickSale = read('src/components/pos/QuickSaleView.tsx');

  // 1. StockManagement header, KPI strip, subtabs, card grids, modals
  expectIncludes(stock, 'flex-col lg:flex-row lg:items-center', 'StockManagement header must stack on mobile and tablet before lg.');
  expectIncludes(stock, 'grid-cols-2 lg:grid-cols-4', 'StockManagement KPI summary strip must adapt from 2 columns to 4 columns.');
  expectIncludes(stock, 'grid-cols-2 md:grid-cols-4', 'StockManagement sub-tabs must wrap cleanly without horizontal clipping on mobile/tablet.');
  expectIncludes(stock, 'min-h-[44px]', 'StockManagement primary actions and tabs must enforce 44px touch targets.');
  expectIncludes(stock, 'grid grid-cols-1 md:grid-cols-2 gap-3 p-3 sm:p-4', 'StockManagement must provide responsive mobile/tablet card grids.');
  expectIncludes(stock, 'hidden lg:block overflow-x-auto', 'StockManagement desktop tables must defer to card grids below lg.');
  expectIncludes(stock, 'max-h-[90vh] overflow-y-auto', 'StockManagement modals must remain scrollable within small mobile viewports.');
  expectIncludes(stock, 'grid-cols-1 sm:grid-cols-2 gap-3', 'StockManagement modal form grids must stack on small mobile screens.');
  expectNotIncludes(stock, 'Swipe horizontally to view full', 'StockManagement should replace horizontal-swipe table banners with responsive card grids.');

  // 2. BatchLotManagement responsive layout
  expectIncludes(batches, 'grid grid-cols-1 sm:grid-cols-2 lg:flex', 'BatchLotManagement filter toolbar must stack cleanly on mobile and tablet.');
  expectIncludes(batches, 'grid grid-cols-1 md:grid-cols-2 gap-3 p-3 sm:p-4', 'BatchLotManagement must provide responsive mobile/tablet card grid.');
  expectIncludes(batches, 'hidden lg:block overflow-x-auto', 'BatchLotManagement desktop table must hide below lg.');
  expectIncludes(batches, 'grid-cols-1 sm:grid-cols-3 gap-3', 'BatchLotManagement modal 3-column inputs must stack on mobile.');
  expectIncludes(batches, 'max-h-[90vh] overflow-y-auto', 'BatchLotManagement modal must scroll cleanly on short screens.');

  // 3. ProductManagement inventory & catalog responsive views
  expectIncludes(products, 'hidden lg:block overflow-x-auto custom-scrollbar', 'ProductManagement tables must switch to cards below lg for tablet/mobile ergonomics.');
  expectIncludes(products, 'grid grid-cols-1 md:grid-cols-2 gap-3 p-3 sm:p-4 lg:hidden', 'ProductManagement must render 1-col mobile / 2-col tablet cards below lg.');
  expectIncludes(products, 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3', 'ProductManagement inventory KPI cards must adapt across mobile, tablet, and desktop.');
  expectNotIncludes(products, 'Swipe horizontally to view full', 'ProductManagement should use responsive cards instead of swipe-table banners.');

  // 4. ExecutiveDashboard & AdvancedAnalyticsView responsive layout and design
  expectIncludes(exec, 'flex-col xl:flex-row xl:items-center xl:justify-between', 'ExecutiveDashboard header must stack cleanly on mobile and tablet before xl.');
  expectIncludes(exec, 'grid grid-cols-2 xl:grid-cols-4', 'ExecutiveDashboard KPI cards must align two columns per row on mobile and tablet and four columns on xl desktop.');
  expectIncludes(exec, 'handleDismissBatchAlert', 'ExecutiveDashboard Expiring Soon Stock Alerts must support dismissing individual temporal notices.');
  expectIncludes(exec, 'Close alert for', 'ExecutiveDashboard expiring stock alert cards must render accessible per-notice close buttons.');
  expectIncludes(exec, 'flex items-center gap-1.5 overflow-x-auto no-scrollbar', 'ExecutiveDashboard view tabs must align on a single horizontally scrollable row on mobile devices.');
  expectIncludes(exec, 'shrink-0 snap-start min-h-[44px]', 'ExecutiveDashboard view tabs must remain unclipped single-line touch targets inside the horizontal scroll bar.');
  expectIncludes(exec, 'xl:col-span-8 min-w-0', 'ExecutiveDashboard chart and order grids must give full width on tablet and include min-w-0 so Recharts shrink safely.');
  expectIncludes(exec, 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1', 'ExecutiveDashboard Channel & Payment Mix must use a 2-column internal grid on tablet.');
  expectIncludes(exec, 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4', 'ExecutiveDashboard location cards must adapt across mobile, tablet, and desktop.');
  expectIncludes(exec, 'grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 sm:p-4', 'ExecutiveDashboard recent orders must render responsive cards below md.');
  expectIncludes(exec, 'hidden md:block overflow-x-auto', 'ExecutiveDashboard orders table must render at md+.');
  expectIncludes(exec, 'min-h-[44px]', 'ExecutiveDashboard primary controls and tabs must enforce 44px touch targets.');
  expectNotIncludes(exec, 'xs:', 'ExecutiveDashboard must not rely on undefined xs: Tailwind breakpoints.');
  expectNotIncludes(exec, 'slate-750', 'ExecutiveDashboard must use valid Tailwind color tokens.');
  expectNotIncludes(exec, 'Zero-Desync Core', 'ExecutiveDashboard header should use clean unboxed metadata instead of pulsing status pills.');

  expectIncludes(analytics, 'grid grid-cols-1 sm:grid-cols-2 lg:flex', 'AdvancedAnalyticsView filter controls must stack cleanly on mobile and tablet.');
  expectIncludes(analytics, 'grid grid-cols-2 xl:grid-cols-4', 'AdvancedAnalyticsView KPI stat cards below Reports & Analytics must align two columns per row on mobile.');
  expectIncludes(analytics, 'xl:col-span-2 min-w-0', 'AdvancedAnalyticsView chart cards must defer 2:1 desktop split to xl and include min-w-0.');
  expectIncludes(analytics, 'grid grid-cols-2 gap-2.5 sm:gap-4', 'AdvancedAnalyticsView valuation and report totals stat grids must align two columns per row on mobile.');

  // 5. Shell Header & Bottom Nav alignment
  expectIncludes(header, 'flex-1 min-w-0 max-w-[180px]', 'Header search input must shrink gracefully on narrow mobile viewports.');
  expectIncludes(bottomNav, "'inventory'", 'AdminMobileBottomNav must highlight Inventory across all inventory sub-routes.');

  // 6. POS Register & QuickSaleView responsive layout and functional safeguards
  expectIncludes(pos, 'fixed bottom-[68px] inset-x-3 sm:inset-x-6 md:hidden', 'PosTerminal active cart CTA bar must dock cleanly above bottom nav on mobile instead of floating mid-screen.');
  expectNotIncludes(pos, 'sticky bottom-20', 'PosTerminal must not use sticky bottom-20 which floats in the middle of mobile catalog screens.');
  expectIncludes(pos, 'flex-1 flex flex-col md:flex-row gap-3 sm:gap-4 min-h-0 md:overflow-hidden', 'PosTerminal dual-panel register workspace must switch cleanly to side-by-side layout at md tablet width.');
  expectIncludes(pos, 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4', 'PosTerminal product grid must use 2 columns on mobile and adapt cleanly across tablet and desktop.');
  expectIncludes(pos, 'flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar sm:flex-wrap', 'PosTerminal register action toolbar must stay on one scrollable row on mobile.');
  expectNotIncludes(pos, 'xl:hidden shrink-0 px-3 py-2 bg-amber-500', 'PosTerminal Tablet Quick Sale button must remain accessible across tablet and desktop widths.');

  expectIncludes(quickSale, 'fixed bottom-[68px] inset-x-3 sm:inset-x-6 md:hidden', 'QuickSaleView express pay bar must dock cleanly above bottom nav on mobile.');
  expectNotIncludes(quickSale, 'sticky bottom-20', 'QuickSaleView must not use sticky bottom-20.');
  expectIncludes(quickSale, 'flex-1 flex flex-col md:flex-row min-h-0 md:overflow-hidden', 'QuickSaleView must switch to side-by-side dual-panel split at md tablet width.');
  expectIncludes(quickSale, 'setTabletLeftMode', 'QuickSaleView must provide a tablet Tiles/Keypad switcher so custom keypad is never buried below tiles.');
  expectIncludes(quickSale, 'await processPosCheckout(paymentRecords)', 'QuickSaleView express checkout must await the async processPosCheckout promise.');
  expectIncludes(quickSale, 'setCheckoutError', 'QuickSaleView must catch and display checkout errors inline.');
  expectIncludes(quickSale, 'setVariantPickerProduct', 'QuickSaleView must support choosing variants on multi-variant products.');
  expectIncludes(quickSale, '(item.taxRate ?? 10) / 100', 'QuickSaleView must calculate per-item tax instead of hardcoded 10%.');
  expectIncludes(quickSale, 'setKeypadMode', 'QuickSaleView keypad must support switching between Cash Tender and SKU / Barcode lookup.');
  expectIncludes(quickSale, 'Cash Tender', 'QuickSaleView keypad must include Cash Tender mode for cash received & change calculation.');
  expectIncludes(quickSale, 'SKU / Barcode', 'QuickSaleView keypad must include SKU / Barcode manual entry mode.');
  expectNotIncludes(quickSale, 'var-custom-', 'QuickSaleView must not fabricate invalid client-only variant IDs.');
  expectIncludes(quickSale, 'formatDisplayAmount(hasValidTenderInput ? parsedTenderDisplay : 0)', 'QuickSaleView Cash Tender must render typed cash input in active display currency without multiplying by FX rate.');
  expectNotIncludes(quickSale, 'formatCurrency(hasValidTenderInput ? parsedTenderDisplay : 0)', 'QuickSaleView Cash Tender must not double-convert entered cash via formatCurrency.');
  expectIncludes(quickSale, 'serverPosProducts !== null ? serverPosProducts : products', 'QuickSaleView must use authoritative server catalog when synced.');
  expectIncludes(pos, 'serverPosProducts !== null ? serverPosProducts : products', 'PosTerminal must use authoritative server catalog when synced.');
  expectIncludes(pos, 'formatDisplayAmount(Math.max(0, parsedTenderDisplay - dueDisplayTotal))', 'PosTerminal checkout modal must compute cash change in active display currency.');

  const posRoutes = read('server/routes/posRoutes.ts');
  expectIncludes(posRoutes, 'available::text AS available_quantity', 'posRoutes /products must query valid inventory_balances columns available and on_hand.');
  expectIncludes(posRoutes, "'/sample-catalog'", 'posRoutes must expose idempotent tenant-scoped POST /api/pos/sample-catalog endpoint.');

  // 7. Receipt Generator Dialog, Receipt Templates & QR Verification Modal responsiveness
  const receiptModal = read('src/components/pos/ReceiptModal.tsx');
  const receiptEngine = read('src/components/pos/ReceiptTemplateEngine.tsx');
  const qrModal = read('src/components/pos/QrVerificationModal.tsx');

  expectIncludes(receiptModal, 'h-[100dvh] sm:h-auto sm:max-h-[92dvh]', 'ReceiptModal must expand cleanly to a full-height sheet on mobile viewports.');
  expectIncludes(receiptModal, 'flex-1 min-h-0 flex flex-col md:flex-row', 'ReceiptModal must adapt into a side-by-side Customizer and Preview layout on tablet and desktop.');
  expectIncludes(receiptModal, 'md:w-[300px] lg:w-[340px]', 'ReceiptModal customizer sidebar must sit cleanly beside the preview on tablet+ screens.');
  expectIncludes(receiptModal, 'min-h-[44px]', 'ReceiptModal mobile actions and form fields must satisfy 44px touch targets.');
  expectIncludes(receiptModal, 'sm:max-w-3xl lg:max-w-4xl', 'ReceiptModal must expand cleanly for A4 invoices and side-by-side customization.');

  expectIncludes(receiptEngine, 'grid grid-cols-1 sm:grid-cols-2 gap-4', 'ReceiptTemplateEngine invoice party details must stack cleanly on mobile.');
  expectIncludes(receiptEngine, 'hidden sm:block print:block py-4 overflow-x-auto', 'ReceiptTemplateEngine A4 invoice must defer multi-column table to sm+ while keeping print intact.');
  expectIncludes(receiptEngine, 'grid grid-cols-1 md:grid-cols-12', 'ReceiptTemplateEngine invoice totals & QR block must stack on narrow viewports.');

  expectIncludes(qrModal, 'h-[100dvh] sm:h-auto sm:max-h-[90dvh]', 'QrVerificationModal must fit cleanly on mobile and tablet viewports.');
  expectIncludes(qrModal, 'overflow-x-auto no-scrollbar', 'QrVerificationModal navigation tabs must scroll horizontally without wrapping on small screens.');

  // 8. Register Cash Paid-In / Paid-Out Dialog responsiveness
  const cashModal = read('src/components/pos/CashMovementModal.tsx');
  expectIncludes(cashModal, 'h-[100dvh] sm:h-auto sm:max-h-[92dvh]', 'CashMovementModal must adapt to a full-height sheet on mobile and centered dialog on tablet/desktop.');
  expectIncludes(cashModal, 'grid grid-cols-1 md:grid-cols-12 gap-5', 'CashMovementModal must adapt into a 2-column form layout on tablet and desktop.');
  expectIncludes(cashModal, 'evaluateApproval(nextType, amountInput)', 'CashMovementModal must re-evaluate manager approval thresholds cleanly when switching Paid-In/Paid-Out.');
  expectIncludes(cashModal, 'min-h-[44px]', 'CashMovementModal actions and controls must enforce >=44px mobile touch targets.');

  // 9. Business Workspace mobile layout & touch responsiveness
  const portal = read('src/components/merchant/BusinessOwnerPortal.tsx');
  const bizContainer = read('src/components/discovery/business/DiscoveryBusinessContainer.tsx');
  const bizDashboard = read('src/components/discovery/business/DiscoveryBusinessDashboard.tsx');
  const storeWorkspace = read('src/components/discovery/business/DiscoveryStoreWorkspace.tsx');
  const locationsPanel = read('src/components/discovery/business/DiscoveryLocationsPanel.tsx');
  const marketplace = read('src/components/discovery/DiscoveryMarketplace.tsx');

  expectIncludes(portal, 'grid grid-cols-2 gap-2.5 sm:gap-3 sm:grid-cols-3 lg:grid-cols-6', 'BusinessOwnerPortal portfolio KPIs must stay compact 2-up on mobile.');
  expectIncludes(portal, 'min-h-[44px] flex-1 items-center justify-center', 'BusinessOwnerPortal Open workspace CTA must satisfy 44px touch targets.');
  expectIncludes(portal, 'flex flex-col sm:flex-row sm:items-end justify-between gap-3', 'BusinessOwnerPortal section header must stack cleanly on narrow phones.');

  expectIncludes(bizContainer, 'max-w-7xl mx-auto px-3.5 sm:px-5 lg:px-6 pt-3 sm:pt-4 pb-20 sm:pb-16', 'DiscoveryBusinessContainer must apply responsive mobile gutters and bottom spacing.');
  expectIncludes(bizContainer, 'lg:hidden col-span-2 sm:col-span-1 min-h-[44px]', 'DiscoveryBusinessContainer must expose Open Storefront directly in the header below lg.');
  expectIncludes(bizContainer, 'snap-center active:scale-95 duration-100 cursor-pointer min-h-[44px]', 'DiscoveryBusinessContainer mobile sub-nav tabs must enforce 44px touch height.');

  expectIncludes(bizDashboard, 'flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center', 'DiscoveryBusinessDashboard business title and badges must stack cleanly on narrow mobile screens.');
  expectIncludes(bizDashboard, 'flex w-full items-center justify-between gap-2 rounded-xl bg-white/70 dark:bg-slate-900/50 px-3 py-2.5 min-h-[44px]', 'DiscoveryBusinessDashboard needs-attention links must satisfy 44px mobile touch targets.');
  expectIncludes(bizDashboard, 'flex flex-col sm:flex-row sm:items-start justify-between gap-1 sm:gap-4', 'DiscoveryBusinessDashboard activity rows must stack timestamps below event labels on mobile.');

  expectIncludes(storeWorkspace, 'grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4', 'DiscoveryStoreWorkspace KPI cards must use a 2-column grid on mobile.');
  expectIncludes(storeWorkspace, 'flex flex-col sm:flex-row sm:items-center justify-between gap-3', 'DiscoveryStoreWorkspace setup header must wrap status chips below the title on mobile.');
  expectIncludes(locationsPanel, 'grid grid-cols-1 sm:grid-cols-3 gap-3', 'DiscoveryLocationsPanel location city/district/region fields must stack on mobile.');
  expectIncludes(marketplace, 'flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 sm:px-5 lg:px-6 pt-3', 'DiscoveryMarketplace Business Owner Console banner must stack cleanly on mobile.');

  console.log('  [PASS] StockManagement, BatchLotManagement, ProductManagement, ExecutiveDashboard, AdvancedAnalyticsView, PosTerminal, QuickSaleView, ReceiptModal, ReceiptTemplateEngine, QrVerificationModal, CashMovementModal, Business Workspace, Header, and AdminMobileBottomNav passed responsive verification.\n');
}

main().catch((error) => {
  console.error('Dashboard responsive verification failed:', error);
  process.exit(1);
});
