const test = require('node:test');
const assert = require('node:assert/strict');
const { initializeStore, login, loginMember, getSession, guardRoute, guardAdminRoute, normalizeAdminRole, getAdminModules, canAccessAdminModule, logout, updateQueryString, shouldHideHeader } = require('../assets/js/app.js');

function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test('store seeds five accounts with two admin users', () => {
  const storage = createStorage();
  initializeStore(storage);

  const users = JSON.parse(storage.getItem('users'));
  const members = JSON.parse(storage.getItem('member_gym'));
  const promos = JSON.parse(storage.getItem('promo'));
  const adminUsers = users.filter((user) => ['super_admin', 'kasir'].includes(user.role));

  assert.equal(users.length, 5);
  assert.equal(users.filter((user) => user.role === 'super_admin').length, 1);
  assert.equal(users.filter((user) => user.role === 'kasir').length, 1);
  assert.equal(adminUsers.length, 2);
  assert.equal(members.length, 3);
  assert.equal(promos.length, 1);
});

test('migrates demo roles idempotently', () => {
  const storage = createStorage();
  storage.setItem('users', JSON.stringify([
    { id_user: 'USR-004', email: 'old-admin@example.id', role: 'admin' },
    { id_user: 'USR-005', email: 'old-kasir@example.id', role: 'admin' },
    { id_user: 'USR-999', email: 'custom@maxgym.id', role: 'manager' },
  ]));

  initializeStore(storage);

  let users = JSON.parse(storage.getItem('users'));
  assert.equal(users.find((user) => user.id_user === 'USR-004').role, 'super_admin');
  assert.equal(users.find((user) => user.id_user === 'USR-005').role, 'kasir');
  assert.equal(users.find((user) => user.id_user === 'USR-999').role, 'manager');

  initializeStore(storage);
  users = JSON.parse(storage.getItem('users'));
  assert.equal(users.find((user) => user.id_user === 'USR-004').role, 'super_admin');
  assert.equal(users.find((user) => user.id_user === 'USR-005').role, 'kasir');

  assert.equal(normalizeAdminRole('super_admin'), 'super_admin');
  assert.equal(normalizeAdminRole('kasir'), 'kasir');
  assert.equal(normalizeAdminRole('admin'), 'super_admin');
  assert.equal(normalizeAdminRole('member'), null);
});

test('getSession refreshes migrated cashier role for a legacy admin session', () => {
  const storage = createStorage();
  initializeStore(storage);
  storage.setItem('session', JSON.stringify({
    id_user: 'USR-005',
    role: 'admin',
    nama_lengkap: 'Kasir MaxGym',
  }));

  const session = getSession(storage);

  assert.equal(session.role, 'kasir');
  assert.equal(JSON.parse(storage.getItem('session')).role, 'kasir');
  assert.equal(canAccessAdminModule(session.role, 'employees'), false);
  assert.equal(canAccessAdminModule(session.role, 'dashboard'), true);
});

test('admin route guard allows admins and rejects guests or members', () => {
  assert.equal(guardAdminRoute(null), 'index.html');
  assert.equal(guardAdminRoute({ role: 'member' }), 'index.html');
  assert.equal(guardAdminRoute({ role: 'admin' }), null);
  assert.equal(guardAdminRoute({ role: 'super_admin' }), null);
  assert.equal(guardAdminRoute({ role: 'kasir' }), null);
});

test('member guard does not redirect the private admin login or dashboard', () => {
  const storage = createStorage();
  initializeStore(storage);

  assert.equal(guardRoute('admin-login', storage), null);
  assert.equal(guardRoute('admin-dashboard', storage), null);
});

test('login stores the authenticated member session', () => {
  const storage = createStorage();
  initializeStore(storage);

  const user = login('rizky@maxgym.id', 'rizky123', storage);

  assert.equal(user.role, 'member');
  assert.equal(JSON.parse(storage.getItem('session')).id_user, user.id_user);
});

test('public member login rejects admin credentials and clears the session', () => {
  const storage = createStorage();
  initializeStore(storage);

  assert.equal(loginMember('admin@maxgym.id', 'admin123', storage), null);
  assert.equal(storage.getItem('session'), null);
});

test('route guard rejects guests and members from the admin panel', () => {
  const storage = createStorage();
  initializeStore(storage);

  assert.equal(guardRoute('dashboard', storage), 'index.html');
  login('rizky@maxgym.id', 'rizky123', storage);
  assert.equal(guardRoute('admin', storage), 'dashboard.html');
});

test('logout clears the current session', () => {
  const storage = createStorage();
  initializeStore(storage);
  login('admin@maxgym.id', 'admin123', storage);

  logout(storage);

  assert.equal(storage.getItem('session'), null);
});

test('query state updates one value while preserving the other page state', () => {
  assert.equal(updateQueryString('?jenis=pt&mode=extend', 'jenis', 'gym'), '?jenis=gym&mode=extend');
  assert.equal(updateQueryString('?tab=extend&filter=pt', 'tab', null), '?filter=pt');
});

test('header hides on downward scroll and returns on upward scroll', () => {
  assert.equal(shouldHideHeader(180, 160, false), true);
  assert.equal(shouldHideHeader(160, 180, true), false);
  assert.equal(shouldHideHeader(40, 100, true), false);
  assert.equal(shouldHideHeader(170, 169, true), true);
});
test('cashier-created member is active, login-enabled, and has no gym record', () => {
  const storage = createStorage();
  const app = require('../assets/js/app.js');
  app.initializeStore(storage);

  const memberGym = JSON.parse(storage.getItem('member_gym'));
  const member = app.createMemberByCashier({
    nama_lengkap: 'Kasir Member Baru',
    email: 'kasir-member@maxgym.id',
    no_telepon: '081299990001',
    alamat: 'Bandung',
    password: 'member123',
  }, { role: 'kasir', id_user: 'USR-005' }, storage);

  assert.equal(member.role, 'member');
  assert.equal(member.status_akun, 'aktif');
  assert.equal(app.loginMember(member.email, 'member123', storage)?.role, 'member');
  assert.deepEqual(JSON.parse(storage.getItem('member_gym')), memberGym);
  assert.equal(JSON.parse(storage.getItem('users')).find((user) => user.id_user === member.id_user).status_akun, 'aktif');
});

test('cashier member creation rejects unauthorized roles and duplicate email', () => {
  const storage = createStorage();
  const app = require('../assets/js/app.js');
  app.initializeStore(storage);

  assert.throws(() => app.createMemberByCashier({
    nama_lengkap: 'Unauthorized', email: 'unauthorized@maxgym.id', no_telepon: '0812', password: 'member123',
  }, { role: 'member' }, storage), /Akses kasir diperlukan/);
  assert.throws(() => app.createMemberByCashier({
    nama_lengkap: 'Duplikat', email: 'RIZKY@MAXGYM.ID', no_telepon: '0812', password: 'member123',
  }, { role: 'kasir' }, storage), /Email sudah terdaftar/);
});

test('public login HTML renders login only without registration', () => {
  const fs = require('node:fs');
  const html = fs.readFileSync(require('node:path').join(__dirname, '../index.html'), 'utf8');
  assert.doesNotMatch(html, /register-panel|tab-register|register-form|data-auth-tab="register"/);
  assert.match(html, /id="login-form"/);
});
