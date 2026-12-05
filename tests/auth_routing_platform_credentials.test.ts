import assert from 'assert';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeRole } from '../server/auth/roles.ts';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

async function main() {
  assert.strictEqual(normalizeRole('platform_admin'), 'platform_admin');
  assert.strictEqual(normalizeRole('Platform Admin'), 'platform_admin');
  assert.strictEqual(normalizeRole('PLATFORM-ADMIN'), 'platform_admin');
  assert.strictEqual(normalizeRole(' business_owner '), 'business_owner');

  const authService = read('server/services/authService.ts');
  assert.match(authService, /const role = normalizeRole\(user\.role\)/);
  assert.match(authService, /process\.env\.ABACHA_PLATFORM_ADMIN_EMAIL/);
  assert.match(authService, /process\.env\.ABACHA_PLATFORM_ADMIN_PASSWORD\?\.trim\(\)/);
  assert.match(authService, /platformAdminEmail/);
  assert.match(authService, /SELECT \* FROM users WHERE id=\$1 AND organization_id=\$2 LIMIT 1/);
  assert.match(authService, /SET email = \$1, name = \$2, password_hash = \$3/);

  const authClient = read('src/services/authClient.ts');
  assert.match(authClient, /import\.meta\.env as Record<string, string \| undefined>/);
  assert.match(authClient, /PERSONA_ROLE_MISMATCH/);
  assert.match(authClient, /'Platform Admin': 'platform_admin'/);

  const commerce = read('src/context/CommerceContext.tsx');
  assert.match(commerce, /business_owner:\s*'Business Owner'/);
  assert.match(commerce, /const existingUser = authClient\.getUser\(\)/);
  assert.match(commerce, /Never replace.*platform\/merchant session/s);

  const app = read('src/App.tsx');
  assert.match(app, /if \(normalized === '\/platform'\) return 'platform-dashboard'/);
  assert.match(app, /const hasAuthenticatedWorkspaceRequest = Boolean\(getTenantWorkspaceFromUrl\(\) \|\| getPlatformTabFromUrl\(\)\)/);
  assert.match(app, /const isPlatformPath = pathname === '\/platform'/);

  const login = read('src/components/auth/LoginPage.tsx');
  assert.match(login, /user\.role === 'business_owner'/);
  assert.match(login, /fetch\('\/api\/merchant\/me'/);
  assert.match(login, /requestedWorkspace/);
  assert.match(login, /businessId: assignedBusiness\.id/);
  assert.match(login, /window\.location\.assign\('\/business'\)/);
  assert.doesNotMatch(login, /window\.location\.assign\('\/business\/'/);
  assert.match(login, /'\/inventory': 'inventory'/);
  assert.match(login, /'\/pos': 'pos'/);

  const appSource = read('src/App.tsx');
  assert.match(appSource, /if \(isMerchantSigninPath\) \{\s*return <LoginPage mode="business"/);

  console.log('Authentication routing and platform credential regression contract passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
