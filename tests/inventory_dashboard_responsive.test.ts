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
  console.log(' Inventory Dashboard — Mobile & Tablet Responsive Check');
  console.log('======================================================\n');

  const stock = read('src/components/inventory/StockManagement.tsx');
  const batches = read('src/components/catalog/BatchLotManagement.tsx');
  const products = read('src/components/catalog/ProductManagement.tsx');
  const header = read('src/components/layout/Header.tsx');
  const bottomNav = read('src/components/layout/AdminMobileBottomNav.tsx');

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

  // 4. Shell Header & Bottom Nav alignment
  expectIncludes(header, 'flex-1 min-w-0 max-w-[180px]', 'Header search input must shrink gracefully on narrow mobile viewports.');
  expectIncludes(header, 'id="btn-user-profile"', 'Header must provide a user profile dropdown trigger.');
  expectIncludes(header, 'id="user-profile-menu"', 'Header must render a user profile dropdown menu.');
  expectIncludes(header, 'id="btn-logout"', 'Header user profile dropdown must contain the sign-out button.');
  expectNotIncludes(header, 'btn-quick-pos', 'Header must not render the POS Register quick launch button.');
  expectNotIncludes(header, 'btn-quick-storefront', 'Header must not render the View Live Store quick launch button.');
  expectNotIncludes(header, 'btn-location-switcher', 'Header must not render the branch/location switcher.');
  expectNotIncludes(header, 'btn-role-switcher', 'Header must not render the role persona switcher.');
  expectIncludes(bottomNav, "'inventory'", 'AdminMobileBottomNav must highlight Inventory across all inventory sub-routes.');

  console.log('  [PASS] StockManagement, BatchLotManagement, ProductManagement, Header, and AdminMobileBottomNav passed responsive verification.\n');
}

main().catch((error) => {
  console.error('Inventory dashboard responsive verification failed:', error);
  process.exit(1);
});
