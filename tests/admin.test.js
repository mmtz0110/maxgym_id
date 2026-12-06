const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  resolveAdminDestination,
  loginAdmin,
  initAdminLogin,
  buildMemberRecord,
  isValidAdminModule,
  switchAdminModule,
  buildDummyAdminData,
  renderAdminModule,
  createEmployeeQrPayload,
  refreshEmployeeQr,
  buildReceipt,
  printReceipt,
  normalizeAdminRole,
  getAdminModules,
  canAccessAdminModule,
  getDashboardCounts,
  saveEmployeeAttendance,
  saveMemberAttendance,
  decodeAttendancePayload,
  recordScanAction,
  openAdminModal,
  closeAdminModal,
  getQrRecords,
  generateQrForRecord,
  downloadQrArchive,
  buildReport,
} = require('../assets/js/admin.js');

function registerHarnessListener(listeners, type, listener) {
  const previous = listeners.get(type);
  if (!previous) { listeners.set(type, listener); return; }
  listeners.set(type, (event) => {
    const first = previous(event);
    const second = listener(event);
    return first?.then || second?.then ? Promise.all([first, second]) : second ?? first;
  });
}

function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

function createAdminHarness(storage, documentOptions = {}) {
  const listeners = new Map();
  const main = {
    dataset: {},
    addEventListener: (type, listener) => registerHarnessListener(listeners, type, listener),
    querySelector: () => null,
  };
  const document = {
    body: { dataset: { page: 'admin-dashboard' } },
    querySelector: (selector) => selector === '#admin-main' ? main : null,
    querySelectorAll: () => [],
    createElement: documentOptions.createElement || (() => ({ click() {} })),
  };
  const app = {
    getSession: () => ({ role: Object.prototype.hasOwnProperty.call(documentOptions, 'role') ? documentOptions.role : 'admin', id_user: 'USR-004' }),
    guardAdminRoute: () => null,
  };

  require('../assets/js/admin.js').initAdminShell({ document, storage, app });
  return { listeners, main, document };
}

function createModalHarness(storage, role = 'admin') {
  const listeners = new Map();
  const main = {
    dataset: {},
    addEventListener: (type, listener) => registerHarnessListener(listeners, type, listener),
    querySelector: () => null,
  };
  const title = { textContent: '' };
  const fields = { innerHTML: '' };
  const modalListeners = new Map();
  const focusable = { focus() { this.focused = true; } };
  const modal = {
    shown: false,
    hidden: false,
    addEventListener: (type, listener) => modalListeners.set(type, listener),
    querySelector: (selector) => ({
      '[data-admin-modal-title]': title,
      '[data-admin-modal-fields]': fields,
      'input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled)': focusable,
    })[selector] || null,
  };
  const form = {
    dataset: {},
    elements: [],
    reset() { this.wasReset = true; },
    querySelector: () => null,
    addEventListener() {},
  };
  const document = {
    body: { dataset: { page: 'admin-dashboard' } },
    querySelector(selector) {
      if (selector === '#admin-main') return main;
      if (selector === '#admin-record-modal') return modal;
      if (selector === '#admin-record-form') return form;
      if (selector === '[data-admin-modal-title]') return title;
      if (selector === '[data-admin-modal-fields]') return fields;
      return null;
    },
    querySelectorAll: () => [],
  };
  const app = {
    getSession: () => ({ role, id_user: 'USR-004' }),
    guardAdminRoute: () => null,
  };
  require('../assets/js/admin.js').initAdminShell({ document, storage, app });
  return { listeners, main, document, modal, form, title, fields, modalListeners, focusable };
}

test('record module forms are hidden until add action', () => {
  const storage = createStorage();
  const modules = ['employees', 'members', 'products', 'expenses', 'payroll', 'staff'];

  modules.forEach((moduleId) => {
    const html = renderAdminModule(moduleId, { storage });
    assert.match(html, new RegExp(`data-action="open-admin-modal" data-module="${moduleId}"`), moduleId);
    assert.doesNotMatch(html, /<form[^>]*data-admin-form=/, moduleId);
  });
  assert.match(renderAdminModule('employee-attendance', { storage }), /data-action="open-employee-attendance"/);
  assert.match(renderAdminModule('member-attendance', { storage }), /data-action="open-member-attendance"/);
  assert.match(renderAdminModule('cashier', { storage }), /Keranjang dan pembayaran/);
  const settingsHtml = renderAdminModule('settings', { storage });
  assert.match(settingsHtml, /data-admin-form="settings"/);
  assert.doesNotMatch(settingsHtml, /data-action="open-admin-modal"/);
});

test('edit action opens modal with selected record', () => {
  const storage = createStorage();
  storage.setItem('admin_products', JSON.stringify([
    { id: 'PRD-EDIT', name: 'Handuk latihan', category: 'Perlengkapan', price: 35000, stock: 7, status: 'Aktif' },
  ]));
  const { modal, title, fields, modalListeners, focusable } = createModalHarness(storage);
  const previousBootstrap = global.bootstrap;
  global.bootstrap = { Modal: { getOrCreateInstance: () => ({ show: () => { modal.shown = true; }, hide: () => { modal.shown = false; } }) } };

  try {
    assert.equal(openAdminModal('products', 'PRD-EDIT'), true);
    assert.equal(modal.shown, true);
    assert.match(title.textContent, /Ubah/);
    assert.match(fields.innerHTML, /name="name"[^>]*value="Handuk latihan"/);
    assert.match(fields.innerHTML, /required/);
    assert.equal(focusable.focused, true);
    let prevented = false;
    let propagationStopped = false;
    modalListeners.get('keydown')({ key: 'Escape', preventDefault() { prevented = true; }, stopPropagation() { propagationStopped = true; } });
    assert.equal(prevented, true);
    assert.equal(propagationStopped, true);
    assert.equal(modal.shown, true);
    modalListeners.get('shown.bs.modal')();
    assert.equal(modal.shown, false);
    assert.equal(openAdminModal('products', 'PRD-EDIT'), true);
    modalListeners.get('shown.bs.modal')();
    closeAdminModal();
    assert.equal(modal.shown, false);
  } finally {
    if (previousBootstrap === undefined) delete global.bootstrap;
    else global.bootstrap = previousBootstrap;
  }
});

test('modal entry points retain cashier module guards', () => {
  const storage = createStorage();
  const { modal } = createModalHarness(storage, 'kasir');

  assert.equal(openAdminModal('payroll'), false);
  assert.equal(openAdminModal('staff'), false);
  assert.equal(openAdminModal('products'), true);
  assert.equal(modal.classList, undefined);
  assert.equal(closeAdminModal(), true);
});

test('product CRUD modal does not mutate membership tariffs', () => {
  const storage = createStorage();
  storage.setItem('admin_products', JSON.stringify([]));
  storage.setItem('member_gym', JSON.stringify([{ id: 'GYM-1', plan: 'Bulanan' }]));
  storage.setItem('paket_pt', JSON.stringify([{ id: 'PT-1', jenis_paket: 'paket_3' }]));
  const before = ['member_gym', 'paket_pt'].map((key) => storage.getItem(key));
  const { listeners, form, modal } = createModalHarness(storage);
  const previousBootstrap = global.bootstrap;
  global.bootstrap = { Modal: { getOrCreateInstance: () => ({ show: () => { modal.shown = true; }, hide: () => { modal.shown = false; } }) } };

  try {
    assert.equal(openAdminModal('products'), true);
    form.dataset.adminForm = 'products';
    form.elements = [
      { name: 'id', value: '' }, { name: 'name', value: 'Protein shake' },
      { name: 'category', value: 'Nutrisi' }, { name: 'price', value: '22000' },
      { name: 'stock', value: '12' }, { name: 'status', value: 'Aktif' },
    ];
    listeners.get('submit')({
      preventDefault() {},
      target: { closest: (selector) => selector === '[data-admin-form]' ? form : null },
    });
    assert.equal(JSON.parse(storage.getItem('admin_products'))[0].name, 'Protein shake');
    assert.deepEqual(['member_gym', 'paket_pt'].map((key) => storage.getItem(key)), before);
  } finally {
    if (previousBootstrap === undefined) delete global.bootstrap;
    else global.bootstrap = previousBootstrap;
  }
});

test('dashboard keeps existing summary and adds the four operational counts', () => {
  const storage = createStorage();
  storage.setItem('users', JSON.stringify([
    { id_user: 'USR-SA', role: 'super_admin' },
    { id_user: 'USR-CASH', role: 'kasir' },
    { id_user: 'USR-M1', role: 'member' },
    { id_user: 'USR-M2', role: 'member' },
  ]));
  storage.setItem('admin_employees', JSON.stringify([{ id: 'EMP-1' }, { id: 'EMP-2' }]));

  assert.deepEqual(getDashboardCounts(storage), {
    petugas: 2,
    pegawai: 2,
    petugasAbsensi: 1,
    member: 2,
  });

  const html = renderAdminModule('overview', { storage });
  assert.match(html, /Total Member/);
  assert.match(html, /Transaksi Hari Ini/);
  assert.match(html, /Pendapatan Tercatat/);
  assert.match(html, /Ringkasan Operasional/);
  assert.match(html, /<span>Petugas<\/span>/);
  assert.match(html, /<span>Pegawai<\/span>/);
  assert.match(html, /<span>Petugas Absensi<\/span>/);
  assert.match(html, /<span>Member<\/span>/);
});

test('employee attendance captures immutable timestamp and job title', () => {
  const storage = createStorage();
  storage.setItem('admin_employees', JSON.stringify([{ id: 'EMP-1', name: 'Andi', title: 'Pelatih' }]));

  const now = new Date(2026, 11, 6, 8, 27);
  const created = saveEmployeeAttendance({ employeeId: 'EMP-1', status: 'Hadir' }, storage, now);
  assert.equal(created.date, '2026-12-06');
  assert.equal(created.time, '08:27');
  assert.equal(created.checkOutTime, null);

  const edited = saveEmployeeAttendance({ id: created.id, employeeId: 'EMP-1', status: 'Izin' }, storage, new Date(2026, 11, 7, 9, 55));
  assert.equal(edited.date, '2026-12-06');
  assert.equal(edited.time, '08:27');
  assert.equal(edited.status, 'Izin');

  const html = renderAdminModule('employee-attendance', { storage });
  assert.match(html, /Pelatih/);
  assert.match(html, /Tambah Absen/);
});

test('new manual member attendance is forced to Hadir and edits may become Selesai', () => {
  const storage = createStorage();
  const created = saveMemberAttendance({ memberId: 'USR-M1', name: 'Budi', status: 'Selesai' }, storage, new Date(2026, 11, 6, 18, 42));

  assert.equal(created.status, 'Hadir');

  const edited = saveMemberAttendance({ id: created.id, memberId: 'USR-M1', name: 'Budi', status: 'Selesai' }, storage, new Date(2026, 11, 7, 20, 0));
  assert.equal(edited.status, 'Selesai');
  assert.equal(edited.date, '2026-12-06');
  assert.equal(edited.time, '18:42');
});

test('member attendance lookup includes phone in searchable row data', () => {
  const storage = createStorage();
  storage.setItem('users', JSON.stringify([
    { id_user: 'USR-M1', role: 'member', nama_lengkap: 'Budi', no_telepon: '081234567890' },
  ]));

  const html = renderAdminModule('member-attendance', { storage });
  assert.match(html, /data-search="[^"]*081234567890[^"]*"/);
});

test('manual member attendance captures immutable timestamp', () => {
  const storage = createStorage();
  const now = new Date(2026, 11, 6, 18, 42);
  const created = saveMemberAttendance({ memberId: 'USR-M1', name: 'Budi', status: 'Hadir' }, storage, now);

  assert.equal(created.date, '2026-12-06');
  assert.equal(created.time, '18:42');
  assert.equal(created.checkOutTime, null);

  const edited = saveMemberAttendance({ id: created.id, memberId: 'USR-M1', name: 'Budi', status: 'Selesai' }, storage, new Date(2026, 11, 8, 20, 0));
  assert.equal(edited.date, '2026-12-06');
  assert.equal(edited.time, '18:42');
  assert.equal(edited.status, 'Selesai');

  const html = renderAdminModule('member-attendance', { storage });
  assert.match(html, /Tambah Absen/);
  assert.match(html, /Cari member/i);
});

test('scanner rejects unknown QR payloads', () => {
  assert.deepEqual(decodeAttendancePayload('MAXGYM:member:USR-M1'), {
    category: 'member',
    recordId: 'USR-M1',
  });
  for (const payload of [
    '', 'MAXGYM:MEMBER:USR-M1', 'MAXGYM:employee:EMP-1',
    'MAXGYM:member:', 'MAXGYM:member:USR-M1:extra', 'OTHER:member:USR-M1',
  ]) {
    assert.equal(decodeAttendancePayload(payload), null, payload);
  }
});

test('scan records only after explicit action', () => {
  const storage = createStorage();
  storage.setItem('users', JSON.stringify([{ id_user: 'USR-M1', role: 'member', nama_lengkap: 'Budi' }]));
  storage.setItem('admin_member_attendance', JSON.stringify([]));
  const decoded = decodeAttendancePayload('MAXGYM:member:USR-M1');

  assert.equal(storage.getItem('admin_member_attendance'), '[]');
  const result = recordScanAction(decoded, 'check_in', storage, new Date(2026, 11, 6, 8, 27));

  assert.equal(result.ok, true);
  const rows = JSON.parse(storage.getItem('admin_member_attendance'));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].memberId, 'USR-M1');
  assert.equal(rows[0].date, '2026-12-06');
  assert.equal(rows[0].time, '08:27');
  assert.equal(rows[0].status, 'Hadir');
});

test('duplicate or out-of-order scans show an error without adding a row', () => {
  const storage = createStorage();
  storage.setItem('users', JSON.stringify([{ id_user: 'USR-M1', role: 'member', nama_lengkap: 'Budi' }]));
  storage.setItem('admin_member_attendance', JSON.stringify([]));
  const decoded = decodeAttendancePayload('MAXGYM:member:USR-M1');
  const now = new Date(2026, 11, 6, 8, 27);

  const outOfOrder = recordScanAction(decoded, 'check_out', storage, now);
  assert.equal(outOfOrder.ok, false);
  assert.match(outOfOrder.message, /masuk/i);
  assert.deepEqual(JSON.parse(storage.getItem('admin_member_attendance')), []);

  assert.equal(recordScanAction(decoded, 'check_in', storage, now).ok, true);
  const afterCheckIn = storage.getItem('admin_member_attendance');
  const duplicateCheckIn = recordScanAction(decoded, 'check_in', storage, now);
  assert.equal(duplicateCheckIn.ok, false);
  assert.match(duplicateCheckIn.message, /sudah/i);
  assert.equal(storage.getItem('admin_member_attendance'), afterCheckIn);

  assert.equal(recordScanAction(decoded, 'check_out', storage, new Date(2026, 11, 6, 12, 4)).ok, true);
  const afterCheckOut = storage.getItem('admin_member_attendance');
  const duplicateCheckOut = recordScanAction(decoded, 'check_out', storage, new Date(2026, 11, 6, 12, 5));
  assert.equal(duplicateCheckOut.ok, false);
  assert.match(duplicateCheckOut.message, /sudah/i);
  assert.equal(storage.getItem('admin_member_attendance'), afterCheckOut);
  assert.equal(JSON.parse(afterCheckOut)[0].status, 'Selesai');
});

test('penjaga scan attendance stays separate from employee and member records', () => {
  const storage = createStorage();
  storage.setItem('admin_settings', JSON.stringify({ staff: [{ id: 'STF-1', name: 'Sari' }] }));
  storage.setItem('admin_employee_attendance', JSON.stringify([]));
  storage.setItem('admin_member_attendance', JSON.stringify([]));

  const result = recordScanAction(
    decodeAttendancePayload('MAXGYM:penjaga:STF-1'),
    'check_in',
    storage,
    new Date(2026, 11, 6, 7, 0),
  );

  assert.equal(result.ok, true);
  const checkOut = recordScanAction(
    decodeAttendancePayload('MAXGYM:penjaga:STF-1'),
    'check_out',
    storage,
    new Date(2026, 11, 6, 18, 30),
  );
  assert.equal(checkOut.ok, true);
  const [record] = JSON.parse(storage.getItem('admin_scanner_attendance'));
  assert.equal(record.category, 'penjaga');
  assert.equal(record.recordId, 'STF-1');
  assert.equal(record.checkOutTime, '18:30');
  assert.equal(JSON.parse(storage.getItem('admin_employee_attendance')).length, 0);
  assert.equal(JSON.parse(storage.getItem('admin_member_attendance')).length, 0);
});

test('scanner module exposes USB, camera, image, and deliberate action controls', () => {
  const storage = createStorage();
  buildDummyAdminData(storage);
  const attendanceBefore = storage.getItem('admin_member_attendance');
  const html = renderAdminModule('scanner', { storage });

  assert.equal(isValidAdminModule('scanner'), true);
  assert.equal(canAccessAdminModule('kasir', 'scanner'), true);
  assert.match(html, /admin-scanner-grid/);
  assert.match(html, /data-scanner-payload-form/);
  assert.match(html, /data-scanner-camera-select/);
  assert.match(html, /data-scanner-image/);
  assert.match(html, /data-action="scanner-check-in"/);
  assert.match(html, /data-action="scanner-check-out"/);
  assert.equal(storage.getItem('admin_member_attendance'), attendanceBefore);
});

test('pegawai scans write to employee attendance with a separate check-out time', () => {
  const storage = createStorage();
  storage.setItem('admin_employees', JSON.stringify([{ id: 'EMP-1', name: 'Andi' }]));
  storage.setItem('admin_employee_attendance', JSON.stringify([]));
  const decoded = decodeAttendancePayload('MAXGYM:pegawai:EMP-1');

  assert.equal(recordScanAction(decoded, 'check_in', storage, new Date(2026, 11, 6, 8, 0)).ok, true);
  assert.equal(recordScanAction(decoded, 'check_out', storage, new Date(2026, 11, 6, 17, 15)).ok, true);
  const [record] = JSON.parse(storage.getItem('admin_employee_attendance'));
  assert.equal(record.employeeId, 'EMP-1');
  assert.equal(record.category, 'pegawai');
  assert.equal(record.recordId, 'EMP-1');
  assert.equal(record.time, '08:00');
  assert.equal(record.checkOutTime, '17:15');
  assert.equal(storage.getItem('admin_scanner_attendance'), null);
});

test('admin login dispatch rejects member credentials', () => {
  assert.equal(resolveAdminDestination({ role: 'member' }), null);
});

test('admin login dispatch sends admins to dashboard', () => {
  assert.equal(resolveAdminDestination({ role: 'admin' }), 'dashboard.html');
});

test('admin login rejects member sessions and clears them', () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const app = require('../assets/js/app.js');
  app.initializeStore(storage);

  const session = loginAdmin('rizky@maxgym.id', 'rizky123', storage);

  assert.equal(session, null);
  assert.equal(app.getSession(storage), null);
});

test('admin login accepts admin credentials and redirects relative to the login page', () => {
  const storage = createStorage();
  const app = require('../assets/js/app.js');
  app.initializeStore(storage);
  const location = { destinations: [], assign(destination) { this.destinations.push(destination); } };
  const formListeners = new Map();
  const inputs = {
    '#admin-email': { value: 'admin@maxgym.id' },
    '#admin-password': { value: 'admin123' },
    '#admin-login-message': { textContent: '', className: '' },
  };
  const document = {
    querySelector: (selector) => selector === '#admin-login-form'
      ? { addEventListener: (type, listener) => formListeners.set(type, listener) }
      : inputs[selector] || null,
    querySelectorAll: () => [],
  };

  initAdminLogin({ document, storage, app, location });
  formListeners.get('submit')({ preventDefault() {} });

  assert.deepEqual(location.destinations, ['dashboard.html']);
  assert.equal(app.getSession(storage).role, 'super_admin');
});

test('existing admin sessions redirect to dashboard.html relative to the login page', () => {
  const storage = createStorage();
  const app = require('../assets/js/app.js');
  app.initializeStore(storage);
  loginAdmin('admin@maxgym.id', 'admin123', storage);
  const location = { destinations: [], assign(destination) { this.destinations.push(destination); } };

  initAdminLogin({ document: {}, storage, app, location });

  assert.deepEqual(location.destinations, ['dashboard.html']);
});

test('new admin-managed member records wait for approval and edits preserve status', () => {
  const pending = buildMemberRecord({ id_user: 'USR-NEW' }, null);
  const active = buildMemberRecord({ id_user: 'USR-OLD', nama_lengkap: 'Updated name' }, {
    role: 'member',
    status_akun: 'aktif',
    password: 'secret',
    created_at: '2026-01-01T00:00:00.000Z',
  });

  assert.equal(pending.role, 'member');
  assert.equal(pending.status_akun, 'menunggu');
  assert.equal(active.role, 'member');
  assert.equal(active.status_akun, 'aktif');
  assert.equal(active.password, 'secret');
});

test('kasir cannot access restricted admin modules', () => {
  assert.equal(canAccessAdminModule('kasir', 'employees'), false);
  assert.equal(canAccessAdminModule('kasir', 'payroll'), false);
  assert.equal(canAccessAdminModule('kasir', 'staff'), false);
  assert.equal(canAccessAdminModule('kasir', 'dashboard'), true);
  assert.equal(canAccessAdminModule('super_admin', 'employees'), true);
  assert.equal(canAccessAdminModule('super_admin', 'payroll'), true);
  assert.equal(canAccessAdminModule('super_admin', 'staff'), true);
  assert.equal(normalizeAdminRole('kasir'), 'kasir');
  assert.deepEqual(getAdminModules('kasir'), [
    'dashboard', 'employee-attendance', 'member-attendance', 'scanner', 'members',
    'products', 'cashier', 'transactions', 'qr', 'reports', 'expenses', 'settings',
  ]);
});

test('kasir cannot activate restricted modules by direct selection', () => {
  const location = { hash: '' };
  assert.equal(switchAdminModule('employees', { role: 'kasir', location }), false);
  assert.equal(switchAdminModule('payroll', { role: 'kasir', location }), false);
  assert.equal(switchAdminModule('staff', { role: 'kasir', location }), false);
  assert.equal(location.hash, '');
  assert.equal(switchAdminModule('dashboard', { role: 'kasir', location }), true);
  assert.equal(location.hash, 'module=dashboard');
});

test('switchAdminModule denies direct selection without a role', () => {
  const location = { hash: '' };
  assert.equal(switchAdminModule('employees', { location }), false);
  assert.equal(location.hash, '');
});

test('switchAdminModule rejects unknown modules', () => {
  assert.equal(isValidAdminModule('unknown'), false);
});

test('switchAdminModule accepts every declared admin module', () => {
  const modules = [
    'overview', 'employee-attendance', 'member-attendance', 'employees', 'members',
    'products', 'cashier', 'transactions', 'expenses', 'payroll', 'qr',
    'reports', 'staff', 'settings',
  ];
  modules.forEach((moduleId) => assert.equal(isValidAdminModule(moduleId), true));
  assert.equal(switchAdminModule('unknown'), false);
});

test('full-width admin layout CSS includes no shell max-width', () => {
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/admin.css'), 'utf8');
  assert.match(css, /width:\s*100%/);
  assert.doesNotMatch(css, /max-width:\s*(480|960)px/i);
});

test('collapsed admin sidebar is hidden and restored with the menu state', () => {
  const attributes = new Map();
  const listeners = new Map();
  const classes = new Set();
  const sidebar = {
    classList: {
      contains: (name) => classes.has(name),
      toggle: (name, force) => {
        if (force) classes.add(name);
        else classes.delete(name);
      },
    },
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
  };
  const menuButton = {
    addEventListener: (name, listener) => listeners.set(name, listener),
    setAttribute: (name, value) => attributes.set(name, value),
  };
  const document = {
    querySelector: (selector) => ({
      '[data-admin-menu]': menuButton,
      '[data-admin-sidebar]': sidebar,
      '[data-admin-module-title]': null,
      '[data-admin-name]': null,
    })[selector] || null,
    querySelectorAll: () => [],
  };
  let breakpointListener;
  const mediaQuery = {
    matches: true,
    addEventListener: (_name, listener) => { breakpointListener = listener; },
  };

  const initialized = require('../assets/js/admin.js').initAdminShell({
    document,
    storage: {},
    app: {
      getSession: () => ({ role: 'admin' }),
      guardAdminRoute: () => null,
    },
    matchMedia: () => mediaQuery,
  });

  assert.equal(initialized, true);
  assert.equal(attributes.get('aria-hidden'), 'true');
  assert.equal(sidebar.inert, true);
  assert.equal(attributes.has('inert'), true);

  listeners.get('click')();
  assert.equal(classes.has('is-open'), true);
  assert.equal(attributes.get('aria-hidden'), 'false');
  assert.equal(sidebar.inert, false);
  assert.equal(attributes.has('inert'), false);
  assert.equal(attributes.get('aria-expanded'), 'true');

  mediaQuery.matches = false;
  breakpointListener();
  assert.equal(classes.has('is-open'), false);
  assert.equal(attributes.get('aria-hidden'), 'false');
  assert.equal(sidebar.inert, false);
  assert.equal(attributes.get('aria-expanded'), 'false');
});

test('admin sidebar CSS hides it while collapsed and shows it when open', () => {
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/admin.css'), 'utf8');
  assert.match(css, /@media \(max-width: 1023px\)[\s\S]*?\.admin-sidebar\s*\{[^}]*visibility:\s*hidden/);
  assert.match(css, /\.admin-sidebar\.is-open\s*\{[^}]*visibility:\s*visible/);
});

test('desktop auth shell has no rounded corners', () => {
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/style.css'), 'utf8');
  assert.match(css, /@media \(min-width: 1024px\)[\s\S]*?\.app-shell--auth\s*\{[^}]*border-radius:\s*0/);
});

test('buildDummyAdminData seeds employee and member attendance tables', () => {
  const storage = createStorage();
  const data = buildDummyAdminData(storage);

  assert.equal(data.employees.length >= 4, true);
  assert.equal(data.memberAttendance.length >= 4, true);
  for (const key of [
    'admin_employees', 'admin_member_attendance', 'admin_products', 'admin_expenses',
    'admin_payroll', 'admin_transactions', 'admin_settings',
  ]) {
    assert.notEqual(storage.getItem(key), null, `${key} should be seeded`);
  }
});

test('employee QR payload follows Task 4 lowercase categories', () => {
  const employee = { id: 'EMP-TEST', name: 'Demo Employee' };
  assert.equal(createEmployeeQrPayload(employee), 'MAXGYM:pegawai:EMP-TEST');
  assert.equal(createEmployeeQrPayload(employee), 'MAXGYM:pegawai:EMP-TEST');
});

test('refreshEmployeeQr preserves stable lowercase payload for unchanged employee', () => {
  const storage = createStorage();
  storage.setItem('session', JSON.stringify({ id_user: 'USR-004', role: 'super_admin' }));
  storage.setItem('admin_employees', JSON.stringify([{ id: 'EMP-TEST', name: 'Demo Employee' }]));

  const first = refreshEmployeeQr('EMP-TEST', storage);
  const second = refreshEmployeeQr('EMP-TEST', storage);
  const employee = JSON.parse(storage.getItem('admin_employees'))[0];

  assert.equal(second, 'MAXGYM:pegawai:EMP-TEST');
  assert.equal(first, second);
  assert.equal(employee.qrPayload, second);
  assert.equal(Object.hasOwn(employee, 'qrRefreshedAt'), false);
  assert.equal(refreshEmployeeQr('missing', storage), null);
});

test('receipt builder rejects unknown transactions', () => {
  assert.equal(buildReceipt('missing'), null);
});

test('receipt builder includes total and payment method', () => {
  const receipt = buildReceipt({
    id: 'SALE-1',
    code: 'SALE-20261206',
    total: 200000,
    method: 'Tunai',
    items: [{ name: 'Paket latihan', quantity: 1, price: 200000 }],
  });

  assert.match(receipt, /Rp200\.000/);
  assert.match(receipt, /Tunai|Transfer|Kartu/);
  assert.match(receipt, /Paket latihan/);
});

test('printReceipt mounts the receipt before calling window.print', () => {
  const storage = createStorage();
  storage.setItem('admin_transactions', JSON.stringify([{
    id: 'SALE-1',
    total: 200000,
    method: 'Transfer',
    items: [{ name: 'Paket latihan', quantity: 1, price: 200000 }],
  }]));
  const children = [];
  const receiptElement = {
    className: 'admin-print-receipt',
    remove() {
      const index = children.indexOf(this);
      if (index >= 0) children.splice(index, 1);
    },
  };
  const document = {
    body: { appendChild: (element) => children.push(element) },
    querySelector: () => null,
    createElement: () => ({
      set innerHTML(markup) { this.markup = markup; },
      get firstElementChild() {
        receiptElement.innerHTML = this.markup;
        return receiptElement;
      },
    }),
  };
  let printCalls = 0;

  printReceipt('SALE-1', storage, {
    document,
    print() {
      printCalls += 1;
      assert.equal(children.includes(receiptElement), true);
      assert.match(receiptElement.innerHTML, /Rp200\.000/);
    },
  });

  assert.equal(printCalls, 1);
  assert.deepEqual(children, []);
});

test('print CSS hides app chrome and exposes only the receipt', () => {
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/admin.css'), 'utf8');
  assert.match(css, /@media print[\s\S]*?body \* \{[^}]*visibility:\s*hidden/);
  assert.match(css, /\.admin-print-receipt,\s*\.admin-print-receipt \* \{[^}]*visibility:\s*visible/);
});

test('member attendance view remains searchable and has table actions', () => {
  const storage = createStorage();
  const data = buildDummyAdminData(storage);
  const snapshot = JSON.stringify(data.memberAttendance);
  const html = renderAdminModule('member-attendance', { storage });

  assert.match(html, /data-member-attendance-search/);
  assert.match(html, /data-action="edit-member-attendance"/);
  assert.equal(storage.getItem('admin_member_attendance'), snapshot);
});

test('approved registration queue remains sourced from the existing users API', () => {
  const storage = createStorage();
  const app = require('../assets/js/app.js');
  app.initializeStore(storage);
  const member = app.registerUser({
    nama_lengkap: 'Demo Queue Member',
    tanggal_lahir: '2001-04-12',
    no_telepon: '081200000099',
    email: 'queue@maxgym.id',
    password: 'queue123',
  }, storage);

  const html = renderAdminModule('members', { storage });

  assert.match(html, new RegExp(member.id_user));
  assert.match(html, /data-action="approve-registration"/);
  assert.match(html, /data-action="reject-registration"/);
});

test('member profile editing preserves approval status and generic add cannot create an account', () => {
  const storage = createStorage();
  const app = require('../assets/js/app.js');
  app.initializeStore(storage);
  const users = JSON.parse(storage.getItem('users'));
  const member = users.find((user) => user.role === 'member');
  member.status_akun = 'menunggu';
  storage.setItem('users', JSON.stringify(users));

  const html = renderAdminModule('members', { storage });
  assert.doesNotMatch(html, /name="status_akun"/);

  const { listeners } = createAdminHarness(storage);
  const form = {
    dataset: { adminForm: 'members' },
    elements: [
      { name: 'id', value: member.id_user },
      { name: 'nama_lengkap', value: member.nama_lengkap },
      { name: 'email', value: member.email },
      { name: 'no_telepon', value: member.no_telepon },
      { name: 'alamat', value: member.alamat },
      { name: 'status_akun', value: 'aktif' },
    ],
    closest: () => form,
  };
  listeners.get('submit')({ target: form, preventDefault() {} });

  const savedMember = JSON.parse(storage.getItem('users')).find((user) => user.id_user === member.id_user);
  assert.equal(savedMember.status_akun, 'menunggu');

  form.elements[0].value = '';
  form.elements[1].value = 'New CRUD Member';
  form.elements[2].value = 'new-crud-member@maxgym.id';
  listeners.get('submit')({ target: form, preventDefault() {} });
  const genericCreatedMember = JSON.parse(storage.getItem('users'))
    .find((user) => user.email === 'new-crud-member@maxgym.id');
  assert.equal(genericCreatedMember, undefined);
  assert.equal(JSON.parse(storage.getItem('users')).some((user) => user.password === 'member123'), false);
});

test('report CSV rows are separated by actual newline characters', async () => {
  const storage = createStorage();
  const { listeners } = createAdminHarness(storage);
  const container = { querySelector: () => null };
  const target = {
    dataset: { action: 'export-report' },
    closest: (selector) => selector === '[data-admin-content]' ? container : target,
  };
  let exportedBlob;
  const originalCreateObjectURL = URL.createObjectURL;
  URL.createObjectURL = (blob) => {
    exportedBlob = blob;
    return 'blob:report';
  };

  try {
    listeners.get('click')({ target });
    const csv = await exportedBlob.text();
    assert.match(csv, /"Bagian","Nilai"\n/);
    assert.doesNotMatch(csv, /\\n/);
  } finally {
    URL.createObjectURL = originalCreateObjectURL;
  }
});

test('member module exposes cashier account creation modal and preserves pending queue', () => {
  const storage = createStorage();
  const app = require('../assets/js/app.js');
  app.initializeStore(storage);
  app.registerUser({
    nama_lengkap: 'Pending Tetap', tanggal_lahir: '2000-01-01', email: 'pending-tetap@maxgym.id', no_telepon: '0812', password: 'pending123',
  }, storage);

  const html = renderAdminModule('members', { storage });
  assert.match(html, /data-action="open-admin-modal" data-module="members">Tambah Member/);
  const dashboardHtml = fs.readFileSync(path.join(__dirname, '../admin/dashboard.html'), 'utf8');
  assert.match(dashboardHtml, /create-member-form/);
  assert.match(html, /data-action="approve-registration"/);
  assert.equal(JSON.parse(storage.getItem('users')).filter((user) => user.status_akun === 'menunggu').length, 1);
});

test('cashier creation handler creates active member and does not alter member_gym', () => {
  const storage = createStorage();
  const app = require('../assets/js/app.js');
  app.initializeStore(storage);
  const memberGym = storage.getItem('member_gym');
  const member = app.createMemberByCashier({
    nama_lengkap: 'Member Kasir', email: 'member-kasir@maxgym.id', no_telepon: '08127770000', password: 'kasir123',
  }, { role: 'kasir', id_user: 'USR-005' }, storage);

  assert.equal(member.status_akun, 'aktif');
  assert.equal(app.loginMember(member.email, 'kasir123', storage)?.role, 'member');
  assert.equal(storage.getItem('member_gym'), memberGym);
});


test('cashier member creation success remains visible after modal closes', () => {
  const storage = createStorage();
  const app = require('../assets/js/app.js');
  app.initializeStore(storage);
  const formListeners = new Map();
  const mainListeners = new Map();
  const modal = { hidden: false };
  const notice = { hidden: true, className: 'admin-notice', textContent: '' };
  const fields = [
    { name: 'nama_lengkap', value: 'Modal Member' },
    { name: 'email', value: 'modal-member@maxgym.id' },
    { name: 'no_telepon', value: '08128880000' },
    { name: 'password', value: 'secure123' },
    { name: 'alamat', value: 'Bandung' },
  ];
  const form = {
    dataset: {},
    elements: fields,
    addEventListener: (type, listener) => formListeners.set(type, listener),
    reset() { this.wasReset = true; },
  };
  const main = {
    dataset: {},
    addEventListener: (type, listener) => mainListeners.set(type, listener),
    querySelector: () => null,
  };
  const closeButton = { click() { modal.hidden = true; } };
  const document = {
    body: { dataset: { page: 'admin-dashboard' } },
    querySelector(selector) {
      if (selector === '#admin-main') return main;
      if (selector === '#create-member-form') return form;
      if (selector === '#admin-global-notice') return notice;
      if (selector === '#create-member-modal [data-bs-dismiss="modal"]') return closeButton;
      return null;
    },
    querySelectorAll: () => [],
  };

  require('../assets/js/admin.js').initAdminShell({
    document,
    storage,
    app: { ...app, getSession: () => ({ role: 'kasir', id_user: 'USR-005' }), guardAdminRoute: () => null },
  });
  formListeners.get('submit')({ preventDefault() {} });

  assert.equal(modal.hidden, true);
  assert.equal(notice.hidden, false);
  assert.match(notice.className, /success/);
  assert.match(notice.textContent, /berhasil didaftarkan/);
  assert.equal(form.wasReset, true);
  assert.equal(app.loginMember('modal-member@maxgym.id', 'secure123', storage)?.role, 'member');
});

test('QR identity persists across initialization until explicitly deleted', () => {
  const storage = createStorage();
  const employee = buildDummyAdminData(storage).employees[0];
  storage.setItem('session', JSON.stringify({ id_user: 'USR-004', role: 'super_admin' }));
  const first = generateQrForRecord('Pegawai', employee.id, storage);

  assert.equal(first.payload, `MAXGYM:pegawai:${employee.id}`);
  buildDummyAdminData(storage);
  assert.deepEqual(getQrRecords('Pegawai', storage).find((record) => record.recordId === employee.id), first);
  assert.deepEqual(generateQrForRecord('Pegawai', employee.id, storage), first);

  const remaining = getQrRecords('Pegawai', storage).filter((record) => record.recordId !== employee.id);
  storage.setItem('admin_qr_records', JSON.stringify(remaining));
  assert.equal(getQrRecords('Pegawai', storage).some((record) => record.recordId === employee.id), false);
  const replacement = generateQrForRecord('Pegawai', employee.id, storage);
  assert.notEqual(replacement.id, first.id);
  assert.equal(replacement.payload, first.payload);
});

test('QR download archive includes selected category', async () => {
  const storage = createStorage();
  const { employees } = buildDummyAdminData(storage);
  storage.setItem('session', JSON.stringify({ id_user: 'USR-004', role: 'super_admin' }));
  generateQrForRecord('Pegawai', employees[0].id, storage);
  const memberId = JSON.parse(storage.getItem('users')).find((user) => user.role === 'member').id_user;
  generateQrForRecord('Member', memberId, storage);
  const previousZip = globalThis.JSZip;
  const previousQrCode = globalThis.QRCode;
  const previousDocument = globalThis.document;
  const previousCreateObjectURL = globalThis.URL.createObjectURL;
  const previousRevokeObjectURL = globalThis.URL.revokeObjectURL;
  const previousSetTimeout = globalThis.setTimeout;
  const files = [];
  const revocations = [];
  const deferred = [];
  let clicked = false;
  globalThis.JSZip = class {
    file(name, contents) { files.push({ name, contents }); }
    async generateAsync() { return new Blob(['archive']); }
  };
  globalThis.QRCode = class {
    constructor(element, { text }) {
      element.canvas = { toDataURL: () => `data:image/png;base64,${Buffer.from(text).toString('base64')}` };
    }
  };
  globalThis.QRCode.CorrectLevel = { M: 0 };
  globalThis.document = {
    createElement(tag) {
      if (tag === 'div') return { querySelector(selector) { return selector === 'canvas' ? this.canvas : null; } };
      return { click() { clicked = true; }, remove() {} };
    },
    body: { appendChild() {} },
  };
  globalThis.URL.createObjectURL = () => 'blob:qr-archive';
  globalThis.URL.revokeObjectURL = (url) => revocations.push(url);
  globalThis.setTimeout = (callback, delay) => { deferred.push({ callback, delay }); return deferred.length; };

  try {
    await downloadQrArchive('Pegawai', storage);
    assert.deepEqual(revocations, []);
    assert.ok(deferred[0]?.delay >= 1000);
    deferred[0]?.callback();
    assert.deepEqual(revocations, ['blob:qr-archive']);
  } finally {
    globalThis.JSZip = previousZip;
    globalThis.QRCode = previousQrCode;
    globalThis.document = previousDocument;
    globalThis.URL.createObjectURL = previousCreateObjectURL;
    globalThis.URL.revokeObjectURL = previousRevokeObjectURL;
    globalThis.setTimeout = previousSetTimeout;
  }

  assert.equal(clicked, true);
  assert.ok(files.length > 0);
  assert.ok(files.every(({ name }) => name.startsWith('pegawai/')));
  assert.ok(files.some(({ contents }) => String(contents).includes(`MAXGYM:pegawai:${employees[0].id}`)));
});

test('report cards expose all nine report types', () => {
  const storage = createStorage();
  const html = renderAdminModule('reports', { storage });
  const reports = [
    ['absen-pegawai', 'Laporan Absen Pegawai'],
    ['absen-member', 'Laporan Absen Member'],
    ['absen-member-pt', 'Laporan Absen Member PT'],
    ['data-pegawai', 'Laporan Data Pegawai'],
    ['data-member', 'Laporan Data Member'],
    ['transaksi', 'Laporan Transaksi'],
    ['keuangan', 'Laporan Keuangan'],
    ['keseluruhan', 'Laporan Keseluruhan'],
    ['pencairan-akhir', 'Laporan Pencairan - Laporan Akhir'],
  ];

  reports.forEach(([type, label]) => {
    assert.match(html, new RegExp(`data-report-card="${type}"`));
    assert.ok(html.includes(label), label);
    assert.match(html, new RegExp(`data-report-date="${type}"`));
    assert.match(html, new RegExp(`data-action="report-pdf" data-report-type="${type}"`));
    assert.match(html, new RegExp(`data-action="report-doc" data-report-type="${type}"`));
    assert.equal(buildReport(type, { date: '2026-12-06' }, storage).title, label);
  });
});

test('gym settings appear in public and admin footers', () => {
  const app = require('../assets/js/app.js');
  const storage = createStorage();
  const settings = {
    gymName: 'MaxGym Test Hall',
    address: 'Jl. Contoh 10',
    phone: '08000000000',
    email: 'info@maxgym.test',
    openingHours: '07.00-21.00',
  };
  storage.setItem('admin_settings', JSON.stringify(settings));
  const defaults = app.getGymSettings(createStorage());
  assert.equal(defaults.address, 'Jl. Merdeka No. 18, Bandung');
  assert.equal(defaults.phone, '022-7000-0000');
  assert.equal(defaults.openingHours, '06:00–22:00');
  const footer = { innerHTML: '', dataset: {} };
  const unrelatedFooter = { innerHTML: 'Unmanaged footer', dataset: {} };
  app.renderGymFooters({ document: { querySelectorAll: (selector) => selector === 'footer[data-gym-footer]' ? [footer] : [] }, storage });

  assert.deepEqual(app.getGymSettings(storage), settings);
  const settingsForm = renderAdminModule('settings', { storage, role: 'admin' });
  const emailField = settingsForm.match(/<input[^>]*name="email"[^>]*>/)?.[0] || '';
  assert.notEqual(emailField, '');
  assert.doesNotMatch(emailField, /\brequired\b/);
  assert.match(footer.innerHTML, /MaxGym Test Hall/);
  assert.match(footer.innerHTML, /Jl\. Contoh 10/);
  assert.match(footer.innerHTML, /08000000000/);
  assert.match(footer.innerHTML, /info@maxgym\.test/);
  assert.match(footer.innerHTML, /07\.00-21\.00/);
  assert.equal(unrelatedFooter.innerHTML, 'Unmanaged footer');
  ['index.html', 'dashboard.html', 'layanan.html', 'riwayat.html', 'profil.html', 'admin/index.html', 'admin/dashboard.html']
    .forEach((page) => assert.match(fs.readFileSync(path.join(__dirname, '..', page), 'utf8'), /<footer class="app-footer-note[^>]*data-gym-footer/));
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'layanan.html'), 'utf8'), /<footer class="app-footer-note" data-gym-footer role="contentinfo">Bukti pembayaran hanya disimpan sebagai simulasi di browser ini\.<\/footer>/);
});

test('manual Pencairan-Akhir rows are included in both report datasets', () => {
  const storage = createStorage();
  storage.setItem('admin_report_pencairan_akhir', JSON.stringify([{
    id: 'PCA-1', date: '2026-12-06', name: 'Penerima contoh', amount: 125000,
  }]));

  const finalReport = buildReport('pencairan-akhir', { date: '2026-12-06' }, storage);
  const overallReport = buildReport('keseluruhan', { date: '2026-12-06' }, storage);
  assert.equal(finalReport.rows.length, 1);
  assert.match(finalReport.rows[0].join(' '), /Penerima contoh/);
  assert.match(finalReport.rows[0].join(' '), /125\.000/);
  assert.ok(overallReport.rows.some((row) => row.includes('Penerima contoh')));
});

test('cashier cannot render staff-account or payroll configuration', () => {
  const storage = createStorage();
  assert.equal(renderAdminModule('staff', { storage, role: 'kasir' }), '');
  assert.equal(renderAdminModule('payroll', { storage, role: 'kasir' }), '');
});

test('QR archive and report failures are shown as errors', async () => {
  const storage = createStorage();
  const { listeners } = createAdminHarness(storage);
  const previousZip = globalThis.JSZip;
  const qrNotice = { hidden: true, textContent: '', className: '', setAttribute(name, value) { this[name] = value; } };
  const reportNotice = { hidden: true, textContent: '', className: '', setAttribute(name, value) { this[name] = value; } };
  const qrCard = { querySelector: () => qrNotice };
  const reportCard = {
    querySelector(selector) {
      if (selector === '[data-report-notice]') return reportNotice;
      if (selector === '[data-report-date="data-member"]') return { value: '2026-12-06' };
      return null;
    },
  };
  const makeTarget = (action, card, extra = {}) => ({
    dataset: { action, ...extra },
    closest(selector) {
      if (selector === '[data-action]') return this;
      if (selector === '[data-admin-content]') return card;
      if (selector === '[data-qr-category]' || selector === '[data-report-card]') return card;
      return null;
    },
  });

  delete globalThis.JSZip;
  try {
    await listeners.get('click')({ target: makeTarget('download-qr-archive', qrCard, { category: 'Pegawai' }) });
    await listeners.get('click')({ target: makeTarget('report-pdf', reportCard, { reportType: 'data-member' }) });
  } finally {
    globalThis.JSZip = previousZip;
  }

  assert.equal(qrNotice.hidden, false);
  assert.match(qrNotice.textContent, /Pustaka ZIP tidak tersedia/);
  assert.equal(qrNotice.role, 'alert');
  assert.doesNotMatch(qrNotice.textContent, /berhasil/i);
  assert.equal(reportNotice.hidden, false);
  assert.match(reportNotice.textContent, /Jendela laporan tidak dapat dibuka/);
  assert.equal(reportNotice.role, 'alert');
  assert.doesNotMatch(reportNotice.textContent, /berhasil/i);
});


test('Kasir can manage Penjaga QR while unauthorized and missing roles are denied', async () => {
  const cashierStorage = createStorage();
  buildDummyAdminData(cashierStorage);
  cashierStorage.setItem('session', JSON.stringify({ id_user: 'USR-005', role: 'kasir' }));
  const penjaga = getQrRecords('Penjaga', cashierStorage);
  assert.ok(penjaga.length > 0);
  assert.match(renderAdminModule('qr', { storage: cashierStorage, role: 'kasir' }), /QR Penjaga/);
  assert.equal(generateQrForRecord('Penjaga', penjaga[0].recordId, cashierStorage).payload, penjaga[0].payload);

  const pendingRecords = getQrRecords('Penjaga', cashierStorage).slice(1);
  cashierStorage.setItem('admin_qr_records', JSON.stringify([
    ...pendingRecords,
    ...getQrRecords('Pegawai', cashierStorage),
    ...getQrRecords('Member', cashierStorage),
  ]));
  const cashierHarness = createAdminHarness(cashierStorage, { role: 'kasir' });
  await cashierHarness.listeners.get('click')({
    target: { dataset: { action: 'generate-qr-record', category: 'penjaga', id: penjaga[0].recordId }, closest(selector) { return selector === '[data-action]' ? this : null; } },
  });
  assert.ok(getQrRecords('Penjaga', cashierStorage).some((record) => record.recordId === penjaga[0].recordId));

  const memberStorage = createStorage();
  buildDummyAdminData(memberStorage);
  memberStorage.setItem('session', JSON.stringify({ id_user: 'USR-001', role: 'member' }));
  assert.throws(() => getQrRecords('Penjaga', memberStorage), /Akses modul QR ditolak/);
  assert.throws(() => generateQrForRecord('Pegawai', 'EMP-001', memberStorage), /Akses modul QR ditolak/);

  const beforeDeniedAction = getQrRecords('Penjaga', cashierStorage).length;
  const memberHarness = createAdminHarness(memberStorage, { role: 'member' });
  memberHarness.listeners.get('click')({
    target: { dataset: { action: 'generate-qr-record', category: 'penjaga', id: penjaga[0].recordId }, closest(selector) { return selector === '[data-action]' ? this : null; } },
  });
  assert.equal(getQrRecords('Penjaga', cashierStorage).length, beforeDeniedAction);

  const guestStorage = createStorage();
  assert.throws(() => getQrRecords('Pegawai', guestStorage), /Akses modul QR ditolak/);
  assert.throws(() => generateQrForRecord('Pegawai', 'EMP-001', guestStorage), /Akses modul QR ditolak/);
  await assert.rejects(downloadQrArchive('Pegawai', guestStorage), /Akses modul QR ditolak/);
});

test('DOC report download defers object URL revocation', async () => {
  const storage = createStorage();
  const { listeners, document } = createAdminHarness(storage);
  const previousDocument = globalThis.document;
  const previousCreateObjectURL = globalThis.URL.createObjectURL;
  const previousRevokeObjectURL = globalThis.URL.revokeObjectURL;
  const previousSetTimeout = globalThis.setTimeout;
  const revocations = [];
  const deferred = [];
  let clicked = false;
  const link = { click() { clicked = true; }, remove() {} };
  document.body = { appendChild() {} };
  document.createElement = () => link;
  globalThis.document = document;
  globalThis.URL.createObjectURL = () => 'blob:report-doc';
  globalThis.URL.revokeObjectURL = (url) => revocations.push(url);
  globalThis.setTimeout = (callback, delay) => { deferred.push({ callback, delay }); return deferred.length; };
  const card = { querySelector: () => ({ value: '2026-12-06' }) };
  const target = {
    dataset: { action: 'report-doc', reportType: 'data-member' },
    closest(selector) {
      if (selector === '[data-action]') return this;
      if (selector === '[data-report-card]') return card;
      return null;
    },
  };

  try {
    await listeners.get('click')({ target });
    assert.equal(clicked, true);
    assert.deepEqual(revocations, []);
    assert.ok(deferred[0]?.delay >= 1000);
    deferred[0]?.callback();
    assert.deepEqual(revocations, ['blob:report-doc']);
  } finally {
    globalThis.document = previousDocument;
    globalThis.URL.createObjectURL = previousCreateObjectURL;
    globalThis.URL.revokeObjectURL = previousRevokeObjectURL;
    globalThis.setTimeout = previousSetTimeout;
  }
});
