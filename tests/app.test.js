const test = require('node:test');
const assert = require('node:assert/strict');
const { initializeStore, login, loginMember, guardRoute, guardAdminRoute, logout, updateQueryString, shouldHideHeader } = require('../assets/js/app.js');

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
  const adminUsers = users.filter((user) => user.role === 'admin');

  assert.equal(users.length, 5);
  assert.equal(adminUsers.length, 2);
  assert.equal(members.length, 3);
  assert.equal(promos.length, 1);
});

test('admin route guard allows admins and rejects guests or members', () => {
  assert.equal(guardAdminRoute(null), 'index.html');
  assert.equal(guardAdminRoute({ role: 'member' }), 'index.html');
  assert.equal(guardAdminRoute({ role: 'admin' }), null);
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