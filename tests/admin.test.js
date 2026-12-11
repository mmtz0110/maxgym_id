const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseMemberCsv } = require('../assets/js/member-import.js');
require('../assets/js/admin-theme.js');
const {
  resolveAdminDestination,
  loginAdmin,
  initAdminLogin,
  isValidAdminModule,
  switchAdminModule,
  renderAdminModule,
  createEmployeeQrPayload,
  buildReceipt,
  printReceipt,
  normalizeAdminRole,
  getAdminModules,
  canAccessAdminModule,
  getDashboardCounts,
  enumerateAttendanceCameras,
  startAttendanceCamera,
  stopActiveAttendanceCamera,
  saveEmployeeAttendance,
  saveMemberAttendance,
  decodeAttendancePayload,
  recordScanAction,
  openAdminModal,
  closeAdminModal,
  buildReport,
  loadOptionalScript,
  localDate,
  deleteRejectedProductProof,
  mapAdminWorkspace,
  convertMemberProfileImage,
} = require('../assets/js/admin.js');

test.afterEach(() => {
  delete global.MaxGymApp;
  delete global.MaxGymData;
});

const ADMIN_TABLES = [
  'user_profiles', 'members', 'employees', 'staff_accounts', 'employee_attendance', 'member_attendance',
  'guard_attendance', 'products', 'service_offerings', 'service_sales', 'service_sale_items',
  'sales', 'sale_items', 'service_transactions', 'expenses',
  'payroll', 'gym_settings', 'qr_codes', 'payout_report_rows',
];

function createAdminWorkspace(overrides = {}) {
  return Object.fromEntries(ADMIN_TABLES.map((table) => [table, overrides[table] || []]));
}

function withMemberImageBrowser(options, callback) {
  const previousBitmap = Object.getOwnPropertyDescriptor(global, 'createImageBitmap');
  const previousDocument = Object.getOwnPropertyDescriptor(global, 'document');
  const calls = [];
  global.createImageBitmap = async (file) => {
    calls.push(`decode:${file.type}`);
    options.events?.push(`decode:${file.type}`);
    if (options.decodeError) throw new Error('Gambar tidak dapat dibaca.');
    return { width: 2, height: 1, close() {} };
  };
  global.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      return {
        getContext: () => ({ drawImage() {} }),
        toBlob(resolve, type) {
          calls.push(`encode:${type}`);
          options.events?.push(`encode:${type}`);
          if (options.encoderUnavailable) resolve(null);
          else resolve(new Blob(['webp fixture'], { type: options.encodedType || 'image/webp' }));
        },
      };
    },
  };
  return Promise.resolve()
    .then(() => callback(calls))
    .finally(() => {
      if (previousBitmap) Object.defineProperty(global, 'createImageBitmap', previousBitmap);
      else delete global.createImageBitmap;
      if (previousDocument) Object.defineProperty(global, 'document', previousDocument);
      else delete global.document;
    });
}

function createMemberPhotoFixture(type = 'image/png') {
  return new Blob(['image fixture'], { type });
}

function createPhotoPreviewTarget(target = {}) {
  const listeners = new Map();
  target.addEventListener = (type, listener) => {
    const callbacks = listeners.get(type) || [];
    callbacks.push(listener);
    listeners.set(type, callbacks);
  };
  target.removeEventListener = (type, listener) => {
    listeners.set(type, (listeners.get(type) || []).filter((callback) => callback !== listener));
  };
  target.dispatch = (type, event = {}) => {
    for (const listener of listeners.get(type) || []) listener({ ...event, target });
  };
  target.removeAttribute = (name) => {
    if (name === 'src') delete target.src;
    else delete target[name];
  };
  return target;
}

async function withMemberPhotoPreviewUrls(callback) {
  const previousCreateObjectURL = URL.createObjectURL;
  const previousRevokeObjectURL = URL.revokeObjectURL;
  const created = [];
  const revoked = [];
  URL.createObjectURL = (file) => {
    const url = `blob:member-preview-${created.length + 1}`;
    created.push({ file, url });
    return url;
  };
  URL.revokeObjectURL = (url) => revoked.push(url);
  try {
    await callback({ created, revoked });
  } finally {
    URL.createObjectURL = previousCreateObjectURL;
    URL.revokeObjectURL = previousRevokeObjectURL;
  }
}

test('admin workspace maps profile photo paths for account and operational members', () => {
  const accountId = 'account-profile-id';
  const accountMemberId = 'account-member-id';
  const operationalId = 'operational-member-id';
  const result = mapAdminWorkspace({
    user_profiles: [{
      id: accountId,
      full_name: 'Member Akun',
      role: 'member',
      account_status: 'aktif',
    }],
    members: [
      { id: accountMemberId, profile_id: accountId, profile_image_path: `${accountMemberId}/profile.webp` },
      { id: operationalId, profile_id: null, profile_image_path: `${operationalId}/profile.webp` },
    ],
  });

  assert.equal(result.users.find((user) => user.id_user === accountId).profileImagePath, `${accountMemberId}/profile.webp`);
  assert.equal(result.users.find((user) => user.id_user === operationalId).profileImagePath, `${operationalId}/profile.webp`);
});

test('admin workspace exposes the actual members.id for account and operational member edits', () => {
  const profileId = '00000000-0000-0000-0000-000000000201';
  const operationalId = '00000000-0000-0000-0000-000000000202';
  const result = mapAdminWorkspace({
    user_profiles: [{
      id: profileId,
      full_name: 'Member Akun',
      role: 'member',
      account_status: 'aktif',
    }],
    members: [
      { id: profileId, profile_id: profileId, full_name: 'Member Akun', status: 'aktif' },
      { id: operationalId, profile_id: null, full_name: 'Member Operasional', status: 'aktif' },
    ],
  });

  assert.equal(result.users.find((user) => user.id_user === profileId).memberId, profileId);
  assert.equal(result.users.find((user) => user.id_user === operationalId).memberId, operationalId);
});

test('member profile_id schema guarantees account member UUID equals members.id', () => {
  const migration = fs.readFileSync(
    path.join(__dirname, '../supabase/migrations/20261208000000_unified_member_registry.sql'),
    'utf8',
  );
  assert.match(migration, /CONSTRAINT members_profile_id_matches_id CHECK \(profile_id IS NULL OR profile_id = id\)/);
  assert.match(migration, /profile_id uuid UNIQUE REFERENCES public\.user_profiles \(id\)/);
});

test('member profile images convert readable PNG and JPEG files to WebP', async () => {
  await withMemberImageBrowser({}, async (calls) => {
    for (const type of ['image/png', 'image/jpeg']) {
      const image = await convertMemberProfileImage(createMemberPhotoFixture(type));
      assert.equal(image.type, 'image/webp');
    }
    assert.deepEqual(calls, [
      'decode:image/png', 'encode:image/webp',
      'decode:image/jpeg', 'encode:image/webp',
    ]);
  });
});

test('member profile image conversion rejects unsupported, unreadable, and non-WebP encoding', async () => {
  await assert.rejects(
    convertMemberProfileImage(createMemberPhotoFixture('application/pdf')),
    /Pilih file gambar yang didukung/,
  );
  await withMemberImageBrowser({ decodeError: true }, async () => {
    await assert.rejects(convertMemberProfileImage(createMemberPhotoFixture()), /tidak dapat dibaca/);
  });
  await withMemberImageBrowser({ encodedType: 'image/png' }, async () => {
    await assert.rejects(convertMemberProfileImage(createMemberPhotoFixture()), /WebP tidak tersedia/);
  });
  await withMemberImageBrowser({ encoderUnavailable: true }, async () => {
    await assert.rejects(convertMemberProfileImage(createMemberPhotoFixture()), /WebP tidak tersedia/);
  });
});

test('member registration uploads and saves a converted photo after creating the member', async () => {
  const memberListeners = new Map();
  const calls = [];
  const flow = [];
  const photoFile = createMemberPhotoFixture('image/jpeg');
  const fileInput = { name: 'profile_image', value: 'portrait.jpg', files: [photoFile] };
  const form = {
    dataset: {},
    elements: [
      { name: 'full_name', value: 'Budi' },
      { name: 'email', value: 'budi@example.test' },
      fileInput,
    ],
    querySelector(selector) { return selector === '[name="profile_image"]' ? fileInput : null; },
    addEventListener(type, listener) { memberListeners.set(type, listener); },
    reset() { this.wasReset = true; },
  };
  const message = { textContent: '', className: '' };
  const notice = { hidden: true, textContent: '', className: '' };
  const workspace = createAdminWorkspace();
  const harness = createAdminHarness(createStorage(), {
    createMemberForm: form,
    createMemberMessage: message,
    adminGlobalNotice: notice,
    qrViewerModal: createRegistrationQrViewerModal(),
    dataAccess: createDataAccess(workspace, {
      createAdminMember: async (values) => {
        calls.push(['create', values]);
        flow.push('create');
        workspace.members.push({
          id: 'MEM-PHOTO', profile_id: null, member_number: 1, full_name: values.full_name,
          email: values.email, status: 'aktif',
        });
        return { data: { id: 'MEM-PHOTO' }, error: null };
      },
      uploadMemberProfileImage: async (memberId, blob) => {
        calls.push(['upload', memberId, blob]);
        flow.push('upload');
        return { data: { path: `${memberId}/profile.webp` }, error: null };
      },
      updateAdminMemberProfileImage: async (memberId, path) => {
        calls.push(['persist', memberId, path]);
        flow.push('persist');
        return { data: { id: memberId }, error: null };
      },
    }),
  });
  await harness.ready;

  await withMemberImageBrowser({ events: flow }, async (browserCalls) => {
    await memberListeners.get('submit')({ target: form, preventDefault() {} });
    assert.deepEqual(browserCalls, ['decode:image/jpeg', 'encode:image/webp']);
  });

  assert.deepEqual(calls.map(([type]) => type), ['create', 'upload', 'persist']);
  assert.deepEqual(flow, ['decode:image/jpeg', 'encode:image/webp', 'create', 'upload', 'persist']);
  assert.equal(calls[0][1].profile_image, undefined);
  assert.equal(calls[1][1], 'MEM-PHOTO');
  assert.equal(calls[1][2].type, 'image/webp');
  assert.deepEqual(calls[2], ['persist', 'MEM-PHOTO', 'MEM-PHOTO/profile.webp']);
  assert.equal(notice.textContent, 'Member berhasil didaftarkan.');
});

test('member registration reports a conversion failure before creating the member', async () => {
  const memberListeners = new Map();
  const photoFile = createMemberPhotoFixture('application/pdf');
  const fileInput = { name: 'profile_image', value: 'document.pdf', files: [photoFile] };
  const form = {
    dataset: {},
    elements: [{ name: 'full_name', value: 'Budi' }, fileInput],
    querySelector(selector) { return selector === '[name="profile_image"]' ? fileInput : null; },
    addEventListener(type, listener) { memberListeners.set(type, listener); },
    reset() {},
  };
  const message = { textContent: '', className: '' };
  const harness = createAdminHarness(createStorage(), {
    createMemberForm: form,
    createMemberMessage: message,
  });
  let createCalls = 0;
  harness.dataAccess.createAdminMember = async () => { createCalls += 1; return { data: { id: 'MEM-NEW' }, error: null }; };
  await harness.ready;

  await memberListeners.get('submit')({ target: form, preventDefault() {} });

  assert.equal(createCalls, 0);
  assert.match(message.textContent, /Pilih file gambar yang didukung/);
});

test('member registration reports an explicit partial result when photo upload or saving fails', async () => {
  for (const failure of ['upload', 'persist']) {
    const memberListeners = new Map();
    const fileInput = { name: 'profile_image', value: 'portrait.png', files: [createMemberPhotoFixture()] };
    const form = {
      dataset: {},
      elements: [{ name: 'full_name', value: 'Budi' }, fileInput],
      querySelector(selector) { return selector === '[name="profile_image"]' ? fileInput : null; },
      addEventListener(type, listener) { memberListeners.set(type, listener); },
      reset() {},
    };
    const notice = { hidden: true, textContent: '', className: '' };
    const workspace = createAdminWorkspace();
    const harness = createAdminHarness(createStorage(), {
      createMemberForm: form,
      adminGlobalNotice: notice,
      qrViewerModal: createRegistrationQrViewerModal(),
      dataAccess: createDataAccess(workspace, {
        createAdminMember: async (values) => {
          workspace.members.push({
            id: `MEM-${failure}`, profile_id: null, full_name: values.full_name,
            email: '', status: 'aktif',
          });
          return { data: { id: `MEM-${failure}` }, error: null };
        },
        uploadMemberProfileImage: async () => failure === 'upload'
          ? { data: null, error: new Error('Storage tidak tersedia.') }
          : { data: { path: `MEM-${failure}/profile.webp` }, error: null },
        updateAdminMemberProfileImage: async () => ({ data: null, error: new Error('Path foto gagal disimpan.') }),
      }),
    });
    await harness.ready;

    await withMemberImageBrowser({}, async () => {
      await memberListeners.get('submit')({ target: form, preventDefault() {} });
    });

    assert.equal(workspace.members.length, 1);
    assert.match(notice.textContent, /Member berhasil didaftarkan, tetapi foto profil tidak tersimpan/);
    assert.doesNotMatch(notice.textContent, /^Member berhasil didaftarkan\.$/);
  }
});

test('member registration photo picker has a visible label and accepts optional images', () => {
  const html = fs.readFileSync(path.join(__dirname, '../admin/dashboard.html'), 'utf8');

  assert.match(html, /<label[^>]*for="create-member-profile-image"[^>]*><span>Foto profil \(opsional\)<\/span>/);
  assert.match(html, /<input[^>]*id="create-member-profile-image"[^>]*type="file"[^>]*accept="image\/\*"/);
  assert.match(html, /<img[^>]*id="create-member-profile-image-preview"[^>]*alt="Pratinjau foto profil member"[^>]*width="96"[^>]*height="96"[^>]*hidden/);
});

test('member registration previews selected images and revokes URLs when replaced or cleared without uploading', async () => {
  const input = createPhotoPreviewTarget({ files: [] });
  const preview = createPhotoPreviewTarget({ hidden: true });
  const form = createPhotoPreviewTarget({
    dataset: {},
    elements: [],
    querySelector(selector) {
      return {
        '#create-member-profile-image': input,
        '#create-member-profile-image-preview': preview,
        '[name="profile_image"]': input,
      }[selector] || null;
    },
    reset() { this.dispatch('reset'); },
  });
  const modal = createPhotoPreviewTarget({});
  let uploadCalls = 0;
  const harness = createAdminHarness(createStorage(), {
    createMemberForm: form,
    createMemberModal: modal,
    createMemberProfileImageInput: input,
    createMemberProfileImagePreview: preview,
    dataAccess: createDataAccess(createAdminWorkspace(), {
      uploadMemberProfileImage: async () => { uploadCalls += 1; return { data: { path: 'MEM-1/profile.webp' }, error: null }; },
    }),
  });

  await withMemberPhotoPreviewUrls(async ({ created, revoked }) => {
    await harness.ready;
    const firstFile = createMemberPhotoFixture('image/png');
    input.files = [firstFile];
    input.dispatch('change');
    assert.equal(preview.hidden, false);
    assert.equal(preview.src, 'blob:member-preview-1');
    assert.equal(created[0].file, firstFile);

    input.files = [createMemberPhotoFixture('image/jpeg')];
    input.dispatch('change');
    assert.deepEqual(revoked, ['blob:member-preview-1']);
    assert.equal(preview.src, 'blob:member-preview-2');

    input.files = [];
    input.dispatch('change');
    assert.deepEqual(revoked, ['blob:member-preview-1', 'blob:member-preview-2']);
    assert.equal(preview.hidden, true);
    assert.equal(preview.src, undefined);
    assert.equal(uploadCalls, 0);
  });
});

test('invalid member registration image selection clears the previous preview', async () => {
  const input = createPhotoPreviewTarget({ files: [] });
  const preview = createPhotoPreviewTarget({ hidden: true });
  const form = createPhotoPreviewTarget({
    dataset: {},
    elements: [],
    querySelector(selector) {
      return {
        '#create-member-profile-image': input,
        '#create-member-profile-image-preview': preview,
      }[selector] || null;
    },
    reset() { this.dispatch('reset'); },
  });
  const harness = createAdminHarness(createStorage(), {
    createMemberForm: form,
    createMemberModal: createPhotoPreviewTarget({}),
    createMemberProfileImageInput: input,
    createMemberProfileImagePreview: preview,
  });

  await withMemberPhotoPreviewUrls(async ({ revoked }) => {
    await harness.ready;
    input.files = [createMemberPhotoFixture('image/png')];
    input.dispatch('change');
    input.files = [createMemberPhotoFixture('application/pdf')];
    input.dispatch('change');
    assert.deepEqual(revoked, ['blob:member-preview-1']);
    assert.equal(preview.hidden, true);
    assert.equal(preview.src, undefined);
  });
});

test('member registration reset and modal close revoke the active preview URL', async () => {
  const input = createPhotoPreviewTarget({ files: [] });
  const preview = createPhotoPreviewTarget({ hidden: true });
  const form = createPhotoPreviewTarget({
    dataset: {},
    elements: [],
    querySelector(selector) {
      return {
        '#create-member-profile-image': input,
        '#create-member-profile-image-preview': preview,
      }[selector] || null;
    },
    reset() { this.dispatch('reset'); },
  });
  const modal = createPhotoPreviewTarget({});
  const harness = createAdminHarness(createStorage(), {
    createMemberForm: form,
    createMemberModal: modal,
    createMemberProfileImageInput: input,
    createMemberProfileImagePreview: preview,
  });

  await withMemberPhotoPreviewUrls(async ({ revoked }) => {
    await harness.ready;
    input.files = [createMemberPhotoFixture()];
    input.dispatch('change');
    form.reset();
    assert.deepEqual(revoked, ['blob:member-preview-1']);
    assert.equal(preview.hidden, true);

    input.files = [createMemberPhotoFixture()];
    input.dispatch('change');
    modal.dispatch('hidden.bs.modal');
    assert.deepEqual(revoked, ['blob:member-preview-1', 'blob:member-preview-2']);
    assert.equal(preview.hidden, true);
  });
});

test('fallback member modal close releases the preview without disabling later selections', async () => {
  const input = createPhotoPreviewTarget({ files: [] });
  const preview = createPhotoPreviewTarget({ hidden: true });
  const form = createPhotoPreviewTarget({
    dataset: {},
    elements: [],
    querySelector(selector) {
      return {
        '#create-member-profile-image': input,
        '#create-member-profile-image-preview': preview,
      }[selector] || null;
    },
    reset() { this.dispatch('reset'); },
  });
  const modal = createPhotoPreviewTarget({});
  const harness = createAdminHarness(createStorage(), {
    createMemberForm: form,
    createMemberModal: modal,
    createMemberProfileImageInput: input,
    createMemberProfileImagePreview: preview,
  });
  const previousBootstrap = Object.getOwnPropertyDescriptor(global, 'bootstrap');
  delete global.bootstrap;

  try {
    await withMemberPhotoPreviewUrls(async ({ revoked }) => {
      await harness.ready;
      assert.equal(openAdminModal('members'), true);
      input.files = [createMemberPhotoFixture()];
      input.dispatch('change');
      assert.equal(closeAdminModal(), true);
      assert.deepEqual(revoked, ['blob:member-preview-1']);
      assert.equal(preview.hidden, true);

      assert.equal(openAdminModal('members'), true);
      input.files = [createMemberPhotoFixture()];
      input.dispatch('change');
      assert.equal(preview.hidden, false);
      assert.equal(preview.src, 'blob:member-preview-2');
      assert.equal(closeAdminModal(), true);
      assert.deepEqual(revoked, ['blob:member-preview-1', 'blob:member-preview-2']);
    });
  } finally {
    if (previousBootstrap) Object.defineProperty(global, 'bootstrap', previousBootstrap);
    else delete global.bootstrap;
  }
});

function createDataAccess(workspace, overrides = {}) {
  return {
    getAdminWorkspace: async () => ({ data: workspace, error: null }),
    insertAdminRecord: async (table, values) => {
      const record = { id: `${table}-${workspace[table].length + 1}`, ...values };
      workspace[table].push(record);
      return { data: record, error: null };
    },
    updateAdminRecord: async (table, id, values) => {
      const index = workspace[table].findIndex((record) => record.id === id);
      if (index < 0) return { data: null, error: new Error('Data tidak ditemukan.') };
      workspace[table][index] = { ...workspace[table][index], ...values };
      return { data: workspace[table][index], error: null };
    },
    deleteAdminRecord: async (table, id) => {
      workspace[table] = workspace[table].filter((record) => record.id !== id);
      return { data: null, error: null };
    },
    ...overrides,
  };
}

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
  const workspace = createAdminWorkspace(documentOptions.workspace);
  const dataAccess = documentOptions.dataAccess || createDataAccess(workspace);
  global.MaxGymData = dataAccess;
  const documentElement = documentOptions.documentElement || {
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name] ?? null; },
  };
  const themeToggle = documentOptions.themeToggle || null;
  const initialModule = documentOptions.initialModule || 'dashboard';
  const panelContents = documentOptions.panelContents || {};
  const panels = Object.fromEntries(Object.entries(panelContents).map(([moduleId]) => [moduleId, {
    dataset: { adminModulePanel: moduleId },
    hidden: moduleId !== initialModule,
  }]));
  const main = {
    dataset: {},
    addEventListener: (type, listener) => registerHarnessListener(listeners, type, listener),
    querySelector: () => null,
  };
  const document = {
    body: { dataset: { page: 'admin-dashboard' }, ...(documentOptions.body || {}) },
    documentElement,
    querySelector(selector) {
      if (selector === '#admin-main') return main;
      if (selector === '[data-admin-theme-toggle]') return themeToggle;
      if (selector === '#create-member-form') return documentOptions.createMemberForm || null;
      if (selector === '#create-member-modal') return documentOptions.createMemberModal || null;
      if (selector === '#create-member-profile-image') return documentOptions.createMemberProfileImageInput || null;
      if (selector === '#create-member-profile-image-preview') return documentOptions.createMemberProfileImagePreview || null;
      if (selector === '#create-member-message') return documentOptions.createMemberMessage || null;
      if (selector === '#admin-global-notice') return documentOptions.adminGlobalNotice || null;
      if (selector === '#create-member-modal [data-bs-dismiss="modal"]') return documentOptions.createMemberModalClose || null;
      if (selector === '#cashier-receipt-modal') return documentOptions.cashierReceiptModal || null;
      if (selector === '#admin-report-modal') return documentOptions.reportModal || null;
      if (selector === '#qr-viewer-modal') return documentOptions.qrViewerModal || null;
      if (selector === '[data-admin-module-panel]:not([hidden])') {
        return Object.values(panels).find((panel) => !panel.hidden) || null;
      }
      const contentMatch = selector.match(/^\[data-admin-module-panel="([^"]+)"\] \[data-admin-content\]$/);
      if (contentMatch) return panelContents[contentMatch[1]] || null;
      const nestedContentMatch = selector.match(/^\[data-admin-module-panel="([^"]+)"\] \[data-admin-content\] (.+)$/);
      return nestedContentMatch
        ? panelContents[nestedContentMatch[1]]?.querySelector?.(nestedContentMatch[2]) || null
        : null;
    },
    querySelectorAll: (selector) => {
      if (selector === '[data-admin-module-panel]') return Object.values(panels);
      if (selector === '[data-admin-logout]') return documentOptions.logoutButton ? [documentOptions.logoutButton] : [];
      if (selector === '[data-action="show-qr-record"]') return documentOptions.qrRecordButtons || [];
      return [];
    },
    createElement: documentOptions.createElement || (() => ({ click() {} })),
  };
  const app = {
    getSession: () => ({ role: Object.prototype.hasOwnProperty.call(documentOptions, 'role') ? documentOptions.role : 'admin', id_user: 'USR-004' }),
    guardAdminRoute: () => null,
    ...documentOptions.app,
  };

  const ready = require('../assets/js/admin.js').initAdminShell({
    document,
    storage,
    app,
    location: documentOptions.location,
  });
  return { listeners, main, document, ready, workspace, dataAccess, themeToggle };
}

function createReportModal() {
  const title = { textContent: '' };
  const content = { innerHTML: '' };
  const classes = new Set();
  return {
    dataset: {},
    style: {},
    classList: {
      add(name) { classes.add(name); },
      contains(name) { return classes.has(name); },
    },
    setAttribute() {},
    querySelector(selector) {
      if (selector === '[data-report-modal-title]') return title;
      if (selector === '[data-report-modal-content]') return content;
      return null;
    },
    title,
    content,
  };
}

function createRegistrationQrViewerModal() {
  const image = {
    dataset: {},
    classList: { remove() {}, contains: () => false },
    removeAttribute() {},
    replaceChildren() {},
    setAttribute() {},
  };
  const downloadButton = { dataset: {} };
  return {
    dataset: {},
    style: {},
    addEventListener() {},
    classList: { add() {}, remove() {} },
    setAttribute() {},
    querySelector(selector) {
      if (selector === '[data-qr-viewer-image]') return image;
      if (selector === '[data-qr-viewer-download]') return downloadButton;
      return null;
    },
  };
}

function createThemeToggle() {
  return {
    attributes: {},
    addEventListener(type, listener) {
      if (type === 'click') this.clickListener = listener;
    },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name] ?? null; },
    click() { return this.clickListener?.(); },
  };
}

test('admin theme defaults to light and persists selected theme', async () => {
  const storage = createStorage();
  const themeToggle = createThemeToggle();
  const { document, ready } = createAdminHarness(storage, { themeToggle });

  await ready;
  assert.equal(document.documentElement.getAttribute('data-admin-theme'), 'light');
  assert.equal(themeToggle.getAttribute('aria-pressed'), 'false');
  assert.equal(themeToggle.getAttribute('aria-label'), 'Ganti tema');

  await themeToggle.click();
  assert.equal(document.documentElement.getAttribute('data-admin-theme'), 'dark');
  assert.equal(themeToggle.getAttribute('aria-pressed'), 'true');
  assert.equal(storage.getItem('maxgym:admin-theme'), 'dark');
});

test('invalid stored admin theme falls back to light', async () => {
  const storage = createStorage();
  storage.setItem('maxgym:admin-theme', 'sepia');
  const themeToggle = createThemeToggle();
  const { document, ready } = createAdminHarness(storage, { themeToggle });

  await ready;
  assert.equal(document.documentElement.getAttribute('data-admin-theme'), 'light');
  assert.equal(themeToggle.getAttribute('aria-pressed'), 'false');
});

function createScannerPanel() {
  const input = {
    value: '',
    focused: false,
    focus() { this.focused = true; },
  };
  const nodes = {
    '[data-scanner-identity]': { hidden: true },
    '[data-scanner-empty]': { hidden: false, textContent: '' },
    '[data-scanner-profile-image]': {
      hidden: true,
      src: '',
      alt: '',
      onerror: null,
      removeAttribute(name) { if (name === 'src') this.src = ''; },
      setAttribute(name, value) { if (name === 'src') this.src = value; },
    },
    '[data-scanner-photo-state]': { hidden: false, textContent: 'Foto profil tidak tersedia.' },
    '[data-scanner-photo]': { hidden: false },
    '[data-scanner-name]': { textContent: '' },
    '[data-scanner-category]': { textContent: '' },
    '[data-scanner-record-id]': { textContent: '' },
    '[data-scanner-status]': { textContent: '' },
    '[data-scanner-feedback]': {
      textContent: '',
      classList: { toggle(name, active) { this[name] = active; } },
    },
    '[data-scanner-camera-select]': { value: 'camera-1' },
    '[data-action="scanner-start"]': { disabled: false },
    '[data-action="scanner-stop"]': { disabled: true },
    '[data-scanner-hid-input]': input,
  };
  const content = {
    innerHTML: '',
    classList: { add() {}, remove() {} },
    querySelector: (selector) => nodes[selector] || null,
    querySelectorAll: () => [],
    closest: (selector) => selector === '[data-admin-content]' ? content : null,
  };
  return { content, input, nodes };
}

function scannerPayloadEvent(content, input, payload) {
  input.value = payload;
  const form = {
    matches: (selector) => selector === '[data-scanner-payload-form]',
    elements: { namedItem: (name) => name === 'payload' ? input : null },
    closest: (selector) => selector === '[data-admin-content]' ? content : null,
  };
  return {
    preventDefault() {},
    target: { closest: (selector) => selector === '[data-scanner-payload-form]' ? form : null },
  };
}

test('admin shows a skeleton while Supabase is pending and only renders the active module', async () => {
  let markRequestStarted;
  let finishRequest;
  const requestStarted = new Promise((resolve) => { markRequestStarted = resolve; });
  const request = new Promise((resolve) => { finishRequest = resolve; });
  const createPanelContent = () => {
    const attributes = {};
    return {
      innerHTML: '',
      classList: { add() {}, remove() {} },
      setAttribute(name, value) { attributes[name] = value; },
      getAttribute(name) { return attributes[name] ?? null; },
      removeAttribute(name) { delete attributes[name]; },
    };
  };
  const panelContents = { dashboard: createPanelContent(), members: createPanelContent() };
  const dataAccess = createDataAccess(createAdminWorkspace(), {
    getAdminWorkspace: () => {
      markRequestStarted();
      return request;
    },
  });
  const harness = createAdminHarness(createStorage(), { dataAccess, panelContents });

  await requestStarted;
  assert.match(panelContents.dashboard.innerHTML, /admin-skeleton/);
  assert.equal(panelContents.dashboard.getAttribute?.('aria-busy'), 'true');

  finishRequest({ data: harness.workspace, error: null });
  await harness.ready;
  assert.doesNotMatch(panelContents.dashboard.innerHTML, /admin-skeleton/);
  assert.equal(panelContents.members.innerHTML, '');
});

test('admin save disables repeated submits until Supabase confirms the mutation', async () => {
  let finishInsert;
  let insertCalls = 0;
  const insertRequest = new Promise((resolve) => { finishInsert = resolve; });
  const dataAccess = createDataAccess(createAdminWorkspace(), {
    insertAdminRecord: () => {
      insertCalls += 1;
      return insertRequest;
    },
    getAdminWorkspace: async () => ({ data: createAdminWorkspace(), error: null }),
  });
  const harness = createAdminHarness(createStorage(), { dataAccess });
  await harness.ready;
  const submitButton = { disabled: false, textContent: 'Simpan' };
  const form = {
    dataset: { adminForm: 'products' },
    elements: [
      { name: 'name', value: 'Air mineral' },
      { name: 'category', value: 'Minuman' },
      { name: 'price', value: '5000' },
      { name: 'stock', value: '4' },
      { name: 'status', value: 'Aktif' },
    ],
    querySelector: () => submitButton,
    setAttribute() {},
    removeAttribute() {},
  };
  const submit = () => harness.listeners.get('submit')({
    preventDefault() {},
    target: { closest: (selector) => selector === '[data-admin-form]' ? form : null },
  });

  const firstSubmit = submit();
  const duplicateSubmit = submit();
  assert.equal(insertCalls, 1);
  assert.equal(submitButton.disabled, true);
  assert.equal(submitButton.textContent, 'Menyimpan...');

  finishInsert({ data: { id: 'product-id' }, error: null });
  await Promise.all([firstSubmit, duplicateSubmit]);
  assert.equal(submitButton.disabled, false);
  assert.equal(submitButton.textContent, 'Simpan');
});

test('expense and payroll inserts record the active admin as created_by', async () => {
  const workspace = createAdminWorkspace({
    employees: [{ id: 'EMP-1', full_name: 'Sari', job_title: 'Pelatih', status: 'Aktif' }],
  });
  const harness = createAdminHarness(createStorage(), { workspace });
  await harness.ready;
  const submitRecord = async (moduleId, elements) => {
    const form = {
      dataset: { adminForm: moduleId },
      elements,
      querySelector: () => null,
      setAttribute() {},
      removeAttribute() {},
    };
    await harness.listeners.get('submit')({
      preventDefault() {},
      target: { closest: (selector) => selector === '[data-admin-form]' ? form : null },
    });
  };

  await submitRecord('expenses', [
    { name: 'date', value: '2026-12-10' }, { name: 'category', value: 'Operasional' },
    { name: 'description', value: 'Listrik' }, { name: 'amount', value: '50000' },
    { name: 'method', value: 'Tunai' },
  ]);
  await submitRecord('payroll', [
    { name: 'employeeId', value: 'EMP-1' }, { name: 'period', value: '2026-12' },
    { name: 'base', value: '1000000' }, { name: 'bonus', value: '0' },
    { name: 'status', value: 'Belum dibayar' },
  ]);

  assert.equal(workspace.expenses[0].created_by, 'USR-004');
  assert.equal(workspace.payroll[0].created_by, 'USR-004');
});

test('admin table filtering waits for a pause in typing', async () => {
  const harness = createAdminHarness(createStorage());
  await harness.ready;
  const row = { dataset: { search: 'member baru' }, hidden: true };
  const search = { value: 'member' };
  const container = {
    querySelector: (selector) => selector === '[data-table-search]' ? search : null,
    querySelectorAll: (selector) => selector === '[data-record-row]' ? [row] : [],
  };
  const input = {
    matches: () => true,
    closest: () => container,
  };
  const onInput = harness.listeners.get('input');

  onInput({ target: input });
  assert.equal(row.hidden, true);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(row.hidden, false);
});

test('optional admin scripts load on demand, share in-flight requests, and retry after failure', async () => {
  const scripts = [];
  const document = {
    createElement: () => ({ remove() { this.removed = true; } }),
    head: { appendChild: (script) => scripts.push(script) },
  };
  const previousZip = global.JSZip;
  delete global.JSZip;
  const dashboardHtml = fs.readFileSync(path.join(__dirname, '../admin/dashboard.html'), 'utf8');
  const loginHtml = fs.readFileSync(path.join(__dirname, '../admin/index.html'), 'utf8');

  try {
    assert.doesNotMatch(dashboardHtml, /<script[^>]+(?:html5-qrcode|qrcodejs|jszip)/i);
    assert.doesNotMatch(loginHtml, /<script[^>]+(?:html5-qrcode|qrcodejs|jszip)/i);
    const firstRequest = loadOptionalScript('jszip', { document });
    const sharedRequest = loadOptionalScript('jszip', { document });
    assert.equal(scripts.length, 1);
    scripts[0].onerror();
    await assert.rejects(firstRequest, /tidak tersedia/i);
    await assert.rejects(sharedRequest, /tidak tersedia/i);

    const retry = loadOptionalScript('jszip', { document });
    assert.equal(scripts.length, 2);
    global.JSZip = function JSZip() {};
    scripts[1].onload();
    assert.equal(await retry, global.JSZip);
  } finally {
    if (previousZip === undefined) delete global.JSZip;
    else global.JSZip = previousZip;
  }
});

function createModalHarness(storage, role = 'admin', workspaceOverrides = {}, dataAccessOverrides = {}) {
  const listeners = new Map();
  const formListeners = new Map();
  const workspace = createAdminWorkspace(workspaceOverrides);
  const dataAccess = createDataAccess(workspace, dataAccessOverrides);
  global.MaxGymData = dataAccess;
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
    addEventListener: (type, listener) => formListeners.set(type, listener),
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
  const ready = require('../assets/js/admin.js').initAdminShell({ document, storage, app });
  return { listeners, main, document, modal, form, title, fields, modalListeners, focusable, formListeners, ready, workspace, dataAccess };
}

function makeAdminData(overrides = {}) {
  return {
    users: [], employees: [], staff: [], employeeAttendance: [], memberAttendance: [],
    guardAttendance: [], products: [], serviceOfferings: [], expenses: [], payroll: [], serviceTransactions: [],
    serviceSales: [], sales: [], transactions: [], qrRecords: [], reportRows: [], settings: {},
    ...overrides,
  };
}

function createCameraEnumerationHarness(cameras) {
  const options = [];
  const select = {
    value: '',
    disabled: true,
    replaceChildren() { options.length = 0; this.value = ''; },
    appendChild(option) {
      options.push(option);
      if (!this.value) this.value = option.value;
    },
  };
  const startButton = { disabled: true };
  const feedback = {
    textContent: '',
    classList: { toggle(name, active) { this[name] = active; } },
  };
  const cameraPreview = {
    classList: { toggle(name, active) { this[name] = active; } },
  };
  const content = {
    innerHTML: '',
    classList: { add() {}, remove() {} },
    ownerDocument: { createElement: () => ({ value: '', textContent: '' }) },
    querySelector(selector) {
      return {
        '[data-scanner-camera-select]': select,
        '[data-action="scanner-start"]': startButton,
        '[data-scanner-feedback]': feedback,
        '#admin-scanner-camera': cameraPreview,
      }[selector] || null;
    },
    querySelectorAll: () => [],
    closest: (selector) => selector === '[data-admin-content]' ? content : null,
  };
  const mirrorCheckbox = {
    checked: false,
    matches: (selector) => selector === '[data-scanner-mirror]',
    closest: (selector) => selector === '[data-admin-content]' ? content : null,
  };
  const previousScanner = global.Html5Qrcode;
  const previousMediaDevices = global.navigator?.mediaDevices;
  global.navigator.mediaDevices = {
    enumerateDevices: async () => cameras.map((camera) => ({
      kind: 'videoinput',
      deviceId: camera.id,
      label: camera.label,
    })),
  };
  class ScannerStub {}
  ScannerStub.getCameras = async () => cameras;
  global.Html5Qrcode = ScannerStub;
  const harness = createAdminHarness(createStorage(), {
    initialModule: 'scanner',
    panelContents: { scanner: content },
    role: 'super_admin',
  });
  return {
    ...harness,
    content,
    options,
    select,
    startButton,
    feedback,
    cameraPreview,
    mirrorCheckbox,
    restoreScanner() {
      if (previousMediaDevices) global.navigator.mediaDevices = previousMediaDevices;
      else delete global.navigator.mediaDevices;
      if (previousScanner === undefined) delete global.Html5Qrcode;
      else global.Html5Qrcode = previousScanner;
    },
  };
}

function scannerActionTarget(fixture, action) {
  const target = { dataset: { action, module: 'scanner' } };
  target.closest = (selector) => {
    if (selector === '[data-action], [data-go-module]') return target;
    if (selector === '[data-admin-content]') return fixture.content;
    return null;
  };
  target.matches = () => false;
  return target;
}

test('member CSV parser handles BOM, quoted fields, escaped quotes, and credential pairs', () => {
  const parsed = parseMemberCsv('\ufeffnama_lengkap,no_telepon,tanggal_lahir,tempat_lahir,jenis_kelamin,email,password,alamat\r\n'
    + '"Sari, ""Dewi""",081200000001,1995-02-03,,,,,"Jalan A, Kota B"\r\n'
    + 'Budi,081200000002,1990-04-05,,,budi@example.test,member123,\r\n'
    + 'Citra,081200000003,1992-06-07,,,citra@example.test," member123 ",');

  assert.deepEqual(parsed, {
    rows: [
      {
        rowNumber: 2,
        nama_lengkap: 'Sari, "Dewi"',
        no_telepon: '081200000001',
        tanggal_lahir: '1995-02-03',
        tempat_lahir: '',
        jenis_kelamin: '',
        email: '',
        password: '',
        alamat: 'Jalan A, Kota B',
      },
      {
        rowNumber: 3,
        nama_lengkap: 'Budi',
        no_telepon: '081200000002',
        tanggal_lahir: '1990-04-05',
        tempat_lahir: '',
        jenis_kelamin: '',
        email: 'budi@example.test',
        password: 'member123',
        alamat: '',
      },
      {
        rowNumber: 4,
        nama_lengkap: 'Citra',
        no_telepon: '081200000003',
        tanggal_lahir: '1992-06-07',
        tempat_lahir: '',
        jenis_kelamin: '',
        email: 'citra@example.test',
        password: ' member123 ',
        alamat: '',
      },
    ],
    errors: [],
  });
});

test('member CSV parser returns row-specific validation errors without importing invalid rows', () => {
  const parsed = parseMemberCsv('nama_lengkap,no_telepon,tanggal_lahir,email,password\n'
    + 'Member Tanpa Telepon,,1991-04-05,,\n'
    + 'Email Sepihak,081200000003,1992-05-06,member@example.test,\n'
    + 'Tanggal Salah,081200000004,2026-02-30,,');

  assert.deepEqual(parsed.rows, []);
  assert.deepEqual(parsed.errors.map(({ rowNumber }) => rowNumber), [2, 3, 4]);
  assert.match(parsed.errors[0].error, /nama, telepon, dan tanggal lahir/i);
  assert.match(parsed.errors[1].error, /email dan password harus diisi bersama/i);
  assert.match(parsed.errors[2].error, /tanggal lahir/i);
});

test('member module previews CSV imports and gives every member a QR creation or retry action', () => {
  const html = renderAdminModule('members', {
    role: 'kasir',
    data: makeAdminData({
      users: [
        {
          id_user: 'MEM-1', role: 'member', nama_lengkap: 'Budi', email: 'budi@example.test',
          no_telepon: '081200000001', status_akun: 'aktif', memberType: 'account',
        },
        {
          id_user: 'MEM-2', role: 'member', nama_lengkap: 'Sari', email: '',
          no_telepon: '081200000002', status_akun: 'aktif', memberType: 'operational',
        },
      ],
      qrRecords: [{ id: 'QR-1', categoryKey: 'member', recordId: 'MEM-1', payload: 'MAXGYM:member:MEM-1' }],
    }),
  });

  assert.match(html, /data-member-import-form/);
  assert.match(html, /data-member-import-file/);
  assert.match(html, /Unduh contoh CSV/);
  assert.match(html, /data-action="show-qr-record" data-module="members" data-id="MEM-1">Tampilkan QR/);
  assert.match(html, /data-action="show-qr-record" data-module="members" data-id="MEM-2">Buat\/Tampilkan QR/);
  assert.doesNotMatch(html, /name="password"/);
});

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

test('service product form offers Harian (non-member) as a service kind', () => {
  const source = fs.readFileSync(path.join(__dirname, '../assets/js/admin.js'), 'utf8');
  assert.match(source, /\['daily_non_member', 'Harian \(non-member\)'\]/);
});

test('transactions table exposes a date filter and daily non-member service option', () => {
  const data = makeAdminData({
    serviceSales: [{
      id: 'service-sale-1', code: 'SVC-001', memberId: null, customer: 'Tamu harian',
      cashierId: 'staff-1', method: 'tunai', total: 30000, status: 'Selesai',
      date: '2026-12-10T10:00:00+07:00',
      items: [{ name: 'Gym Harian', quantity: 1, subtotal: 30000, kind: 'daily_non_member' }],
    }],
  });
  const html = renderAdminModule('transactions', { data, storage: createStorage(), role: 'super_admin' });
  assert.match(html, /data-transaction-date-filter/);
  assert.match(html, /data-transaction-row/);
  assert.match(html, /data-transaction-date="2026-12-10"/);

  const productsHtml = renderAdminModule('products', { data: makeAdminData({
    products: [{
      id: 'daily-1', name: 'Gym Harian', category: 'Layanan Gym', price: 30000,
      stock: 0, status: 'Aktif', productType: 'service', serviceKind: 'daily_non_member',
      durationValue: 1, durationUnit: 'days', gymBonusMonths: 0,
    }],
  }), storage: createStorage(), role: 'super_admin' });
  assert.match(productsHtml, /Gym Harian/);
});

test('Data Produk lists service products and offers a popup instead of an inline service form', () => {
  const data = makeAdminData({
    products: [
      { id: 'product-1', name: 'Air mineral', category: 'F&B', price: 5000, stock: 8, status: 'Aktif', productType: 'product' },
      {
        id: 'service-1', name: 'Gym 30 Hari', category: 'Layanan Gym', price: 250000, stock: 0,
        status: 'Aktif', productType: 'service', serviceKind: 'gym_activation',
        durationValue: 30, durationUnit: 'days', gymBonusMonths: 0,
      },
    ],
  });
  const productsHtml = renderAdminModule('products', { storage: createStorage(), data, role: 'super_admin' });

  assert.match(productsHtml, /data-action="open-admin-modal" data-module="products" data-product-type="service">Tambah Layanan Gym/);
  assert.match(productsHtml, /Gym 30 Hari/);
  assert.match(productsHtml, /Layanan Gym/);
  assert.doesNotMatch(productsHtml, /data-service-offering-form/);
});

test('service cashier transactions appear in transaction history and reports', () => {
  const data = makeAdminData({
    users: [{ id_user: 'member-1', nama_lengkap: 'Member Satu', role: 'member' }],
    serviceTransactions: [{
      id_transaksi: 'linked-transaction-1', kode_transaksi: 'LEGACY-001', id_user: 'member-1',
      jenis_transaksi: 'gym_baru', total_bayar: 250000, status: 'disetujui',
      tgl_transaksi: '2026-12-08T10:00:00Z',
    }],
    serviceSales: [{
      id: 'service-sale-1', code: 'SVC-001', memberId: 'member-1', customer: 'Member Satu',
      cashierId: 'staff-1', method: 'qris', total: 250000, status: 'Selesai',
      date: '2026-12-08T10:00:00Z',
      items: [{ name: 'Gym 30 Hari', quantity: 1, subtotal: 250000, serviceTransactionId: 'linked-transaction-1' }],
    }],
    sales: [{
      id: 'product-sale-1', code: 'POS-001', customer: 'Pembeli umum', method: 'kartu',
      total: 5000, status: 'Selesai', cashierId: 'staff-1', date: '2026-12-08T11:00:00Z',
      items: [{ name: 'Air mineral', quantity: 1, subtotal: 5000 }],
    }],
  });
  const transactionsHtml = renderAdminModule('transactions', { data, storage: createStorage(), role: 'super_admin' });
  const report = buildReport('transaksi', { date: '2026-12-08' }, data);

  assert.match(transactionsHtml, /SVC-001/);
  assert.match(transactionsHtml, /Gym 30 Hari/);
  assert.match(transactionsHtml, /QRIS/);
  assert.match(transactionsHtml, /Kartu debit/);
  assert.equal(report.rows.length, 2);
  const serviceRow = report.rows.find((row) => row[0] === 'SVC-001');
  const productRow = report.rows.find((row) => row[0] === 'POS-001');
  assert.match(serviceRow[1], /QRIS/);
  assert.equal(serviceRow[4], 'Gym 30 Hari');
  assert.match(productRow[1], /Kartu debit/);
  assert.equal(productRow[4], 'Air mineral');
});

test('cashier routes service products by product ID and keeps stock-based F&B checkout separate', async () => {
  const calls = [];
  const workspace = createAdminWorkspace({
    user_profiles: [{ id: 'member-1', role: 'member', full_name: 'Member Satu', account_status: 'aktif' }],
    products: [
      { id: 'product-1', name: 'Air mineral', category: 'F&B', unit_price: 5000, stock: 5, status: 'Aktif', product_type: 'product' },
      { id: 'out-of-stock', name: 'Stok habis', category: 'F&B', unit_price: 7000, stock: 0, status: 'Aktif', product_type: 'product' },
      {
        id: 'offering-1', name: 'Gym 30 Hari', category: 'Layanan Gym', unit_price: 250000, stock: 0,
        status: 'Aktif', product_type: 'service', service_kind: 'gym_activation',
        duration_value: 30, duration_unit: 'days', gym_bonus_months: 0,
      },
      {
        id: 'inactive-service', name: 'PT Nonaktif', category: 'Layanan Gym', unit_price: 300000, stock: 0,
        status: 'Nonaktif', product_type: 'service', service_kind: 'pt',
        duration_value: 1, duration_unit: 'months', gym_bonus_months: 0,
      },
    ],
  });
  const notice = { textContent: '' };
  const memberSelect = { value: '' };
  const methodSelect = { value: 'qris' };
  const receiptPreview = { innerHTML: '' };
  const receiptModal = {
    dataset: {},
    attributes: {},
    style: {},
    classList: { add(name) { this[name] = true; }, remove(name) { this[name] = false; } },
    querySelector(selector) { return selector === '[data-cashier-receipt-preview]' ? receiptPreview : null; },
    setAttribute(name, value) { this.attributes[name] = value; },
  };
  const panel = {
    innerHTML: '',
    querySelector(selector) {
      if (selector === '[data-admin-notice]') return notice;
      if (selector === '[data-cashier-member]') return memberSelect;
      if (selector === '[data-cashier-method]') return methodSelect;
      return null;
    },
  };
  const dataAccess = createDataAccess(workspace, {
    checkoutMixedCashierSale: async (input) => {
      calls.push(input);
      const sequence = String(calls.length).padStart(3, '0');
      const result = { sale_id: null, service_sale_id: null, service_code: null };
      if (input.productItems.length) {
        result.sale_id = `product-sale-${sequence}`;
        workspace.sales.push({
          id: result.sale_id, code: `SALE-${sequence}`, member_id: input.memberId,
          cashier_id: 'staff-1', payment_method: input.paymentMethod, total_amount: 5000,
          status: 'Selesai', created_at: '2026-12-08T10:00:00Z',
        });
        workspace.sale_items.push({
          sale_id: result.sale_id, product_id: 'product-1', product_name: 'Air mineral',
          unit_price: 5000, quantity: 1, subtotal: 5000,
        });
      }
      if (input.serviceItems.length) {
        result.service_sale_id = `service-sale-${sequence}`;
        result.service_code = `SERVICE-${sequence}`;
        workspace.service_sales.push({
          id: result.service_sale_id, code: result.service_code, member_id: input.memberId,
          cashier_id: 'staff-1', payment_method: input.paymentMethod, total_amount: 250000,
          status: 'Selesai', created_at: '2026-12-08T10:00:00Z',
        });
        workspace.service_sale_items.push({
          service_sale_id: result.service_sale_id, product_id: 'offering-1', offering_name: 'Gym 30 Hari',
          kind: 'gym_activation', unit_price: 250000, quantity: 1, subtotal: 250000,
        });
      }
      return { data: result, error: null };
    },
  });
  const harness = createAdminHarness(createStorage(), {
    role: 'super_admin',
    initialModule: 'cashier',
    panelContents: { cashier: panel },
    cashierReceiptModal: receiptModal,
    dataAccess,
  });
  const click = async (action, id, cartKey) => {
    const target = {
      dataset: { action, id, cartKey },
      closest(selector) {
        if (selector === '[data-action], [data-go-module]') return this;
        if (selector === '[data-admin-content]') return panel;
        return null;
      },
    };
    await harness.listeners.get('click')({ target });
  };
  const filter = async (cashierFilter) => {
    const target = {
      dataset: { cashierFilter },
      matches: (selector) => selector === '[data-cashier-filter]',
      closest(selector) {
        if (selector === '[data-cashier-filter]') return this;
        if (selector === '[data-admin-content]') return panel;
        return null;
      },
    };
    await harness.listeners.get('click')({ target });
  };

  await harness.ready;
  await filter('services');
  assert.match(panel.innerHTML, /Gym 30 Hari/);
  assert.match(panel.innerHTML, /Layanan Gym \/ PT/);
  assert.doesNotMatch(panel.innerHTML, /Air mineral/);
  assert.doesNotMatch(panel.innerHTML, /Stok habis|PT Nonaktif|Stok 0/);
  await filter('products');
  assert.match(panel.innerHTML, /Air mineral/);
  assert.doesNotMatch(panel.innerHTML, /Gym 30 Hari/);
  assert.doesNotMatch(panel.innerHTML, /Stok habis/);
  await filter('all');
  await click('service-cart-add', 'offering-1');
  await click('checkout');
  assert.equal(calls.length, 0);
  assert.match(notice.textContent, /Pilih member/);

  memberSelect.value = 'member-1';
  await click('checkout');
  assert.deepEqual(calls, [{
    productItems: [],
    serviceItems: [{ productId: 'offering-1', quantity: 1 }],
    memberId: 'member-1',
    paymentMethod: 'qris',
  }]);
  assert.match(notice.textContent, /SERVICE-001/);
  assert.equal(receiptModal.dataset.transactionId, 'service-sale-001');
  assert.match(receiptPreview.innerHTML, /SERVICE-001/);
  assert.match(receiptPreview.innerHTML, /Gym 30 Hari/);
  const dashboardHtml = fs.readFileSync(path.join(__dirname, '../admin/dashboard.html'), 'utf8');
  assert.match(dashboardHtml, /data-action="print-cashier-receipt"/);

  await click('cart-add', 'product-1');
  assert.match(panel.innerHTML, /<th>No\.<\/th>/);
  assert.match(panel.innerHTML, /<td data-label="No\.">1<\/td>/);
  await click('service-cart-add', 'offering-1');
  assert.match(panel.innerHTML, /Air mineral/);
  assert.match(panel.innerHTML, /Gym 30 Hari/);
  assert.doesNotMatch(notice.textContent, /tidak dapat dicampur/i);
  await click('checkout');
  assert.deepEqual(calls[1], {
    productItems: [{ productId: 'product-1', quantity: 1 }],
    serviceItems: [{ productId: 'offering-1', quantity: 1 }],
    memberId: 'member-1',
    paymentMethod: 'qris',
  });
  assert.match(receiptPreview.innerHTML, /Air mineral/);
  assert.match(receiptPreview.innerHTML, /Gym 30 Hari/);
  assert.match(panel.innerHTML, /Air mineral/);
  await click('cart-remove', 'product-1', 'product:product-1');
});

test('admin maps service products and service cashier sales from the Supabase workspace', async () => {
  const serviceSaleDate = `${localDate()}T10:00:00+07:00`;
  const harness = createAdminHarness(createStorage(), {
    role: 'super_admin',
    initialModule: 'products',
    workspace: {
      user_profiles: [{ id: 'member-1', role: 'member', full_name: 'Member Satu', account_status: 'aktif' }],
      products: [{
        id: 'offering-1', name: 'Gym 30 Hari', category: 'Layanan Gym', unit_price: 250000,
        stock: 0, status: 'Aktif', product_type: 'service', service_kind: 'gym_activation',
        duration_value: 30, duration_unit: 'days', gym_bonus_months: 0,
      }],
      service_sales: [{
        id: 'service-sale-1', code: 'SVC-001', member_id: 'member-1', cashier_id: 'staff-1',
        payment_method: 'gesek_tunai', total_amount: 250000, status: 'Selesai', created_at: serviceSaleDate,
      }],
      service_sale_items: [{
        service_sale_id: 'service-sale-1', offering_id: 'offering-1',
        service_transaction_id: 'linked-transaction-1', offering_name: 'Gym 30 Hari',
        kind: 'gym_activation', unit_price: 250000, quantity: 1, subtotal: 250000,
      }],
      service_transactions: [{
        id: 'linked-transaction-1', code: 'LEGACY-001', member_id: 'member-1',
        kind: 'gym_baru', duration_months: 1, total_amount: 250000, status: 'disetujui',
        created_at: serviceSaleDate,
      }],
    },
  });

  await harness.ready;
  const productsHtml = renderAdminModule('products', { role: 'super_admin' });
  const cashierHtml = renderAdminModule('cashier', { role: 'super_admin' });
  const dashboardHtml = renderAdminModule('dashboard', { role: 'super_admin' });
  assert.match(productsHtml, /Gym 30 Hari/);
  assert.doesNotMatch(productsHtml, /data-service-offering-form/);
  assert.match(productsHtml, /Tambah Layanan Gym/);
  assert.match(cashierHtml, /Gym 30 Hari/);
  assert.match(dashboardHtml, /Pendapatan Tercatat<\/span><strong>Rp\s*250\.000/);
  assert.doesNotMatch(dashboardHtml, /Pendapatan Tercatat<\/span><strong>Rp\s*500\.000/);
  const html = renderAdminModule('transactions', { role: 'super_admin' });
  assert.match(html, /SVC-001/);
  assert.match(html, /Gesek Tunai/);
  assert.doesNotMatch(html, /LEGACY-001/);
});

test('service popup creates a product row and reopens it with saved values for editing', async () => {
  let workspace;
  const harness = createModalHarness(createStorage(), 'admin', {}, {
    createServiceProduct: async (input) => {
      const record = {
        id: 'service-1',
        name: input.name,
        category: 'Layanan Gym',
        unit_price: input.price,
        stock: 0,
        status: input.isActive ? 'Aktif' : 'Nonaktif',
        product_type: 'service',
        service_kind: input.kind,
        description: input.description,
        member_effect: input.memberEffect,
        duration_value: input.durationValue,
        duration_unit: input.durationUnit,
        gym_bonus_months: input.gymBonusMonths,
      };
      workspace.products.push(record);
      return { data: record, error: null };
    },
    updateServiceProduct: async (id, input) => {
      const record = workspace.products.find((product) => product.id === id);
      Object.assign(record, {
        name: input.name,
        unit_price: input.price,
        status: input.isActive ? 'Aktif' : 'Nonaktif',
        service_kind: input.kind,
        description: input.description,
        member_effect: input.memberEffect,
        duration_value: input.durationValue,
        duration_unit: input.durationUnit,
        gym_bonus_months: input.gymBonusMonths,
      });
      return { data: record, error: null };
    },
  });
  workspace = harness.workspace;
  const previousBootstrap = global.bootstrap;
  global.bootstrap = {
    Modal: {
      getOrCreateInstance: () => ({
        show: () => { harness.modal.shown = true; },
        hide: () => { harness.modal.shown = false; },
      }),
    },
  };

  try {
    await harness.ready;
    const trigger = {
      dataset: { action: 'open-admin-modal', module: 'products', productType: 'service' },
      closest(selector) {
        return selector === '[data-action], [data-go-module]' ? this : null;
      },
    };
    await harness.listeners.get('click')({ target: trigger });
    assert.equal(harness.modal.shown, true);
    assert.equal(harness.title.textContent, 'Tambah Layanan Gym');
    assert.match(harness.fields.innerHTML, /name="kind"/);
    assert.match(harness.fields.innerHTML, /name="durationValue"/);
    assert.doesNotMatch(harness.fields.innerHTML, /name="stock"/);
    harness.modalListeners.get('shown.bs.modal')();
    harness.form.elements = [
      { name: 'id', value: '' },
      { name: 'productType', value: 'service' },
      { name: 'name', value: 'Gym 30 Hari' },
      { name: 'kind', value: 'gym_activation' },
      { name: 'description', value: 'Akses gym' },
      { name: 'memberEffect', value: 'Masa aktif gym' },
      { name: 'price', value: '250000' },
      { name: 'durationValue', value: '30' },
      { name: 'durationUnit', value: 'days' },
      { name: 'gymBonusMonths', value: '0' },
      { name: 'status', value: 'Aktif' },
    ];
    harness.form.closest = (selector) => selector === '[data-admin-form]' ? harness.form : null;
    await harness.listeners.get('submit')({ target: harness.form, preventDefault() {} });

    assert.equal(workspace.products.length, 1);
    assert.deepEqual({
      category: workspace.products[0].category,
      product_type: workspace.products[0].product_type,
      stock: workspace.products[0].stock,
      service_kind: workspace.products[0].service_kind,
      duration_value: workspace.products[0].duration_value,
    }, {
      category: 'Layanan Gym',
      product_type: 'service',
      stock: 0,
      service_kind: 'gym_activation',
      duration_value: 30,
    });

    assert.equal(openAdminModal('products', 'service-1'), true);
    assert.equal(harness.title.textContent, 'Ubah Layanan Gym');
    assert.match(harness.fields.innerHTML, /name="name"[^>]*value="Gym 30 Hari"/);
    assert.match(harness.fields.innerHTML, /name="durationValue"[^>]*value="30"/);
    assert.doesNotMatch(harness.fields.innerHTML, /name="stock"/);
  } finally {
    if (previousBootstrap === undefined) delete global.bootstrap;
    else global.bootstrap = previousBootstrap;
  }
});

test('opening an admin module does not seed demo users or operational records', () => {
  const storage = createStorage();

  renderAdminModule('products', { storage, role: 'super_admin' });

  ['users', 'admin_employees', 'admin_employee_attendance', 'admin_products', 'admin_expenses', 'admin_payroll']
    .forEach((key) => assert.equal(storage.getItem(key), null, `${key} should remain empty`));
});

test('admin module hydrates rows from the Supabase workspace', async () => {
  const { ready } = createAdminHarness(createStorage(), {
    workspace: {
      employees: [{ id: 'employee-uuid', full_name: 'Andi', job_title: 'Pelatih', department: 'Operasional', phone: '0812', status: 'Aktif' }],
    },
  });
  await ready;
  const html = renderAdminModule('employees');
  assert.match(html, /Andi/);
  assert.match(html, /Pelatih/);
});

test('record tables show QR actions only for employees, members, and staff', () => {
  const data = makeAdminData({
    employees: [{ id: 'EMP-1', name: 'Sari' }],
    users: [{ id_user: 'MEM-1', role: 'member', nama_lengkap: 'Budi' }],
    staff: [{ id: 'PROFILE-1', staffAccountId: 'STAFF-1', name: 'Rina' }],
  });
  for (const moduleId of ['employees', 'members', 'staff']) {
    assert.match(renderAdminModule(moduleId, { data, role: 'admin' }), /data-action="show-qr-record"/, moduleId);
  }
  for (const moduleId of ['products', 'expenses', 'payroll']) {
    assert.doesNotMatch(renderAdminModule(moduleId, { data, role: 'admin' }), /data-action="show-qr-record"/, moduleId);
  }
  const qrData = makeAdminData({
    users: [{ id_user: 'MEM-1', role: 'member', nama_lengkap: 'Budi' }],
    qrRecords: [{
      id: 'QR-1', categoryKey: 'member', recordId: 'MEM-1', name: 'Budi',
      payload: 'MAXGYM:member:MEM-1',
    }],
  });
  const qrHtml = renderAdminModule('qr', { data: qrData, role: 'admin' });
  assert.match(qrHtml, /data-action="download-qr-image"/);
  assert.match(qrHtml, /data-qr-payload="MAXGYM:member:MEM-1"/);
});

test('show QR creates one database QR per identity type and reuses it on repeat clicks', async () => {
  const harness = createAdminHarness(createStorage(), {
    workspace: {
      employees: [{ id: 'EMP-1', full_name: 'Sari', status: 'Aktif' }],
      user_profiles: [{ id: 'MEM-1', role: 'member', full_name: 'Budi', account_status: 'aktif' }],
      staff_accounts: [{ id: 'STAFF-1', profile_id: 'PROFILE-1', full_name: 'Rina', staff_type: 'kasir', status: 'Aktif' }],
    },
  });
  await harness.ready;
  const notice = { textContent: '', querySelector: () => null };
  const makeTarget = (module, id) => ({
    dataset: { action: 'show-qr-record', module, id },
    closest(selector) {
      if (selector === '[data-action], [data-go-module]') return this;
      if (selector === '[data-admin-content]') return notice;
      return null;
    },
  });
  const click = harness.listeners.get('click');
  for (const [module, id] of [['employees', 'EMP-1'], ['members', 'MEM-1'], ['staff', 'PROFILE-1']]) {
    await click({ target: makeTarget(module, id) });
  }

  assert.deepEqual(harness.workspace.qr_codes.map(({ category, employee_id, member_id, staff_account_id }) => ({
    category, employee_id, member_id, staff_account_id,
  })), [
    { category: 'pegawai', employee_id: 'EMP-1', member_id: undefined, staff_account_id: undefined },
    { category: 'member', employee_id: undefined, member_id: 'MEM-1', staff_account_id: undefined },
    { category: 'penjaga', employee_id: undefined, member_id: undefined, staff_account_id: 'STAFF-1' },
  ]);
  assert.deepEqual(harness.workspace.qr_codes.map(({ payload }) => payload), [
    '3DGYM:pegawai:EMP-1',
    '3DGYM:member:MEM-1',
    '3DGYM:penjaga:STAFF-1',
  ]);
  for (const [module, id] of [['employees', 'EMP-1'], ['members', 'MEM-1'], ['staff', 'PROFILE-1']]) {
    await click({ target: makeTarget(module, id) });
  }
  assert.equal(harness.workspace.qr_codes.length, 3);
});

test('cashier can generate a missing QR for an existing staff account', async () => {
  const notice = { textContent: '', hidden: true, className: '' };
  const panel = {
    querySelector(selector) {
      return selector === '[data-qr-category-notice]' ? notice : null;
    },
    closest(selector) {
      return selector === '[data-admin-content]' ? panel : null;
    },
  };
  const harness = createAdminHarness(createStorage(), {
    role: 'kasir',
    workspace: {
      staff_accounts: [{
        id: 'STAFF-1', profile_id: 'PROFILE-1', full_name: 'Kasir Satu',
        staff_type: 'kasir', status: 'Aktif',
      }],
    },
    panelContents: { qr: panel },
  });
  await harness.ready;

  const target = {
    dataset: { action: 'generate-qr-record', category: 'penjaga', id: 'STAFF-1' },
    closest(selector) {
      if (selector === '[data-action]') return this;
      if (selector === '[data-admin-content]' || selector === '[data-qr-category]') return panel;
      return null;
    },
  };
  await harness.listeners.get('click')({ target });

  assert.equal(harness.workspace.qr_codes.length, 1);
  assert.equal(harness.workspace.qr_codes[0].category, 'penjaga');
  assert.equal(harness.workspace.qr_codes[0].staff_account_id, 'STAFF-1');
  assert.equal(notice.textContent, '');
});

test('new employee registration automatically creates its QR record', async () => {
  const harness = createModalHarness(createStorage());
  await harness.ready;
  openAdminModal('employees');
  harness.form.closest = (selector) => selector === '[data-admin-form]' ? harness.form : null;
  harness.form.elements = [
    { name: 'id', value: '' }, { name: 'name', value: 'Sari' }, { name: 'title', value: 'Pelatih' },
    { name: 'department', value: 'Operasional' }, { name: 'phone', value: '0812' }, { name: 'status', value: 'Aktif' },
  ];
  await harness.listeners.get('submit')({ target: harness.form, preventDefault() {} });
  assert.equal(harness.workspace.qr_codes.length, 1);
  assert.equal(harness.workspace.qr_codes[0].category, 'pegawai');
  assert.equal(harness.workspace.qr_codes[0].employee_id, 'employees-1');
});

test('new staff registration resolves the staff-account ID before creating its QR', async () => {
  const harness = createModalHarness(createStorage());
  harness.dataAccess.saveStaffAccount = async (payload) => {
    harness.workspace.staff_accounts.push({
      id: 'STAFF-NEW', profile_id: 'PROFILE-NEW', full_name: payload.full_name,
      email: payload.email, staff_type: payload.role, status: payload.status,
    });
    return { data: { id: 'PROFILE-NEW' }, error: null };
  };
  await harness.ready;
  openAdminModal('staff');
  harness.form.closest = (selector) => selector === '[data-admin-form]' ? harness.form : null;
  harness.form.elements = [
    { name: 'id', value: '' }, { name: 'name', value: 'Rina' }, { name: 'email', value: 'rina@example.test' },
    { name: 'role', value: 'kasir' }, { name: 'status', value: 'Aktif' }, { name: 'password', value: 'password123' },
  ];
  await harness.listeners.get('submit')({ target: harness.form, preventDefault() {} });
  assert.equal(harness.workspace.qr_codes.length, 1);
  assert.equal(harness.workspace.qr_codes[0].category, 'penjaga');
  assert.equal(harness.workspace.qr_codes[0].staff_account_id, 'STAFF-NEW');
});

test('new cashier member registration automatically creates its QR', async () => {
  const memberListeners = new Map();
  const form = {
    dataset: {},
    elements: [{ name: 'nama_lengkap', value: 'Budi' }, { name: 'email', value: 'budi@example.test' }],
    addEventListener(type, listener) { memberListeners.set(type, listener); },
    reset() { this.wasReset = true; },
  };
  const harness = createAdminHarness(createStorage(), {
    createMemberForm: form,
  });
  harness.dataAccess.createAdminMember = async (values) => {
    harness.workspace.members.push({
      id: 'MEM-NEW', profile_id: null, member_number: 1, full_name: values.full_name,
      email: values.email, status: 'aktif',
    });
    return { data: { id: 'MEM-NEW' }, error: null };
  };
  harness.dataAccess.uploadMemberProfileImage = async () => {
    assert.fail('Registration without a photo must not upload an image.');
  };
  await harness.ready;
  await memberListeners.get('submit')({ target: form, preventDefault() {} });
  assert.equal(harness.workspace.qr_codes.length, 1);
  assert.equal(harness.workspace.qr_codes[0].category, 'member');
  assert.equal(harness.workspace.qr_codes[0].member_id, 'MEM-NEW');
  assert.equal(form.wasReset, true);
});

test('QR viewer download button saves a PNG and reports success', async () => {
  const modalListeners = new Map();
  const notice = { hidden: true, textContent: '', className: '', setAttribute(name, value) { this[name] = value; } };
  const modal = {
    dataset: {},
    addEventListener(type, listener) { modalListeners.set(type, listener); },
    querySelector(selector) { return selector === '[data-qr-viewer-notice]' ? notice : null; },
  };
  let downloadedLink;
  const document = {
    body: { appendChild(link) { downloadedLink = link; } },
    createElement(tag) {
      if (tag === 'div') return { querySelector: (selector) => selector === 'canvas' ? { toDataURL: () => 'data:image/png;base64,abc' } : null };
      return { click() { this.clicked = true; }, remove() {} };
    },
  };
  const harness = createAdminHarness(createStorage(), {
    qrViewerModal: modal,
    body: document.body,
    createElement: document.createElement,
  });
  const previousQrCode = global.QRCode;
  global.QRCode = function QRCode() {};
  try {
    await harness.ready;
    await modalListeners.get('click')({
      target: {
        dataset: { action: 'download-qr-image', qrPayload: 'MAXGYM:member:MEM-1', qrName: 'Budi', qrId: 'MEM-1' },
        closest(selector) { return selector === '[data-action="download-qr-image"]' ? this : null; },
      },
    });
  } finally {
    if (previousQrCode === undefined) delete global.QRCode;
    else global.QRCode = previousQrCode;
  }
  assert.equal(downloadedLink.download, 'maxgym-qr-Budi-MEM-1.png');
  assert.equal(downloadedLink.href, 'data:image/png;base64,abc');
  assert.equal(downloadedLink.clicked, true);
  assert.equal(notice.hidden, false);
  assert.equal(notice.textContent, 'QR berhasil diunduh.');
});

test('edit action opens modal with selected record', async () => {
  const storage = createStorage();
  const { modal, title, fields, modalListeners, focusable, ready } = createModalHarness(storage, 'admin', {
    products: [{ id: 'PRD-EDIT', name: 'Handuk latihan', category: 'Perlengkapan', unit_price: 35000, stock: 7, status: 'Aktif' }],
  });
  const previousBootstrap = global.bootstrap;
  global.bootstrap = { Modal: { getOrCreateInstance: () => ({ show: () => { modal.shown = true; }, hide: () => { modal.shown = false; } }) } };

  try {
    await ready;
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

test('product CRUD modal does not mutate membership tariffs', async () => {
  const storage = createStorage();
  storage.setItem('member_gym', JSON.stringify([{ id: 'GYM-1', plan: 'Bulanan' }]));
  storage.setItem('paket_pt', JSON.stringify([{ id: 'PT-1', jenis_paket: 'paket_3' }]));
  const before = ['member_gym', 'paket_pt'].map((key) => storage.getItem(key));
  const { listeners, form, modal, ready, workspace } = createModalHarness(storage);
  const previousBootstrap = global.bootstrap;
  global.bootstrap = { Modal: { getOrCreateInstance: () => ({ show: () => { modal.shown = true; }, hide: () => { modal.shown = false; } }) } };

  try {
    await ready;
    assert.equal(openAdminModal('products'), true);
    form.dataset.adminForm = 'products';
    form.elements = [
      { name: 'id', value: '' }, { name: 'name', value: 'Protein shake' },
      { name: 'category', value: 'Nutrisi' }, { name: 'price', value: '22000' },
      { name: 'stock', value: '12' }, { name: 'status', value: 'Aktif' },
    ];
    await listeners.get('submit')({
      preventDefault() {},
      target: { closest: (selector) => selector === '[data-admin-form]' ? form : null },
    });
    assert.equal(workspace.products[0].name, 'Protein shake');
    assert.deepEqual(['member_gym', 'paket_pt'].map((key) => storage.getItem(key)), before);
  } finally {
    if (previousBootstrap === undefined) delete global.bootstrap;
    else global.bootstrap = previousBootstrap;
  }
});

test('editing a member updates its profile and membership through the admin endpoint', async () => {
  const storage = createStorage();
  const profile = {
    id: 'profile-uuid',
    role: 'member',
    full_name: 'Budi',
    email: 'budi@example.com',
    phone: '0812',
    address: 'Bandung',
    account_status: 'aktif',
  };
  let updatedMember;
  let workspace;
  const harness = createModalHarness(storage, 'admin', {
    user_profiles: [profile],
  }, {
    updateAdminMember: async (values) => {
      updatedMember = values;
      workspace.user_profiles[0] = { ...workspace.user_profiles[0], full_name: values.full_name, phone: values.phone, address: values.address };
      return { data: { id: values.memberId }, error: null };
    },
  });
  const { listeners, form, ready } = harness;
  workspace = harness.workspace;

  await ready;
  assert.equal(openAdminModal('members', profile.id), true);
  form.elements = [
    { name: 'id', value: profile.id },
    { name: 'nama_lengkap', value: 'Budi Updated' },
    { name: 'email', value: 'budi@example.com' },
    { name: 'no_telepon', value: '0813' },
    { name: 'tanggal_lahir', value: '1995-02-03' },
    { name: 'tempat_lahir', value: 'Sukabumi' },
    { name: 'jenis_kelamin', value: 'L' },
    { name: 'alamat', value: 'Sukabumi' },
    { name: 'joinDate', value: '2026-01-01' },
    { name: 'expirationDate', value: '2027-01-01' },
  ];
  await listeners.get('submit')({
    preventDefault() {},
    target: { closest: (selector) => selector === '[data-admin-form]' ? form : null },
  });

  assert.equal(updatedMember.memberId, profile.id);
  assert.equal(updatedMember.expiration_date, '2027-01-01');
  assert.equal(workspace.user_profiles[0].full_name, 'Budi Updated');
  assert.equal(workspace.user_profiles[0].account_status, 'aktif');
});

test('member edit modal exposes an optional accessible photo picker only for edits', async () => {
  const storage = createStorage();
  const profile = {
    id: 'profile-photo-uuid',
    role: 'member',
    full_name: 'Budi',
    email: 'budi@example.com',
    account_status: 'aktif',
  };
  const harness = createModalHarness(storage, 'admin', {
    user_profiles: [profile],
  });
  await harness.ready;
  const staleNotice = { textContent: 'Foto sebelumnya gagal diproses.' };
  harness.modal.querySelector = (selector) => ({
    '[data-admin-modal-title]': harness.title,
    '[data-admin-modal-fields]': harness.fields,
    '[data-admin-notice]': staleNotice,
  })[selector] || null;

  assert.equal(openAdminModal('members', profile.id), true);
  assert.match(harness.fields.innerHTML, /<label[^>]*for="edit-member-profile-image"/);
  assert.match(harness.fields.innerHTML, /<input[^>]*id="edit-member-profile-image"[^>]*name="profile_image"[^>]*type="file"[^>]*accept="image\/\*"/);
  assert.match(harness.fields.innerHTML, /<img[^>]*id="edit-member-profile-image-preview"[^>]*alt="Pratinjau foto profil member"[^>]*width="96"[^>]*height="96"[^>]*hidden/);
  assert.equal(harness.form.dataset.adminForm, 'members');
  assert.equal(staleNotice.textContent, '');
});

test('member edit previews selected images and releases URLs on replace, clear, reset, and close', async () => {
  const storage = createStorage();
  const profile = {
    id: 'profile-preview',
    role: 'member',
    full_name: 'Budi',
    email: 'budi@example.com',
    account_status: 'aktif',
  };
  const harness = createModalHarness(storage, 'admin', { user_profiles: [profile] }, {
    uploadMemberProfileImage: async () => {
      assert.fail('Selecting a photo must not upload it before the member form is submitted.');
    },
  });
  const input = createPhotoPreviewTarget({ files: [] });
  const preview = createPhotoPreviewTarget({ hidden: true });
  const modalEvents = createPhotoPreviewTarget({});
  const formEvents = createPhotoPreviewTarget({});
  harness.fields.querySelector = (selector) => ({
    '#edit-member-profile-image': input,
    '#edit-member-profile-image-preview': preview,
  }[selector] || null);
  harness.modal.addEventListener = modalEvents.addEventListener;
  harness.modal.removeEventListener = modalEvents.removeEventListener;
  harness.modal.dispatch = modalEvents.dispatch;
  harness.form.addEventListener = formEvents.addEventListener;
  harness.form.removeEventListener = formEvents.removeEventListener;
  harness.form.dispatch = formEvents.dispatch;
  harness.form.reset = function resetForm() {
    this.wasReset = true;
    this.dispatch('reset');
  };
  await harness.ready;

  await withMemberPhotoPreviewUrls(async ({ revoked }) => {
    assert.equal(openAdminModal('members', profile.id), true);
    input.files = [createMemberPhotoFixture('image/png')];
    input.dispatch('change');
    assert.equal(preview.hidden, false);
    assert.equal(preview.src, 'blob:member-preview-1');

    input.files = [createMemberPhotoFixture('image/jpeg')];
    input.dispatch('change');
    assert.deepEqual(revoked, ['blob:member-preview-1']);
    assert.equal(preview.src, 'blob:member-preview-2');

    input.files = [];
    input.dispatch('change');
    assert.deepEqual(revoked, ['blob:member-preview-1', 'blob:member-preview-2']);
    assert.equal(preview.hidden, true);

    input.files = [createMemberPhotoFixture('image/png')];
    input.dispatch('change');
    harness.form.reset();
    assert.deepEqual(revoked, ['blob:member-preview-1', 'blob:member-preview-2', 'blob:member-preview-3']);
    assert.equal(preview.hidden, true);

    input.files = [createMemberPhotoFixture('image/png')];
    input.dispatch('change');
    harness.modal.dispatch('hidden.bs.modal');
    assert.deepEqual(revoked, [
      'blob:member-preview-1',
      'blob:member-preview-2',
      'blob:member-preview-3',
      'blob:member-preview-4',
    ]);
    assert.equal(preview.hidden, true);
  });
});

test('member edit converts first and replaces an existing fixed photo without persisting the path again', async () => {
  const storage = createStorage();
  const profile = { id: 'profile-fixed', role: 'member', full_name: 'Budi', account_status: 'aktif' };
  const memberId = '00000000-0000-0000-0000-000000000101';
  const fixedPath = `${memberId}/profile.webp`;
  const calls = [];
  const browserEvents = [];
  const harness = createModalHarness(storage, 'admin', {
    user_profiles: [profile],
    members: [{ id: memberId, profile_id: profile.id, profile_image_path: fixedPath, full_name: 'Budi', status: 'aktif' }],
  }, {
    updateAdminMember: async (values) => {
      calls.push(['update', values]);
      return { data: { id: memberId }, error: null };
    },
    uploadMemberProfileImage: async (id, blob) => {
      calls.push(['upload', id, blob]);
      return { data: { path: fixedPath }, error: null };
    },
    updateAdminMemberProfileImage: async (id, path) => {
      calls.push(['persist', id, path]);
      return { data: { id }, error: null };
    },
  });
  await harness.ready;
  assert.equal(openAdminModal('members', profile.id), true);
  const fileInput = { name: 'profile_image', value: 'portrait.jpg', files: [createMemberPhotoFixture('image/jpeg')] };
  harness.form.querySelector = (selector) => selector === '[name="profile_image"]' ? fileInput : null;
  harness.form.elements = [
    { name: 'id', value: profile.id },
    { name: 'nama_lengkap', value: 'Budi Updated' },
  ];

  await withMemberImageBrowser({ events: browserEvents }, async () => {
    await harness.listeners.get('submit')({
      preventDefault() {},
      target: { closest: (selector) => selector === '[data-admin-form]' ? harness.form : null },
    });
  });

  assert.deepEqual(browserEvents, ['decode:image/jpeg', 'encode:image/webp']);
  assert.deepEqual(calls.map(([type]) => type), ['update', 'upload']);
  assert.equal(calls[1][1], memberId);
  assert.equal(calls[1][2].type, 'image/webp');
});

test('member edit with no image preserves photo state and conversion failure prevents updates', async () => {
  const storage = createStorage();
  const profile = { id: 'profile-preserve', role: 'member', full_name: 'Budi', account_status: 'aktif' };
  const fixedPath = '00000000-0000-0000-0000-000000000102/profile.webp';
  let updateCalls = 0;
  let uploadCalls = 0;
  let persistCalls = 0;
  const harness = createModalHarness(storage, 'admin', {
    user_profiles: [profile],
    members: [{ id: '00000000-0000-0000-0000-000000000102', profile_id: profile.id, profile_image_path: fixedPath }],
  }, {
    updateAdminMember: async () => { updateCalls += 1; return { data: { id: profile.id }, error: null }; },
    uploadMemberProfileImage: async () => { uploadCalls += 1; return { data: { path: fixedPath }, error: null }; },
    updateAdminMemberProfileImage: async () => { persistCalls += 1; return { data: { id: profile.id }, error: null }; },
  });
  await harness.ready;
  assert.equal(openAdminModal('members', profile.id), true);
  harness.form.closest = (selector) => selector === '#admin-record-modal' ? harness.modal : null;
  harness.form.querySelector = () => null;
  harness.form.elements = [{ name: 'id', value: profile.id }, { name: 'nama_lengkap', value: 'Budi Updated' }];

  await harness.listeners.get('submit')({
    preventDefault() {},
    target: { closest: (selector) => selector === '[data-admin-form]' ? harness.form : null },
  });
  assert.equal(updateCalls, 1);
  assert.equal(uploadCalls, 0);
  assert.equal(persistCalls, 0);

  updateCalls = 0;
  harness.form.querySelector = () => ({ name: 'profile_image', value: 'bad.pdf', files: [createMemberPhotoFixture('application/pdf')] });
  await harness.listeners.get('submit')({
    preventDefault() {},
    target: { closest: (selector) => selector === '[data-admin-form]' ? harness.form : null },
  });
  assert.equal(updateCalls, 0);
  assert.equal(uploadCalls, 0);
  assert.equal(persistCalls, 0);
});

test('member edit reports saved fields and failed photo persistence distinctly', async () => {
  const storage = createStorage();
  const profile = { id: 'profile-partial', role: 'member', full_name: 'Budi', account_status: 'aktif' };
  const memberId = '00000000-0000-0000-0000-000000000103';
  const path = `${memberId}/profile.webp`;
  const notice = { textContent: '' };
  const harness = createModalHarness(storage, 'admin', {
    user_profiles: [profile],
  }, {
    updateAdminMember: async () => ({ data: { id: memberId }, error: null }),
    uploadMemberProfileImage: async () => ({ data: { path }, error: null }),
    updateAdminMemberProfileImage: async () => ({ data: null, error: new Error('Path foto gagal disimpan.') }),
  });
  await harness.ready;
  harness.document.querySelector = (selector) => {
    if (selector === '#admin-record-modal') return harness.modal;
    if (selector === '#admin-record-form') return harness.form;
    return null;
  };
  harness.modal.querySelector = (selector) => ({
    '[data-admin-modal-title]': harness.title,
    '[data-admin-modal-fields]': harness.fields,
    '[data-admin-notice]': notice,
  })[selector] || null;
  harness.form.closest = (selector) => selector === '#admin-record-modal' ? harness.modal : null;
  assert.equal(openAdminModal('members', profile.id), true);
  harness.form.querySelector = () => ({
    name: 'profile_image',
    value: 'portrait.png',
    files: [createMemberPhotoFixture('image/png')],
  });
  harness.form.elements = [{ name: 'id', value: profile.id }, { name: 'nama_lengkap', value: 'Budi Updated' }];

  await withMemberImageBrowser({}, async () => {
    await harness.listeners.get('submit')({
      preventDefault() {},
      target: { closest: (selector) => selector === '[data-admin-form]' ? harness.form : null },
    });
  });

  assert.match(notice.textContent, /Perubahan member berhasil disimpan, tetapi foto profil tidak tersimpan/);
});

test('dashboard keeps existing summary and adds the four operational counts', () => {
  const data = makeAdminData({
    users: [
    { id_user: 'USR-SA', role: 'super_admin' },
    { id_user: 'USR-CASH', role: 'kasir' },
    { id_user: 'USR-M1', role: 'member' },
    { id_user: 'USR-M2', role: 'member' },
    ],
    employees: [{ id: 'EMP-1' }, { id: 'EMP-2' }],
  });

  assert.deepEqual(getDashboardCounts(data), {
    petugas: 2,
    pegawai: 2,
    petugasAbsensi: 1,
    member: 2,
  });

  const html = renderAdminModule('overview', { data });
  assert.match(html, /Total Member/);
  assert.match(html, /Transaksi Hari Ini/);
  assert.match(html, /Pendapatan Tercatat/);
  assert.match(html, /Ringkasan Operasional/);
  assert.match(html, /<span>Petugas<\/span>/);
  assert.match(html, /<span>Pegawai<\/span>/);
  assert.match(html, /<span>Petugas Absensi<\/span>/);
  assert.match(html, /<span>Member<\/span>/);
});

test('dashboard figures stay empty on fresh database instead of showing sample data', () => {
  const { localDate } = require('../assets/js/admin.js');
  const today = localDate();
  const html = renderAdminModule('overview', { data: makeAdminData() });

  assert.doesNotMatch(html, /admin_demo|dummy|sample data/i);
  assert.match(html, new RegExp(`<time datetime="${today}">`));
  ['<span>Petugas</span><strong>0</strong>', '<span>Pegawai</span><strong>0</strong>',
    '<span>Petugas Absensi</span><strong>0</strong>', '<span>Member</span><strong>0</strong>']
    .forEach((snippet) => assert.ok(html.includes(snippet), snippet));
  assert.doesNotMatch(html, /data-action="reload-admin-data"/);
  assert.match(html, /dibaca langsung dari database\./);
  assert.match(html, /0 catatan/);
  assert.match(html, /0 kehadiran \/ 7 hari/);
});

test('dashboard business dates follow Asia/Jakarta for timestamps and records', () => {
  const { businessDate, localDate } = require('../assets/js/admin.js');

  assert.equal(businessDate('2026-12-06'), '2026-12-06');
  assert.equal(businessDate('2026-12-06T18:27:00+00:00'), '2026-12-07');
  assert.equal(businessDate(''), '');
  assert.match(localDate(), /^\d{4}-\d{2}-\d{2}$/);
});

test('dashboard sums revenue and attendance only from matching business dates', () => {
  const { businessDate, localDate } = require('../assets/js/admin.js');
  const stamp = (offsetDays, hourJakarta) => {
    const date = localDate(offsetDays);
    return new Date(`${date}T${String(hourJakarta).padStart(2, '0')}:00:00+07:00`).toISOString();
  };
  assert.equal(businessDate(stamp(0, 10)), localDate());
  assert.equal(businessDate(stamp(0, 23)), localDate());
  assert.equal(businessDate(stamp(-1, 10)), localDate(-1));
  const data = makeAdminData({
    transactions: [
      { id: 'TRX-1', status: 'Selesai', date: stamp(0, 10), total: 50000 },
      { id: 'TRX-2', status: 'disetujui', date: stamp(0, 23), total_bayar: 30000 },
      { id: 'TRX-3', status: 'Selesai', date: stamp(-1, 10), total: 99999 },
      { id: 'TRX-4', status: 'menunggu', date: stamp(0, 10), total: 1000 },
    ],
    employeeAttendance: [{ id: 'EA-1', date: localDate(), status: 'Hadir', employeeId: 'EMP-1' }],
    memberAttendance: [{ id: 'MA-1', date: localDate(), status: 'Selesai' }, { id: 'MA-2', date: localDate(), status: 'Hadir' }],
  });

  const html = renderAdminModule('overview', { data });

  assert.match(html, /Transaksi Disetujui<\/span><strong>2<\/strong>/);
  assert.match(html, /Absensi Pegawai Hari Ini/);
  assert.ok(html.includes('1 catatan</span>'), 'pegawai hari ini satu catatan');
  assert.ok(html.includes('2 catatan</span>'), 'member hari ini dua catatan');
  assert.match(html, /admin-dash-revenue-value">Rp\s?80\.000</);
  assert.match(html, /179\.999/);
});

test('attendance line charts render seven labeled zero-value days', () => {
  const html = renderAdminModule('overview', { data: makeAdminData() });
  const charts = html.match(/<article class="admin-surface admin-dash-chart">[\s\S]*?<\/article>/g) || [];

  assert.equal(charts.length, 2);
  charts.forEach((chart) => {
    const points = chart.match(/<circle\b/g) || [];
    const dayLabels = chart.match(/<span class="admin-dash-chart-day">/g) || [];
    const values = chart.match(/<span class="admin-dash-chart-value">0<\/span>/g) || [];
    const accessibleDays = chart.match(/role="listitem" aria-label="[^"]+: 0 kehadiran"/g) || [];
    assert.match(chart, /<svg\b[^>]*aria-hidden="true"/);
    assert.match(chart, /class="admin-dash-chart-labels" role="list" aria-label=/);
    assert.match(chart, /<polyline\b[^>]*class="admin-dash-chart-line"/);
    assert.equal(points.length, 7);
    assert.equal(dayLabels.length, 7);
    assert.equal(values.length, 7);
    assert.equal(accessibleDays.length, 7);
    assert.doesNotMatch(chart, /admin-dash-bar/);
  });
});

test('attendance line charts plot seven equal daily totals', () => {
  const attendance = Array.from({ length: 7 }, (_, index) => ({
    id: `ATT-${index}`,
    date: localDate(index - 6),
    status: 'Hadir',
  }));
  const html = renderAdminModule('overview', {
    data: makeAdminData({ employeeAttendance: attendance, memberAttendance: attendance }),
  });
  const charts = html.match(/<article class="admin-surface admin-dash-chart">[\s\S]*?<\/article>/g) || [];

  assert.equal(charts.length, 2);
  charts.forEach((chart) => {
    const values = chart.match(/<span class="admin-dash-chart-value">1<\/span>/g) || [];
    const polyline = chart.match(/<polyline\b[^>]*points="([^"]+)"/);
    assert.equal(values.length, 7);
    assert.ok(polyline, 'chart has a plotted line');
    const coordinates = polyline[1].trim().split(/\s+/).map((point) => point.split(',').map(Number));
    assert.equal(coordinates.length, 7);
    assert.equal(new Set(coordinates.map(([, y]) => y)).size, 1);
  });
});

test('admin dashboard page has one dashboard panel, not a duplicate overview alias', () => {
  const html = fs.readFileSync(path.join(__dirname, '../admin/dashboard.html'), 'utf8');

  assert.equal((html.match(/data-admin-module-panel="dashboard"/g) || []).length, 1);
  assert.equal((html.match(/data-admin-module-panel="overview"/g) || []).length, 0);
});

test('attendance times always render HH:mm:ss without fractional commas or decimals', () => {
  const { normalizeAttendanceTime } = require('../assets/js/admin.js');
  assert.equal(normalizeAttendanceTime('08:27'), '08:27:00');
  assert.equal(normalizeAttendanceTime('18:51:38.324366'), '18:51:38');
  assert.equal(normalizeAttendanceTime('18:51:38,324366'), '18:51:38');
  assert.equal(normalizeAttendanceTime('18:51'), '18:51:00');
  assert.equal(normalizeAttendanceTime(null), '');
});

test('employee attendance captures immutable timestamp and job title', () => {
  const storage = createStorage();
  storage.setItem('admin_employees', JSON.stringify([{ id: 'EMP-1', name: 'Andi', title: 'Pelatih' }]));

  const now = new Date(2026, 11, 6, 8, 27);
  const created = saveEmployeeAttendance({ employeeId: 'EMP-1', status: 'Hadir' }, storage, now);
  assert.equal(created.date, '2026-12-06');
  assert.equal(created.time, '08:27:00');
  assert.equal(created.checkOutTime, null);

  const edited = saveEmployeeAttendance({ id: created.id, employeeId: 'EMP-1', status: 'Izin' }, storage, new Date(2026, 11, 7, 9, 55));
  assert.equal(edited.date, '2026-12-06');
  assert.equal(edited.time, '08:27:00');
  assert.equal(edited.status, 'Izin');

  const html = renderAdminModule('employee-attendance', { data: makeAdminData({
    employees: [{ id: 'EMP-1', name: 'Andi', title: 'Pelatih' }],
    employeeAttendance: [{ id: 'EAT-1', employeeId: 'EMP-1', date: '2026-12-06', time: '08:27', status: 'Hadir', recordSource: 'manual' }],
  }) });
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
  assert.equal(edited.time, '18:42:00');
});

test('member table shows photo before name and attendance hides visible member ID', () => {
  const html = renderAdminModule('members', {
    role: 'super_admin',
    data: makeAdminData({
      users: [{
        id_user: 'MEM-1', memberId: 'MEM-1', role: 'member', nama_lengkap: 'Budi Santoso',
        profileImagePath: 'MEM-1/profile.webp', status_akun: 'aktif',
      }],
    }),
  });
  assert.match(html, /<th scope="col">No\.<\/th><th scope="col">Foto<\/th>/);
  assert.match(html, /data-member-photo="MEM-1"/);
  assert.match(html, /data-member-initials="BS"/);

  const attendanceHtml = renderAdminModule('member-attendance', {
    data: makeAdminData({
      users: [{ id_user: 'MEM-1', role: 'member', nama_lengkap: 'Budi Santoso', no_telepon: '081234567890' }],
      memberAttendance: [{ id: 'MAT-1', memberId: 'MEM-1', date: '2026-12-06', time: '18:42', status: 'Hadir', recordSource: 'manual' }],
    }),
  });
  assert.doesNotMatch(attendanceHtml, /<th>ID Member<\/th>/);
  assert.doesNotMatch(attendanceHtml, /<td data-label="ID Member">MEM-1<\/td>/);
  assert.match(attendanceHtml, /data-search="[^"]*mem-1[^"]*"/);
});

test('member attendance lookup includes phone in searchable row data', () => {
  const storage = createStorage();
  storage.setItem('users', JSON.stringify([
    { id_user: 'USR-M1', role: 'member', nama_lengkap: 'Budi', no_telepon: '081234567890' },
  ]));

  const html = renderAdminModule('member-attendance', { data: makeAdminData({
    users: [{ id_user: 'USR-M1', role: 'member', nama_lengkap: 'Budi', no_telepon: '081234567890' }],
    memberAttendance: [{ id: 'MAT-1', memberId: 'USR-M1', date: '2026-12-06', time: '18:42', status: 'Hadir', recordSource: 'manual' }],
  }) });
  assert.match(html, /data-search="[^"]*081234567890[^"]*"/);
  assert.match(html, /<td data-label="Member">Budi<\/td>/);
});

test('manual member attendance captures immutable timestamp', () => {
  const storage = createStorage();
  const now = new Date(2026, 11, 6, 18, 42);
  const created = saveMemberAttendance({ memberId: 'USR-M1', name: 'Budi', status: 'Hadir' }, storage, now);

  assert.equal(created.date, '2026-12-06');
  assert.equal(created.time, '18:42:00');
  assert.equal(created.checkOutTime, null);

  const edited = saveMemberAttendance({ id: created.id, memberId: 'USR-M1', name: 'Budi', status: 'Selesai' }, storage, new Date(2026, 11, 8, 20, 0));
  assert.equal(edited.date, '2026-12-06');
  assert.equal(edited.time, '18:42:00');
  assert.equal(edited.status, 'Selesai');

  const html = renderAdminModule('member-attendance', { data: makeAdminData() });
  assert.match(html, /Tambah Absen/);
  assert.match(html, /Cari member/i);
});

test('scanner rejects unknown QR payloads', () => {
  for (const prefix of ['MAXGYM', '3DGYM']) {
    assert.deepEqual(decodeAttendancePayload(`${prefix}:member:USR-M1`), {
      category: 'member',
      recordId: 'USR-M1',
    });
  }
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
  assert.equal(rows[0].time, '08:27:00');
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
  assert.equal(record.checkOutTime, '18:30:00');
  assert.equal(JSON.parse(storage.getItem('admin_employee_attendance')).length, 0);
  assert.equal(JSON.parse(storage.getItem('admin_member_attendance')).length, 0);
});

test('scanner module exposes USB, camera, image, and automatic recording controls', () => {
  const storage = createStorage();
  const attendanceBefore = storage.getItem('admin_member_attendance');
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const html = renderAdminModule('scanner', {
    storage,
    data: makeAdminData({
      employees: [{ id: 'EMP-1', name: 'Andi' }],
      users: [{ id_user: 'MEM-1', role: 'member', nama_lengkap: 'Budi' }],
      staff: [{ staffAccountId: 'STAFF-1', name: 'Sari' }],
      employeeAttendance: [
        { employeeId: 'EMP-1', date: today, time: '08:00', status: 'Hadir' },
        { employeeId: 'EMP-1', date: '2020-01-01', time: '08:00', status: 'Hadir' },
      ],
      memberAttendance: [{ memberId: 'MEM-1', date: today, time: '08:15', status: 'Hadir' }],
      guardAttendance: [{ recordId: 'STAFF-1', date: today, time: '08:30', status: 'Hadir' }],
    }),
  });
  const dashboardHtml = fs.readFileSync(path.join(__dirname, '../admin/dashboard.html'), 'utf8');

  assert.equal(isValidAdminModule('scanner'), true);
  assert.equal(canAccessAdminModule('kasir', 'scanner'), true);
  assert.match(html, /admin-scanner-grid/);
  assert.match(html, /data-scanner-recent/);
  assert.match(html, /Andi/);
  assert.match(html, /Budi/);
  assert.match(html, /Sari/);
  assert.doesNotMatch(html, /2020-01-01/);
  assert.match(html, /data-scanner-payload-form/);
  assert.match(html, /data-scanner-hid-input/);
  assert.match(html, /data-scanner-camera-select/);
  assert.match(html, /data-scanner-image/);
  assert.match(html, /QR valid akan memilih masuk atau pulang dari catatan hari ini/);
  assert.doesNotMatch(html, /data-action="scanner-check-in"|data-action="scanner-check-out"/);
  assert.match(dashboardHtml, /class="admin-sidebar"/);
  assert.match(dashboardHtml, /data-admin-module="scanner"/);
  assert.equal(storage.getItem('admin_member_attendance'), attendanceBefore);
});

test('rear camera is prioritized while every camera remains selectable', async () => {
  const fixture = createCameraEnumerationHarness([
    { id: 'front', label: 'Front camera' },
    { id: 'back', label: 'Back camera' },
    { id: 'rear', label: 'Rear camera' },
    { id: 'environment', label: 'Environment camera' },
    { id: 'belakang', label: 'KAMERA BELAKANG' },
  ]);
  try {
    await fixture.ready;
    await fixture.listeners.get('click')({ target: scannerActionTarget(fixture, 'scanner-enumerate') });
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepEqual(fixture.options.map((option) => option.value), [
      'back', 'rear', 'environment', 'belakang', 'front',
    ]);
    assert.equal(fixture.select.value, 'back');
    assert.equal(fixture.startButton.disabled, false);
  } finally {
    fixture.restoreScanner();
  }
});

test('camera list without rear label preserves original order', async () => {
  const fixture = createCameraEnumerationHarness([
    { id: 'first', label: 'Kamera 1' },
    { id: 'second', label: 'USB camera' },
  ]);
  try {
    await fixture.ready;
    await fixture.listeners.get('click')({ target: scannerActionTarget(fixture, 'scanner-enumerate') });
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepEqual(fixture.options.map((option) => option.value), ['first', 'second']);
    assert.equal(fixture.select.value, 'first');
  } finally {
    fixture.restoreScanner();
  }
});

test('no cameras available disables camera start', async () => {
  const fixture = createCameraEnumerationHarness([]);
  try {
    await fixture.ready;
    await fixture.listeners.get('click')({ target: scannerActionTarget(fixture, 'scanner-enumerate') });
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(fixture.options.length, 0);
    assert.equal(fixture.select.disabled, true);
    assert.equal(fixture.startButton.disabled, true);
    assert.match(fixture.feedback.textContent, /Tidak ada kamera/);
  } finally {
    fixture.restoreScanner();
  }
});

test('scanner preview mirror toggles preview only and defaults off', async () => {
  const fixture = createCameraEnumerationHarness([
    { id: 'rear', label: 'Back camera' },
    { id: 'front', label: 'Front camera' },
  ]);
  try {
    await fixture.ready;
    const markup = renderAdminModule('scanner', { data: makeAdminData() });
    assert.match(markup, /data-scanner-mirror/);
    assert.doesNotMatch(markup, /data-scanner-mirror[^>]*checked/);
    const changeListener = fixture.listeners.get('change');

    fixture.mirrorCheckbox.checked = true;
    await changeListener({ target: fixture.mirrorCheckbox });
    assert.equal(fixture.cameraPreview.classList['is-mirrored'], true);

    fixture.mirrorCheckbox.checked = false;
    await changeListener({ target: fixture.mirrorCheckbox });
    assert.equal(fixture.cameraPreview.classList['is-mirrored'], false);
  } finally {
    fixture.restoreScanner();
  }
});

test('admin page loads jsQR before the admin entry script', () => {
  const html = fs.readFileSync(path.join(__dirname, '../admin/dashboard.html'), 'utf8');
  const jsqr = html.indexOf('jsQR');
  const admin = html.indexOf('assets/js/admin.js');
  assert.notEqual(jsqr, -1);
  assert.ok(jsqr < admin);
});

test('attendance camera uses jsQR frame decoding exactly once', async () => {
  const tracks = [{ stop() { this.stopped = true; } }];
  const stream = { getTracks: () => tracks };
  const video = {
    readyState: 0,
    HAVE_ENOUGH_DATA: 4,
    videoWidth: 640,
    videoHeight: 480,
    srcObject: null,
    style: {},
    setAttribute() {},
    play: async function () {},
  };
  const context = {
    options: null,
    getImageDataCalls: [],
    drawImage() {},
    getImageData(x, y, width, height) {
      this.getImageDataCalls.push([x, y, width, height]);
      return { data: new Uint8ClampedArray(width * height * 4), width, height };
    },
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext(type, options) {
      assert.equal(type, '2d');
      context.options = options;
      return context;
    },
  };
  const preview = {
    replaceChildren() { this.children = []; },
    appendChild(child) { this.child = child; },
  };
  const select = { value: 'camera-1' };
  const startButton = { disabled: false };
  const stopButton = { disabled: true };
  const feedback = { textContent: '', className: '', classList: { toggle() {} } };
  const container = {
    ownerDocument: { createElement: (tag) => tag === 'canvas' ? canvas : video },
    querySelector(selector) {
      return {
        '#admin-scanner-camera': preview,
        '[data-scanner-camera-select]': select,
        '[data-action="scanner-start"]': startButton,
        '[data-action="scanner-stop"]': stopButton,
        '[data-scanner-feedback]': feedback,
      }[selector] || null;
    },
  };
  let rafCallback;
  let rafId = 41;
  let cancelledRaf = null;
  const previousRequestAnimationFrame = global.requestAnimationFrame;
  const previousCancelAnimationFrame = global.cancelAnimationFrame;
  const previousJsqr = global.jsQR;
  const previousMediaDevices = global.navigator?.mediaDevices;
  const previousDocument = global.document;
  global.requestAnimationFrame = (callback) => { rafCallback = callback; return rafId; };
  global.cancelAnimationFrame = (id) => { cancelledRaf = id; };
  global.navigator.mediaDevices = {
    getUserMedia: async (constraints) => {
      assert.deepEqual(constraints, { video: { deviceId: { exact: 'camera-1' } }, audio: false });
      return stream;
    },
  };
  global.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      return canvas;
    },
  };
  global.jsQR = (data, width, height, options) => {
    assert.equal(data.constructor.name, 'Uint8ClampedArray');
    assert.equal(width, 640);
    assert.equal(height, 480);
    assert.deepEqual(options, { inversionAttempts: 'dontInvert' });
    return { data: 'member:MEM-SCAN-1' };
  };
  try {
    let scans = 0;
    await startAttendanceCamera(container, (...args) => {
      scans += 1;
      assert.equal(args[1], 'member:MEM-SCAN-1');
      assert.deepEqual(args[2], { fromCamera: true });
    });
    assert.equal(preview.child, video);
    assert.deepEqual(context.options, { willReadFrequently: true });

    rafCallback();
    assert.equal(scans, 0, 'frame is gated until video has enough data');
    video.readyState = video.HAVE_ENOUGH_DATA;
    rafCallback();
    assert.equal(scans, 1);
    rafCallback();
    assert.equal(scans, 1, 'valid payload is forwarded only once');

    await stopActiveAttendanceCamera(container);
    assert.equal(tracks[0].stopped, true);
    assert.equal(video.srcObject, null);
    assert.equal(cancelledRaf, rafId);
  } finally {
    if (previousRequestAnimationFrame) global.requestAnimationFrame = previousRequestAnimationFrame;
    else delete global.requestAnimationFrame;
    if (previousCancelAnimationFrame) global.cancelAnimationFrame = previousCancelAnimationFrame;
    else delete global.cancelAnimationFrame;
    if (previousJsqr) global.jsQR = previousJsqr;
    else delete global.jsQR;
    if (previousMediaDevices) global.navigator.mediaDevices = previousMediaDevices;
    else delete global.navigator.mediaDevices;
    if (previousDocument) global.document = previousDocument;
    else delete global.document;
  }
});

test('stopping during getUserMedia prevents a stale camera stream from reopening', async () => {
  let resolveStream;
  const track = { stopped: false, stop() { this.stopped = true; } };
  const stream = {
    getTracks: () => [track],
  };
  const video = {
    readyState: 0,
    HAVE_ENOUGH_DATA: 4,
    videoWidth: 640,
    videoHeight: 480,
    srcObject: null,
    setAttribute() {},
    play: async function () {},
  };
  const canvas = { getContext: () => ({ drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray() }) }) };
  const preview = { replaceChildren() {}, appendChild() {} };
  const select = { value: 'camera-1' };
  const startButton = { disabled: false };
  const stopButton = { disabled: true };
  const feedback = { textContent: '', className: '', classList: { toggle() {} } };
  const container = {
    ownerDocument: { createElement: (tag) => tag === 'video' ? video : canvas },
    querySelector(selector) {
      return {
        '#admin-scanner-camera': preview,
        '[data-scanner-camera-select]': select,
        '[data-action="scanner-start"]': startButton,
        '[data-action="scanner-stop"]': stopButton,
        '[data-scanner-feedback]': feedback,
      }[selector] || null;
    },
  };
  const previousJsqr = global.jsQR;
  const previousMediaDevices = global.navigator?.mediaDevices;
  const previousDocument = global.document;
  global.jsQR = () => null;
  global.navigator.mediaDevices = {
    getUserMedia: () => new Promise((resolve) => {
      resolveStream = resolve;
    }),
  };
  global.document = { createElement: (tag) => tag === 'video' ? video : canvas };
  try {
    const start = startAttendanceCamera(container, () => {});
    await new Promise((resolve) => setImmediate(resolve));
    const stop = stopActiveAttendanceCamera(container);
    resolveStream(stream);
    await Promise.all([start, stop]);
    assert.equal(track.stopped, true);
    assert.equal(video.srcObject, null);
    assert.equal(startButton.disabled, false);
    assert.equal(stopButton.disabled, true);
  } finally {
    if (previousJsqr) global.jsQR = previousJsqr;
    else delete global.jsQR;
    if (previousMediaDevices) global.navigator.mediaDevices = previousMediaDevices;
    else delete global.navigator.mediaDevices;
    if (previousDocument) global.document = previousDocument;
    else delete global.document;
  }
});

test('frame processing exceptions stop the camera and show explicit feedback', async () => {
  const tracks = [{ stopped: false, stop() { this.stopped = true; } }];
  const stream = { getTracks: () => tracks };
  const video = {
    readyState: 4,
    HAVE_ENOUGH_DATA: 4,
    videoWidth: 640,
    videoHeight: 480,
    srcObject: null,
    setAttribute() {},
    play: async function () {},
  };
  const context = {
    drawImage() { throw new Error('draw failed'); },
    getImageData() { return { data: new Uint8ClampedArray() }; },
  };
  const canvas = { width: 0, height: 0, getContext: () => context };
  const preview = { replaceChildren() {}, appendChild() {} };
  const select = { value: 'camera-1' };
  const startButton = { disabled: false };
  const stopButton = { disabled: true };
  const feedback = { textContent: '', className: '', classList: { toggle() {} } };
  const container = {
    ownerDocument: { createElement: (tag) => tag === 'video' ? video : canvas },
    querySelector(selector) {
      return {
        '#admin-scanner-camera': preview,
        '[data-scanner-camera-select]': select,
        '[data-action="scanner-start"]': startButton,
        '[data-action="scanner-stop"]': stopButton,
        '[data-scanner-feedback]': feedback,
      }[selector] || null;
    },
  };
  let frame;
  const previousJsqr = global.jsQR;
  const previousMediaDevices = global.navigator?.mediaDevices;
  const previousDocument = global.document;
  const previousRequestAnimationFrame = global.requestAnimationFrame;
  global.jsQR = () => null;
  global.navigator.mediaDevices = { getUserMedia: async () => stream };
  global.document = { createElement: (tag) => tag === 'video' ? video : canvas };
  global.requestAnimationFrame = (callback) => { frame = callback; return 73; };
  try {
    await startAttendanceCamera(container, () => {});
    frame();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(tracks[0].stopped, true);
    assert.match(feedback.textContent, /Pemrosesan kamera gagal|kamera dihentikan/i);
  } finally {
    if (previousJsqr) global.jsQR = previousJsqr;
    else delete global.jsQR;
    if (previousMediaDevices) global.navigator.mediaDevices = previousMediaDevices;
    else delete global.navigator.mediaDevices;
    if (previousDocument) global.document = previousDocument;
    else delete global.document;
    if (previousRequestAnimationFrame) global.requestAnimationFrame = previousRequestAnimationFrame;
    else delete global.requestAnimationFrame;
  }
});

test('attendance camera reports missing jsQR and permission errors explicitly', async () => {
  const feedback = { textContent: '', className: '', classList: { toggle() {} } };
  const container = {
    querySelector(selector) {
      return selector === '[data-scanner-camera-select]'
        ? { value: 'camera-1' }
        : selector === '[data-scanner-feedback]' ? feedback : null;
    },
  };
  const previousJsqr = global.jsQR;
  delete global.jsQR;
  try {
    await startAttendanceCamera(container, () => {});
    assert.match(feedback.textContent, /pustaka jsQR|jsQR.*tidak tersedia/i);

    global.jsQR = () => null;
    const previousMediaDevices = global.navigator?.mediaDevices;
    global.navigator.mediaDevices = {
      getUserMedia: async () => { throw { name: 'NotAllowedError', message: 'Permission denied' }; },
      enumerateDevices: async () => [],
    };
    await startAttendanceCamera(container, () => {});
    assert.match(feedback.textContent, /Izin kamera ditolak/);
    if (previousMediaDevices) global.navigator.mediaDevices = previousMediaDevices;
    else delete global.navigator.mediaDevices;
  } finally {
    if (previousJsqr) global.jsQR = previousJsqr;
    else delete global.jsQR;
  }
});

test('camera scan records automatically once while the RPC is in flight', async () => {
  let resolveScan;
  let scanCalls = 0;
  let frameCallback;
  let markCameraStarted;
  let workspaceLoads = 0;
  let cameraStops = 0;
  const cameraStarted = new Promise((resolve) => { markCameraStarted = resolve; });
  const scanRequest = new Promise((resolve) => { resolveScan = resolve; });
  const workspace = createAdminWorkspace({
    members: [{
      id: 'MEM-SCAN-1',
      profile_id: null,
      full_name: 'Member Scanner',
      status: 'aktif',
    }],
  });
  const dataAccess = createDataAccess(workspace, {
    getAdminWorkspace: async () => {
      workspaceLoads += 1;
      return { data: workspace, error: null };
    },
    scanAttendance: async (input) => {
      scanCalls += 1;
      assert.deepEqual(input, { category: 'member', recordId: 'MEM-SCAN-1', attendanceType: 'gym' });
      return scanRequest;
    },
  });
  const nodes = {
    '[data-scanner-identity]': { hidden: true },
    '[data-scanner-empty]': { hidden: false, textContent: '' },
    '[data-scanner-name]': { textContent: '' },
    '[data-scanner-category]': { textContent: '' },
    '[data-scanner-record-id]': { textContent: '' },
    '[data-scanner-status]': { textContent: '' },
    '[data-scanner-feedback]': {
      textContent: '',
      classList: { toggle(name, active) { this[name] = active; } },
    },
    '[data-action="scanner-check-in"]': { disabled: true },
    '[data-action="scanner-check-out"]': { disabled: true },
    '[data-scanner-camera-select]': { value: 'camera-1' },
    '[data-action="scanner-start"]': { disabled: false },
    '[data-action="scanner-stop"]': { disabled: true },
  };
  const tracks = [{ stop() { cameraStops += 1; } }];
  const stream = { getTracks: () => tracks };
  const video = {
    readyState: 4,
    HAVE_ENOUGH_DATA: 4,
    videoWidth: 640,
    videoHeight: 480,
    srcObject: null,
    setAttribute() {},
    play: async function () {},
  };
  const context = {
    drawImage() {},
    getImageData() { return { data: new Uint8ClampedArray([0]) }; },
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => context,
  };
  const preview = { replaceChildren() {}, appendChild() {} };
  nodes['#admin-scanner-camera'] = preview;
  const scannerContent = {
    innerHTML: '',
    classList: { add() {}, remove() {} },
    ownerDocument: { createElement: (tag) => tag === 'video' ? video : canvas },
    querySelector: (selector) => selector === '#admin-scanner-camera' ? preview : (nodes[selector] || null),
    querySelectorAll: (selector) => selector.includes('scanner-check-')
      ? [nodes['[data-action="scanner-check-in"]'], nodes['[data-action="scanner-check-out"]']]
      : [],
    closest: (selector) => selector === '[data-admin-content]' ? scannerContent : null,
  };
  const dashboardContent = { innerHTML: '', classList: { add() {}, remove() {} } };
  const previousScanner = global.Html5Qrcode;
  const previousJsqr = global.jsQR;
  const previousMediaDevices = global.navigator?.mediaDevices;
  const previousRequestAnimationFrame = global.requestAnimationFrame;
  const previousCancelAnimationFrame = global.cancelAnimationFrame;
  let qrPayload = null;
  global.jsQR = () => qrPayload ? { data: qrPayload } : null;
  global.navigator.mediaDevices = {
    getUserMedia: async (constraints) => {
      assert.deepEqual(constraints, { video: { deviceId: { exact: 'camera-1' } }, audio: false });
      markCameraStarted();
      return stream;
    },
  };
  global.requestAnimationFrame = (callback) => { frameCallback = callback; return 99; };
  global.cancelAnimationFrame = () => {};

  try {
    const harness = createAdminHarness(createStorage(), {
      initialModule: 'scanner',
      role: 'kasir',
      workspace,
      dataAccess,
      panelContents: { dashboard: dashboardContent, scanner: scannerContent },
    });
    await harness.ready;
    const startTarget = {
      dataset: { action: 'scanner-start', module: 'scanner' },
      closest(selector) {
        if (selector === '[data-action], [data-go-module]') return this;
        return selector === '[data-admin-content]' ? scannerContent : null;
      },
    };
    await harness.listeners.get('click')({ target: startTarget });
    await cameraStarted;

    frameCallback();
    qrPayload = 'MAXGYM:member:MEM-SCAN-1';
    frameCallback();
    frameCallback();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(scanCalls, 1);
    assert.equal(nodes['[data-scanner-name]'].textContent, 'Member Scanner');

    resolveScan({ data: { action: 'check_in', record_id: 'MEM-SCAN-1' }, error: null });
    await new Promise((resolve) => setImmediate(resolve));
    assert.match(nodes['[data-scanner-feedback]'].textContent, /masuk berhasil/i);
    assert.equal(scanCalls, 1);
    assert.equal(workspaceLoads, 2);
    assert.equal(cameraStops, 1);
  } finally {
    if (previousScanner === undefined) delete global.Html5Qrcode;
    else global.Html5Qrcode = previousScanner;
    if (previousJsqr) global.jsQR = previousJsqr;
    else delete global.jsQR;
    if (previousMediaDevices) global.navigator.mediaDevices = previousMediaDevices;
    else delete global.navigator.mediaDevices;
    if (previousRequestAnimationFrame) global.requestAnimationFrame = previousRequestAnimationFrame;
    else delete global.requestAnimationFrame;
    if (previousCancelAnimationFrame) global.cancelAnimationFrame = previousCancelAnimationFrame;
    else delete global.cancelAnimationFrame;
  }
});

test('USB scanner form submits one Enter-suffixed payload and refocuses after recording', async () => {
  let resolveScan;
  let scanCalls = 0;
  const scanRequest = new Promise((resolve) => { resolveScan = resolve; });
  const workspace = createAdminWorkspace({
    members: [{
      id: 'MEM-HID-1',
      profile_id: null,
      full_name: 'Member HID',
      status: 'aktif',
    }],
  });
  const dataAccess = createDataAccess(workspace, {
    scanAttendance: async () => {
      scanCalls += 1;
      return scanRequest;
    },
  });
  const { content, input } = createScannerPanel();
  const harness = createAdminHarness(createStorage(), {
    initialModule: 'scanner',
    role: 'kasir',
    workspace,
    dataAccess,
    panelContents: {
      dashboard: { innerHTML: '', classList: { add() {}, remove() {} } },
      scanner: content,
    },
  });
  await harness.ready;
  input.value = 'MAXGYM:member:MEM-HID-1';
  const form = {
    matches: (selector) => selector === '[data-scanner-payload-form]',
    elements: { namedItem: (name) => name === 'payload' ? input : null },
    closest: (selector) => selector === '[data-admin-content]' ? content : null,
  };
  const event = {
    preventDefault() {},
    target: { closest: (selector) => selector === '[data-scanner-payload-form]' ? form : null },
  };
  const submit = harness.listeners.get('submit');

  const firstEnter = submit(event);
  const repeatedEnter = submit(event);
  assert.equal(scanCalls, 1);
  resolveScan({ data: { action: 'check_in', record_id: 'MEM-HID-1' }, error: null });
  await Promise.all([firstEnter, repeatedEnter]);
  assert.equal(input.value, '');
  assert.equal(input.focused, true);
  assert.match(content.querySelector('[data-scanner-feedback]').textContent, /masuk berhasil/i);
});

test('member attendance scan loads the signed profile photo for the scanned member', async () => {
  const memberId = 'MEM-PHOTO-SCAN';
  const profileImagePath = `${memberId}/profile.webp`;
  const workspace = createAdminWorkspace({
    members: [{
      id: memberId,
      profile_id: null,
      full_name: 'Member Photo',
      status: 'aktif',
      profile_image_path: profileImagePath,
    }],
  });
  const signedUrlPaths = [];
  const dataAccess = createDataAccess(workspace, {
    createMemberProfileImageUrl: async (path) => {
      signedUrlPaths.push(path);
      return { data: { url: 'https://storage.example.test/signed-member-photo.webp' }, error: null };
    },
    scanAttendance: async () => ({ data: { action: 'check_in' }, error: null }),
  });
  const { content, input, nodes } = createScannerPanel();
  nodes['[data-scanner-profile-image]'].src = 'https://storage.example.test/previous-member-photo.webp';
  nodes['[data-scanner-profile-image]'].hidden = false;
  nodes['[data-scanner-photo-state]'].hidden = true;
  const harness = createAdminHarness(createStorage(), {
    initialModule: 'scanner',
    workspace,
    dataAccess,
    panelContents: {
      dashboard: { innerHTML: '', classList: { add() {}, remove() {} } },
      scanner: content,
    },
  });

  await harness.ready;
  await harness.listeners.get('submit')(scannerPayloadEvent(content, input, `MAXGYM:member:${memberId}`));
  await new Promise((resolve) => setImmediate(resolve));

  const scannerMarkup = renderAdminModule('scanner', { data: makeAdminData() });
  assert.match(scannerMarkup, /<img data-scanner-profile-image alt="" width="96" height="96" hidden>/);
  assert.match(scannerMarkup, /data-scanner-photo-state role="status" aria-live="polite"/);
  assert.deepEqual(signedUrlPaths, [profileImagePath, profileImagePath]);
  assert.equal(nodes['[data-scanner-identity]'].hidden, false);
  assert.equal(nodes['[data-scanner-profile-image]'].src, 'https://storage.example.test/signed-member-photo.webp');
  assert.equal(nodes['[data-scanner-profile-image]'].alt, 'Foto profil Member Photo');
  assert.equal(nodes['[data-scanner-profile-image]'].hidden, false);
  assert.equal(nodes['[data-scanner-photo-state]'].hidden, true);
  assert.match(nodes['[data-scanner-feedback]'].textContent, /masuk berhasil/i);
});

test('member attendance scan without a profile photo keeps identity and attendance available', async () => {
  const memberId = 'MEM-NO-PHOTO';
  const workspace = createAdminWorkspace({
    members: [{ id: memberId, profile_id: null, full_name: 'Member Tanpa Foto', status: 'aktif' }],
  });
  let scanCalls = 0;
  const dataAccess = createDataAccess(workspace, {
    createMemberProfileImageUrl: async () => {
      assert.fail('A member without a photo path must not request a signed URL.');
    },
    scanAttendance: async () => {
      scanCalls += 1;
      return { data: { action: 'check_in' }, error: null };
    },
  });
  const { content, input, nodes } = createScannerPanel();
  nodes['[data-scanner-profile-image]'].src = 'https://storage.example.test/previous-member-photo.webp';
  nodes['[data-scanner-profile-image]'].hidden = false;
  nodes['[data-scanner-photo-state]'].hidden = true;
  const harness = createAdminHarness(createStorage(), {
    initialModule: 'scanner',
    workspace,
    dataAccess,
    panelContents: {
      dashboard: { innerHTML: '', classList: { add() {}, remove() {} } },
      scanner: content,
    },
  });

  await harness.ready;
  await harness.listeners.get('submit')(scannerPayloadEvent(content, input, `MAXGYM:member:${memberId}`));
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(nodes['[data-scanner-identity]'].hidden, false);
  assert.equal(nodes['[data-scanner-name]'].textContent, 'Member Tanpa Foto');
  assert.equal(nodes['[data-scanner-profile-image]'].hidden, true);
  assert.equal(nodes['[data-scanner-photo-state]'].textContent, 'Foto profil tidak tersedia.');
  assert.equal(nodes['[data-scanner-photo-state]'].hidden, false);
  assert.equal(scanCalls, 1);
  assert.equal(input.focused, true);
});

test('signed profile photo errors do not hide the scanned member or block attendance', async () => {
  const memberId = 'MEM-PHOTO-ERROR';
  const workspace = createAdminWorkspace({
    members: [{
      id: memberId,
      profile_id: null,
      full_name: 'Member Photo Error',
      status: 'aktif',
      profile_image_path: `${memberId}/profile.webp`,
    }],
  });
  let scanCalls = 0;
  const dataAccess = createDataAccess(workspace, {
    createMemberProfileImageUrl: async () => ({ data: null, error: new Error('Storage unavailable.') }),
    scanAttendance: async () => {
      scanCalls += 1;
      return { data: { action: 'check_in' }, error: null };
    },
  });
  const { content, input, nodes } = createScannerPanel();
  nodes['[data-scanner-profile-image]'].src = 'https://storage.example.test/previous-member-photo.webp';
  nodes['[data-scanner-profile-image]'].hidden = false;
  nodes['[data-scanner-photo-state]'].hidden = true;
  const harness = createAdminHarness(createStorage(), {
    initialModule: 'scanner',
    workspace,
    dataAccess,
    panelContents: {
      dashboard: { innerHTML: '', classList: { add() {}, remove() {} } },
      scanner: content,
    },
  });

  await harness.ready;
  await harness.listeners.get('submit')(scannerPayloadEvent(content, input, `MAXGYM:member:${memberId}`));
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(nodes['[data-scanner-identity]'].hidden, false);
  assert.equal(nodes['[data-scanner-name]'].textContent, 'Member Photo Error');
  assert.equal(nodes['[data-scanner-profile-image]'].hidden, true);
  assert.equal(nodes['[data-scanner-photo-state]'].textContent, 'Foto profil tidak tersedia.');
  assert.equal(scanCalls, 1);
  assert.match(nodes['[data-scanner-feedback]'].textContent, /masuk berhasil/i);
});

test('failed signed image load restores the no-photo state without blocking attendance', async () => {
  const memberId = 'MEM-PHOTO-LOAD-ERROR';
  const workspace = createAdminWorkspace({
    members: [{
      id: memberId,
      profile_id: null,
      full_name: 'Member Image Load Error',
      status: 'aktif',
      profile_image_path: `${memberId}/profile.webp`,
    }],
  });
  let scanCalls = 0;
  const dataAccess = createDataAccess(workspace, {
    createMemberProfileImageUrl: async () => ({
      data: { url: 'https://storage.example.test/unavailable-member-photo.webp' },
      error: null,
    }),
    scanAttendance: async () => {
      scanCalls += 1;
      return { data: { action: 'check_in' }, error: null };
    },
  });
  const { content, input, nodes } = createScannerPanel();
  const harness = createAdminHarness(createStorage(), {
    initialModule: 'scanner',
    workspace,
    dataAccess,
    panelContents: {
      dashboard: { innerHTML: '', classList: { add() {}, remove() {} } },
      scanner: content,
    },
  });

  await harness.ready;
  await harness.listeners.get('submit')(scannerPayloadEvent(content, input, `MAXGYM:member:${memberId}`));
  await new Promise((resolve) => setImmediate(resolve));

  const image = nodes['[data-scanner-profile-image]'];
  assert.equal(image.hidden, false);
  assert.equal(nodes['[data-scanner-photo-state]'].hidden, true);
  assert.equal(typeof image.onerror, 'function');
  image.onerror();

  assert.equal(image.hidden, true);
  assert.equal(nodes['[data-scanner-photo-state]'].textContent, 'Foto profil tidak tersedia.');
  assert.equal(nodes['[data-scanner-photo-state]'].hidden, false);
  assert.equal(nodes['[data-scanner-identity]'].hidden, false);
  assert.equal(nodes['[data-scanner-name]'].textContent, 'Member Image Load Error');
  assert.equal(scanCalls, 1);
  assert.match(nodes['[data-scanner-feedback]'].textContent, /masuk berhasil/i);
});

test('late image load errors from an earlier scan cannot replace the current scan state', async () => {
  const firstMemberId = 'MEM-PHOTO-ERROR-FIRST';
  const secondMemberId = 'MEM-PHOTO-ERROR-SECOND';
  const workspace = createAdminWorkspace({
    members: [
      {
        id: firstMemberId,
        profile_id: null,
        full_name: 'Member Error First',
        status: 'aktif',
        profile_image_path: `${firstMemberId}/profile.webp`,
      },
      {
        id: secondMemberId,
        profile_id: null,
        full_name: 'Member Error Second',
        status: 'aktif',
        profile_image_path: `${secondMemberId}/profile.webp`,
      },
    ],
  });
  const dataAccess = createDataAccess(workspace, {
    createMemberProfileImageUrl: async (path) => ({
      data: { url: `https://storage.example.test/${path.split('/')[0]}.webp` },
      error: null,
    }),
    scanAttendance: async () => ({ data: { action: 'check_in' }, error: null }),
  });
  const { content, input, nodes } = createScannerPanel();
  const harness = createAdminHarness(createStorage(), {
    initialModule: 'scanner',
    workspace,
    dataAccess,
    panelContents: {
      dashboard: { innerHTML: '', classList: { add() {}, remove() {} } },
      scanner: content,
    },
  });

  await harness.ready;
  await harness.listeners.get('submit')(scannerPayloadEvent(content, input, `MAXGYM:member:${firstMemberId}`));
  await new Promise((resolve) => setImmediate(resolve));
  const firstImageError = nodes['[data-scanner-profile-image]'].onerror;
  assert.equal(typeof firstImageError, 'function');

  await harness.listeners.get('submit')(scannerPayloadEvent(content, input, `MAXGYM:member:${secondMemberId}`));
  await new Promise((resolve) => setImmediate(resolve));
  firstImageError();

  assert.equal(nodes['[data-scanner-name]'].textContent, 'Member Error Second');
  assert.equal(
    nodes['[data-scanner-profile-image]'].src,
    `https://storage.example.test/${secondMemberId}.webp`,
  );
  assert.equal(nodes['[data-scanner-profile-image]'].hidden, false);
  assert.equal(nodes['[data-scanner-photo-state]'].hidden, true);
  assert.equal(nodes['[data-scanner-identity]'].hidden, false);
});

test('out-of-order signed photo responses cannot replace a newer member scan', async () => {
  const firstMemberId = 'MEM-PHOTO-FIRST';
  const secondMemberId = 'MEM-PHOTO-SECOND';
  const firstPath = `${firstMemberId}/profile.webp`;
  const secondPath = `${secondMemberId}/profile.webp`;
  const workspace = createAdminWorkspace({
    members: [
      { id: firstMemberId, profile_id: null, full_name: 'Member First', status: 'aktif', profile_image_path: firstPath },
      { id: secondMemberId, profile_id: null, full_name: 'Member Second', status: 'aktif', profile_image_path: secondPath },
    ],
  });
  const requests = [];
  const dataAccess = createDataAccess(workspace, {
    createMemberProfileImageUrl: (path) => new Promise((resolve) => requests.push({ path, resolve })),
    scanAttendance: async () => ({ data: { action: 'check_in' }, error: null }),
  });
  const { content, input, nodes } = createScannerPanel();
  nodes['[data-scanner-profile-image]'].src = 'https://storage.example.test/previous-member-photo.webp';
  nodes['[data-scanner-profile-image]'].hidden = false;
  nodes['[data-scanner-photo-state]'].hidden = true;
  const harness = createAdminHarness(createStorage(), {
    initialModule: 'scanner',
    workspace,
    dataAccess,
    panelContents: {
      dashboard: { innerHTML: '', classList: { add() {}, remove() {} } },
      scanner: content,
    },
  });

  await harness.ready;
  await harness.listeners.get('submit')(scannerPayloadEvent(content, input, `MAXGYM:member:${firstMemberId}`));
  await new Promise((resolve) => setImmediate(resolve));
  const previousImage = nodes['[data-scanner-profile-image]'].src;
  assert.equal(previousImage, '');

  await harness.listeners.get('submit')(scannerPayloadEvent(content, input, `MAXGYM:member:${secondMemberId}`));
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(previousImage, '');
  assert.equal(nodes['[data-scanner-profile-image]'].src, '');
  assert.equal(nodes['[data-scanner-photo-state]'].textContent, 'Memuat foto profil...');
  assert.deepEqual(requests.map((request) => request.path), [firstPath, firstPath, secondPath, secondPath]);
  requests.filter((request) => request.path === secondPath).at(-1).resolve({
    data: { url: 'https://storage.example.test/second-member-photo.webp' },
    error: null,
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(nodes['[data-scanner-profile-image]'].src, 'https://storage.example.test/second-member-photo.webp');

  requests.filter((request) => request.path === firstPath).at(-1).resolve({
    data: { url: 'https://storage.example.test/first-member-photo.webp' },
    error: null,
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(nodes['[data-scanner-profile-image]'].src, 'https://storage.example.test/second-member-photo.webp');
  assert.equal(nodes['[data-scanner-name]'].textContent, 'Member Second');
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
  assert.equal(record.time, '08:00:00');
  assert.equal(record.checkOutTime, '17:15:00');
  assert.equal(storage.getItem('admin_scanner_attendance'), null);
});

test('admin login dispatch rejects member credentials', () => {
  assert.equal(resolveAdminDestination({ role: 'member' }), null);
});

test('admin login dispatch sends admins to dashboard', () => {
  assert.equal(resolveAdminDestination({ role: 'admin' }), 'dashboard.html');
});

test('admin login rejects member sessions and clears them', async () => {
  const previousApp = global.MaxGymApp;
  global.MaxGymApp = {
    login: async () => ({ role: 'member' }),
    logout: async () => {},
  };
  try {
    assert.equal(await loginAdmin('member@example.com', 'password'), null);
  } finally {
    if (previousApp === undefined) delete global.MaxGymApp;
    else global.MaxGymApp = previousApp;
  }
});

test('admin login accepts admin credentials and redirects relative to the login page', async () => {
  const storage = createStorage();
  const location = { destinations: [], assign(destination) { this.destinations.push(destination); } };
  const formListeners = new Map();
  const app = { login: async () => ({ role: 'super_admin' }), normalizeAdminRole: (role) => role };
  const inputs = {
    '#admin-email': { value: 'admin@example.com' },
    '#admin-password': { value: 'secure-password' },
    '#admin-login-message': { textContent: '', className: '' },
  };
  const document = {
    querySelector: (selector) => selector === '#admin-login-form'
      ? { addEventListener: (type, listener) => formListeners.set(type, listener) }
      : inputs[selector] || null,
    querySelectorAll: () => [],
  };

  const previousApp = global.MaxGymApp;
  global.MaxGymApp = app;
  await initAdminLogin({ document, storage, app, location });
  await formListeners.get('submit')({ preventDefault() {} });

  assert.deepEqual(location.destinations, ['dashboard.html']);
  if (previousApp === undefined) delete global.MaxGymApp;
  else global.MaxGymApp = previousApp;
});

test('admin login shows logout notice only when no session exists', async () => {
  const createLoginFixture = (session) => {
    const formListeners = new Map();
    const message = { textContent: '', className: '' };
    const inputs = {
      '#admin-email': { value: '' },
      '#admin-password': { value: '' },
      '#admin-login-message': message,
    };
    const document = {
      querySelector: (selector) => selector === '#admin-login-form'
        ? { addEventListener: (type, listener) => formListeners.set(type, listener) }
        : inputs[selector] || null,
      querySelectorAll: () => [],
    };
    const location = {
      search: '?logout=1',
      destinations: [],
      assign(destination) { this.destinations.push(destination); },
    };
    const app = {
      getCurrentSession: async () => ({ data: session, error: null }),
      normalizeAdminRole: (role) => role,
    };
    return { app, document, location, message };
  };

  const anonymous = createLoginFixture(null);
  await initAdminLogin(anonymous);
  assert.match(anonymous.message.textContent, /Anda telah logout/);
  assert.match(anonymous.message.textContent, /Lakukan login terlebih dahulu/);
  assert.deepEqual(anonymous.location.destinations, []);

  const authenticated = createLoginFixture({ role: 'super_admin' });
  await initAdminLogin(authenticated);
  assert.equal(authenticated.message.textContent, '');
  assert.deepEqual(authenticated.location.destinations, ['dashboard.html']);
});

test('admin logout replaces dashboard history after Supabase signs out', async () => {
  const createLogoutFixture = (logout) => {
    const listeners = new Map();
    const calls = [];
    const logoutButton = {
      addEventListener(type, listener) { listeners.set(type, listener); },
    };
    const notice = {
      hidden: true,
      textContent: '',
      setAttribute(name, value) { this[name] = value; },
    };
    const location = {
      assigned: null,
      replaced: null,
      assign(url) { calls.push(['assign', url]); this.assigned = url; },
      replace(url) { calls.push(['replace', url]); this.replaced = url; },
    };
    const { document, ready } = createAdminHarness(createStorage(), {
      app: {
        logout: async () => {
          calls.push(['logout']);
          await logout();
        },
        getSession: () => ({ role: 'admin', id_user: 'USR-004' }),
      },
      location,
      logoutButton,
      panelContents: {},
    });
    document.querySelector = (selector) => selector === '#admin-global-notice' ? notice : null;
    return { calls, document, listeners, location, notice, ready };
  };

  const successful = createLogoutFixture(async () => {});
  await successful.ready;
  await successful.listeners.get('click')();
  assert.deepEqual(successful.calls, [['logout'], ['replace', 'index.html?logout=1']]);
  assert.equal(successful.location.assigned, null);
  assert.equal(successful.location.replaced, 'index.html?logout=1');
  assert.equal(successful.document.body.dataset.page, 'admin-dashboard');

  const failing = createLogoutFixture(async () => { throw new Error('Sign-out failed'); });
  await failing.ready;
  await failing.listeners.get('click')();
  assert.deepEqual(failing.calls, [['logout']]);
  assert.equal(failing.location.replaced, null);
  assert.equal(failing.location.assigned, null);
  assert.equal(failing.document.body.dataset.page, 'admin-dashboard');
  assert.equal(failing.notice.hidden, false);
  assert.match(failing.notice.textContent, /Sign-out failed/);
  assert.equal(failing.document.querySelector('#admin-login-message'), null);
});

test('existing admin sessions redirect to dashboard.html relative to the login page', async () => {
  const storage = createStorage();
  const app = {
    getCurrentSession: async () => ({ data: { role: 'super_admin' }, error: null }),
    normalizeAdminRole: (role) => role,
  };
  global.MaxGymApp = app;
  const location = { destinations: [], assign(destination) { this.destinations.push(destination); } };
  const document = { querySelector: () => null };

  const previousApp = global.MaxGymApp;
  global.MaxGymApp = app;
  await initAdminLogin({ document, storage, app, location });

  assert.deepEqual(location.destinations, ['dashboard.html']);
  if (previousApp === undefined) delete global.MaxGymApp;
  else global.MaxGymApp = previousApp;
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

test('admin, report, and finance tables provide horizontal overflow wrappers', () => {
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/admin.css'), 'utf8');
  assert.match(css, /\.admin-table-wrap,\s*\n\.admin-report-preview,\s*\n\.admin-finance-table-wrap,/);
  assert.match(css, /\.admin-table-wrap,\s*[\s\S]*?overflow-x:\s*auto;/);
  assert.match(css, /\.admin-report-preview \{[^}]*overflow-x:\s*auto;/);
  assert.match(css, /\.admin-finance-table-wrap \{[^}]*overflow-x:\s*auto;/);
});

test('number columns stay narrow and centered in every admin table', () => {
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/admin.css'), 'utf8');
  assert.match(css, /\.admin-table th:first-child,\s*\n\.admin-table td:first-child \{[^}]*width:\s*56px;[^}]*min-width:\s*56px;[^}]*max-width:\s*56px;[^}]*text-align:\s*center;/);
});

test('non-finance report tables use aligned borders without restyling finance tables', () => {
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/admin.css'), 'utf8');
  assert.match(css, /\.admin-report-preview__table table:not\(\.admin-finance-table\)[^}]*border:/);
  assert.match(css, /\.admin-report-preview__table table:not\(\.admin-finance-table\) th,\s*\n\.admin-report-preview__table table:not\(\.admin-finance-table\) td[^}]*border-/);
});

test('member bottom navigation keeps five destinations in a shrinkable row below desktop width', () => {
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/style.css'), 'utf8');
  assert.match(css, /\.bottom-nav\s*\{[^}]*grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(css, /\.bottom-nav-link\s*\{[^}]*min-width:\s*0/s);
  assert.match(css, /@media \(max-width:\s*1023px\)\s*\{\s*\.bottom-nav-link span\s*\{[^}]*white-space:\s*nowrap/s);
  assert.match(css, /@media \(min-width:\s*1024px\)[\s\S]*?\.bottom-nav\s*\{[^}]*display:\s*flex/s);
});

test('collapsed admin sidebar is hidden and restored with the menu state', async () => {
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

  const initialized = await require('../assets/js/admin.js').initAdminShell({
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

test('employee QR payload follows Task 4 lowercase categories', () => {
  const employee = { id: 'EMP-TEST', name: 'Demo Employee' };
  assert.equal(createEmployeeQrPayload(employee), '3DGYM:pegawai:EMP-TEST');
  assert.equal(createEmployeeQrPayload(employee), '3DGYM:pegawai:EMP-TEST');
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
  assert.match(receipt, /<h1>3DGYM Performance<\/h1>/);
});

test('transaction workspace shows member orders and service transfer proofs without public URLs', () => {
  const html = renderAdminModule('transactions', { data: makeAdminData({
    users: [{ id_user: 'member-1', nama_lengkap: 'Member One', role: 'member' }],
    serviceTransactions: [{
      id_transaksi: 'service-1',
      kode_transaksi: 'TRX-1',
      id_user: 'member-1',
      jenis_transaksi: 'pt',
      total_bayar: 800000,
      metode_bayar: 'transfer',
      status: 'menunggu',
      receiptPath: 'member-1/service-proof.pdf',
    }],
    sales: [{
      id: 'sale-1',
      code: 'SALE-1',
      id_user: 'member-1',
      customer: 'Member One',
      date: '2026-12-07',
      method: 'transfer',
      total: 10000,
      status: 'menunggu',
      receiptPath: 'member-1/order-proof.png',
      items: [{ name: 'Air mineral', quantity: 2, subtotal: 10000 }],
    }],
  }) });

  assert.match(html, /data-action="view-payment-proof"/);
  assert.match(html, /data-action="approve-product-order"/);
  assert.match(html, /data-action="reject-product-order"/);
  assert.match(html, /Air mineral × 2/);
  assert.match(html, /service-proof\.pdf/);
  assert.doesNotMatch(html, /https:\/\/[^"]+signed/);
});

test('transaction workspace distinguishes guest orders and exposes receipt retry only after email failure', () => {
  const html = renderAdminModule('transactions', { data: makeAdminData({
    sales: [
      {
        id: 'guest-cash', code: 'GUEST-1', guestName: 'Tamu Gym', guestEmail: 'tamu@example.test',
        date: '2026-12-07', total: 25000, status: 'menunggu', method: 'tunai',
        guestOrder: true, receiptEmailStatus: 'pending', items: [{ name: 'Air mineral', quantity: 1 }],
      },
      {
        id: 'guest-qris', code: 'GUEST-2', guestName: 'Pelanggan Baru', guestEmail: 'baru@example.test',
        date: '2026-12-07', total: 30000, status: 'Selesai', method: 'qris',
        guestOrder: true, receiptEmailStatus: 'failed', items: [{ name: 'Handuk', quantity: 1 }],
      },
      {
        id: 'guest-sent', code: 'GUEST-3', guestName: 'Email Terkirim', guestEmail: 'sent@example.test',
        date: '2026-12-07', total: 10000, status: 'Selesai', method: 'tunai',
        guestOrder: true, receiptEmailStatus: 'sent', items: [{ name: 'Minuman', quantity: 1 }],
      },
      {
        id: 'member-order', code: 'MEM-1', id_user: 'member-1', customer: 'Member One',
        date: '2026-12-07', total: 5000, status: 'menunggu', method: 'transfer',
        items: [{ name: 'Produk member', quantity: 1 }],
      },
    ],
  }) });

  assert.match(html, /Pesanan produk tamu/);
  assert.match(html, /Tamu Gym/);
  assert.match(html, /tamu@example\.test/);
  assert.match(html, /Tunai/);
  assert.match(html, /QRIS/);
  assert.match(html, /Email terkirim/);
  assert.match(html, /Pengiriman struk gagal/);
  assert.match(html, /data-action="retry-product-receipt" data-id="guest-qris"/);
  assert.doesNotMatch(html, /data-action="retry-product-receipt" data-id="guest-sent"/);
  assert.match(html, /data-action="approve-product-order" data-id="guest-cash"/);
  assert.match(html, /data-action="approve-product-order" data-id="member-order"/);
  assert.doesNotMatch(html, /guest@example\.test/);
});

test('guest approval keeps the sale approved when email fails and retries only until sent', async () => {
  const previousLocation = Object.getOwnPropertyDescriptor(global, 'location');
  Object.defineProperty(global, 'location', {
    configurable: true,
    value: { hash: '#module=transactions' },
  });
  const notice = { textContent: '', setAttribute() {} };
  const panel = {
    innerHTML: '',
    querySelector: (selector) => selector === '[data-admin-notice]' ? notice : null,
    setAttribute() {},
    removeAttribute() {},
    classList: { add() {}, remove() {} },
  };
  const sale = {
    id: 'guest-1',
    code: 'GUEST-1',
    member_id: null,
    guest_name: 'Tamu Gym',
    guest_email: 'tamu@example.test',
    cashier_id: null,
    created_at: '2026-12-07T10:00:00Z',
    payment_method: 'qris',
    total_amount: 25000,
    status: 'menunggu',
    receipt_email_status: 'not_sent',
  };
  const workspace = createAdminWorkspace({ sales: [sale] });
  const calls = [];
  const dataAccess = createDataAccess(workspace, {
    getAdminWorkspace: async () => ({ data: workspace, error: null }),
    reviewProductOrder: async (id, decision) => {
      calls.push(['review', id, decision]);
      sale.status = 'Selesai';
      sale.reviewed_at = '2026-12-07T11:00:00Z';
      return { data: id, error: null };
    },
    sendProductReceipt: async (id) => {
      calls.push(['receipt', id]);
      if (sale.receipt_email_status !== 'sent') {
        sale.receipt_email_status = calls.filter(([type]) => type === 'receipt').length === 1 ? 'failed' : 'sent';
      }
      return sale.receipt_email_status === 'failed'
        ? { data: null, error: new Error('Email service unavailable.') }
        : { data: { status: 'sent' }, error: null };
    },
  });

  try {
    const harness = createAdminHarness(createStorage(), {
      dataAccess,
      panelContents: { transactions: panel },
    });
    await harness.ready;
    assert.match(panel.innerHTML, /Tamu Gym/);
    assert.match(panel.innerHTML, /tamu@example\.test/);
    assert.match(panel.innerHTML, /QRIS/);

    const clickAction = async (action) => {
      const target = {
        dataset: { action, id: 'guest-1' },
        closest(selector) {
          if (selector === '[data-action], [data-go-module]') return target;
          if (selector === '[data-admin-content]') return panel;
          return null;
        },
      };
      await harness.listeners.get('click')({ target });
    };

    await clickAction('approve-product-order');
    assert.deepEqual(calls, [['review', 'guest-1', 'approve'], ['receipt', 'guest-1']]);
    assert.equal(sale.status, 'Selesai');
    assert.equal(sale.receipt_email_status, 'failed');
    assert.match(notice.textContent, /Pesanan telah disetujui, tetapi email struk gagal dikirim/i);
    assert.match(panel.innerHTML, /Kirim ulang struk/);

    await clickAction('retry-product-receipt');
    assert.equal(sale.receipt_email_status, 'sent');
    assert.match(notice.textContent, /Struk email berhasil dikirim/i);
    assert.doesNotMatch(panel.innerHTML, /Kirim ulang struk/);

    await clickAction('retry-product-receipt');
    assert.equal(calls.filter(([type]) => type === 'receipt').length, 2);
  } finally {
    if (previousLocation) Object.defineProperty(global, 'location', previousLocation);
    else delete global.location;
  }
});

test('rejected product proof remains linked when deletion fails and can be retried', async () => {
  let clearCalls = 0;
  const failure = new Error('Storage tidak tersedia.');
  await assert.rejects(deleteRejectedProductProof('sale-1', 'member-1/proof.pdf', {
    removePaymentProof: async () => ({ data: null, error: failure }),
    clearRejectedOrderProof: async () => { clearCalls += 1; return { data: 'sale-1', error: null }; },
  }), /Storage tidak tersedia/);
  assert.equal(clearCalls, 0);

  const calls = [];
  const result = await deleteRejectedProductProof('sale-1', 'member-1/proof.pdf', {
    removePaymentProof: async (proofPath) => {
      calls.push(['remove', proofPath]);
      return { data: [], error: null };
    },
    clearRejectedOrderProof: async (orderId) => {
      calls.push(['clear', orderId]);
      return { data: orderId, error: null };
    },
  });
  assert.equal(result, 'sale-1');
  assert.deepEqual(calls, [
    ['remove', 'member-1/proof.pdf'],
    ['clear', 'sale-1'],
  ]);
});

test('printReceipt mounts the receipt before calling window.print', () => {
  const data = makeAdminData({ transactions: [{
    id: 'SALE-1',
    status: 'Selesai',
    total: 200000,
    method: 'Transfer',
    items: [{ name: 'Paket latihan', quantity: 1, price: 200000 }],
  }] });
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

  printReceipt('SALE-1', data, {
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

test('service receipts print the member name from the linked profile', () => {
  const data = makeAdminData({
    users: [{ id_user: 'member-1', nama_lengkap: 'Member One', role: 'member' }],
    transactions: [{
      id_transaksi: 'TRX-1', id_user: 'member-1', jenis_transaksi: 'pt',
      status: 'disetujui', total_bayar: 500000, metode_bayar: 'tunai',
    }],
  });
  let markup = '';
  const receiptElement = { remove() {} };
  const document = {
    body: { appendChild() {} },
    querySelector: () => null,
    createElement: () => ({
      set innerHTML(value) { markup = value; },
      get firstElementChild() { receiptElement.innerHTML = markup; return receiptElement; },
    }),
  };

  printReceipt('TRX-1', data, { document, print() {} });

  assert.match(markup, /Member One/);
});

test('print CSS hides app chrome and exposes only the receipt', () => {
  const css = fs.readFileSync(path.join(__dirname, '../assets/css/admin.css'), 'utf8');
  assert.match(css, /@media print[\s\S]*?body \* \{[^}]*visibility:\s*hidden/);
  assert.match(css, /\.admin-print-receipt,\s*\.admin-print-receipt \* \{[^}]*visibility:\s*visible/);
  assert.match(css, /#cashier-receipt-modal \.admin-print-receipt \{[^}]*display:\s*none/);
});

test('member attendance view remains searchable and has table actions', () => {
  const data = makeAdminData({
    users: [{ id_user: 'USR-1', role: 'member', nama_lengkap: 'Budi', no_telepon: '08123456789' }],
    memberAttendance: [{ id: 'MAT-1', memberId: 'USR-1', name: 'Budi', date: '2026-12-06', time: '10:00', status: 'Hadir', recordSource: 'manual' }],
  });
  const html = renderAdminModule('member-attendance', { data });

  assert.match(html, /data-member-attendance-search/);
  assert.match(html, /data-action="edit-member-attendance"/);
  assert.match(html, /08123456789/);
});

test('member module uses Supabase records and directs registration through cashier flow', () => {
  const html = renderAdminModule('members', { data: makeAdminData({
    users: [{ id_user: 'USR-1', role: 'member', memberNumber: 1042, nama_lengkap: 'Budi', email: 'budi@example.com', status_akun: 'aktif' }],
  }) });
  assert.match(html, /USR-1/);
  assert.match(html, /Budi/);
  assert.match(html, /Nomor Member/);
  assert.match(html, /MEM-1042/);
  assert.match(html, /data-action="open-admin-modal" data-module="members">Daftarkan Member/);
  assert.doesNotMatch(html, /data-action="approve-registration"/);
  const dashboardHtml = fs.readFileSync(path.join(__dirname, '../admin/dashboard.html'), 'utf8');
  assert.doesNotMatch(dashboardHtml, /name="password"/);
  assert.match(dashboardHtml, /name="join_date"/);
  assert.match(dashboardHtml, /name="expiration_date"/);
});

test('member table shows join and expiry dates and marks expired membership dates', () => {
  const html = renderAdminModule('members', { data: makeAdminData({
    users: [{
      id_user: 'USR-2', role: 'member', memberNumber: 1043, nama_lengkap: 'Citra',
      joinDate: '2026-01-01', expirationDate: '2026-02-01',
    }],
  }) });

  assert.match(html, /Tanggal Join/);
  assert.match(html, /Tanggal Expired/);
  assert.match(html, /2026-01-01/);
  assert.match(html, /class="[^"]*is-expired/);
});

test('employee table shows NIP, name, gender, phone, title, and actions without department', () => {
  const html = renderAdminModule('employees', { data: makeAdminData({
    employees: [{
      id: 'EMP-1', nip: '198701012026', name: 'Sari', gender: 'P', phone: '081200000001',
      title: 'Pelatih', department: 'Operasional', status: 'Aktif',
    }],
  }) });

  assert.match(html, /NIP/);
  assert.match(html, /Nama/);
  assert.match(html, /Jenis Kelamin \(JK\)/);
  assert.match(html, /No HP/);
  assert.match(html, /Jabatan/);
  assert.match(html, /198701012026/);
  assert.doesNotMatch(html, />Bagian</);
});

test('admin record, attendance, and transaction tables start with sequential row numbers', () => {
  const member = (id, name) => ({ id_user: id, role: 'member', memberNumber: Number(id), nama_lengkap: name });
  const data = makeAdminData({
    users: [member('1', 'Budi'), member('2', 'Sari')],
    employees: [{ id: 'EMP-1', name: 'Sari', title: 'Pelatih' }],
    products: [{ id: 'PROD-1', name: 'Air', category: 'F&B', price: 5000, stock: 2, status: 'Aktif' }],
    expenses: [{ id: 'EXP-1', date: '2026-12-10', category: 'Listrik', description: 'Listrik', amount: 10000, method: 'Tunai' }],
    payroll: [{ id: 'PAY-1', employee: 'Sari', period: '2026-12', base: 1000000, bonus: 0, status: 'Belum dibayar' }],
    staff: [{ id: 'STAFF-1', staffAccountId: 'STAFF-1', name: 'Rina', email: 'rina@example.test', role: 'kasir', status: 'Aktif' }],
    employeeAttendance: [{ id: 'EA-1', employeeId: 'EMP-1', date: '2026-12-10', time: '08:00', status: 'Hadir' }],
    memberAttendance: [{ id: 'MA-1', memberId: '1', name: 'Budi', date: '2026-12-10', time: '09:00', status: 'Hadir' }],
    serviceTransactions: [{ id_transaksi: 'TRX-1', kode_transaksi: 'TRX-1', id_user: '1', jenis_transaksi: 'gym_baru', durasi_bulan: 1, total_bayar: 200000, status: 'menunggu', tgl_transaksi: '2026-12-10' }],
  });
  const modules = [
    'employees', 'members', 'products', 'expenses', 'payroll', 'staff',
    'employee-attendance', 'member-attendance', 'transactions',
  ];

  for (const moduleId of modules) {
    const html = renderAdminModule(moduleId, { data });
    assert.match(html, /<th(?: scope="col")?>No\.<\/th>/, moduleId);
    assert.match(html, /<td data-label="No\.">1<\/td>/, moduleId);
  }
  const memberHtml = renderAdminModule('members', { data });
  assert.match(memberHtml, /<td data-label="No\.">2<\/td>/);
});

test('admin dashboard leaves data refresh to the browser', () => {
  const html = renderAdminModule('dashboard', { data: makeAdminData() });

  assert.doesNotMatch(html, /data-action="reload-admin-data"/);
  assert.doesNotMatch(html, /Segarkan Data Supabase/);
});

test('member and staff rows include their required delete actions', () => {
  const memberHtml = renderAdminModule('members', { data: makeAdminData({
    users: [{ id_user: 'MEM-1', role: 'member', memberNumber: 1, nama_lengkap: 'Budi' }],
  }) });
  const staffHtml = renderAdminModule('staff', { data: makeAdminData({
    staff: [{ id: 'PROFILE-1', staffAccountId: 'STAFF-1', name: 'Rina', email: 'rina@example.test', role: 'kasir', status: 'Aktif' }],
  }) });

  assert.match(memberHtml, /data-action="delete-record" data-module="members"/);
  assert.match(staffHtml, /data-action="delete-record" data-module="staff"/);
});

test('member and staff delete actions call their management endpoints', async () => {
  const deleted = [];
  const workspace = createAdminWorkspace({
    members: [{ id: 'MEM-1', profile_id: null, member_number: 1, full_name: 'Member', status: 'aktif' }],
    staff_accounts: [{ id: 'STAFF-1', profile_id: 'PROFILE-1', full_name: 'Kasir', staff_type: 'kasir', status: 'Aktif' }],
  });
  const dataAccess = createDataAccess(workspace, {
    deleteAdminMember: async ({ memberId }) => { deleted.push(['member', memberId]); return { data: {}, error: null }; },
    deleteAdminStaff: async ({ profileId, staffAccountId }) => {
      deleted.push(['staff', profileId, staffAccountId]);
      return { data: {}, error: null };
    },
  });
  const harness = createAdminHarness(createStorage(), { role: 'super_admin', dataAccess });
  await harness.ready;
  for (const [module, id] of [['members', 'MEM-1'], ['staff', 'PROFILE-1']]) {
    const target = {
      dataset: { action: 'delete-record', module, id },
      closest(selector) {
        if (selector === '[data-action], [data-go-module]') return this;
        if (selector === '[data-admin-content]') return { querySelector: () => null };
        return null;
      },
    };
    await harness.listeners.get('click')({ target });
  }

  assert.deepEqual(deleted, [
    ['member', 'MEM-1'],
    ['staff', 'PROFILE-1', 'STAFF-1'],
  ]);
});

test('every transaction source row has a delete action for its database table', () => {
  const html = renderAdminModule('transactions', { data: makeAdminData({
    serviceTransactions: [{ id_transaksi: 'TRX-1', kode_transaksi: 'TRX-1', id_user: 'MEM-1', jenis_transaksi: 'gym_baru', durasi_bulan: 1, total_bayar: 200000, status: 'menunggu', tgl_transaksi: '2026-12-10' }],
    serviceSales: [{ id: 'SERVICE-SALE-1', code: 'SS-1', customer: 'Budi', date: '2026-12-10', items: [], total: 200000, status: 'Selesai' }],
    sales: [{ id: 'SALE-1', code: 'SALE-1', customer: 'Budi', date: '2026-12-10', items: [], total: 5000, status: 'Selesai', cashierId: 'USR-1' }],
  }) });

  assert.match(html, /<th>No\.<\/th>/);
  assert.match(html, /data-action="delete-transaction" data-table="service_transactions" data-id="TRX-1"/);
  assert.match(html, /data-action="delete-transaction" data-table="service_sales" data-id="SERVICE-SALE-1"/);
  assert.match(html, /data-action="delete-transaction" data-table="sales" data-id="SALE-1"/);
  assert.deepEqual([...html.matchAll(/<td data-label="No\.">(\d+)<\/td>/g)].map((match) => match[1]), ['1', '2', '3']);
});

test('transaction delete actions call the typed database delete operation', async () => {
  const deleted = [];
  const panel = { querySelector: () => null };
  const harness = createAdminHarness(createStorage(), {
    role: 'super_admin',
    initialModule: 'transactions',
    panelContents: { transactions: panel },
    dataAccess: createDataAccess(createAdminWorkspace(), {
      deleteAdminTransaction: async (table, id) => {
        deleted.push([table, id]);
        return { data: null, error: null };
      },
    }),
  });
  await harness.ready;
  const target = {
    dataset: { action: 'delete-transaction', table: 'service_sales', id: 'SALE-1' },
    closest(selector) {
      if (selector === '[data-action], [data-go-module]') return this;
      if (selector === '[data-admin-content]') return panel;
      return null;
    },
  };
  await harness.listeners.get('click')({ target });

  assert.deepEqual(deleted, [['service_sales', 'SALE-1']]);
});

test('CSV import creates QR records for account and operational members and clears password state', async () => {
  const workspace = createAdminWorkspace();
  const output = { innerHTML: '', className: '', setAttribute(name, value) { this[name] = value; } };
  const preview = { innerHTML: '', hidden: true };
  const submitButton = { disabled: true, textContent: 'Impor baris valid' };
  const cancelButton = { disabled: false };
  let submittedRowsAtCall;
  let submittedRowsReference;
  const panel = {
    innerHTML: '',
    querySelector(selector) {
      return ({
        '[data-member-import-preview]': preview,
        '[data-member-import-results]': output,
        '[data-member-import-submit]': submitButton,
        '[data-member-import-file]': fileInput,
      })[selector] || null;
    },
    querySelectorAll: () => [],
    setAttribute() {},
    removeAttribute() {},
  };
  const fileInput = {
    value: 'members.csv',
    files: [{
      text: async () => 'nama_lengkap,no_telepon,tanggal_lahir,email,password\n'
        + 'Member Operasional,081200000001,1995-02-03,,\n'
        + 'Member Portal,081200000002,1996-04-05,portal@example.test,portal123\n'
        + 'Member QR Gagal,081200000003,1997-06-07,,',
    }],
    matches: (selector) => selector === '[data-member-import-file]',
    closest(selector) { return selector === '[data-admin-content]' ? panel : null; },
  };
  const form = {
    matches: (selector) => selector === '[data-member-import-form]',
    closest(selector) {
      if (selector === '[data-member-import-form]') return this;
      return selector === '[data-admin-content]' ? panel : null;
    },
    querySelector(selector) {
      return ({
        '[data-member-import-submit]': submitButton,
        '[data-action="cancel-member-import"]': cancelButton,
        '[data-member-import-file]': fileInput,
      })[selector] || null;
    },
    setAttribute() {},
    removeAttribute() {},
  };
  let failQrInsert = true;
  const dataAccess = createDataAccess(workspace, {
    importMembers: async (rows) => {
      submittedRowsAtCall = JSON.stringify(rows);
      submittedRowsReference = rows;
      workspace.members.push({
        id: 'MEM-OPS', profile_id: null, full_name: 'Member Operasional', status: 'aktif',
      });
      workspace.user_profiles.push({
        id: 'MEM-ACCOUNT', role: 'member', full_name: 'Member Portal', account_status: 'aktif',
      });
      workspace.members.push({
        id: 'MEM-ACCOUNT', profile_id: 'MEM-ACCOUNT', full_name: 'Member Portal', status: 'aktif',
      });
      workspace.members.push({
        id: 'MEM-QR-FAIL', profile_id: null, full_name: 'Member QR Gagal', status: 'aktif',
      });
      return {
        data: [
          { rowNumber: 2, status: 'success', memberId: 'MEM-OPS', accountType: 'operational' },
          { rowNumber: 3, status: 'success', memberId: 'MEM-ACCOUNT', accountType: 'account' },
          { rowNumber: 4, status: 'success', memberId: 'MEM-QR-FAIL', accountType: 'operational' },
        ],
        error: null,
      };
    },
    insertAdminRecord: async (table, values) => {
      if (table === 'qr_codes' && values.member_id === 'MEM-QR-FAIL' && failQrInsert) {
        failQrInsert = false;
        return { data: null, error: new Error('qr unavailable') };
      }
      const record = { id: `${table}-${workspace[table].length + 1}`, ...values };
      workspace[table].push(record);
      return { data: record, error: null };
    },
  });
  const harness = createAdminHarness(createStorage(), {
    role: 'kasir',
    initialModule: 'members',
    panelContents: { members: panel },
    dataAccess,
  });
  await harness.ready;

  await harness.listeners.get('change')({ target: fileInput });
  assert.equal(submitButton.disabled, false);
  await harness.listeners.get('submit')({ target: form, preventDefault() {} });

  assert.deepEqual(JSON.parse(submittedRowsAtCall).map(({ rowNumber, email, password }) => ({ rowNumber, email, password })), [
    { rowNumber: 2, email: '', password: '' },
    { rowNumber: 3, email: 'portal@example.test', password: 'portal123' },
    { rowNumber: 4, email: '', password: '' },
  ]);
  assert.ok(submittedRowsReference.every((row) => row.password === ''));
  assert.deepEqual(workspace.qr_codes.map(({ category, member_id }) => ({ category, member_id })), [
    { category: 'member', member_id: 'MEM-OPS' },
    { category: 'member', member_id: 'MEM-ACCOUNT' },
  ]);
  assert.match(output.innerHTML, /3 member berhasil disimpan/);
  assert.match(output.innerHTML, /QR gagal dibuat: qr unavailable/);
  assert.match(panel.innerHTML, /data-id="MEM-QR-FAIL">Buat\/Tampilkan QR/);
  const retryTarget = {
    dataset: { action: 'show-qr-record', module: 'members', id: 'MEM-QR-FAIL' },
    textContent: 'Buat/Tampilkan QR',
    closest(selector) {
      if (selector === '[data-action], [data-go-module]') return this;
      return selector === '[data-admin-content]' ? panel : null;
    },
  };
  const click = harness.listeners.get('click');
  await click({ target: retryTarget });
  assert.equal(retryTarget.textContent, 'Tampilkan QR');
  await click({ target: retryTarget });
  assert.equal(workspace.qr_codes.filter((record) => record.member_id === 'MEM-QR-FAIL').length, 1);
  assert.equal(fileInput.value, '');
});

test('report CSV rows are separated by actual newline characters', async () => {
  const storage = createStorage();
  const { listeners, ready } = createAdminHarness(storage);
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
    await ready;
    await listeners.get('click')({ target });
    const csv = await exportedBlob.text();
    assert.match(csv, /"Bagian","Nilai"\n/);
    assert.doesNotMatch(csv, /\\n/);
  } finally {
    URL.createObjectURL = originalCreateObjectURL;
  }
});

test('generated report preview numbers every row from one', async () => {
  const card = {
    querySelector(selector) {
      if (selector === '[data-report-date="data-pegawai"]') return { value: '2026-12-10' };
      return null;
    },
  };
  const target = {
    dataset: { action: 'report-preview', reportType: 'data-pegawai' },
    closest(selector) {
      if (selector === '[data-action]') return target;
      if (selector === '[data-report-card]') return card;
      return null;
    },
  };
  const reportModal = createReportModal();
  const harness = createAdminHarness(createStorage(), {
    reportModal,
    workspace: { employees: [{ id: 'EMP-1', nip: '198701', full_name: 'Sari', job_title: 'Pelatih', created_at: '2026-12-10' }] },
  });
  await harness.ready;
  await harness.listeners.get('click')({ target });

  assert.match(reportModal.content.innerHTML, /<th scope="col">No\.<\/th>/);
  assert.match(reportModal.content.innerHTML, /<td>1<\/td>/);
  assert.equal(reportModal.classList.contains('show'), true);
});

test('attendance reports show checkout completion without exposing the checkout time', () => {
  const report = buildReport('absen-pegawai', { date: '2026-12-10' }, makeAdminData({
    employees: [{ id: 'EMP-1', name: 'Sari', title: 'Pelatih' }],
    employeeAttendance: [{
      id: 'ATT-1', employeeId: 'EMP-1', date: '2026-12-10', time: '08:15',
      checkOutTime: '17:45', status: 'Hadir',
    }],
  }));

  assert.equal(report.rows[0][3], 'Sudah absen keluar');
  assert.doesNotMatch(report.rows[0].join(' '), /17:45/);
});

test('report cards expose all ten report types', () => {
  const data = makeAdminData();
  const html = renderAdminModule('reports', { data });
  const reports = [
    ['absen-pegawai', 'Laporan Absen Pegawai'],
    ['absen-member', 'Laporan Absen Member'],
    ['absen-member-pt', 'Laporan Absen Member PT'],
    ['data-pegawai', 'Laporan Data Pegawai'],
    ['data-member', 'Laporan Data Member'],
    ['transaksi', 'Laporan Transaksi'],
    ['keuangan', 'Laporan Keuangan'],
    ['gaji', 'Laporan Gaji'],
    ['keseluruhan', 'Laporan Keseluruhan'],
    ['pencairan-akhir', 'Laporan Pencairan - Laporan Akhir'],
  ];

  reports.forEach(([type, label]) => {
    assert.match(html, new RegExp(`data-report-card="${type}"`));
    assert.ok(html.includes(label), label);
    assert.match(html, new RegExp(`data-report-period-type="${type}"`));
    assert.match(html, /<option value="daily">Harian<\/option>/);
    assert.match(html, /<option value="weekly">Mingguan<\/option>/);
    assert.match(html, /<option value="monthly">Bulanan<\/option>/);
    assert.match(html, new RegExp(`data-report-date="${type}"`));
    const inputType = type === 'keuangan' ? 'month' : 'date';
    assert.match(html, new RegExp(`<input[^>]*type="${inputType}"[^>]*data-report-date="${type}"`));
    assert.match(html, new RegExp(`data-action="report-pdf" data-report-type="${type}"`));
    assert.match(html, new RegExp(`data-action="report-doc" data-report-type="${type}"`));
    assert.match(html, new RegExp(`data-action="report-preview" data-report-type="${type}"`));
    assert.match(html, new RegExp(`data-action="report-csv" data-report-type="${type}"`));
    assert.equal(buildReport(type, { date: '2026-12-06' }, data).title, label);
  });
  assert.match(html, /data-payout-date required/);
});

test('changing a report period switches only that card date input', async () => {
  const { listeners, ready } = createAdminHarness(createStorage());
  const input = {
    _type: 'date',
    _value: '2027-01-03',
    get type() { return this._type; },
    set type(value) {
      this._type = value;
      const pattern = value === 'month' ? /^\d{4}-\d{2}$/ : /^\d{4}-\d{2}-\d{2}$/;
      if (!pattern.test(this._value)) this._value = '';
    },
    get value() { return this._value; },
    set value(value) {
      const pattern = this._type === 'month' ? /^\d{4}-\d{2}$/ : /^\d{4}-\d{2}-\d{2}$/;
      this._value = pattern.test(value) ? value : '';
    },
  };
  const card = {
    querySelector(selector) {
      return selector === '[data-report-date="transaksi"]' ? input : null;
    },
  };
  const target = {
    value: 'monthly',
    dataset: { reportType: 'transaksi', value: 'monthly' },
    matches(selector) { return selector === '[data-report-period-type]'; },
    closest(selector) {
      if (selector === '[data-report-period-type]') return this;
      if (selector === '[data-report-card]') return card;
      return null;
    },
  };

  await ready;
  assert.equal(typeof listeners.get('change'), 'function');
  await listeners.get('change')({ target });

  assert.equal(input.type, 'month');
  assert.equal(input.value, '2027-01');
  target.value = 'weekly';
  await listeners.get('change')({ target });
  assert.equal(input.type, 'date');
  assert.equal(input.value, '2027-01-01');
});

test('report actions use the selected period from their own card', async () => {
  const reportModal = createReportModal();
  const { listeners, ready } = createAdminHarness(createStorage(), { reportModal });
  const makeCard = (type, periodType, periodValue) => ({
    querySelector(selector) {
      if (selector === `[data-report-period-type="${type}"]`) return { value: periodType };
      if (selector === `[data-report-date="${type}"]`) return { value: periodValue };
      return null;
    },
  });
  const weeklyCard = makeCard('transaksi', 'weekly', '2027-01-03');
  const monthlyCard = makeCard('data-member', 'monthly', '2026-12');
  const makeTarget = (type, card) => ({
    dataset: { action: 'report-preview', reportType: type },
    closest(selector) {
      if (selector === '[data-action]') return this;
      if (selector === '[data-report-card]') return card;
      return null;
    },
  });

  await ready;
  await listeners.get('click')({ target: makeTarget('transaksi', weeklyCard) });
  assert.match(reportModal.title.textContent, /28 Desember 2026|3 Januari 2027/);
  await listeners.get('click')({ target: makeTarget('data-member', monthlyCard) });
  assert.match(reportModal.title.textContent, /Desember 2026/);
});

test('daily report periods compare business dates in Jakarta', () => {
  const report = buildReport('absen-pegawai', {
    periodType: 'daily',
    date: '2026-12-31',
  }, {
    employees: [{ id: 'EMP-1', name: 'Sari' }],
    employeeAttendance: [
      { id: 'ATT-1', employeeId: 'EMP-1', date: '2026-12-30T18:00:00Z', status: 'Hadir' },
      { id: 'ATT-2', employeeId: 'EMP-1', date: '2026-12-31T18:00:00Z', status: 'Hadir' },
    ],
  });

  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0][1], '2026-12-30T18:00:00Z');
  assert.equal(report.periodType, 'daily');
});

test('weekly report periods cover Monday through Sunday across a year boundary', () => {
  const report = buildReport('pencairan-akhir', {
    periodType: 'weekly',
    date: '2027-01-03',
  }, {
    reportRows: [
      { id: 'before', date: '2026-12-27', name: 'Sebelum', amount: 1 },
      { id: 'start', date: '2026-12-28', name: 'Senin', amount: 2 },
      { id: 'end', date: '2027-01-03', name: 'Minggu', amount: 3 },
      { id: 'after', date: '2027-01-04', name: 'Sesudah', amount: 4 },
    ],
  });

  assert.deepEqual(report.rows.map((row) => row[1]), ['Senin', 'Minggu']);
  assert.equal(report.periodType, 'weekly');
});

test('monthly report periods include the selected calendar month', () => {
  const report = buildReport('transaksi', {
    periodType: 'monthly',
    month: '2026-12',
  }, {
    sales: [
      { id: 'dec', code: 'DEC', date: '2026-12-31', total: 10, status: 'Selesai', items: [{ name: 'December item', quantity: 1, subtotal: 10 }] },
      { id: 'jan', code: 'JAN', date: '2027-01-01', total: 20, status: 'Selesai', items: [{ name: 'January item', quantity: 1, subtotal: 20 }] },
    ],
  });

  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0][0], 'DEC');
  assert.equal(report.periodType, 'monthly');
});

test('date-based payroll reports include only salaries paid in the selected range', () => {
  const data = {
    payroll: [
      { employee: 'Pegawai A', period: '2026-11', base: 1000000, bonus: 0, status: 'Dibayar', paidAt: '2026-12-28T04:00:00Z' },
      { employee: 'Pegawai B', period: '2026-12', base: 800000, bonus: 0, status: 'Belum dibayar', paidAt: null },
      { employee: 'Pegawai C', period: '2026-12', base: 500000, bonus: 0, status: 'Dibayar', paidAt: '2027-01-04T04:00:00Z' },
    ],
  };
  const weekly = buildReport('gaji', { periodType: 'weekly', date: '2027-01-03' }, data);
  const daily = buildReport('gaji', { periodType: 'daily', date: '2026-12-28' }, data);

  assert.deepEqual(weekly.rows.map((row) => row[0]), ['Pegawai A']);
  assert.deepEqual(daily.rows.map((row) => row[0]), ['Pegawai A']);
});

test('employee and member snapshots filter by join date or creation date', () => {
  const employeeReport = buildReport('data-pegawai', {
    periodType: 'daily',
    date: '2026-12-10',
  }, {
    employees: [
      { id: 'EMP-1', name: 'Sari', createdAt: '2026-12-10T02:00:00Z' },
      { id: 'EMP-2', name: 'Budi', created_at: '2026-12-11' },
    ],
  });
  const memberReport = buildReport('data-member', {
    periodType: 'daily',
    date: '2026-12-10',
  }, {
    users: [
      { id_user: 'MEM-1', role: 'member', nama_lengkap: 'Dina', joinDate: '2026-12-10' },
      { id_user: 'MEM-2', role: 'member', nama_lengkap: 'Rudi', created_at: '2026-12-11' },
    ],
  });

  assert.equal(employeeReport.rows.length, 1);
  assert.equal(employeeReport.rows[0][1], 'Sari');
  assert.equal(memberReport.rows.length, 1);
  assert.equal(memberReport.rows[0][1], 'Dina');
});

test('transaction report creates one dated row per service or product item', () => {
  const report = buildReport('transaksi', { date: '2026-12-07' }, {
    users: [{ id_user: 'member-1', nama_lengkap: 'Member One' }],
    serviceTransactions: [{
      id_transaksi: 'service-1', kode_transaksi: 'TRX-1', id_user: 'member-1',
      jenis_transaksi: 'pt', total_bayar: 500000, status: 'disetujui', tgl_transaksi: '2026-12-07',
    }],
    sales: [{
      id: 'sale-1', code: 'SALE-1', id_user: 'member-1', date: '2026-12-07', total: 25000,
      status: 'Selesai', items: [
        { name: 'Air mineral', quantity: 2, price: 5000, subtotal: 10000 },
        { name: 'Handuk', quantity: 1, price: 15000, subtotal: 15000 },
      ],
    }, {
      id: 'sale-pending', code: 'PEND-1', date: '2026-12-07', total: 5000,
      status: 'menunggu', items: [{ name: 'Minuman', quantity: 1, subtotal: 5000 }],
    }, {
      id: 'sale-rejected', code: 'REJ-1', date: '2026-12-07', total: 3000,
      status: 'ditolak', items: [{ name: 'Pesanan ditolak', quantity: 1, subtotal: 3000 }],
    }],
  });

  assert.deepEqual(report.columns, ['Kode', 'Jenis', 'Pembeli', 'Tanggal', 'Item', 'Quantity', 'Total', 'Status']);
  assert.equal(report.rows.length, 5);
  assert.ok(report.rows.some((row) => row[4] === 'Air mineral' && row[5] === '2' && row[6].replace(/\s/g, '').includes('10.000')));
  assert.ok(report.rows.some((row) => row[4] === 'Handuk' && row[5] === '1' && row[6].replace(/\s/g, '').includes('15.000')));
  assert.ok(report.rows.some((row) => row[1] === 'Personal trainer' && row[6].replace(/\s/g, '').includes('500.000')));
  assert.ok(report.rows.some((row) => row[7] === 'menunggu'));
  assert.ok(report.rows.some((row) => row[7] === 'ditolak'));
});

test('finance report dates member income by approval, cashier income by sale, and expenses by date', () => {
  const report = buildReport('keuangan', { date: '2026-12-08' }, {
    users: [{ id_user: 'member-1', nama_lengkap: 'Member One' }],
    serviceTransactions: [{
      id_transaksi: 'service-1', kode_transaksi: 'TRX-1', id_user: 'member-1',
      jenis_transaksi: 'gym_baru', total_bayar: 500000, status: 'disetujui',
      tgl_transaksi: '2026-12-07T10:00:00Z', reviewedAt: '2026-12-07T18:00:00Z',
    }],
    sales: [
      {
        id: 'member-sale', code: 'MEM-1', id_user: 'member-1', date: '2026-12-07T10:00:00Z',
        reviewedAt: '2026-12-08T10:00:00Z', total: 25000, status: 'Selesai',
        items: [{ name: 'Produk member', quantity: 1, price: 25000, subtotal: 25000 }],
      },
      {
        id: 'cashier-sale', code: 'POS-1', date: '2026-12-08T10:00:00Z', total: 30000,
        status: 'Selesai', cashierId: 'cashier-1',
        items: [{ name: 'Produk kasir', quantity: 2, price: 15000, subtotal: 30000 }],
      },
      {
        id: 'pending-sale', code: 'PEND-1', date: '2026-12-08T10:00:00Z', total: 90000,
        status: 'menunggu', items: [{ name: 'Pending', quantity: 1, subtotal: 90000 }],
      },
      {
        id: 'rejected-sale', code: 'REJ-1', date: '2026-12-08T10:00:00Z', total: 80000,
        status: 'ditolak', items: [{ name: 'Rejected', quantity: 1, subtotal: 80000 }],
      },
    ],
    expenses: [{ id: 'expense-1', date: '2026-12-08', description: 'Listrik', amount: 70000 }],
    payroll: [
      { id: 'payroll-paid', period: '2026-12', employee: 'Pegawai A', base: 1000000, bonus: 100000, status: 'Dibayar', paidAt: '2026-12-08T12:00:00Z' },
      { id: 'payroll-unpaid', period: '2026-12', employee: 'Pegawai B', base: 800000, bonus: 0, status: 'Belum dibayar', paidAt: null },
    ],
  });

  assert.equal(report.rows.length, 5);
  assert.equal(report.rows.filter((row) => row[1] === 'Pemasukan').length, 3);
  assert.equal(report.rows.filter((row) => row[1] === 'Pengeluaran').length, 2);
  assert.ok(report.rows.some((row) => row[2].toLowerCase().includes('gym') && row[3].replace(/\s/g, '') === 'Rp500.000'));
  assert.ok(report.rows.some((row) => row[2].includes('Produk kasir') && row[3].replace(/\s/g, '') === 'Rp30.000'));
  assert.ok(report.rows.some((row) => row[2] === 'Listrik' && row[4].replace(/\s/g, '') === 'Rp70.000'));
  assert.ok(report.rows.some((row) => row[2].includes('Pegawai A') && row[4].replace(/\s/g, '') === 'Rp1.100.000'));
  assert.ok(report.rows.some((row) => row[0] === '2026-12-08' && row[2] === 'Gym baru: Gym baru'));
  assert.ok(report.rows.every((row) => !row.join(' ').match(/Pending|Pegawai B/)));
});

test('finance statement groups paid income and separates expenses from paid payroll', () => {
  const report = buildReport('keuangan', {
    periodType: 'monthly',
    month: '2026-12',
    printedAt: '2026-12-10T05:44:00Z',
    printedBy: '3dgym-management',
  }, makeAdminData({
    settings: { gymName: '3D Gym', address: 'Sukabumi' },
    employees: [{ id: 'EMP-1', name: 'Ayu', title: 'Pelatih' }],
    serviceTransactions: [{
      id_transaksi: 'SERVICE-1', jenis_transaksi: 'gym_baru', total_bayar: 450000,
      status: 'disetujui', tgl_transaksi: '2026-12-01', reviewedAt: '2026-12-02',
    }],
    sales: [
      { id: 'SALE-1', code: 'SALE-1', date: '2026-12-03', total: 50000, status: 'Selesai', cashierId: 'CASHIER-1', items: [{ name: 'Shaker', quantity: 1, subtotal: 50000 }] },
      { id: 'PENDING-1', date: '2026-12-03', total: 80000, status: 'menunggu', items: [{ name: 'Pending', quantity: 1, subtotal: 80000 }] },
      { id: 'REJECTED-1', date: '2026-12-03', total: 90000, status: 'ditolak', items: [{ name: 'Rejected', quantity: 1, subtotal: 90000 }] },
    ],
    expenses: [{ id: 'EXP-1', date: '2026-12-04', category: 'Operasional', description: 'Listrik', amount: 10000 }],
    payroll: [
      { id: 'PAY-1', employeeId: 'EMP-1', employee: 'Ayu', period: '2026-12', base: 100000, bonus: 10000, status: 'Dibayar', paidAt: '2026-12-05T05:00:00Z' },
      { id: 'PAY-2', employee: 'Budi', period: '2026-12', base: 80000, bonus: 0, status: 'Belum dibayar', paidAt: null },
    ],
  }));
  const finance = report.finance;

  assert.equal(report.periodLabel, 'Desember 2026');
  assert.equal(finance.gymName, '3D Gym');
  assert.equal(finance.address, 'Sukabumi');
  assert.equal(finance.printedAt, '10/12/2026 12:44');
  assert.equal(finance.printedBy, '3dgym-management');
  assert.deepEqual(finance.income.map((row) => [row.label, row.amount]), [
    ['Layanan Gym', 450000],
    ['Penjualan Produk', 50000],
  ]);
  assert.equal(finance.taxDiscountAmount, 0);
  assert.deepEqual(finance.expenses.map(({ id, description, category, amount }) => [id, description, category, amount]), [
    ['EXP-1', 'Listrik', 'Operasional', 10000],
  ]);
  assert.deepEqual(finance.payroll.map(({ name, position, net }) => [name, position, net]), [
    ['Ayu', 'Pelatih', 110000],
  ]);
  assert.deepEqual(finance.totals, {
    income: 500000,
    expenses: 10000,
    payroll: 110000,
    netProfit: 380000,
  });
  assert.ok(finance.csvRows.some((row) => row.includes('Total Pemasukan') && row.includes('Rp 500.000')));
  assert.ok(finance.csvRows.some((row) => row.includes('LABA BERSIH') && row.includes('Rp 380.000')));
  assert.ok(finance.csvRows.every((row) => !row.join(' ').match(/Pending|Rejected|Budi/)));
});

test('finance performance summary counts unique paid transactions and payment methods for the selected date', () => {
  const report = buildReport('keuangan', {
    periodType: 'daily',
    date: '2026-12-10',
  }, makeAdminData({
    serviceTransactions: [{
      id_transaksi: 'TX-CASH', jenis_transaksi: 'gym_baru', total_bayar: 100000,
      metode_bayar: 'tunai', status: 'disetujui', tgl_transaksi: '2026-12-10',
      reviewedAt: '2026-12-10',
    }],
    serviceSales: [{
      id: 'TX-CARD', method: 'kartu', total: 200000, status: 'Selesai',
      date: '2026-12-10',
      items: [
        { name: 'Produk A', quantity: 1, subtotal: 120000 },
        { name: 'Produk B', quantity: 1, subtotal: 80000 },
      ],
    }],
    sales: [
      { id: 'TX-TRANSFER', method: 'transfer', date: '2026-12-10', total: 300000, status: 'Selesai', items: [{ name: 'Produk', quantity: 1, subtotal: 300000 }] },
      { id: 'TX-QRIS', method: 'qris', date: '2026-12-10', total: 400000, status: 'Selesai', items: [{ name: 'Produk', quantity: 1, subtotal: 400000 }] },
      { id: 'TX-GESER', method: 'gesek_tunai', date: '2026-12-10', total: 500000, status: 'Selesai', items: [{ name: 'Produk', quantity: 1, subtotal: 500000 }] },
      { id: 'TX-PENDING', method: 'tunai', date: '2026-12-10', total: 900000, status: 'menunggu', items: [{ name: 'Menunggu', quantity: 1, subtotal: 900000 }] },
      { id: 'TX-OUTSIDE', method: 'transfer', date: '2026-12-11', total: 700000, status: 'Selesai', items: [{ name: 'Besok', quantity: 1, subtotal: 700000 }] },
    ],
    expenses: [
      { id: 'EXP-A', date: '2026-12-10', description: 'Listrik', amount: 60000 },
      { id: 'EXP-B', date: '2026-12-10', description: 'Air', amount: 90000 },
      { id: 'EXP-OUTSIDE', date: '2026-12-11', description: 'Besok', amount: 50000 },
    ],
    payroll: [
      { id: 'PAY-PAID', period: '2026-12', employee: 'Pegawai A', base: 40000, bonus: 10000, status: 'Dibayar', paidAt: '2026-12-10' },
      { id: 'PAY-UNPAID', period: '2026-12', employee: 'Pegawai B', base: 80000, bonus: 0, status: 'Belum dibayar', paidAt: null },
    ],
  }));

  assert.deepEqual(report.finance.performance, {
    transactionCount: 5,
    averageTransaction: 300000,
    paymentMethods: [
      { method: 'Tunai', count: 1, amount: 100000 },
      { method: 'Kartu', count: 1, amount: 200000 },
      { method: 'Transfer', count: 1, amount: 300000 },
      { method: 'QRIS', count: 1, amount: 400000 },
      { method: 'Gesek Tunai', count: 1, amount: 500000 },
    ],
    expenseCount: 2,
    averageExpense: 75000,
  });
  assert.equal(report.finance.statementHeading, 'LAPORAN KEUANGAN HARIAN');
  assert.equal(report.finance.totals.netProfit, 1300000);
});

test('finance performance summary uses zero averages when the selected period is empty', () => {
  const report = buildReport('keuangan', {
    periodType: 'daily',
    date: '2026-12-12',
  }, makeAdminData());
  const weeklyReport = buildReport('keuangan', {
    periodType: 'weekly',
    date: '2026-12-10',
  }, makeAdminData());

  assert.deepEqual(report.finance.performance, {
    transactionCount: 0,
    averageTransaction: 0,
    paymentMethods: [
      { method: 'Tunai', count: 0, amount: 0 },
      { method: 'Kartu', count: 0, amount: 0 },
      { method: 'Transfer', count: 0, amount: 0 },
      { method: 'QRIS', count: 0, amount: 0 },
      { method: 'Gesek Tunai', count: 0, amount: 0 },
    ],
    expenseCount: 0,
    averageExpense: 0,
  });
  assert.equal(weeklyReport.finance.statementHeading, 'LAPORAN KEUANGAN MINGGUAN');
});

test('finance performance summary reports unclassified payment methods separately and zeros empty periods', () => {
  const report = buildReport('keuangan', {
    periodType: 'daily',
    date: '2026-12-10',
  }, makeAdminData({
    sales: [
      { id: 'TX-UNKNOWN', method: 'voucher', date: '2026-12-10', total: 20000, status: 'Selesai', items: [{ name: 'Produk', quantity: 1, subtotal: 20000 }] },
      { id: 'TX-MISSING', method: '', date: '2026-12-10', total: 10000, status: 'Selesai', items: [{ name: 'Produk', quantity: 1, subtotal: 10000 }] },
    ],
  }));
  const emptyReport = buildReport('keuangan', {
    periodType: 'daily',
    date: '2026-12-12',
  }, makeAdminData());

  assert.deepEqual(report.finance.performance.paymentMethods.slice(-2), [
    { method: 'Lainnya', count: 1, amount: 20000 },
    { method: 'Tidak tercatat', count: 1, amount: 10000 },
  ]);
  assert.equal(report.finance.performance.transactionCount, 2);
  assert.equal(report.finance.performance.averageTransaction, 15000);
  assert.equal(emptyReport.finance.performance.transactionCount, 0);
});

test('empty financial statement has zero totals and empty detail groups', () => {
  const report = buildReport('keuangan', {
    periodType: 'daily',
    date: '2026-12-10',
  }, makeAdminData());

  assert.deepEqual(report.finance.income, []);
  assert.deepEqual(report.finance.expenses, []);
  assert.deepEqual(report.finance.payroll, []);
  assert.deepEqual(report.finance.totals, {
    income: 0,
    expenses: 0,
    payroll: 0,
    netProfit: 0,
  });
});

test('financial report preview renders the statement layout and escapes gym settings', async () => {
  const reportModal = createReportModal();
  const { listeners, ready } = createAdminHarness(createStorage(), {
    reportModal,
    workspace: {
      gym_settings: [{
        id: 1,
        gym_name: '<img src=x onerror=alert(1)>',
        address: 'Sukabumi',
      }],
      service_transactions: [{
        id: 'TX-1',
        kind: 'gym_baru',
        total_amount: 450000,
        status: 'disetujui',
        created_at: '2026-12-10T05:44:00Z',
        reviewed_at: '2026-12-10T05:44:00Z',
      }],
    },
  });
  const card = {
    querySelector(selector) {
      if (selector === '[data-report-period-type="keuangan"]') return { value: 'monthly' };
      if (selector === '[data-report-date="keuangan"]') return { value: '2026-12' };
      return null;
    },
  };
  const target = {
    dataset: { action: 'report-preview', reportType: 'keuangan' },
    closest(selector) {
      if (selector === '[data-action]') return this;
      if (selector === '[data-report-card]') return card;
      return null;
    },
  };

  await ready;
  await listeners.get('click')({ target });

  assert.equal(reportModal.classList.contains('show'), true);
  assert.match(reportModal.content.innerHTML, /admin-report-preview__table--finance/);
  assert.match(reportModal.content.innerHTML, /LAPORAN KEUANGAN/);
  assert.match(reportModal.content.innerHTML, /LAPORAN KEUANGAN BULANAN/);
  assert.match(reportModal.content.innerHTML, /Pemasukan \(Penjualan Lunas\)/);
  assert.match(reportModal.content.innerHTML, /Pengeluaran Operasional/);
  assert.match(reportModal.content.innerHTML, /Gaji Pegawai/);
  assert.match(reportModal.content.innerHTML, /Ringkasan/);
  assert.match(reportModal.content.innerHTML, /Tidak ada data/);
  assert.match(reportModal.content.innerHTML, /LABA BERSIH/);
  assert.match(reportModal.content.innerHTML, /Layanan Gym<\/td><td>450\.000/);
  assert.match(reportModal.content.innerHTML, /Total Pemasukan<\/td><td>450\.000/);
  assert.match(reportModal.content.innerHTML, /Ringkasan Kinerja Keuangan/);
  assert.match(reportModal.content.innerHTML, /Jumlah Transaksi/);
  assert.match(reportModal.content.innerHTML, /Metode Pembayaran/);
  assert.match(reportModal.content.innerHTML, /Rata-rata Pengeluaran/);
  assert.match(reportModal.content.innerHTML, /admin-finance-table--wide/);
  assert.match(reportModal.content.innerHTML, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(reportModal.content.innerHTML, /<img src=x/);
});

test('financial report print, DOC, and CSV exports include the statement and totals', async () => {
  const { listeners, ready } = createAdminHarness(createStorage(), {
    workspace: {
      sales: [{
        id: 'SALE-EXPORT',
        code: 'SALE-EXPORT',
        created_at: '2026-12-10T05:00:00Z',
        payment_method: 'transfer',
        total_amount: 450000,
        status: 'Selesai',
      }],
    },
  });
  const card = {
    querySelector(selector) {
      if (selector === '[data-report-period-type="keuangan"]') return { value: 'monthly' };
      if (selector === '[data-report-date="keuangan"]') return { value: '2026-12' };
      return null;
    },
  };
  const makeTarget = (action) => ({
    dataset: { action, reportType: 'keuangan' },
    closest(selector) {
      if (selector === '[data-action]') return this;
      if (selector === '[data-report-card]') return card;
      return null;
    },
  });
  const printOutput = [];
  const popup = {
    document: {
      open() {},
      write(value) { printOutput.push(value); },
      close() {},
    },
    focus() {},
    print() {},
  };
  const blobs = [];
  const deferred = [];
  const link = { click() {}, remove() {} };
  const previousOpen = globalThis.open;
  const previousDocument = globalThis.document;
  const previousCreateObjectURL = globalThis.URL.createObjectURL;
  const previousRevokeObjectURL = globalThis.URL.revokeObjectURL;
  const previousSetTimeout = globalThis.setTimeout;

  await ready;
  globalThis.open = () => popup;
  globalThis.document = {
    body: { appendChild() {} },
    createElement: () => link,
  };
  globalThis.URL.createObjectURL = (blob) => {
    blobs.push(blob);
    return `blob:finance-${blobs.length}`;
  };
  globalThis.URL.revokeObjectURL = () => {};
  globalThis.setTimeout = (callback) => {
    deferred.push(callback);
    return deferred.length;
  };
  try {
    await listeners.get('click')({ target: makeTarget('report-pdf') });
    await listeners.get('click')({ target: makeTarget('report-doc') });
    await listeners.get('click')({ target: makeTarget('report-csv') });
    const docOutput = await blobs[0].text();
    const csvOutput = await blobs[1].text();

    assert.match(printOutput.join(''), /LAPORAN KEUANGAN/);
    assert.match(printOutput.join(''), /Ringkasan Kinerja Keuangan/);
    assert.match(printOutput.join(''), /LAPORAN KEUANGAN BULANAN/);
    assert.match(printOutput.join(''), /Transfer/);
    assert.match(printOutput.join(''), /450\.000/);
    assert.match(docOutput, /LABA BERSIH/);
    assert.match(docOutput, /Ringkasan Kinerja Keuangan/);
    assert.match(docOutput, /Transfer/);
    assert.match(csvOutput, /Transfer/);
    assert.match(csvOutput, /1 transaksi/);
    assert.match(csvOutput, /Desember 2026/);
    assert.match(csvOutput, /Total Pemasukan/);
    assert.match(csvOutput, /Metode Pembayaran/);
    assert.match(csvOutput, /Jumlah Transaksi/);
    assert.match(csvOutput, /LABA BERSIH/);
    assert.match(csvOutput, /Desember 2026/);
  } finally {
    globalThis.open = previousOpen;
    globalThis.document = previousDocument;
    globalThis.URL.createObjectURL = previousCreateObjectURL;
    globalThis.URL.revokeObjectURL = previousRevokeObjectURL;
    globalThis.setTimeout = previousSetTimeout;
  }
});

test('admin UI copy does not use em dash punctuation', () => {
  const source = fs.readFileSync(path.join(__dirname, '../assets/js/admin.js'), 'utf8');
  assert.doesNotMatch(source, /—/);
});

test('scanner assets are fresh and scanner help identifies each decoder', () => {
  const dashboard = fs.readFileSync(path.join(__dirname, '../admin/dashboard.html'), 'utf8');
  const source = fs.readFileSync(path.join(__dirname, '../assets/js/admin.js'), 'utf8');

  assert.match(dashboard, /assets\/js\/admin\.js\?v=20261210-scanner-reliability/);
  assert.match(dashboard, /assets\/js\/data-access\.js\?v=20261210-scanner-reliability/);
  assert.doesNotMatch(dashboard, /(?:admin|data-access)\.js\?v=20261208-member-import/);
  assert.match(dashboard, /jsqr@1\.4\.0\/dist\/jsQR\.min\.js/);

  assert.match(source, /kamera.*jsQR/i);
  assert.match(source, /unggah gambar QR.*Html5Qrcode/i);
  assert.doesNotMatch(source, /menggunakan pustaka pemindai QR/i);

  assert.match(source, /Pustaka jsQR tidak tersedia/);
  assert.match(source, /Izin kamera ditolak/);
  assert.match(source, /Pustaka html5-qrcode tidak tersedia.*unggah gambar QR/i);
  assert.doesNotMatch(source, /Pustaka html5-qrcode tidak tersedia.*memakai kamera/i);

  assert.match(source, /scanner\.scanFile\(file, true\)/);
  assert.match(source, /data-scanner-hid-input/);
  assert.match(source, /scanner USB/);
});

test('approved guest sales enter revenue reports while pending guest orders stay excluded', () => {
  const sales = [{
    id: 'guest-approved', code: 'GUEST-1', guestName: 'Tamu Gym', guestEmail: 'tamu@example.test',
    date: '2026-12-07T10:00:00Z', reviewedAt: '2026-12-07T11:00:00Z',
    total: 25000, status: 'Selesai', guestOrder: true,
    items: [{ name: 'Air mineral', quantity: 1, subtotal: 25000 }],
  }, {
    id: 'guest-pending', code: 'GUEST-2', guestName: 'Menunggu', date: '2026-12-07T10:00:00Z',
    total: 30000, status: 'menunggu', guestOrder: true,
    items: [{ name: 'Handuk', quantity: 1, subtotal: 30000 }],
  }];
  const transactionReport = buildReport('transaksi', { date: '2026-12-07' }, {
    users: [],
    serviceTransactions: [],
    sales,
  });
  const report = buildReport('keuangan', { date: '2026-12-07' }, {
    users: [],
    serviceTransactions: [],
    sales,
    expenses: [],
    payroll: [],
  });

  assert.ok(transactionReport.rows.some((row) => row[0] === 'GUEST-1' && row[4] === 'Air mineral' && row[7] === 'Selesai'));
  assert.ok(transactionReport.rows.some((row) => row[0] === 'GUEST-2' && row[4] === 'Handuk' && row[7] === 'menunggu'));
  assert.equal(report.rows.filter((row) => row[1] === 'Pemasukan').length, 1);
  assert.ok(report.rows.some((row) => row[2].includes('Air mineral') && row[3].replace(/\s/g, '') === 'Rp25.000'));
  assert.ok(report.rows.every((row) => !row.join(' ').includes('Handuk')));
});

test('monthly payroll report filters the selected period and retains paid state', () => {
  const report = buildReport('gaji', { month: '2026-12' }, {
    payroll: [
      { employee: 'Pegawai A', period: '2026-12', base: 1000000, bonus: 100000, status: 'Dibayar' },
      { employee: 'Pegawai B', period: '2026-12', base: 800000, bonus: 0, status: 'Belum dibayar' },
      { employee: 'Pegawai C', period: '2026-11', base: 500000, bonus: 0, status: 'Dibayar' },
    ],
  });

  assert.equal(report.period, '2026-12');
  assert.equal(report.rows.length, 2);
  assert.deepEqual(report.rows[0].map((cell) => cell.replace(/\s/g, '')), ['PegawaiA', '2026-12', 'Rp1.000.000', 'Rp100.000', 'Rp1.100.000', 'Dibayar']);
  assert.ok(report.rows.some((row) => row[0] === 'Pegawai B' && row[5] === 'Belum dibayar'));
});

test('report preview opens in a modal without invoking print or download', async () => {
  const storage = createStorage();
  const reportModal = createReportModal();
  const { listeners, ready } = createAdminHarness(storage, { reportModal });
  let opened = false;
  const previousOpen = globalThis.open;
  globalThis.open = () => { opened = true; };
  const card = {
    querySelector(selector) {
      if (selector === '[data-report-date="transaksi"]') return { value: '2026-12-07' };
      return null;
    },
  };
  const target = {
    dataset: { action: 'report-preview', reportType: 'transaksi' },
    closest(selector) { return selector === '[data-action]' ? this : selector === '[data-report-card]' ? card : null; },
  };

  try {
    await ready;
    await listeners.get('click')({ target });
  } finally {
    globalThis.open = previousOpen;
  }

  assert.equal(reportModal.classList.contains('show'), true);
  assert.match(reportModal.content.innerHTML, /Kode/);
  assert.match(reportModal.title.textContent, /Transaksi/);
  assert.equal(opened, false);
});

test('gym settings appear in public and admin footers', () => {
  const app = require('../assets/js/app.js');
  const settings = {
    gymName: 'MaxGym Test Hall',
    address: 'Jl. Contoh 10',
    phone: '08000000000',
    email: 'info@maxgym.test',
    openingHours: '07.00-21.00',
  };
  const footer = { innerHTML: '', dataset: {} };
  const unrelatedFooter = { innerHTML: 'Unmanaged footer', dataset: {} };
  app.renderGymFooters({ document: { querySelectorAll: (selector) => selector === 'footer[data-gym-footer]' ? [footer] : [] }, settings });

  const settingsForm = renderAdminModule('settings', { data: makeAdminData({ settings }), role: 'admin' });
  const gymNameField = settingsForm.match(/<input[^>]*name="gymName"[^>]*>/)?.[0] || '';
  const emailField = settingsForm.match(/<input[^>]*name="email"[^>]*>/)?.[0] || '';
  assert.notEqual(gymNameField, '');
  assert.notEqual(emailField, '');
  assert.doesNotMatch(emailField, /\brequired\b/);
  assert.match(footer.innerHTML, /3DGYM Test Hall/);
  assert.doesNotMatch(footer.innerHTML.replace(/info@maxgym\.test/gi, ''), /MaxGym/i);
  assert.match(gymNameField, /value="3DGYM Test Hall"/);
  assert.match(footer.innerHTML, /Jl\. Contoh 10/);
  assert.match(footer.innerHTML, /08000000000/);
  assert.match(footer.innerHTML, /info@maxgym\.test/);
  assert.match(footer.innerHTML, /07\.00-21\.00/);
  assert.equal(unrelatedFooter.innerHTML, 'Unmanaged footer');
  const pages = ['index.html', 'dashboard.html', 'layanan.html', 'riwayat.html', 'profil.html', 'admin.html', 'admin/index.html', 'admin/dashboard.html', 'produk.html'];
  pages
    .forEach((page) => {
      const html = fs.readFileSync(path.join(__dirname, '..', page), 'utf8')
      assert.doesNotMatch(html, /MAXGYM|MaxGym/i, `${page} should use the current visible brand`);
    });
  assert.match(renderAdminModule('scanner', { data: makeAdminData(), role: 'admin' }), /placeholder="Arahkan scanner ke sini"/);
  ['dashboard.html', 'layanan.html', 'riwayat.html', 'profil.html', 'produk.html']
    .forEach((page) => assert.match(fs.readFileSync(path.join(__dirname, '..', page), 'utf8'), /href="produk\.html"/));
  ['index.html', 'dashboard.html', 'layanan.html', 'riwayat.html', 'profil.html', 'admin/index.html', 'admin/dashboard.html']
    .forEach((page) => assert.match(fs.readFileSync(path.join(__dirname, '..', page), 'utf8'), /<footer class="app-footer-note[^>]*data-gym-footer/));
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'layanan.html'), 'utf8'), /<footer class="app-footer-note" data-gym-footer role="contentinfo">Layanan 3DGYM\.<\/footer>/);
});

test('manual Pencairan-Akhir submission renders immediately without a second workspace reload', async () => {
  const workspace = createAdminWorkspace({ payout_report_rows: [] });
  let inserted = null;
  let workspaceReads = 0;
  const dataAccess = createDataAccess(workspace, {
    getAdminWorkspace: async () => {
      workspaceReads += 1;
      if (workspaceReads > 1) return { data: null, error: new Error('Reload test failure') };
      return { data: workspace, error: null };
    },
    insertAdminRecord: async (table, values) => {
      inserted = { table, values };
      workspace.payout_report_rows.push({
        id: 'PAYOUT-1',
        payout_date: values.payout_date,
        description: values.description,
        amount: values.amount,
        payment_method: values.payment_method,
      });
      return { data: { id: 'PAYOUT-1', ...values }, error: null };
    },
  });
  const notice = { textContent: '', hidden: true, className: '', setAttribute() {} };
  const payoutDate = { value: '2026-12-06' };
  const container = {
    innerHTML: '',
    querySelector(selector) {
      if (selector === '[data-payout-date]') return payoutDate;
      if (selector === '[data-report-notice]') return notice;
      return null;
    },
  };
  const elements = [
    { name: 'name', value: 'Penerima Tes' },
    { name: 'amount', value: '125000' },
    { name: 'method', value: 'transfer' },
  ];
  const form = {
    dataset: {},
    elements,
    closest(selector) {
      if (selector.includes('pencairan-form')) return form;
      if (selector === '[data-admin-content]') return container;
      return null;
    },
    matches(selector) { return selector === '[data-pencairan-form]' || selector.includes('[data-pencairan-form]'); },
  };
  const harness = createAdminHarness(createStorage(), { role: 'super_admin', initialModule: 'reports', dataAccess });
  await harness.ready;
  await harness.listeners.get('submit')({ preventDefault() {}, target: form });

  assert.deepEqual(inserted, {
    table: 'payout_report_rows',
    values: {
      payout_date: '2026-12-06',
      description: 'Penerima Tes',
      amount: 125000,
      payment_method: 'transfer',
    },
  });
  assert.equal(workspace.payout_report_rows.length, 1);
  assert.equal(workspaceReads, 1);
});

test('manual Pencairan-Akhir rows are included in both report datasets', () => {
  const data = makeAdminData({ reportRows: [{
    id: 'PCA-1', date: '2026-12-06', name: 'Penerima contoh', amount: 125000,
  }] });

  const finalReport = buildReport('pencairan-akhir', { date: '2026-12-06' }, data);
  const overallReport = buildReport('keseluruhan', { date: '2026-12-06' }, data);
  assert.equal(finalReport.rows.length, 1);
  assert.match(finalReport.rows[0].join(' '), /Penerima contoh/);
  assert.match(finalReport.rows[0].join(' '), /125\.000/);
  assert.ok(overallReport.rows.some((row) => row.includes('Penerima contoh')));
});

test('cashier cannot render staff-account or payroll configuration', () => {
  const data = makeAdminData();
  assert.equal(renderAdminModule('staff', { data, role: 'kasir' }), '');
  assert.equal(renderAdminModule('payroll', { data, role: 'kasir' }), '');
});

test('QR archive and report failures are shown as errors', async () => {
  const storage = createStorage();
  const { listeners, ready } = createAdminHarness(storage);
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
    await ready;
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

test('DOC report download defers object URL revocation', async () => {
  const storage = createStorage();
  const { listeners, document, ready } = createAdminHarness(storage);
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
    await ready;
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

test('admin login awaits the Supabase-authenticated profile before routing', async () => {
  const previousApp = globalThis.MaxGymApp;
  const authenticated = { id_user: 'staff-id', role: 'kasir', nama_lengkap: 'Kasir' };
  globalThis.MaxGymApp = {
    login: async (email, password) => {
      assert.equal(email, 'cashier@example.test');
      assert.equal(password, 'cashier-password');
      return authenticated;
    },
    normalizeAdminRole: (role) => role === 'kasir' ? 'kasir' : null,
    logout: async () => {},
  };

  try {
    assert.deepEqual(await loginAdmin('cashier@example.test', 'cashier-password', null), authenticated);
  } finally {
    globalThis.MaxGymApp = previousApp;
  }
});
