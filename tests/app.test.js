const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const app = require('../assets/js/app.js');

test('member-visible gym settings default to the 3DGYM brand', () => {
  assert.equal(app.getGymSettings(null).gymName, '3DGYM Performance');
});

test('member product cart quantities stay within available stock and remove empty rows', () => {
  const cart = new Map();
  assert.equal(app.updateProductCart(cart, 'product-1', 1, 2), 1);
  assert.equal(app.updateProductCart(cart, 'product-1', 1, 2), 2);
  assert.equal(app.updateProductCart(cart, 'product-1', 1, 2), 2);
  assert.equal(app.updateProductCart(cart, 'product-1', -1, 2), 1);
  assert.equal(app.updateProductCart(cart, 'product-1', -1, 2), 0);
  assert.equal(cart.has('product-1'), false);
});

test('only guests may stay on product browsing while other guest and staff routes remain guarded', () => {
  assert.equal(app.getStartupRedirect('produk', null), null);
  assert.equal(app.getStartupRedirect('dashboard', null), 'index.html');
  assert.equal(app.getStartupRedirect('produk', { role: 'member' }), null);
  assert.equal(app.getStartupRedirect('produk', { role: 'kasir' }), 'admin/dashboard.html');
});

test('member-only product navigation is available only to members', () => {
  const guestNavigation = { hidden: false };
  const memberNavigation = { hidden: true };
  const staffNavigation = { hidden: false };
  app.setMemberNavigationVisibility(guestNavigation, null);
  app.setMemberNavigationVisibility(memberNavigation, { role: 'member' });
  app.setMemberNavigationVisibility(staffNavigation, { role: 'kasir' });

  assert.equal(guestNavigation.hidden, true);
  assert.equal(memberNavigation.hidden, false);
  assert.equal(staffNavigation.hidden, true);
});

test('member product page includes catalog, cart checkout, and transfer proof controls', () => {
  const html = fs.readFileSync(path.join(__dirname, '../produk.html'), 'utf8');
  assert.match(html, /data-product-catalog/);
  assert.match(html, /data-product-cart/);
  assert.match(html, /data-product-checkout/);
  assert.match(html, /data-payment-qr/);
  assert.match(html, /accept="image\/jpeg,image\/png,image\/webp,application\/pdf"/);
  assert.match(html, /data-page="produk"/);
});

test('guest product page shows branded shell, labeled contact fields, QRIS, and no member-only navigation', () => {
  const html = fs.readFileSync(path.join(__dirname, '../produk.html'), 'utf8');
  const shellHeader = html.match(/<header class="app-header" data-app-header>([\s\S]*?)<\/header>/)?.[1] || '';
  const guestCheckout = html.match(/<fieldset class="mb-3 guest-product-checkout" data-guest-checkout hidden>([\s\S]*?)<\/fieldset>/s)?.[1] || '';

  assert.match(shellHeader, /3DGYM/);
  assert.match(guestCheckout, /<label[^>]*for="guest-product-name"[^>]*>Nama<\/label>/);
  assert.match(guestCheckout, /<label[^>]*for="guest-product-email"[^>]*>Email<\/label>/);
  assert.match(guestCheckout, /name="guest-payment-method" value="qris"/);
  assert.match(html, /data-guest-payment-qr/);
  assert.match(html, /data-product-proof hidden/);
  assert.match(html, /id="product-payment-proof"[^>]*type="file"/);
  assert.match(html, /data-member-only hidden/);
});

test('member receipts are digital, approval-gated, and staff print CSS uses a 58 mm roll', () => {
  const transaction = {
    code: 'SALE-1',
    date: '2026-12-07',
    status: 'Selesai',
    paymentMethod: 'transfer',
    total: 10000,
    items: [{ name: 'Air mineral', quantity: 2, price: 5000, subtotal: 10000 }],
  };
  const digital = app.buildReceiptMarkup(transaction, { member: 'Member One' }, 'digital');
  const print = app.buildReceiptMarkup(transaction, { member: 'Member One' }, 'print');

  assert.equal(app.canShowMemberReceipt(transaction), true);
  assert.equal(app.canShowMemberReceipt({ ...transaction, status: 'menunggu' }), false);
  assert.equal(app.canShowMemberReceipt({ ...transaction, paymentMethod: 'tunai' }), false);
  assert.match(digital, /3DGYM Performance/);
  assert.match(digital, /Air mineral/);
  assert.match(digital, /Member One/);
  assert.doesNotMatch(digital, /print|cetak/i);
  assert.match(print, /admin-print-receipt/);
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/admin.css'), 'utf8');
  assert.match(css, /@page\s*\{\s*size:\s*58mm/);
  assert.match(css, /\.admin-print-receipt\s*\{[^}]*width:\s*58mm/s);
});

test('member transaction history has a product filter and no print control', () => {
  const html = fs.readFileSync(path.join(__dirname, '../riwayat.html'), 'utf8');
  assert.match(html, /data-history-filter="produk"/);
  assert.doesNotMatch(html, /data-action="print-receipt"|Cetak struk/i);
});

function withDataAccess(data, run) {
  const previous = globalThis.MaxGymData;
  globalThis.MaxGymData = data;
  return Promise.resolve()
    .then(run)
    .finally(() => { globalThis.MaxGymData = previous; });
}

test('admin roles retain the existing module access matrix', () => {
  assert.equal(app.normalizeAdminRole('super_admin'), 'super_admin');
  assert.equal(app.normalizeAdminRole('kasir'), 'kasir');
  assert.equal(app.normalizeAdminRole('member'), null);
  assert.equal(app.canAccessAdminModule('kasir', 'employees'), false);
  assert.equal(app.canAccessAdminModule('super_admin', 'employees'), true);
  assert.equal(app.guardAdminRoute({ role: 'member' }), 'index.html');
  assert.equal(app.guardAdminRoute({ role: 'kasir' }), null);
});

test('member login resolves the canonical profile without touching localStorage', async () => {
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const calls = [];
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('authentication must not read localStorage'); },
  });

  try {
    const session = await withDataAccess({
      signIn: async (email, password) => {
        calls.push(['signIn', email, password]);
        return { data: { user: { id: 'auth-member-id' } }, error: null };
      },
      getCurrentProfile: async () => ({
        data: { id: 'auth-member-id', full_name: 'Member', email: 'member@example.test', role: 'member', account_status: 'aktif' },
        error: null,
      }),
    }, () => app.loginMember('member@example.test', 'member-password'));

    assert.deepEqual(session, {
      id_user: 'auth-member-id',
      role: 'member',
      nama_lengkap: 'Member',
      email: 'member@example.test',
    });
    assert.deepEqual(calls, [['signIn', 'member@example.test', 'member-password']]);
    assert.equal(app.getSession().role, 'member');
  } finally {
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
    else delete globalThis.localStorage;
  }
});

test('member login surfaces Auth errors instead of falling back to demo credentials', async () => {
  await withDataAccess({
    signIn: async () => ({ data: null, error: new Error('Auth service unavailable') }),
  }, async () => {
    await assert.rejects(app.loginMember('member@example.test', 'wrong-password'), /Auth service unavailable/);
  });
});

test('member login rejects staff roles and closes the Auth session', async () => {
  let signedOut = 0;
  await withDataAccess({
    signIn: async () => ({ data: { user: { id: 'cashier-id' } }, error: null }),
    getCurrentProfile: async () => ({
      data: { id: 'cashier-id', full_name: 'Kasir', role: 'kasir', account_status: 'aktif' },
      error: null,
    }),
    signOut: async () => { signedOut += 1; return { data: null, error: null }; },
  }, async () => {
    await assert.rejects(app.loginMember('cashier@example.test', 'password'), /bukan akun member/);
    assert.equal(signedOut, 1);
    assert.equal(app.getSession(), null);
  });
});

test('profile lookup failures close Auth session and remain visible', async () => {
  let signedOut = 0;
  await withDataAccess({
    signIn: async () => ({ data: { user: { id: 'member-id' } }, error: null }),
    getCurrentProfile: async () => ({ data: null, error: new Error('profile query failed') }),
    signOut: async () => { signedOut += 1; return { data: null, error: null }; },
  }, async () => {
    await assert.rejects(app.login('member@example.test', 'password'), /profile query failed/);
    assert.equal(signedOut, 1);
    assert.equal(app.getSession(), null);
  });
});

test('logout delegates to Supabase Auth and clears the in-memory profile', async () => {
  let signedOut = 0;
  await withDataAccess({
    signIn: async () => ({ data: { user: { id: 'member-id' } }, error: null }),
    getCurrentProfile: async () => ({
      data: { id: 'member-id', full_name: 'Member', role: 'member', account_status: 'aktif' },
      error: null,
    }),
    signOut: async () => { signedOut += 1; return { data: null, error: null }; },
  }, async () => {
    await app.login('member@example.test', 'password');
    await app.logout();
    assert.equal(signedOut, 1);
    assert.equal(app.getSession(), null);
  });
});

test('member login HTML has no public signup or demo-account controls', () => {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  assert.match(html, /id="login-form"/);
  assert.doesNotMatch(html, /register-panel|register-form|data-auth-tab="register"|data-demo-email|AKUN DEMO|Mode demo/);
});

test('query state updates one value while preserving the other page state', () => {
  assert.equal(app.updateQueryString('?jenis=pt&mode=extend', 'jenis', 'gym'), '?jenis=gym&mode=extend');
  assert.equal(app.updateQueryString('?tab=extend&filter=pt', 'tab', null), '?filter=pt');
});

test('header hides on downward scroll and returns on upward scroll', () => {
  assert.equal(app.shouldHideHeader(180, 160, false), true);
  assert.equal(app.shouldHideHeader(160, 180, true), false);
  assert.equal(app.shouldHideHeader(40, 100, true), false);
  assert.equal(app.shouldHideHeader(170, 169, true), true);
});
