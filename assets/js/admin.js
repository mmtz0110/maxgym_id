(function (root) {
  function resolveAdminDestination(session) {
    const app = root.MaxGymApp || (typeof require === 'function' ? require('./app.js') : null);
    return app && typeof app.normalizeAdminRole === 'function'
      && app.normalizeAdminRole(session?.role)
      ? 'dashboard.html' : null;
  }

  async function loginAdmin(email, password) {
    const app = root.MaxGymApp || (typeof require === 'function' ? require('./app.js') : null);
    if (!app || typeof app.login !== 'function') return null;

    const session = await app.login(email, password);

    if (!resolveAdminDestination(session)) {
      if (typeof app.logout === 'function') await app.logout();
      return null;
    }
    return session;
  }

  function showAdminError(messageElement, text) {
    if (!messageElement) return;
    messageElement.className = 'form-message alert alert-danger';
    messageElement.textContent = text;
  }

  const ADMIN_MODULES = [
    'dashboard',
    'overview',
    'employee-attendance',
    'scanner',
    'member-attendance',
    'employees',
    'members',
    'products',
    'cashier',
    'transactions',
    'expenses',
    'payroll',
    'qr',
    'reports',
    'staff',
    'settings',
  ];
  const OPTIONAL_ADMIN_SCRIPTS = {
    scanner: {
      globalName: 'Html5Qrcode',
      src: 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js',
      error: 'Pustaka html5-qrcode tidak tersedia. Periksa koneksi internet untuk unggah gambar QR.',
    },
    qr: {
      globalName: 'QRCode',
      src: 'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js',
      error: 'Pustaka QR tidak tersedia. Periksa koneksi internet, lalu coba lagi.',
    },
    jszip: {
      globalName: 'JSZip',
      src: 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',
      error: 'Pustaka ZIP tidak tersedia. Periksa koneksi internet, lalu muat ulang halaman.',
    },
  };
  const optionalScriptLoads = new WeakMap();
  const memberPhotoPreviewBindings = new WeakMap();
  let attendancePhotoRequestSequence = 0;
  let memberTablePhotoRequestSequence = 0;

  function loadOptionalScript(name, options = {}) {
    const definition = OPTIONAL_ADMIN_SCRIPTS[name];
    if (!definition) return Promise.reject(new Error('Pustaka admin tidak dikenal.'));
    const target = options.globalObject || root;
    if (typeof target[definition.globalName] === 'function') {
      return Promise.resolve(target[definition.globalName]);
    }
    const doc = options.document || target.document || root.document;
    if (!doc?.createElement || !doc.head?.appendChild) return Promise.reject(new Error(definition.error));

    let loads = optionalScriptLoads.get(target);
    if (!loads) {
      loads = new Map();
      optionalScriptLoads.set(target, loads);
    }
    if (loads.has(name)) return loads.get(name);

    const script = doc.createElement('script');
    script.src = definition.src;
    script.async = true;
    const request = new Promise((resolve, reject) => {
      script.onload = () => {
        const library = target[definition.globalName];
        if (typeof library === 'function') resolve(library);
        else reject(new Error(definition.error));
      };
      script.onerror = () => reject(new Error(definition.error));
      doc.head.appendChild(script);
    }).catch((error) => {
      loads.delete(name);
      script.remove?.();
      throw error;
    });
    loads.set(name, request);
    return request;
  }

  function getApp(options = {}) {
    return options.app || root.MaxGymApp || (typeof require === 'function' ? require('./app.js') : null);
  }

  function normalizeAdminRole(role) {
    const app = getApp();
    return app && typeof app.normalizeAdminRole === 'function'
      ? app.normalizeAdminRole(role)
      : (role === 'kasir' ? 'kasir' : (role === 'super_admin' || role === 'admin' ? 'super_admin' : null));
  }

  function getAdminModules(role) {
    const app = getApp();
    return app && typeof app.getAdminModules === 'function'
      ? app.getAdminModules(role)
      : [];
  }

  function canAccessAdminModule(role, moduleId) {
    const app = getApp();
    if (app && typeof app.canAccessAdminModule === 'function') {
      return app.canAccessAdminModule(role, moduleId);
    }
    const canonicalModule = moduleId === 'overview' ? 'dashboard' : moduleId;
    const normalizedRole = normalizeAdminRole(role);
    if (normalizedRole === 'kasir') return getAdminModules(normalizedRole).includes(canonicalModule);
    if (normalizedRole === 'super_admin') return true;
    return false;
  }
  let activeHtml5QrCode = null;
  let activeAttendanceCamera = null;
  let attendanceCameraOperationSequence = 0;
  let attendanceScanInProgress = false;
  let attendanceCameraDisarmed = true;
  let adminModalContext = null;
  let activeAdminModal = null;
  let activeAdminModalInstance = null;
  const adminModalListeners = new WeakSet();
  const adminModalDocuments = new WeakSet();
  const memberPhotoPreviewClearers = new WeakMap();

  function isValidAdminModule(moduleId) {
    return typeof moduleId === 'string' && ADMIN_MODULES.includes(moduleId);
  }

  function switchAdminModule(moduleId, options = {}) {
    if (!isValidAdminModule(moduleId)) return false;
    const canonicalModule = moduleId === 'overview' ? 'dashboard' : moduleId;
    const role = normalizeAdminRole(options.role);
    if (!role || !canAccessAdminModule(role, canonicalModule)) return false;

    const doc = options.document || root.document;
    if (doc) {
      doc.querySelectorAll('[data-admin-module-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.adminModulePanel !== canonicalModule
          && !(canonicalModule === 'dashboard' && panel.dataset.adminModulePanel === 'overview');
      });
      doc.querySelectorAll('[data-admin-module]').forEach((button) => {
        const buttonModule = button.dataset.adminModule === 'overview' ? 'dashboard' : button.dataset.adminModule;
        const active = buttonModule === canonicalModule;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-current', active ? 'page' : 'false');
      });
      const title = doc.querySelector('[data-admin-module-title]');
      const activeButton = doc.querySelector(`[data-admin-module="${canonicalModule}"]`) || doc.querySelector('[data-admin-module="overview"]');
      if (title) title.textContent = activeButton?.dataset.moduleLabel || canonicalModule;
    }

    if (Object.prototype.hasOwnProperty.call(options, 'location') && options.location?.hash !== undefined) {
      options.location.hash = `module=${canonicalModule}`;
    } else if (!Object.prototype.hasOwnProperty.call(options, 'location') && root.location && root.location.hash !== undefined) {
      root.location.hash = `module=${canonicalModule}`;
    }
    return true;
  }

  async function initAdminShell(options = {}) {
    const doc = options.document || root.document;
    const storage = options.storage || root.localStorage;
    const app = options.app || root.MaxGymApp || (typeof require === 'function' ? require('./app.js') : null);
    if (!doc) return false;

    const themeApi = root.MaxGymAdminTheme;
    const activeTheme = themeApi?.applySavedTheme
      ? themeApi.applySavedTheme(doc, storage)
      : (doc.documentElement?.getAttribute('data-admin-theme') === 'dark' ? 'dark' : 'light');
    const themeToggle = doc.querySelector('[data-admin-theme-toggle]');
    const updateThemeToggle = (theme) => {
      themeToggle?.setAttribute('aria-pressed', String(theme === 'dark'));
      themeToggle?.setAttribute('aria-label', 'Ganti tema');
    };
    updateThemeToggle(activeTheme);
    themeToggle?.addEventListener('click', () => {
      const currentTheme = doc.documentElement?.getAttribute('data-admin-theme') === 'dark' ? 'dark' : 'light';
      const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
      const appliedTheme = themeApi?.setTheme
        ? themeApi.setTheme(nextTheme, doc, storage)
        : nextTheme;
      updateThemeToggle(appliedTheme);
    });

    let session = null;
    if (app && typeof app.getCurrentSession === 'function') {
      const current = await app.getCurrentSession();
      if (current.error) {
        const notice = doc.querySelector('#admin-global-notice');
        if (notice) {
          notice.hidden = false;
          notice.textContent = current.error.message;
          notice.setAttribute('role', 'alert');
        }
        return false;
      }
      session = current.data;
    } else if (app && typeof app.getSession === 'function') {
      session = app.getSession(storage);
    }
    const redirect = app && typeof app.guardAdminRoute === 'function'
      ? app.guardAdminRoute(session)
      : (!session || !normalizeAdminRole(session.role) ? 'index.html' : null);
    if (redirect) {
      if (options.location) options.location.replace(redirect);
      else root.location?.replace(redirect);
      return false;
    }

    const role = normalizeAdminRole(session?.role);
    let adminWorkspaceReady = false;
    adminModalContext = { document: doc, storage, session, role };
    doc.querySelectorAll('[data-admin-module]').forEach((button) => {
      const moduleId = button.dataset.adminModule === 'overview' ? 'dashboard' : button.dataset.adminModule;
      button.hidden = role ? !canAccessAdminModule(role, moduleId) : false;
    });

    const menuButton = doc.querySelector('[data-admin-menu]');
    const sidebar = doc.querySelector('[data-admin-sidebar]');
    const matchMedia = options.matchMedia || root.matchMedia;
    const sidebarMediaQuery = typeof matchMedia === 'function'
      ? matchMedia.call(root, '(max-width: 1023px)')
      : null;
    const setSidebarOpen = (open) => {
      const isCollapsed = Boolean(sidebarMediaQuery?.matches);
      const isOpen = isCollapsed && open;
      if (sidebar) {
        sidebar.classList.toggle('is-open', isOpen);
        sidebar.setAttribute('aria-hidden', String(isCollapsed && !isOpen));
        sidebar.inert = isCollapsed && !isOpen;
        if (isCollapsed && !isOpen) sidebar.setAttribute('inert', '');
        else sidebar.removeAttribute('inert');
      }
      menuButton?.setAttribute('aria-expanded', String(isOpen));
    };

    setSidebarOpen(false);
    const handleSidebarBreakpointChange = () => setSidebarOpen(false);
    if (sidebarMediaQuery?.addEventListener) {
      sidebarMediaQuery.addEventListener('change', handleSidebarBreakpointChange);
    } else {
      sidebarMediaQuery?.addListener?.(handleSidebarBreakpointChange);
    }

    menuButton?.addEventListener('click', () => {
      setSidebarOpen(!sidebar?.classList.contains('is-open'));
    });

    doc.querySelectorAll('[data-admin-module]').forEach((button) => {
      button.addEventListener('click', async () => {
        const moduleId = button.dataset.adminModule === 'overview' ? 'dashboard' : button.dataset.adminModule;
        switchAdminModule(moduleId, { role, document: doc, location: null });
        if (adminWorkspaceReady) {
          if (moduleId === 'qr') {
            setAdminModuleLoading(doc, moduleId, true);
            try { await loadOptionalScript('qr'); } catch { /* The QR view renders its retry message below. */ }
          }
          renderAdminModule(moduleId, { document: doc, role, storage });
          setAdminModuleLoading(doc, moduleId, false);
        } else setAdminModuleLoading(doc, moduleId, true);
        if (button.dataset.adminModule !== 'scanner') {
          const scannerContent = doc.querySelector('[data-admin-module-panel="scanner"] [data-admin-content]');
          resetAttendanceScan(scannerContent);
          void stopActiveAttendanceCamera(scannerContent);
        }
        setSidebarOpen(false);
        menuButton?.focus?.();
      });
    });

    const hashModule = root.location?.hash?.match(/^#module=(.+)$/)?.[1];
    switchAdminModule(isValidAdminModule(hashModule) ? hashModule : 'overview', {
      role,
      document: doc,
      location: null,
    });

    const name = doc.querySelector('[data-admin-name]');
    if (name) name.textContent = session.nama_lengkap || (normalizeAdminRole(session.role) ? 'Admin' : 'Pengguna');
    await initAdminModules(options, session);
    adminWorkspaceReady = true;

    doc.querySelectorAll('[data-admin-logout]').forEach((button) => {
      button.addEventListener('click', async () => {
        try {
          await app?.logout?.();
          if (options.location) options.location.replace('index.html?logout=1');
          else root.location?.replace('index.html?logout=1');
        } catch (error) {
          const notice = doc.querySelector('#admin-global-notice');
          if (notice) {
            notice.hidden = false;
            notice.textContent = error.message || 'Sesi tidak dapat ditutup.';
            notice.setAttribute('role', 'alert');
          }
        }
      });
    });
    return true;
  }

  async function initAdminLogin(options = {}) {
    const doc = options.document || root.document;
    const app = options.app || root.MaxGymApp || (typeof require === 'function' ? require('./app.js') : null);
    if (!doc) return;

    if (app && typeof app.getCurrentSession === 'function') {
      const current = await app.getCurrentSession();
      if (current.error) {
        showAdminError(doc.querySelector('#admin-login-message'), current.error.message);
        return;
      }
      const currentSession = current.data;
      if (resolveAdminDestination(currentSession)) {
        if (options.location) options.location.assign('dashboard.html');
        else root.location?.assign('dashboard.html');
        return;
      }
    } else if (app && typeof app.getSession === 'function') {
      const currentSession = app.getSession();
      if (resolveAdminDestination(currentSession)) {
        if (options.location) options.location.assign('dashboard.html');
        else root.location?.assign('dashboard.html');
        return;
      }
    }

    const location = options.location || root.location;
    if (new URLSearchParams(location?.search || '').get('logout') === '1') {
      const message = doc.querySelector('#admin-login-message');
      if (message) message.textContent = 'Anda telah logout. Lakukan login terlebih dahulu.';
    }

    const form = doc.querySelector('#admin-login-form');
    const emailInput = doc.querySelector('#admin-email');
    const passwordInput = doc.querySelector('#admin-password');
    const message = doc.querySelector('#admin-login-message');

    if (root.maxGymSupabaseError) showAdminError(message, root.maxGymSupabaseError.message);
    form?.addEventListener('submit', async (event) => {
      event.preventDefault();

      try {
        const session = await loginAdmin(emailInput?.value || '', passwordInput?.value || '');
        if (!resolveAdminDestination(session)) {
          showAdminError(message, 'Akun ini tidak memiliki akses ke panel admin.');
          return;
        }
        if (options.location) options.location.assign('dashboard.html');
        else root.location?.assign('dashboard.html');
      } catch (error) {
        showAdminError(message, error.message || 'Login gagal. Periksa kembali email dan password.');
      }
    });
  }

  const ADMIN_STORAGE_KEYS = {
    employeeAttendance: 'admin_employee_attendance',
    employees: 'admin_employees',
    memberAttendance: 'admin_member_attendance',
    products: 'admin_products',
    expenses: 'admin_expenses',
    payroll: 'admin_payroll',
    transactions: 'admin_transactions',
    settings: 'admin_settings',
  };
  const QR_STORAGE_KEY = 'admin_qr_records';
  const QR_CATEGORIES = { penjaga: 'Penjaga', pegawai: 'Pegawai', member: 'Member' };
  const QR_PAYLOAD_PREFIX = '3DGYM';
  const LEGACY_QR_PAYLOAD_PREFIX = 'MAXGYM';
  let qrSequence = 0;
  let cashierCart = [];
  let cashierFilter = 'all';
  let cashierMemberId = '';
  let cashierPaymentMethod = 'tunai';
  let cashierPaidAmount = 0;
  let latestQrTimestamp = 0;
  let pendingDeleteAction = null;
  const EMPTY_ADMIN_DATA = Object.freeze({
    users: [], employees: [], staff: [], employeeAttendance: [], memberAttendance: [],
    guardAttendance: [], products: [], expenses: [], payroll: [],
    serviceTransactions: [], serviceSales: [], sales: [],
    transactions: [], qrRecords: [], reportRows: [], settings: {},
  });
  let currentAdminData = EMPTY_ADMIN_DATA;
  let adminWorkspaceError = null;

  function readAdminValue(storage, key, fallback) {
    try {
      const value = storage?.getItem(key);
      return value === null || value === undefined ? fallback : JSON.parse(value);
    } catch {
      return fallback;
    }
  }

  function writeAdminValue(storage, key, value) {
    storage.setItem(key, JSON.stringify(value));
  }


  function normalizeAttendanceTime(value) {
    const text = String(value ?? '').trim();
    if (!text) return '';
    const match = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:[.,]\d+)?$/);
    if (!match) return text.split(/[.,]/)[0];
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    const seconds = Number(match[3] || 0);
    if (hours > 23 || minutes > 59 || seconds > 59) return text.split(/[.,]/)[0];
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  function localTimestamp(now = new Date()) {
    const date = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
    const dateValue = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const timeValue = normalizeAttendanceTime(`${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`);
    return { date: dateValue, time: timeValue };
  }

  function getDashboardCounts(data = currentAdminData) {
    const users = data.users || [];
    const employees = data.employees || [];
    return {
      petugas: users.filter((user) => user.role === 'super_admin' || user.role === 'kasir').length,
      pegawai: employees.length,
      petugasAbsensi: users.filter((user) => user.role === 'kasir').length,
      member: users.filter((user) => user.role === 'member').length,
    };
  }

  function saveEmployeeAttendance(data, storage = root.localStorage, now = new Date()) {
    if (!storage) throw new Error('Penyimpanan browser tidak tersedia.');
    if (!data?.employeeId) throw new Error('Pegawai harus dipilih.');
    const attendance = readAdminValue(storage, ADMIN_STORAGE_KEYS.employeeAttendance, []);
    const existing = data.id ? attendance.find((row) => row.id === data.id) : null;
    const stamp = localTimestamp(now);
    const record = existing ? {
      ...existing,
      employeeId: data.employeeId,
      ...(data.category && data.recordId ? { category: data.category, recordId: data.recordId } : {}),
      status: data.status || existing.status,
      date: existing.date,
      time: existing.time,
      checkOutTime: Object.prototype.hasOwnProperty.call(data, 'checkOutTime')
        ? data.checkOutTime : existing.checkOutTime ?? null,
    } : {
      id: data.id || `EAT-${Date.now()}`,
      employeeId: data.employeeId,
      ...(data.category && data.recordId ? { category: data.category, recordId: data.recordId } : {}),
      date: stamp.date,
      time: stamp.time,
      checkOutTime: null,
      status: data.status || 'Hadir',
    };
    const index = attendance.findIndex((row) => row.id === record.id);
    if (index >= 0) attendance[index] = record;
    else attendance.unshift(record);
    writeAdminValue(storage, ADMIN_STORAGE_KEYS.employeeAttendance, attendance);
    return record;
  }

  function saveMemberAttendance(data, storage = root.localStorage, now = new Date()) {
    if (!storage) throw new Error('Penyimpanan browser tidak tersedia.');
    if (!data?.memberId) throw new Error('Member harus dipilih.');
    const attendance = readAdminValue(storage, ADMIN_STORAGE_KEYS.memberAttendance, []);
    const existing = data.id ? attendance.find((row) => row.id === data.id) : null;
    const stamp = localTimestamp(now);
    const record = existing ? {
      ...existing,
      memberId: data.memberId,
      ...(data.category && data.recordId ? { category: data.category, recordId: data.recordId } : {}),
      name: data.name || existing.name,
      status: data.status || existing.status,
      date: existing.date,
      time: existing.time,
      checkOutTime: Object.prototype.hasOwnProperty.call(data, 'checkOutTime')
        ? data.checkOutTime : existing.checkOutTime ?? null,
    } : {
      id: data.id || `MAT-${Date.now()}`,
      memberId: data.memberId,
      ...(data.category && data.recordId ? { category: data.category, recordId: data.recordId } : {}),
      name: data.name || 'Member',
      date: stamp.date,
      time: stamp.time,
      checkOutTime: null,
      status: 'Hadir',
    };
    const index = attendance.findIndex((row) => row.id === record.id);
    if (index >= 0) attendance[index] = record;
    else attendance.unshift(record);
    writeAdminValue(storage, ADMIN_STORAGE_KEYS.memberAttendance, attendance);
    return record;
  }

  function decodeAttendancePayload(payload) {
    if (typeof payload !== 'string') return null;
    const parts = payload.trim().split(':');
    if (parts.length !== 3 || ![QR_PAYLOAD_PREFIX, LEGACY_QR_PAYLOAD_PREFIX].includes(parts[0])) return null;
    if (!['penjaga', 'pegawai', 'member'].includes(parts[1]) || !parts[2].trim()) return null;
    return { category: parts[1], recordId: parts[2].trim() };
  }

  function findAttendanceIdentity(decoded, storage) {
    if (!decoded || !storage) return null;
    const recordId = String(decoded.recordId);
    if (decoded.category === 'penjaga') {
      const staff = readAdminValue(storage, ADMIN_STORAGE_KEYS.settings, {}).staff || [];
      const record = staff.find((item) => String(item.id || item.id_user) === recordId);
      return record ? { category: 'penjaga', recordId, name: record.name || record.nama_lengkap || 'Petugas' } : null;
    }
    if (decoded.category === 'pegawai') {
      const employees = readAdminValue(storage, ADMIN_STORAGE_KEYS.employees, []);
      const record = employees.find((item) => String(item.id || item.id_user) === recordId);
      return record ? { category: 'pegawai', recordId, name: record.name || record.nama_lengkap || 'Pegawai' } : null;
    }
    if (decoded.category === 'member') {
      const members = readAdminValue(storage, 'users', []).filter((item) => item.role === 'member');
      const record = members.find((item) => String(item.id_user) === recordId);
      return record ? { category: 'member', recordId, name: record.nama_lengkap || 'Member' } : null;
    }
    return null;
  }

  function attendanceCollection(category, storage) {
    if (category === 'pegawai') return readAdminValue(storage, ADMIN_STORAGE_KEYS.employeeAttendance, []);
    if (category === 'member') return readAdminValue(storage, ADMIN_STORAGE_KEYS.memberAttendance, []);
    if (category === 'penjaga') return readAdminValue(storage, 'admin_scanner_attendance', []);
    return [];
  }

  function getTodayScanRecord(identity, storage, now = new Date()) {
    if (!identity) return null;
    const date = localTimestamp(now).date;
    const idField = identity.category === 'pegawai' ? 'employeeId'
      : identity.category === 'member' ? 'memberId' : 'recordId';
    return attendanceCollection(identity.category, storage).find((row) =>
      row.date === date && String(row[idField]) === identity.recordId) || null;
  }

  function recordScanAction(decoded, action, storage, now = new Date()) {
    if (!['check_in', 'check_out'].includes(action)) {
      return { ok: false, message: 'Pilih tindakan Absen Masuk atau Absen Pulang.' };
    }
    if (!decoded || !['penjaga', 'pegawai', 'member'].includes(decoded.category) || !String(decoded.recordId || '').trim()) {
      return { ok: false, message: 'QR tidak dikenali. Periksa kategori dan ID pada kode tersebut.' };
    }
    if (!storage) return { ok: false, message: 'Penyimpanan browser tidak tersedia.' };
    const identity = findAttendanceIdentity(decoded, storage);
    if (!identity) return { ok: false, message: 'Identitas pada QR tidak ditemukan atau sudah tidak aktif.' };

    const timestamp = localTimestamp(now);
    const previous = getTodayScanRecord(identity, storage, now);
    if (action === 'check_in' && previous) {
      return { ok: false, message: `${identity.name} sudah Absen Masuk hari ini.` };
    }
    if (action === 'check_out' && !previous) {
      return { ok: false, message: 'Absen Masuk belum tercatat. Absen Pulang tidak dapat diproses.' };
    }
    if (action === 'check_out' && previous.checkOutTime) {
      return { ok: false, message: `${identity.name} sudah Absen Pulang hari ini.` };
    }

    if (identity.category === 'penjaga') {
      const rows = attendanceCollection('penjaga', storage);
      if (action === 'check_in') {
        rows.unshift({
          id: `SAT-${Date.now()}`,
          category: identity.category,
          recordId: identity.recordId,
          name: identity.name,
          date: timestamp.date,
          time: timestamp.time,
          checkOutTime: null,
          status: 'Hadir',
        });
      } else {
        const row = rows.find((item) => item.id === previous.id
          && item.date === timestamp.date && String(item.recordId) === identity.recordId);
        if (!row) return { ok: false, message: 'Catatan Absen Masuk tidak ditemukan untuk hari ini.' };
        row.checkOutTime = timestamp.time;
      }
      writeAdminValue(storage, 'admin_scanner_attendance', rows);
    } else if (identity.category === 'pegawai') {
      saveEmployeeAttendance({
        id: previous?.id,
        employeeId: identity.recordId,
        category: identity.category,
        recordId: identity.recordId,
        status: previous?.status || 'Hadir',
        checkOutTime: action === 'check_out' ? timestamp.time : null,
      }, storage, now);
    } else {
      saveMemberAttendance({
        id: previous?.id,
        memberId: identity.recordId,
        category: identity.category,
        recordId: identity.recordId,
        name: identity.name,
        status: action === 'check_out' ? 'Selesai' : 'Hadir',
        checkOutTime: action === 'check_out' ? timestamp.time : null,
      }, storage, now);
    }
    return {
      ok: true,
      message: action === 'check_in'
        ? `Absen Masuk ${identity.name} dicatat pukul ${timestamp.time}.`
        : `${identity.name} sudah absen keluar.`,
    };
  }

  const JAKARTA_TIME_ZONE = 'Asia/Jakarta';

  function jakartaDateFromTimestamp(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value || '').slice(0, 10);
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: JAKARTA_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(date);
  }

  function businessDate(value) {
    const raw = String(value || '');
    return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : jakartaDateFromTimestamp(raw);
  }

  function getJakartaDate(offset = 0, now = new Date()) {
    const target = new Date(now.getTime() + offset * 86400000);
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: JAKARTA_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(target);
  }

  function localDate(offset = 0) {
    return getJakartaDate(offset);
  }

  function mapAdminWorkspace(workspace = {}) {
    const membersById = new Map((workspace.members || []).map((member) => [String(member.id), member]));
    const membersByProfileId = new Map((workspace.members || [])
      .filter((member) => member.profile_id)
      .map((member) => [String(member.profile_id), member]));
    const membershipsByMember = new Map((workspace.gym_memberships || []).map((membership) => [String(membership.member_id), membership]));
    const accountUsers = (workspace.user_profiles || []).map((profile) => ({
      id_user: profile.id,
      nama_lengkap: profile.full_name,
      tempat_lahir: profile.birth_place,
      tanggal_lahir: profile.birth_date,
      jenis_kelamin: profile.gender,
      no_telepon: profile.phone,
      email: profile.email,
      alamat: profile.address,
      role: profile.role,
      status_akun: profile.account_status,
      created_at: profile.created_at,
      ...(profile.role === 'member' ? {
        memberId: membersByProfileId.get(String(profile.id))?.id || profile.id,
        memberNumber: membersByProfileId.get(String(profile.id))?.member_number,
        profileImagePath: membersByProfileId.get(String(profile.id))?.profile_image_path || null,
        joinDate: membershipsByMember.get(String(profile.id))?.start_date || String(profile.created_at || '').slice(0, 10),
        expirationDate: membershipsByMember.get(String(profile.id))?.expiration_date || '',
      } : {}),
      ...(profile.role === 'member' ? { memberType: 'account' } : {}),
    }));
    const operationalUsers = (workspace.members || [])
      .filter((member) => !member.profile_id)
      .map((member) => ({
        id_user: member.id,
        memberId: member.id,
        nama_lengkap: member.full_name,
        tempat_lahir: member.birth_place,
        tanggal_lahir: member.birth_date,
        jenis_kelamin: member.gender,
        no_telepon: member.phone,
        email: member.email || '',
        alamat: member.address,
        role: 'member',
        status_akun: member.status,
        created_at: member.created_at,
        memberNumber: member.member_number,
        profileImagePath: member.profile_image_path || null,
        joinDate: membershipsByMember.get(String(member.id))?.start_date || String(member.created_at || '').slice(0, 10),
        expirationDate: membershipsByMember.get(String(member.id))?.expiration_date || '',
        memberType: 'operational',
      }));
    const users = [...accountUsers, ...operationalUsers];
    const employees = (workspace.employees || []).map((employee) => ({
      id: employee.id,
      nip: employee.nip || '',
      name: employee.full_name,
      gender: employee.gender || '',
      title: employee.job_title,
      department: employee.department,
      phone: employee.phone,
      status: employee.status,
      createdAt: employee.created_at,
    }));
    const staff = (workspace.staff_accounts || []).map((account) => ({
      id: account.profile_id,
      staffAccountId: account.id,
      name: account.full_name,
      email: account.email,
      role: account.staff_type,
      status: account.status,
      employeeId: account.employee_id,
    }));
    const employeeAttendance = (workspace.employee_attendance || []).map((row) => ({
      id: row.id,
      employeeId: row.employee_id,
      date: row.attendance_date,
      time: normalizeAttendanceTime(row.check_in),
      checkOutTime: normalizeAttendanceTime(row.check_out),
      status: row.status === 'Alpa' ? 'Alfa' : row.status,
      recordSource: row.record_source,
    }));
    const memberAttendance = (workspace.member_attendance || []).map((row) => ({
      id: row.id,
      memberId: row.member_id,
      date: row.attendance_date,
      time: normalizeAttendanceTime(row.check_in),
      checkOutTime: normalizeAttendanceTime(row.check_out),
      status: row.status === 'Alpa' ? 'Alfa' : row.status,
      isPt: row.attendance_type === 'pt',
      recordSource: row.record_source,
    }));
    const guardAttendance = (workspace.guard_attendance || []).map((row) => ({
      id: row.id,
      recordId: row.staff_account_id,
      date: row.attendance_date,
      time: normalizeAttendanceTime(row.check_in),
      checkOutTime: normalizeAttendanceTime(row.check_out),
      status: row.status,
    }));
    const products = (workspace.products || []).map((product) => ({
      id: product.id,
      name: product.name,
      category: product.category,
      price: product.unit_price,
      stock: product.stock,
      status: product.status,
      productType: product.product_type || 'product',
      serviceKind: product.service_kind || '',
      description: product.description || '',
      memberEffect: product.member_effect || '',
      durationValue: product.duration_value,
      durationUnit: product.duration_unit || 'days',
      gymBonusMonths: product.gym_bonus_months || 0,
    }));
    const expenses = (workspace.expenses || []).map((expense) => ({
      id: expense.id,
      date: expense.expense_date,
      category: expense.category,
      description: expense.description,
      amount: expense.amount,
      method: expense.payment_method === 'transfer' ? 'Transfer' : 'Tunai',
    }));
    const payroll = (workspace.payroll || []).map((record) => ({
      id: record.id,
      employeeId: record.employee_id,
      employee: employees.find((employee) => employee.id === record.employee_id)?.name || '',
      period: String(record.period || '').slice(0, 7),
      base: record.base_amount,
      bonus: record.bonus_amount,
      status: record.status,
      paidAt: record.paid_at,
    }));
    const serviceSaleItems = workspace.service_sale_items || [];
    const serviceLinkedTransactionIds = new Set(serviceSaleItems.map((item) => item.service_transaction_id).filter(Boolean));
    const serviceTransactions = (workspace.service_transactions || []).filter((record) =>
      !serviceLinkedTransactionIds.has(record.id)).map((record) => ({
      id_transaksi: record.id,
      kode_transaksi: record.code,
      id_user: record.member_id,
      jenis_transaksi: record.kind,
      jenis_paket_pt: record.pt_package,
      durasi_bulan: record.duration_months,
      total_bayar: record.total_amount,
      metode_bayar: record.payment_method,
      bukti_bayar: record.receipt_name,
      receiptPath: record.receipt_path,
      status: record.status,
      tgl_transaksi: record.created_at,
      reviewedAt: record.reviewed_at,
    }));
    const saleItems = workspace.sale_items || [];
    const sales = (workspace.sales || []).map((sale) => ({
      id: sale.id,
      code: sale.code,
      id_user: sale.member_id,
      customer: sale.member_id
        ? users.find((user) => user.id_user === sale.member_id)?.nama_lengkap || 'Non-member'
        : sale.guest_name || 'Non-member',
      guestName: sale.guest_name || '',
      guestEmail: sale.guest_email || '',
      guestOrder: !sale.member_id && Boolean(sale.guest_name),
      date: sale.created_at,
      method: sale.payment_method,
      total: sale.total_amount,
      status: sale.status,
      cashierId: sale.cashier_id,
      receiptPath: sale.receipt_path,
      receiptEmailStatus: sale.receipt_email_status || 'not_sent',
      reviewedAt: sale.reviewed_at,
      items: saleItems.filter((item) => item.sale_id === sale.id).map((item) => ({
        id: item.product_id,
        name: item.product_name,
        price: item.unit_price,
        quantity: item.quantity,
        subtotal: item.subtotal,
      })),
    }));
    const serviceSales = (workspace.service_sales || []).map((sale) => {
      const items = serviceSaleItems.filter((item) => item.service_sale_id === sale.id).map((item) => ({
        id: item.product_id || item.offering_id || item.service_transaction_id,
        serviceTransactionId: item.service_transaction_id,
        name: item.offering_name,
        kind: item.kind,
        price: item.unit_price,
        quantity: item.quantity,
        subtotal: item.subtotal,
      }));
      const isDailyNonMember = !sale.member_id && items.some((item) => item.kind === 'daily_non_member');
      return {
      id: sale.id,
      code: sale.code,
      memberId: sale.member_id,
      customer: sale.member_id
        ? users.find((user) => user.id_user === sale.member_id)?.nama_lengkap || 'Member'
        : isDailyNonMember ? 'Non-member' : 'Non-member',
      cashierId: sale.cashier_id,
      method: sale.payment_method,
      total: sale.total_amount,
      status: sale.status,
      date: sale.created_at,
      items,
      };
    });
    const qrRecords = (workspace.qr_codes || []).map((record) => {
      const source = record.category === 'pegawai'
        ? employees.find((employee) => employee.id === record.employee_id)
        : record.category === 'member'
          ? users.find((user) => user.id_user === record.member_id)
          : staff.find((account) => account.staffAccountId === record.staff_account_id);
      return {
        id: record.id,
        category: QR_CATEGORIES[record.category],
        categoryKey: record.category,
        recordId: record.employee_id || record.member_id || record.staff_account_id,
        name: source?.name || source?.nama_lengkap || 'Identitas',
        payload: record.payload,
        createdAt: record.created_at,
        updatedAt: record.updated_at,
      };
    });
    const settingsRow = (workspace.gym_settings || []).find((row) => row.id === 1) || {};

    return {
      users,
      employees,
      staff,
      employeeAttendance,
      memberAttendance,
      guardAttendance,
      products,
      expenses,
      payroll,
      serviceTransactions,
      serviceSales,
      sales,
      transactions: [...serviceTransactions, ...serviceSales, ...sales],
      qrRecords,
      reportRows: (workspace.payout_report_rows || []).map((row) => ({
        id: row.id,
        date: row.payout_date,
        name: row.description,
        amount: row.amount,
        method: row.payment_method,
      })),
      settings: {
        gymName: settingsRow.gym_name || '',
        address: settingsRow.address || '',
        phone: settingsRow.phone || '',
        email: settingsRow.email || '',
        openingHours: settingsRow.opening_hours || '',
      },
    };
  }

  function readAdminData() {
    return currentAdminData;
  }

  async function reloadAdminData() {
    const dataAccess = root.MaxGymData;
    if (!dataAccess || typeof dataAccess.getAdminWorkspace !== 'function') {
      throw new Error('Layanan data admin Supabase belum tersedia.');
    }
    const result = await dataAccess.getAdminWorkspace();
    if (result.error) throw result.error;
    currentAdminData = mapAdminWorkspace(result.data);
    adminWorkspaceError = null;
    return currentAdminData;
  }

  function setAdminModuleLoading(doc, moduleId, loading) {
    const panel = doc?.querySelector?.(`[data-admin-module-panel="${moduleId}"] [data-admin-content]`);
    if (!panel) return;
    if (loading) {
      panel.setAttribute?.('aria-busy', 'true');
      panel.classList?.add('is-loading');
      if (!panel.innerHTML?.trim()) {
        panel.innerHTML = '<div class="admin-skeleton" role="status" aria-label="Memuat data"><span></span><span></span><span></span></div>';
      }
      return;
    }
    panel.removeAttribute?.('aria-busy');
    panel.classList?.remove('is-loading');
  }

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
  }

  function formatMoney(value) {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value) || 0);
  }

  function createEmployeeQrPayload(employee) {
    const id = String(employee?.id || employee?.id_user || '').trim();
    if (!id) throw new Error('Pegawai harus memiliki ID.');
    return `${QR_PAYLOAD_PREFIX}:pegawai:${id}`;
  }

  function refreshEmployeeQr(employeeId, storage = root.localStorage) {
    if (!storage || employeeId === undefined || employeeId === null) return null;
    const session = getApp()?.getSession?.(storage);
    assertQrModuleAccess(session?.role);
    return refreshEmployeeQrForRole(employeeId, storage, session.role);
  }

  function refreshEmployeeQrForRole(employeeId, storage, role) {
    assertQrModuleAccess(role);
    const employees = readAdminValue(storage, ADMIN_STORAGE_KEYS.employees, []);
    const employee = employees.find((entry) => String(entry.id || entry.id_user) === String(employeeId));
    if (!employee) return null;
    const payload = generateQrForRecordForRole('Pegawai', employeeId, storage, role).payload;
    employee.qrPayload = payload;
    delete employee.qrRefreshedAt;
    writeAdminValue(storage, ADMIN_STORAGE_KEYS.employees, employees);
    return payload;
  }

  function buildReceipt(transaction, details = {}) {
    const app = getApp();
    if (typeof app?.buildReceiptMarkup !== 'function') {
      throw new Error('Pembuat struk belum tersedia.');
    }
    return app.buildReceiptMarkup(transaction, details, 'print');
  }

  function printReceiptMarkup(markup, windowObject = root) {
    const documentObject = windowObject?.document || root.document;
    if (!markup || typeof windowObject?.print !== 'function' || !documentObject?.body) return;
    documentObject.querySelector('[data-admin-print-receipt]')?.remove();
    const receiptContainer = documentObject.createElement('div');
    receiptContainer.innerHTML = markup;
    const receiptElement = receiptContainer.firstElementChild;
    if (!receiptElement) return;
    receiptElement.setAttribute?.('data-admin-print-receipt', 'true');
    documentObject.body.appendChild(receiptElement);
    windowObject.print();
    receiptElement.remove();
  }

  function printReceipt(transactionId, data = currentAdminData, windowObject = root) {
    const transaction = (data.transactions || [])
      .find((item) => String(item.id) === String(transactionId)
        || String(item.id_transaksi) === String(transactionId));
    if (!transaction || !['disetujui', 'Selesai'].includes(transaction.status)) return;

    const receipt = buildReceipt(transaction, {
      gymName: data.settings?.gymName || '3DGYM Performance',
      member: transaction.customer
        || data.users?.find((user) => user.id_user === transaction.id_user)?.nama_lengkap,
    });
    printReceiptMarkup(receipt, windowObject);
  }

  function openCashierReceiptModal(transaction, data = currentAdminData, doc = root.document) {
    const modal = doc?.querySelector?.('#cashier-receipt-modal');
    const preview = modal?.querySelector?.('[data-cashier-receipt-preview]');
    const transactions = (Array.isArray(transaction) ? transaction : [transaction]).filter(Boolean);
    if (!transactions.length || !modal || !preview) return false;
    const receiptTransaction = transactions.length === 1 ? transactions[0] : {
      code: transactions[0].code || transactions[0].id,
      date: transactions[0].date,
      customer: transactions[0].customer,
      method: transactions[0].method,
      total: transactions.reduce((sum, item) => sum + Number(item.total || 0), 0),
      status: 'Selesai',
      items: transactions.flatMap((item) => item.items || []),
    };
    const receiptMarkup = buildReceipt(receiptTransaction, {
      gymName: data.settings?.gymName || '3DGYM Performance',
      member: receiptTransaction.customer || 'Non-member',
    });
    preview.innerHTML = receiptMarkup;
    modal.dataset.transactionId = transactions.length === 1
      ? String(transactions[0].id || transactions[0].id_transaksi || '')
      : '';
    modal.dataset.receiptMarkup = receiptMarkup;
    const Modal = root.bootstrap?.Modal;
    if (Modal?.getOrCreateInstance) {
      Modal.getOrCreateInstance(modal).show?.();
    } else {
      modal.classList?.add('show');
      modal.setAttribute?.('aria-hidden', 'false');
      if (modal.style) modal.style.display = 'block';
    }
    return true;
  }

  function openDeleteConfirmation(title, description, action, doc = root.document) {
    pendingDeleteAction = action;
    const modal = doc?.querySelector?.('#admin-delete-confirm-modal');
    if (!modal) {
      if (typeof root.confirm === 'function' && root.confirm(`${title}\n\n${description}`)) {
        pendingDeleteAction = null;
        void action?.();
        return true;
      }
      pendingDeleteAction = null;
      return false;
    }
    const titleElement = modal.querySelector('[data-admin-delete-confirm-title]')
      || modal.querySelector('#admin-delete-confirm-title');
    const descriptionElement = modal.querySelector('[data-admin-delete-confirm-description]');
    if (titleElement) titleElement.textContent = title;
    if (descriptionElement) descriptionElement.textContent = description;
    pendingDeleteAction = action;
    const Modal = root.bootstrap?.Modal;
    if (Modal?.getOrCreateInstance) Modal.getOrCreateInstance(modal).show?.();
    else if (typeof root.confirm === 'function' && root.confirm(`${title}\n\n${description}`)) {
      pendingDeleteAction = null;
      void action?.();
    } else {
      pendingDeleteAction = null;
      modal.classList?.remove('show');
    }
    return true;
  }

  function openTransactionEditModal(table, id, secondaryTable, secondaryId, data = currentAdminData, doc = root.document) {
    const modal = doc?.querySelector?.('#transaction-edit-modal');
    const form = modal?.querySelector?.('#transaction-edit-form');
    if (!modal || !form) return false;

    let record = null;
    if (table === 'service_transactions') {
      record = (data.serviceTransactions || []).find((item) => String(item.id_transaksi) === String(id));
    } else if (table === 'service_sales') {
      record = (data.serviceSales || []).find((item) => String(item.id) === String(id));
    } else {
      record = (data.sales || []).find((item) => String(item.id) === String(id));
    }
    if (!record) return false;

    const memberSelect = form.elements?.namedItem?.('memberId');
    if (memberSelect) {
      memberSelect.innerHTML = `<option value="">Non-member</option>${(data.users || []).map((user) => `<option value="${escapeHTML(user.id_user)}">${escapeHTML(user.nama_lengkap)}</option>`).join('')}`;
    }
    form.elements.namedItem('table').value = table;
    form.elements.namedItem('id').value = id;
    form.elements.namedItem('secondaryTable').value = secondaryTable || '';
    form.elements.namedItem('secondaryId').value = secondaryId || '';
    form.elements.namedItem('code').value = record.code || record.kode_transaksi || '';
    if (memberSelect) memberSelect.value = record.memberId || record.id_user || '';
    form.elements.namedItem('method').value = record.method || record.metode_bayar || 'tunai';
    form.elements.namedItem('status').value = record.status || 'Selesai';
    form.elements.namedItem('total').value = Number(record.total ?? record.total_bayar ?? 0);

    const summary = modal.querySelector('[data-transaction-edit-summary]');
    if (summary) {
      const items = record.items || [];
      summary.textContent = items.length
        ? items.map((item) => `${item.name} × ${item.quantity}`).join(', ')
        : 'Rincian transaksi: layanan atau pembelian tunggal.';
    }

    const message = modal.querySelector('[data-transaction-edit-message]');
    if (message) message.textContent = '';
    const Modal = root.bootstrap?.Modal;
    if (Modal?.getOrCreateInstance) Modal.getOrCreateInstance(modal).show?.();
    return true;
  }

  const RECORD_MODULES = {
    employees: {
      key: ADMIN_STORAGE_KEYS.employees, title: 'Data Pegawai', description: 'Kelola profil pegawai dan status kerja.',
      fields: [
        ['nip', 'NIP', 'text'], ['name', 'Nama', 'text'],
        ['gender', 'Jenis kelamin (JK)', 'select', [['', 'Pilih jenis kelamin'], ['L', 'Laki-laki'], ['P', 'Perempuan']]],
        ['phone', 'No HP', 'tel'], ['title', 'Jabatan', 'text'],
      ],
      columns: [['nip', 'NIP'], ['name', 'Nama'], ['gender', 'Jenis Kelamin (JK)'], ['phone', 'No HP'], ['title', 'Jabatan']],
    },
    members: {
      key: 'users', title: 'Data Member', description: 'Kelola profil member dan status membership.',
      fields: [
        ['nama_lengkap', 'Nama lengkap', 'text'], ['email', 'Email', 'email'],
        ['no_telepon', 'Nomor telepon', 'tel'], ['tanggal_lahir', 'Tanggal lahir', 'date'],
        ['tempat_lahir', 'Tempat lahir', 'text'],
        ['jenis_kelamin', 'Jenis kelamin', 'select', [['', 'Pilih jenis kelamin'], ['L', 'Laki-laki'], ['P', 'Perempuan']]],
        ['alamat', 'Alamat', 'text'], ['joinDate', 'Tanggal Join', 'date'],
        ['expirationDate', 'Tanggal Expired', 'date'],
      ],
      columns: [['memberNumber', 'Nomor Member'], ['nama_lengkap', 'Nama Lengkap'], ['email', 'Email'], ['no_telepon', 'No Telepon'], ['tanggal_lahir', 'Tanggal Lahir'], ['tempat_lahir', 'Tempat Lahir'], ['jenis_kelamin', 'Jenis Kelamin (JK)'], ['alamat', 'Alamat'], ['joinDate', 'Tanggal Join'], ['expirationDate', 'Tanggal Expired']],
    },
    products: {
      key: ADMIN_STORAGE_KEYS.products, title: 'Data Produk', description: 'Atur katalog penjualan dan stok barang.',
      fields: [
        ['name', 'Nama produk', 'text'], ['category', 'Kategori', 'text'], ['price', 'Harga (Rp)', 'number'],
        ['stock', 'Stok', 'number'], ['status', 'Status', 'select', ['Aktif', 'Nonaktif']],
      ],
      columns: [['name', 'Produk'], ['category', 'Kategori'], ['price', 'Harga', 'money'], ['stock', 'Stok'], ['status', 'Status']],
    },
    expenses: {
      key: ADMIN_STORAGE_KEYS.expenses, title: 'Pengeluaran', description: 'Catat biaya operasional gym.',
      fields: [
        ['date', 'Tanggal', 'date'], ['category', 'Kategori', 'select', ['Operasional', 'Maintenance', 'Gaji', 'Utilitas', 'Pemasaran', 'Lainnya']], ['description', 'Keterangan', 'text'],
        ['amount', 'Jumlah (Rp)', 'number'], ['method', 'Metode bayar', 'select', ['Tunai', 'Transfer']],
      ],
      columns: [['date', 'Tanggal'], ['category', 'Kategori'], ['description', 'Keterangan'], ['amount', 'Jumlah', 'money'], ['method', 'Metode']],
    },
    payroll: {
      key: ADMIN_STORAGE_KEYS.payroll, title: 'Gaji Pegawai', description: 'Kelola pembayaran gaji per periode.',
      fields: [
        ['employeeId', 'Nama pegawai', 'employee'], ['period', 'Periode (YYYY-MM)', 'month'], ['base', 'Gaji pokok (Rp)', 'number'],
        ['bonus', 'Bonus (Rp)', 'number'], ['status', 'Status pembayaran', 'select', ['Belum dibayar', 'Dibayar']],
      ],
      columns: [['employee', 'Pegawai'], ['period', 'Periode'], ['base', 'Gaji pokok', 'money'], ['bonus', 'Bonus', 'money'], ['status', 'Status']],
    },
    staff: {
      key: 'staff_accounts', title: 'Data Petugas', description: 'Kelola akun Kasir dan Super Admin.',
      fields: [
        ['name', 'Nama petugas', 'text'], ['email', 'Email', 'email'],
        ['role', 'Peran', 'select', [['kasir', 'Kasir'], ['super_admin', 'Super Admin']]],
        ['status', 'Status', 'select', ['Aktif', 'Nonaktif']],
        ['password', 'Password awal', 'password'],
      ],
      columns: [['name', 'Nama'], ['email', 'Email'], ['role', 'Peran'], ['status', 'Status']],
    },
  };

  function getRecords(storage, config) {
    const data = readAdminValue(storage, config.key, []);
    const records = config.nested ? data[config.nested] || [] : data;
    return config.key === 'users' ? records.filter((user) => user.role === 'member') : records;
  }

  function saveRecords(storage, config, records) {
    if (config.key === 'users') {
      const users = readAdminValue(storage, 'users', []);
      const members = records.map((record) => {
        const existing = users.find((user) => user.role === 'member' && user.id_user === record.id_user);
        const member = { ...record };
        delete member.status_akun;
        if (existing && Object.prototype.hasOwnProperty.call(existing, 'status_akun')) {
          member.status_akun = existing.status_akun;
        } else if (Object.prototype.hasOwnProperty.call(record, 'status_akun')) {
          member.status_akun = record.status_akun;
        } else {
          member.status_akun = 'menunggu';
        }
        return member;
      });
      writeAdminValue(storage, 'users', [...users.filter((user) => user.role !== 'member'), ...members]);
      return;
    }
    if (config.nested) {
      const settings = readAdminValue(storage, config.key, {});
      settings[config.nested] = records;
      writeAdminValue(storage, config.key, settings);
    } else writeAdminValue(storage, config.key, records);
  }

  function restoreAdminModalFocus(modal) {
    const trigger = modal.__adminModalTrigger;
    const triggerData = modal.__adminModalTriggerData;
    const moduleId = modal.__adminModalModule;
    const doc = modal.ownerDocument || adminModalContext?.document || root.document;
    modal.__adminModalTrigger = null;
    modal.__adminModalTriggerData = null;
    modal.__adminModalModule = null;
    if (trigger && trigger.isConnected !== false) {
      trigger.focus?.();
      return;
    }
    const replacement = Array.from(doc?.querySelectorAll?.('[data-action]') || []).find((candidate) =>
      candidate.dataset?.action === triggerData?.action
      && candidate.dataset?.module === triggerData?.module
      && String(candidate.dataset?.id || '') === String(triggerData?.id || ''));
    if (replacement) {
      replacement.focus?.();
      return;
    }
    if (moduleId) doc?.querySelector?.(`[data-action="open-admin-modal"][data-module="${moduleId}"]`)?.focus?.();
  }

  function bindAdminModalLifecycle(modal) {
    if (adminModalListeners.has(modal)) return;
    adminModalListeners.add(modal);
    modal.addEventListener?.('shown.bs.modal', () => {
      modal.__adminModalShown = true;
      if (modal.__adminModalPendingClose && activeAdminModal === modal) {
        modal.__adminModalPendingClose = false;
        closeAdminModal();
        return;
      }
      modal.querySelector?.('input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled)')?.focus?.();
    });
    modal.addEventListener?.('hidden.bs.modal', () => {
      modal.__adminModalShown = false;
      modal.__adminModalPendingClose = false;
      if (activeAdminModal === modal) {
        activeAdminModal = null;
        activeAdminModalInstance = null;
      }
      restoreAdminModalFocus(modal);
    });
    modal.addEventListener?.('click', (event) => {
      if (!event.target.closest?.('[data-bs-dismiss="modal"]')) return;
      event.preventDefault();
      event.stopPropagation();
      if (activeAdminModal === modal) closeAdminModal();
    });
    modal.addEventListener?.('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (activeAdminModal === modal) closeAdminModal();
    });
  }

  function bindAdminModalDocumentKeyboard(doc) {
    if (!doc?.addEventListener || adminModalDocuments.has(doc)) return;
    adminModalDocuments.add(doc);
    doc.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !activeAdminModal) return;
      event.preventDefault();
      closeAdminModal();
    });
  }

  function openAdminModal(moduleId, recordId) {
    if (!isValidAdminModule(moduleId)) return false;
    const context = adminModalContext || {
      document: root.document,
      storage: root.localStorage,
      session: root.MaxGymApp?.getSession?.(root.localStorage),
    };
    const doc = context.document || root.document;
    const role = normalizeAdminRole(context.role || context.session?.role);
    if (!doc || !role || !canAccessAdminModule(role, moduleId)) return false;

    const triggerProductType = context.trigger?.dataset?.productType;
    let modal;
    let form;
    let record = null;
    if (moduleId === 'employee-attendance' || moduleId === 'member-attendance') {
      const isEmployee = moduleId === 'employee-attendance';
      const modalId = isEmployee ? 'employee-attendance-modal' : 'member-attendance-modal';
      const formId = isEmployee ? 'employee-attendance-form' : 'member-attendance-form';
      const rows = isEmployee ? currentAdminData.employeeAttendance : currentAdminData.memberAttendance;
      if (recordId !== undefined && recordId !== null) {
        record = rows.find((row) => String(row.id) === String(recordId));
        if (!record) return false;
      }
      modal = doc.querySelector(`#${modalId}`);
      form = doc.querySelector(`#${formId}`);
      if (!modal || !form) return false;
      form.reset?.();
      const idField = form.elements?.namedItem?.('id');
      const entityField = form.elements?.namedItem?.(isEmployee ? 'employeeId' : 'memberId');
      const statusField = form.elements?.namedItem?.('status');
      if (idField) idField.value = record?.id || '';
      if (entityField && record) entityField.value = isEmployee ? record.employeeId : record.memberId;
      if (statusField && record) {
        if (record.status === 'Selesai' && !Array.from(statusField.options || []).some((option) => option.value === 'Selesai')) {
          const completedOption = doc.createElement('option');
          completedOption.value = 'Selesai';
          completedOption.textContent = 'Selesai';
          statusField.add(completedOption);
        }
        statusField.value = record.status;
      }
      const title = doc.querySelector(`#${modalId}-title`);
      if (title) title.textContent = `${record ? 'Ubah' : 'Tambah'} Absen ${isEmployee ? 'Pegawai' : 'Member'}`;
      const timestamp = doc.querySelector(isEmployee ? '[data-employee-attendance-timestamp]' : '[data-member-attendance-timestamp]');
      if (timestamp) timestamp.textContent = record ? `Waktu asli: ${record.date} ${record.time}` : 'Waktu: dibuat otomatis saat disimpan';
    } else if (moduleId === 'members' && (recordId === undefined || recordId === null)) {
      modal = doc.querySelector('#create-member-modal');
      form = doc.querySelector('#create-member-form');
      if (!modal || !form) return false;
      form.reset?.();
      const title = doc.querySelector('#create-member-title');
      if (title) title.textContent = 'Daftarkan Member';
      const message = doc.querySelector('#create-member-message');
      if (message) { message.className = 'form-message'; message.textContent = ''; }
    } else {
      const config = RECORD_MODULES[moduleId];
      if (!config) return false;
      const records = moduleId === 'members' ? currentAdminData.users.filter((user) => user.role === 'member')
        : moduleId === 'employees' ? currentAdminData.employees
          : moduleId === 'products' ? currentAdminData.products
            : moduleId === 'expenses' ? currentAdminData.expenses
              : moduleId === 'payroll' ? currentAdminData.payroll
                : currentAdminData.staff;
      const idKey = moduleId === 'members' ? 'id_user' : 'id';
      if (recordId !== undefined && recordId !== null) {
        record = records.find((item) => String(item[idKey]) === String(recordId));
        if (!record) return false;
      }
      modal = doc.querySelector('#admin-record-modal');
      form = doc.querySelector('#admin-record-form');
      if (!modal || !form) return false;
      form.reset?.();
      if (moduleId === 'members') {
        modal.querySelector?.('[data-admin-notice]')?.removeAttribute?.('hidden');
        const notice = modal.querySelector?.('[data-admin-notice]');
        if (notice) notice.textContent = '';
      }
      form.dataset.adminForm = moduleId;
      const idField = form.elements?.namedItem?.('id');
      if (idField) idField.value = record
        ? String(moduleId === 'members' ? (record.memberId || record[idKey]) : record[idKey])
        : '';
      const fields = modal.querySelector('[data-admin-modal-fields]');
      if (!fields) return false;
      const isServiceProduct = moduleId === 'products'
        && (record?.productType === 'service' || triggerProductType === 'service');
      if (isServiceProduct) {
        fields.innerHTML = serviceProductFieldsMarkup(record);
      } else {
        const editableFields = moduleId === 'staff' && record
          ? config.fields.filter(([name]) => name !== 'password')
          : config.fields;
        const photoField = moduleId === 'members' && record
          ? '<label class="admin-field" for="edit-member-profile-image"><span>Foto profil (opsional)</span><input class="form-control" id="edit-member-profile-image" name="profile_image" type="file" accept="image/*"></label><img class="admin-member-photo-preview" id="edit-member-profile-image-preview" alt="Pratinjau foto profil member" width="96" height="96" hidden>'
          : '';
        const hiddenRecordId = record
          ? (moduleId === 'members' ? (record.memberId || record[idKey]) : record[idKey])
          : '';
        fields.innerHTML = `<input type="hidden" name="id" value="${escapeHTML(hiddenRecordId)}"><div class="admin-form-grid">${editableFields.map((field) => fieldMarkup(field, record?.[field[0]] ?? '', !['tempat_lahir', 'jenis_kelamin', 'alamat', 'gender'].includes(field[0]))).join('')}${photoField}</div>`;
        if (moduleId === 'members' && record) {
          bindMemberPhotoPreview(
            fields.querySelector?.('#edit-member-profile-image'),
            fields.querySelector?.('#edit-member-profile-image-preview'),
            form,
            modal,
          );
        }
      }
      const title = modal.querySelector('[data-admin-modal-title]');
      if (title) title.textContent = `${record ? 'Ubah' : 'Tambah'} ${isServiceProduct ? 'Layanan Gym' : config.title.replace(/^Data /, '')}`;
      const saveLabel = modal.querySelector('[data-save-label]');
      if (saveLabel) saveLabel.textContent = record ? 'Simpan perubahan' : 'Simpan data';
    }

    modal.__adminModalShown = false;
    modal.__adminModalPendingClose = false;
    modal.__adminModalTrigger = context.trigger || doc.activeElement || null;
    modal.__adminModalTriggerData = modal.__adminModalTrigger?.dataset ? {
      action: modal.__adminModalTrigger.dataset.action,
      module: modal.__adminModalTrigger.dataset.module,
      id: modal.__adminModalTrigger.dataset.id,
    } : null;
    modal.__adminModalModule = moduleId;
    if (context.trigger) context.trigger = null;
    bindAdminModalLifecycle(modal);
    bindAdminModalDocumentKeyboard(doc);
    activeAdminModal = modal;
    const Modal = root.bootstrap?.Modal;
    if (Modal?.getOrCreateInstance) {
      activeAdminModalInstance = Modal.getOrCreateInstance(modal);
      activeAdminModalInstance.show?.();
    } else {
      modal.classList?.add('show');
      modal.setAttribute?.('aria-hidden', 'false');
      if (modal.style) modal.style.display = 'block';
      modal.__adminModalShown = true;
    }
    modal.querySelector?.('input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled)')?.focus?.();
    return true;
  }

  function closeAdminModal() {
    if (!activeAdminModal) return false;
    const modal = activeAdminModal;
    const instance = activeAdminModalInstance;
    if (instance?.hide) {
      if (!modal.__adminModalShown) {
        modal.__adminModalPendingClose = true;
        return true;
      }
      activeAdminModal = null;
      activeAdminModalInstance = null;
      instance.hide();
      return true;
    }
    activeAdminModal = null;
    activeAdminModalInstance = null;
    modal.classList?.remove('show');
    modal.setAttribute?.('aria-hidden', 'true');
    if (modal.style) modal.style.display = 'none';
    memberPhotoPreviewClearers.get(modal)?.();
    restoreAdminModalFocus(modal);
    return true;
  }

  function fieldMarkup([name, label, type, choices], value = '', required = true) {
    const safeValue = escapeHTML(value);
    const input = type === 'employee'
      ? `<select class="form-select" name="${name}" required><option value="">Pilih pegawai</option>${currentAdminData.employees.map((employee) => `<option value="${escapeHTML(employee.id)}"${String(employee.id) === String(value) ? ' selected' : ''}>${escapeHTML(employee.name)}</option>`).join('')}</select>`
      : type === 'select'
      ? `<select class="form-select" name="${name}" ${required ? 'required' : ''}>${choices.map((choice) => {
        const [optionValue, optionLabel] = Array.isArray(choice) ? choice : [choice, choice];
        return `<option value="${escapeHTML(optionValue)}"${String(optionValue) === String(value) ? ' selected' : ''}>${escapeHTML(optionLabel)}</option>`;
      }).join('')}</select>`
      : `<input class="form-control" name="${name}" type="${type}" value="${safeValue}" ${type === 'number' ? 'min="0" step="1"' : ''} ${type === 'password' ? 'minlength="6" autocomplete="new-password"' : ''} ${required ? 'required' : ''}>`;
    return `<label class="admin-field"><span>${escapeHTML(label)}</span>${input}</label>`;
  }

  function serviceProductFieldsMarkup(record) {
    const fields = [
      ['name', 'Nama layanan', 'text'],
      ['kind', 'Jenis layanan', 'select', [['gym_activation', 'Aktivasi Gym'], ['gym_extension', 'Perpanjangan Gym'], ['pt', 'Personal Trainer'], ['daily_non_member', 'Harian (non-member)']]],
      ['description', 'Deskripsi', 'text'],
      ['memberEffect', 'Efek keanggotaan (informasi)', 'text'],
      ['price', 'Harga (Rp)', 'number'],
      ['durationValue', 'Durasi', 'number'],
      ['durationUnit', 'Satuan durasi', 'select', [['days', 'Hari'], ['months', 'Bulan']]],
      ['gymBonusMonths', 'Bonus masa Gym (bulan, khusus PT)', 'number'],
      ['status', 'Status', 'select', ['Aktif', 'Nonaktif']],
    ];
    const values = {
      ...record,
      kind: record?.serviceKind || 'gym_activation',
      gymBonusMonths: record?.gymBonusMonths ?? 0,
    };
    return `<input type="hidden" name="id" value="${escapeHTML(record?.id || '')}"><input type="hidden" name="productType" value="service"><div class="admin-form-grid">${fields.map((field) => fieldMarkup(field, values[field[0]] ?? (field[0] === 'durationUnit' ? 'days' : ''), field[0] !== 'description' && field[0] !== 'memberEffect')).join('')}</div>`;
  }

  function memberImportMarkup(role) {
    if (!['kasir', 'super_admin'].includes(normalizeAdminRole(role))) {
      return `<section class="admin-member-import" aria-labelledby="member-import-title"><h3 id="member-import-title">Impor member dari CSV</h3><p>Impor CSV tersedia untuk Kasir dan Super Admin.</p></section>`;
    }

    const header = ['nama_lengkap', 'no_telepon', 'tanggal_lahir', 'tempat_lahir', 'jenis_kelamin', 'email', 'password', 'alamat'].join(',');
    const templateHref = `data:text/csv;charset=utf-8,${encodeURIComponent(header)}%0D%0A`;
    return `<section class="admin-member-import" aria-labelledby="member-import-title">
      <div class="admin-member-import__heading"><div><h3 id="member-import-title">Impor member dari CSV</h3><p>Pratinjau data sebelum disimpan. Email dan password harus diisi bersama; kosongkan keduanya untuk member tanpa akun portal.</p></div><a class="admin-button admin-button--quiet" href="${escapeHTML(templateHref)}" download="contoh-impor-member.csv">Unduh contoh CSV</a></div>
      <form data-member-import-form>
        <label class="admin-field"><span>Pilih file CSV</span><input class="form-control" type="file" accept=".csv,text/csv" data-member-import-file></label>
        <div class="admin-form-actions"><button class="admin-button" type="submit" data-member-import-submit disabled>Impor baris valid</button><button class="admin-button admin-button--quiet" type="button" data-action="cancel-member-import">Batalkan pratinjau</button></div>
      </form>
      <div class="admin-member-import__preview" data-member-import-preview aria-live="polite" hidden></div>
      <div class="admin-member-import__results" data-member-import-results role="status" aria-live="polite"></div>
    </section>`;
  }

  function memberImportPreviewMarkup(parsed) {
    const rows = parsed.rows.map((row) => `<tr><td data-label="Baris">${row.rowNumber}</td><td data-label="Nama">${escapeHTML(row.nama_lengkap)}</td><td data-label="Telepon">${escapeHTML(row.no_telepon)}</td><td data-label="Tanggal lahir">${escapeHTML(row.tanggal_lahir)}</td><td data-label="Akun">${row.email ? escapeHTML(row.email) : 'Tanpa akun login'}</td></tr>`).join('');
    const errors = parsed.errors.map((item) => `<li>Baris ${item.rowNumber}: ${escapeHTML(item.error)}</li>`).join('');
    return `<div class="admin-member-import__preview-content"><h4>Pratinjau CSV</h4><p>${parsed.rows.length} baris siap diimpor, ${parsed.errors.length} baris perlu diperbaiki.</p>${rows ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th scope="col">Baris</th><th scope="col">Nama</th><th scope="col">Telepon</th><th scope="col">Tanggal lahir</th><th scope="col">Akun</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="admin-empty">Tidak ada baris valid untuk diimpor.</p>'}${errors ? `<ul class="admin-member-import__errors">${errors}</ul>` : ''}</div>`;
  }

  function memberImportResultsMarkup(results) {
    const imported = results.filter((result) => result.status === 'success').length;
    const failed = results.length - imported;
    const rows = results.map((result) => {
      const isSuccess = result.status === 'success';
      const label = isSuccess
        ? result.qrError ? 'Tersimpan, QR perlu dibuat' : 'Tersimpan'
        : 'Gagal';
      const details = result.qrError
        ? `Member tersimpan. QR gagal dibuat: ${result.qrError}`
        : result.error || (result.accountType === 'operational'
          ? 'Member operasional tersimpan.'
          : 'Akun member tersimpan.');
      return `<li><strong>Baris ${result.rowNumber}: ${label}.</strong> ${escapeHTML(details)}</li>`;
    }).join('');
    return `<div class="admin-member-import__summary"><p>${imported} member berhasil disimpan, ${failed} baris gagal.</p><ul>${rows}</ul></div>`;
  }

  function recordModuleMarkup(moduleId, data, role) {
    const config = RECORD_MODULES[moduleId];
    const sources = {
      employees: data.employees,
      members: data.users.filter((user) => user.role === 'member'),
      products: data.products,
      expenses: data.expenses,
      payroll: data.payroll,
      staff: data.staff,
    };
    const records = sources[moduleId] || [];
    const rows = records.map((record, index) => {
      const memberInitials = moduleId === 'members'
        ? String(record.nama_lengkap || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
        : '';
      const photoCell = moduleId === 'members'
        ? `<td data-label="Foto"><span class="admin-member-table-photo" data-member-photo="${escapeHTML(record.id_user || record.id || '')}"${record.profileImagePath ? ` data-photo-path="${escapeHTML(record.profileImagePath)}"` : ''}><span class="admin-member-table-initials" data-member-initials="${escapeHTML(memberInitials)}" aria-label="Inisial ${escapeHTML(record.nama_lengkap || 'member')}">${escapeHTML(memberInitials)}</span></span></td>`
        : '';
      const rowDate = moduleId === 'employees' ? (record.createdAt || record.joinDate || '')
        : moduleId === 'members' ? (record.joinDate || record.created_at || '')
          : moduleId === 'expenses' ? (record.date || '')
            : moduleId === 'payroll' ? (record.period ? `${record.period}-01` : '')
              : '';
      const dateAttribute = rowDate ? ` data-admin-row-date="${escapeHTML(rowDate)}"` : '';
      return `<tr data-record-row${dateAttribute} data-search="${escapeHTML(config.columns.map(([key]) => record[key]).join(' ').toLowerCase())}">
      <td data-label="No.">${index + 1}</td>
      ${photoCell}
      ${config.columns.map(([key, label, format]) => {
        const expired = key === 'expirationDate' && record.expirationDate && record.expirationDate < localDate();
        const value = key === 'memberNumber'
          ? (record.memberNumber ? `MEM-${record.memberNumber}` : 'Belum ada')
          : key === 'role'
          ? (record.role === 'super_admin' ? 'Super Admin' : record.role === 'kasir' ? 'Kasir' : record.role)
          : key === 'status_akun' ? (record.status_akun === 'aktif' ? 'Aktif' : 'Nonaktif')
            : record[key];
        return `<td data-label="${escapeHTML(label)}"${expired ? ' class="is-expired"' : ''}>${format === 'money' ? formatMoney(value) : escapeHTML(value)}</td>`;
      }).join('')}
      <td data-label="Aksi" class="admin-row-actions">${['employees', 'members', 'staff'].includes(moduleId)
        ? `<button class="admin-button admin-button--quiet" type="button" data-action="show-qr-record" data-module="${moduleId}" data-id="${escapeHTML(record.id || record.id_user)}">${moduleId === 'members' && !(data.qrRecords || []).some((qr) => qr.categoryKey === 'member' && String(qr.recordId) === String(record.id_user)) ? 'Buat/Tampilkan QR' : 'Tampilkan QR'}</button>`
        : ''}<button class="admin-button admin-button--quiet" type="button" data-action="edit-record" data-module="${moduleId}" data-id="${escapeHTML(record.id || record.id_user || record.staffAccountId)}">Ubah</button><button class="admin-button admin-button--danger" type="button" data-action="delete-record" data-module="${moduleId}" data-id="${escapeHTML(record.id || record.id_user || record.staffAccountId)}">Hapus</button></td>
    </tr>`;
    }).join('');
    const photoColumn = moduleId === 'members' ? '<th scope="col">Foto</th>' : '';
    const columns = `<th scope="col">No.</th>${photoColumn}${config.columns.map(([, label]) => `<th scope="col">${escapeHTML(label)}</th>`).join('')}`;
    const addLabels = {
      employees: 'Tambah Pegawai', members: 'Daftarkan Member', products: 'Tambah Produk',
      expenses: 'Tambah Pengeluaran', payroll: 'Tambah Gaji', staff: 'Tambah Petugas',
    };
    const importMarkup = moduleId === 'members' ? memberImportMarkup(role) : '';
    const addActions = moduleId === 'products'
      ? `<button class="admin-button" type="button" data-action="open-admin-modal" data-module="products">Tambah Produk</button><button class="admin-button admin-button--quiet" type="button" data-action="open-admin-modal" data-module="products" data-product-type="service">Tambah Layanan Gym</button>`
      : `<button class="admin-button" type="button" data-action="open-admin-modal" data-module="${moduleId}">${addLabels[moduleId]}</button>`;
    const dateFilterMarkup = ['employees', 'members', 'expenses', 'payroll'].includes(moduleId) ? adminDateFilterMarkup() : '';
    return `<article class="admin-surface"><div class="admin-section-heading"><div><h2>${config.title}</h2><p>${config.description}</p></div><div class="admin-section-actions">${addActions}</div></div>${importMarkup}
      <div class="admin-filter-row admin-filter-row--period-search">${dateFilterMarkup}<label class="admin-field admin-filter-search"><span>Cari data</span><input class="form-control" type="search" data-table-search placeholder="Cari nama, kategori, atau status"></label></div>
      <div class="admin-table-wrap"><table class="admin-table"><thead><tr>${columns}<th scope="col">Aksi</th></tr></thead><tbody>${rows || `<tr><td class="admin-empty" colspan="${config.columns.length + (moduleId === 'members' ? 3 : 2)}">Belum ada data. Pilih ${escapeHTML(addLabels[moduleId].toLowerCase())} untuk mulai.</td></tr>`}</tbody></table></div><p class="admin-notice" data-admin-notice role="status" aria-live="polite"></p></article>`;
  }

  function serviceOfferingKindLabel(kind) {
    return {
      gym_activation: 'Aktivasi Gym',
      gym_extension: 'Perpanjangan Gym',
      pt: 'Personal Trainer',
      daily_non_member: 'Harian (non-member)',
    }[kind] || 'Layanan';
  }

  function cashierPaymentLabel(method) {
    return {
      tunai: 'Tunai',
      qris: 'QRIS',
      gesek_tunai: 'Gesek Tunai',
      transfer: 'Transfer',
      kartu: 'Kartu debit',
    }[String(method || '').toLowerCase()] || method || 'Tidak tersedia';
  }

  function serviceDurationLabel(offering) {
    const value = Number(offering.durationValue) || 0;
    const unit = offering.durationUnit === 'months' ? 'bulan' : 'hari';
    const bonus = Number(offering.gymBonusMonths) > 0
      ? ` · Bonus gym ${Number(offering.gymBonusMonths)} bulan`
      : '';
    return `${value} ${unit}${bonus}`;
  }

  function employeeAttendanceMarkup(data) {
    const rows = data.attendance.map((row, index) => {
      const employee = data.employees.find((entry) => String(entry.id || entry.id_user) === String(row.employeeId));
      return `<tr data-attendance-row data-date="${escapeHTML(row.date)}" data-status="${escapeHTML(row.status)}"><td data-label="No.">${index + 1}</td><td data-label="Tanggal">${escapeHTML(row.date)}</td><td data-label="Pegawai">${escapeHTML(employee?.name || employee?.nama_lengkap || 'Pegawai dihapus')}</td><td data-label="Jabatan">${escapeHTML(employee?.title || employee?.jabatan || 'Tidak tersedia')}</td><td data-label="Jam masuk">${escapeHTML(normalizeAttendanceTime(row.time))}</td><td data-label="Absen keluar">${row.checkOutTime ? 'Sudah absen keluar' : 'Belum absen keluar'}</td><td data-label="Status">${escapeHTML(row.status)}</td><td data-label="Aksi" class="admin-row-actions">${row.recordSource === 'manual' ? `<button class="admin-button admin-button--quiet" type="button" data-action="edit-attendance" data-id="${escapeHTML(row.id)}" aria-label="Ubah absensi pegawai">Ubah</button>` : ''}<button class="admin-button admin-button--danger" type="button" data-action="delete-attendance" data-id="${escapeHTML(row.id)}" aria-label="Hapus absensi pegawai">Hapus</button></td></tr>`;
    }).join('');
    return `<article class="admin-surface"><div class="admin-section-heading"><div><h2>Absensi Pegawai</h2><p>Catat kehadiran pegawai. Waktu dibuat otomatis dan tidak dapat diubah.</p></div><div class="admin-section-actions"><button class="admin-button" type="button" data-action="open-employee-attendance">Tambah Absen Pegawai</button><button class="admin-button admin-button--quiet" type="button" data-action="open-qr">Generate QR pegawai</button></div></div><div class="admin-filter-row">${adminDateFilterMarkup()}<label class="admin-field"><span>Filter status</span><select class="form-select" data-attendance-status><option value="">Semua status</option><option>Hadir</option><option>Sakit</option><option>Izin</option><option>Alfa</option></select></label></div><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>No.</th><th>Tanggal</th><th>Pegawai</th><th>Jabatan</th><th>Jam masuk</th><th>Absen keluar</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${rows || '<tr><td class="admin-empty" colspan="8">Belum ada catatan absensi pegawai.</td></tr>'}</tbody></table></div><p class="admin-notice" data-admin-notice role="status" aria-live="polite"></p></article>`;
  }


  function memberAttendanceMarkup(data, rows) {
    const users = data.users.filter((user) => user.role === 'member');
    const tableRows = rows.map((row, index) => {
      const member = users.find((user) => String(user.id_user) === String(row.memberId));
      const name = row.name || member?.nama_lengkap || 'Member';
      return `<tr data-attendance-row data-date="${escapeHTML(row.date)}" data-status="${escapeHTML(row.status)}" data-search="${escapeHTML(`${name} ${row.memberId} ${member?.no_telepon || ''}`.toLowerCase())}"><td data-label="No.">${index + 1}</td><td data-label="Tanggal">${escapeHTML(row.date)}</td><td data-label="Member">${escapeHTML(name)}</td><td data-label="Jam masuk">${escapeHTML(normalizeAttendanceTime(row.time))}</td><td data-label="Absen keluar">${row.checkOutTime ? 'Sudah absen keluar' : 'Belum absen keluar'}</td><td data-label="Status">${escapeHTML(row.status)}</td><td data-label="Aksi" class="admin-row-actions">${row.recordSource === 'manual' ? `<button class="admin-button admin-button--quiet" type="button" data-action="edit-member-attendance" data-id="${escapeHTML(row.id)}">Ubah</button>` : ''}<button class="admin-button admin-button--danger" type="button" data-action="delete-member-attendance" data-id="${escapeHTML(row.id)}">Hapus</button></td></tr>`;
    }).join('');
    const lookupOptions = users.map((user) => `<option value="${escapeHTML(user.id_user)}" data-name="${escapeHTML(user.nama_lengkap)}" data-phone="${escapeHTML(user.no_telepon || '')}">${escapeHTML(user.nama_lengkap)} · ${escapeHTML(user.id_user)} · ${escapeHTML(user.no_telepon || 'Tanpa telepon')}</option>`).join('');
    return `<article class="admin-surface"><div class="admin-section-heading"><div><h2>Absensi Member</h2><p>Waktu kehadiran dibuat otomatis dan tidak dapat diubah.</p></div><button class="admin-button" type="button" data-action="open-member-attendance">Tambah Absen Member</button></div><div class="admin-filter-row admin-filter-row--period-search">${adminDateFilterMarkup()}<label class="admin-field admin-filter-search"><span>Cari member</span><input class="form-control" type="search" data-member-attendance-search placeholder="Nama, ID, atau nomor telepon"></label><label class="admin-field"><span>Filter status</span><select class="form-select" data-attendance-status><option value="">Semua status</option><option>Hadir</option><option>Selesai</option></select></label></div><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>No.</th><th>Tanggal</th><th>Member</th><th>Jam masuk</th><th>Absen keluar</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${tableRows || '<tr><td class="admin-empty" colspan="7">Belum ada catatan kehadiran member.</td></tr>'}</tbody></table></div><p class="admin-notice" data-admin-notice role="status" aria-live="polite"></p></article><template data-member-options>${lookupOptions}</template>`;
  }


  const DASH_ATTENDANCE_STATUSES = ['Hadir', 'Sakit', 'Izin', 'Alfa'];

  function formatDateLabel(dateValue, options) {
    const date = new Date(`${dateValue}T00:00:00`);
    if (Number.isNaN(date.getTime())) return dateValue;
    return new Intl.DateTimeFormat('id-ID', options).format(date);
  }

  function attendanceStatusSummary(rows = [], dateValue = localDate()) {
    const dayRows = rows.filter((row) => businessDate(row.date) === dateValue);
    return {
      total: dayRows.length,
      counts: DASH_ATTENDANCE_STATUSES.map((status) => ({
        status,
        total: dayRows.filter((row) => row.status === status || (status === 'Hadir' && row.status === 'Selesai')).length,
      })),
    };
  }

  function attendanceWeekSeries(rows = [], days = 7) {
    return Array.from({ length: days }, (_, index) => {
      const dateValue = localDate(index - (days - 1));
      return {
        date: dateValue,
        label: formatDateLabel(dateValue, { weekday: 'short' }),
        fullLabel: formatDateLabel(dateValue, { weekday: 'long', day: 'numeric', month: 'short' }),
        total: rows.filter((row) => businessDate(row.date) === dateValue).length,
      };
    });
  }

  function todayRevenueSummary(data) {
    const today = localDate();
    const approved = (data.transactions || []).filter((item) => (item.status === 'disetujui' || item.status === 'Selesai')
      && recordBusinessDate(item) === today);
    return {
      total: approved.reduce((sum, item) => sum + Number(item.total ?? item.total_bayar ?? 0), 0),
      count: approved.length,
    };
  }

  function dashboardMetricMarkup(counts) {
    return `<div class="admin-dash-metrics">${counts.map((entry) => `<div class="admin-dash-metric admin-dash-metric--${entry.status.toLowerCase()}"><span>${escapeHTML(entry.status)}</span><strong>${entry.total}</strong></div>`).join('')}</div>`;
  }

  function dashboardChartMarkup(rows, options) {
    const series = attendanceWeekSeries(rows);
    const peak = Math.max(1, ...series.map((day) => day.total));
    const weekTotal = series.reduce((sum, day) => sum + day.total, 0);
    const points = series.map((day, index) => {
      const x = 50 + index * 100;
      const y = 160 - (day.total / peak) * 100;
      return { ...day, x, y };
    });
    const linePoints = points.map((point) => `${point.x},${point.y}`).join(' ');
    const plotPoints = points.map((point) => `<circle class="admin-dash-chart-point" cx="${point.x}" cy="${point.y}" r="5"></circle>`).join('');
    const labels = points.map((point) => `<div class="admin-dash-chart-label" role="listitem" aria-label="${escapeHTML(point.fullLabel)}: ${point.total} kehadiran"><span class="admin-dash-chart-value">${point.total}</span><span class="admin-dash-chart-day">${escapeHTML(point.label)}</span></div>`).join('');
    return `<article class="admin-surface admin-dash-chart"><div class="admin-section-heading"><div><h2>${escapeHTML(options.title)}</h2><p>${escapeHTML(options.description)}</p></div><span class="admin-count">${weekTotal} kehadiran / 7 hari</span></div><svg class="admin-dash-chart-svg" viewBox="0 0 700 210" aria-hidden="true"><line class="admin-dash-chart-grid" x1="50" y1="160" x2="650" y2="160"></line><polyline class="admin-dash-chart-line" points="${linePoints}"></polyline>${plotPoints}</svg><div class="admin-dash-chart-labels" role="list" aria-label="${escapeHTML(`${options.title} selama 7 hari`)}">${labels}</div></article>`;
  }

  function recordBusinessDate(item) {
    return businessDate(item?.date || item?.tgl_transaksi);
  }

  function overviewMarkup(data) {
    const users = data.users || [];
    const transactions = data.transactions || [];
    const today = localDate();
    const todayTransactions = transactions.filter((item) => recordBusinessDate(item) === today);
    const revenue = transactions.filter((item) => item.status === 'disetujui' || item.status === 'Selesai').reduce((sum, item) => sum + Number(item.total ?? item.total_bayar ?? 0), 0);
    const pending = (data.serviceTransactions || []).filter((item) => item.status === 'menunggu').length;
    const counts = getDashboardCounts(data);
    const superAdminTotal = users.filter((user) => user.role === 'super_admin').length;
    const employees = data.employees || [];
    const activeEmployees = employees.filter((employee) => employee.status === 'Aktif').length;
    const memberTotal = users.filter((user) => user.role === 'member').length;
    const activeMembers = users.filter((user) => user.role === 'member' && user.status_akun === 'aktif').length;
    const guardStaff = (data.staff || []).filter((account) => account.role === 'penjaga');
    const guardRecordIds = new Set((data.guardAttendance || [])
      .filter((row) => businessDate(row.date) === today)
      .map((row) => row.recordId));
    const guardPresent = guardStaff.filter((account) => guardRecordIds.has(account.staffAccountId)).length;
    const guardTodayCount = (data.guardAttendance || []).filter((row) => businessDate(row.date) === today).length;
    const employeeToday = attendanceStatusSummary(data.employeeAttendance);
    const memberToday = attendanceStatusSummary(data.memberAttendance);
    const recordedEmployeeIds = new Set((data.employeeAttendance || [])
      .filter((row) => businessDate(row.date) === today)
      .map((row) => row.employeeId));
    const unrecordedEmployees = Math.max(0, employees.length - recordedEmployeeIds.size);
    const todayRevenue = todayRevenueSummary(data);
    const todayLabel = formatDateLabel(today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const cards = [
      {
        label: 'Petugas',
        total: counts.petugas,
        detail: `${superAdminTotal} super admin · ${counts.petugasAbsensi} kasir`,
      },
      {
        label: 'Pegawai',
        total: counts.pegawai,
        detail: `${activeEmployees} aktif · ${Math.max(0, employees.length - activeEmployees)} nonaktif`,
      },
      {
        label: 'Petugas Absensi',
        total: counts.petugasAbsensi,
        detail: guardStaff.length
          ? `${guardPresent}/${guardStaff.length} penjaga sudah absen hari ini`
          : `${guardTodayCount} catatan absen petugas hari ini`,
      },
      {
        label: 'Member',
        total: counts.member,
        detail: `${activeMembers} aktif · ${Math.max(0, memberTotal - activeMembers)} nonaktif`,
      },
    ];
    return `<div class="admin-dash">
      <header class="admin-dash-head">
        <div>
          <p class="admin-dash-kicker">Ringkasan Operasional</p>
          <h2 class="admin-dash-title">Dashboard Operasional</h2>
          <p class="admin-dash-date"><i class="bi bi-calendar3" aria-hidden="true"></i><time datetime="${today}">${escapeHTML(todayLabel)}</time></p>
        </div>
        <div class="admin-dash-actions">
          <a class="admin-button admin-dash-action" href="dashboard.html#module=scanner" target="_blank" rel="noopener"><i class="bi bi-qr-code-scan" aria-hidden="true"></i><span>Buka Scan Absensi</span></a>
          <span class="admin-count">${pending} transaksi menunggu</span>
        </div>
      </header>
      <div class="admin-stat-grid admin-stat-grid--operational admin-dash-stats">${cards.map((card) => `<article><span>${escapeHTML(card.label)}</span><strong>${card.total}</strong><small>${escapeHTML(card.detail)}</small></article>`).join('')}</div>
      <div class="admin-dash-split">
        <article class="admin-surface admin-dash-attendance">
          <div class="admin-section-heading"><div><h2>Absensi Pegawai Hari Ini</h2><p>Rekap kehadiran pegawai pada tanggal ${escapeHTML(todayLabel)}.</p></div><span class="admin-count">${employeeToday.total} catatan</span></div>
          ${dashboardMetricMarkup(employeeToday.counts)}
          <p class="admin-dash-footnote">${unrecordedEmployees} pegawai belum memiliki catatan absensi hari ini.</p>
        </article>
        <article class="admin-surface admin-dash-attendance">
          <div class="admin-section-heading"><div><h2>Absen Member Hari Ini</h2><p>Rekap kehadiran member pada tanggal ${escapeHTML(todayLabel)}.</p></div><span class="admin-count">${memberToday.total} catatan</span></div>
          ${dashboardMetricMarkup(memberToday.counts)}
          <p class="admin-dash-footnote">Kunjungan yang sudah absen pulang ikut dihitung sebagai hadir.</p>
        </article>
      </div>
      <div class="admin-dash-split">
        ${dashboardChartMarkup(data.employeeAttendance, { title: 'Tingkat Kehadiran Pegawai', description: 'Jumlah kehadiran pegawai selama 7 hari terakhir.' })}
        ${dashboardChartMarkup(data.memberAttendance, { title: 'Tingkat Kehadiran Member', description: 'Jumlah kehadiran member selama 7 hari terakhir.' })}
      </div>
      <article class="admin-surface admin-dash-revenue">
        <div class="admin-section-heading"><div><h2>Total Pemasukan Hari Ini</h2><p>Pemasukan dari transaksi layanan dan kasir yang sudah disetujui.</p></div><span class="admin-count">${escapeHTML(todayLabel)}</span></div>
        <div class="admin-dash-revenue-value">${formatMoney(todayRevenue.total)}</div>
        <div class="admin-dash-revenue-metrics">
          <div><span>Transaksi Hari Ini</span><strong>${todayTransactions.length}</strong><small>Layanan dan kasir</small></div>
          <div><span>Transaksi Disetujui</span><strong>${todayRevenue.count}</strong><small>Masuk pemasukan hari ini</small></div>
          <div><span>Pendapatan Tercatat</span><strong>${formatMoney(revenue)}</strong><small>Seluruh transaksi disetujui</small></div>
          <div><span>Total Member</span><strong>${memberTotal}</strong><small>Semua status akun</small></div>
        </div>
        <div class="admin-shortcuts">${[['members', 'Data member'], ['transactions', 'Periksa transaksi'], ['cashier', 'Buka kasir'], ['employee-attendance', 'Catat absensi']].map(([id, label]) => `<button class="admin-shortcut" type="button" data-go-module="${id}">${label}</button>`).join('')}</div>
        <div class="admin-overview-meta"><span>${employees.length} pegawai</span><span>${(data.products || []).length} produk pada katalog</span><span>${(data.expenses || []).length} catatan pengeluaran</span></div>
      </article>
      <p class="admin-dash-source"><i class="bi bi-database-check" aria-hidden="true"></i>Semua angka di halaman ini dibaca langsung dari database. Tanggal mengikuti zona waktu Asia/Jakarta.</p>
    </div>`;
  }


  function cashierMarkup(data) {
    const catalog = data.products || [];
    const products = catalog.filter((product) => (product.productType || 'product') === 'product'
      && product.status === 'Aktif' && Number(product.stock) > 0);
    const services = catalog.filter((product) => product.productType === 'service' && product.status === 'Aktif');
    const showProducts = cashierFilter !== 'services';
    const showServices = cashierFilter !== 'products';
    const users = (data.users || []).filter((user) => user.role === 'member' && user.status_akun === 'aktif');
    const selected = users.map((user) => `<option value="${escapeHTML(user.id_user)}"${String(user.id_user) === cashierMemberId ? ' selected' : ''}>${escapeHTML(user.nama_lengkap)}</option>`).join('');
    const cartRows = cashierCart.map((item, index) => `<tr><td data-label="No.">${index + 1}</td><td data-label="Item">${escapeHTML(item.name)}<small>${item.kind === 'service' ? 'Layanan Gym / PT' : 'F&B'}</small></td><td data-label="Jumlah">${item.quantity}</td><td data-label="Subtotal">${formatMoney(item.price * item.quantity)}</td><td data-label="Aksi"><button class="admin-button admin-button--danger" type="button" data-action="cart-remove" data-cart-key="${escapeHTML(item.cartKey)}" aria-label="Hapus ${escapeHTML(item.name)}">Hapus</button></td></tr>`).join('');
    const total = cashierCart.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const changeAmount = Math.max(0, Number(cashierPaidAmount) - total);
    const filters = [
      ['all', 'Semua'],
      ['services', 'Layanan Gym / PT'],
      ['products', 'F&B'],
    ].map(([filter, label]) => `<button class="admin-button${cashierFilter === filter ? '' : ' admin-button--quiet'}" type="button" data-cashier-filter="${filter}" aria-pressed="${cashierFilter === filter}">${label}</button>`).join('');
    const productRows = showProducts ? products.map((product) => `<div class="admin-product-row"><div><strong>${escapeHTML(product.name)}</strong><small>F&amp;B · ${escapeHTML(product.category)} · Stok ${product.stock}</small></div><strong>${formatMoney(product.price)}</strong><button class="admin-button" type="button" data-action="cart-add" data-id="${escapeHTML(product.id)}">Tambah</button></div>`).join('') : '';
    const serviceRows = showServices ? services.map((product) => `<div class="admin-product-row"><div><strong>${escapeHTML(product.name)}</strong><small>${escapeHTML(serviceOfferingKindLabel(product.serviceKind))} · ${escapeHTML(serviceDurationLabel(product))}</small></div><strong>${formatMoney(product.price)}</strong><button class="admin-button" type="button" data-action="service-cart-add" data-id="${escapeHTML(product.id)}">Tambah</button></div>`).join('') : '';
    const emptyCatalog = !productRows && !serviceRows
      ? `<p class="admin-empty">${cashierFilter === 'services' ? 'Belum ada layanan aktif. Tambahkan layanan di Data Produk.' : cashierFilter === 'products' ? 'Tidak ada produk F&B aktif dengan stok tersedia.' : 'Belum ada layanan aktif atau produk F&B dengan stok tersedia.'}</p>`
      : '';
    const paymentOptions = [
      ['tunai', 'Tunai'],
      ['qris', 'QRIS'],
      ['gesek_tunai', 'Gesek Tunai'],
    ].map(([value, label]) => `<option value="${value}"${cashierPaymentMethod === value ? ' selected' : ''}>${label}</option>`).join('');
    return `<div class="admin-cashier-layout"><article class="admin-surface"><div class="admin-section-heading"><div><h2>Katalog</h2><p>Pilih layanan gym atau produk F&amp;B. Keduanya dapat digabung di keranjang.</p></div></div><div class="admin-section-actions" role="group" aria-label="Filter katalog kasir">${filters}</div><div class="admin-product-list">${productRows}${serviceRows}${emptyCatalog}</div></article><article class="admin-surface"><div class="admin-section-heading"><div><h2>Keranjang dan pembayaran</h2><p>F&amp;B dan layanan dicatat pada riwayat transaksinya masing-masing.</p></div></div><label class="admin-field"><span>Member hanya wajib untuk Gym/Personal Trainer; tidak wajib untuk Visit harian</span><select class="form-select" data-cashier-member><option value="">Pembeli umum / Pilih member</option>${selected}</select></label><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>No.</th><th>Item</th><th>Jumlah</th><th>Subtotal</th><th>Aksi</th></tr></thead><tbody>${cartRows || '<tr><td class="admin-empty" colspan="5">Keranjang masih kosong. Pilih layanan atau produk dari katalog.</td></tr>'}</tbody></table></div><div class="admin-checkout"><label class="admin-field"><span>Metode bayar</span><select class="form-select" data-cashier-method>${paymentOptions}</select></label><div class="admin-cashier-paid"><label class="admin-field"><span>Nominal manual (Rp)</span><input class="form-control" type="number" min="0" step="1000" value="${cashierPaidAmount || ''}" data-cashier-paid inputmode="numeric"></label><span>Uang dibayar</span><div class="admin-cashier-paid-options" role="group" aria-label="Pilihan nominal pembayaran"><button class="admin-button admin-button--quiet" type="button" data-action="cashier-paid-option" data-cashier-paid-option="exact">Uang Pas</button><button class="admin-button admin-button--quiet" type="button" data-action="cashier-paid-option" data-cashier-paid-option="50000">50.000</button><button class="admin-button admin-button--quiet" type="button" data-action="cashier-paid-option" data-cashier-paid-option="100000">100.000</button></div></div><div class="admin-cashier-total"><span>Total</span><strong>${formatMoney(total)}</strong></div><div class="admin-cashier-change"><span>Kembalian</span><strong data-cashier-change>${formatMoney(changeAmount)}</strong></div><button class="admin-button" type="button" data-action="checkout" ${total ? '' : 'disabled'}>Selesaikan transaksi</button><p class="admin-notice" data-admin-notice role="status" aria-live="polite"></p></div></article></div>`;
  }

  function transactionsMarkup(data) {
    const serviceRows = data.serviceTransactions || [];
    const serviceSaleRows = data.serviceSales || [];
    const cashierRows = data.sales || [];
    const users = data.users || [];
    const normalizeCode = (code, id, date) => {
      const raw = String(code || id || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      const dateCode = String(date || '').slice(0, 10).replace(/-/g, '') || '00000000';
      const suffix = raw.match(/[A-Z0-9]{6,}$/)?.[0].slice(-8) || raw.slice(-8) || '00000000';
      return `TRX-${dateCode}-${suffix}`;
    };
    const proofButton = (path) => path
      ? `<button class="admin-button admin-button--quiet" type="button" data-action="view-payment-proof" data-path="${escapeHTML(path)}">Lihat bukti</button>`
      : '';
    const detailMarkup = (items) => (items || []).length
      ? `<div class="admin-transaction-items">${items.map((line) => `<span><b>${escapeHTML(line.name)}</b><small>× ${Number(line.quantity) || 0}${line.subtotal != null ? ` · ${formatMoney(line.subtotal)}` : ''}</small></span>`).join('')}</div>`
      : '<span class="admin-transaction-empty">-</span>';
    const detailSearch = (items) => (items || []).map((line) => `${line.name} ${line.quantity}`).join(' ');
    let rowNumber = 0;

    const mixedIds = new Set();
    const mixedRows = [];
    serviceSaleRows.forEach((serviceSale) => {
      const productSale = cashierRows.find((sale) => !mixedIds.has(sale.id)
        && String(sale.id_user || sale.memberId || '') === String(serviceSale.memberId || '')
        && String(sale.date || '').slice(0, 16) === String(serviceSale.date || '').slice(0, 16)
        && String(sale.method || '') === String(serviceSale.method || '')
        && String(sale.status || '') === String(serviceSale.status || '')
        && String(sale.code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()
          === String(serviceSale.code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()
        && sale.cashierId);
      if (!productSale) return;
      mixedIds.add(productSale.id);
      mixedRows.push({ serviceSale, productSale });
    });

    const records = [];
    serviceRows.forEach((item) => {
      const user = users.find((entry) => entry.id_user === item.id_user);
      const title = item.jenis_transaksi === 'pt' ? 'Personal trainer' : item.jenis_transaksi === 'gym_baru' ? 'Gym baru' : item.biaya_daftar_ulang ? 'Daftar ulang' : 'Perpanjangan gym';
      const details = [{ name: title, quantity: 1, subtotal: item.total_bayar }];
      const actions = [
        proofButton(item.receiptPath),
        ...(item.status === 'menunggu' ? [`<button class="admin-button" type="button" data-action="approve-transaction" data-id="${escapeHTML(item.id_transaksi)}">Setujui</button>`, `<button class="admin-button admin-button--danger" type="button" data-action="reject-transaction" data-id="${escapeHTML(item.id_transaksi)}">Tolak</button>`] : []),
        `<button class="admin-button admin-button--quiet" type="button" data-action="edit-transaction" data-table="service_transactions" data-id="${escapeHTML(item.id_transaksi)}">Edit</button>`,
        ['disetujui', 'Selesai'].includes(item.status) ? `<button class="admin-button admin-button--quiet" type="button" data-action="view-receipt" data-id="${escapeHTML(item.id_transaksi)}" data-table="service_transactions">Lihat struk</button>` : '',
        `<button class="admin-button admin-button--danger" type="button" data-action="delete-transaction" data-table="service_transactions" data-id="${escapeHTML(item.id_transaksi)}">Hapus</button>`,
      ].filter(Boolean).join('');
      records.push({ date: item.tgl_transaksi, code: normalizeCode(item.kode_transaksi, item.id_transaksi, item.tgl_transaksi), kind: title, customer: user?.nama_lengkap || 'Member', details, total: item.total_bayar, status: item.status, actions });
    });

    serviceSaleRows.filter((item) => !mixedRows.some((row) => row.serviceSale.id === item.id)).forEach((item) => {
      const details = item.items || [];
      const actions = [
        `<button class="admin-button admin-button--quiet" type="button" data-action="edit-transaction" data-table="service_sales" data-id="${escapeHTML(item.id)}">Edit</button>`,
        ['disetujui', 'Selesai'].includes(item.status) ? `<button class="admin-button admin-button--quiet" type="button" data-action="view-receipt" data-id="${escapeHTML(item.id)}" data-table="service_sales">Lihat struk</button>` : '',
        `<button class="admin-button admin-button--danger" type="button" data-action="delete-transaction" data-table="service_sales" data-id="${escapeHTML(item.id)}">Hapus</button>`,
      ].filter(Boolean).join('');
      const isDailyNonMember = !item.memberId && details.some((line) => line.kind === 'daily_non_member');
      const customer = isDailyNonMember ? 'Non-member' : item.customer || 'Member';
      records.push({ date: item.date, code: normalizeCode(item.code, item.id, item.date), kind: `Penjualan layanan · ${cashierPaymentLabel(item.method)}`, customer, details, total: item.total, status: item.status, actions });
    });

    mixedRows.forEach(({ serviceSale, productSale }) => {
      const details = [...(serviceSale.items || []), ...(productSale.items || [])];
      const customer = serviceSale.customer === 'Non-member'
        ? 'Non-member'
        : productSale.customer || serviceSale.customer || 'Non-member';
      const actions = [
        `<button class="admin-button admin-button--quiet" type="button" data-action="edit-transaction" data-table="sales" data-id="${escapeHTML(productSale.id)}" data-secondary-table="service_sales" data-secondary-id="${escapeHTML(serviceSale.id)}">Edit</button>`,
        ['disetujui', 'Selesai'].includes(productSale.status) ? `<button class="admin-button admin-button--quiet" type="button" data-action="view-receipt" data-id="${escapeHTML(productSale.id)}" data-table="sales">Lihat struk</button>` : '',
        `<button class="admin-button admin-button--danger" type="button" data-action="delete-transaction" data-table="sales" data-id="${escapeHTML(productSale.id)}" data-secondary-table="service_sales" data-secondary-id="${escapeHTML(serviceSale.id)}">Hapus</button>`,
      ].filter(Boolean).join('');
      records.push({ date: productSale.date, code: normalizeCode(productSale.code || serviceSale.code, productSale.id, productSale.date), kind: `Penjualan campuran · ${cashierPaymentLabel(productSale.method)}`, customer, details, total: Number(productSale.total || 0) + Number(serviceSale.total || 0), status: productSale.status, actions });
    });

    cashierRows.filter((item) => !mixedIds.has(item.id)).forEach((item) => {
      const isMemberOrder = !item.cashierId && item.status !== 'Selesai';
      const isGuestOrder = item.guestOrder === true;
      const paymentMethod = cashierPaymentLabel(item.method);
      const details = item.items || [];
      const actions = [
        proofButton(item.receiptPath),
        ...(item.status === 'menunggu' && isMemberOrder ? [`<button class="admin-button" type="button" data-action="approve-product-order" data-id="${escapeHTML(item.id)}">Setujui</button>`, `<button class="admin-button admin-button--danger" type="button" data-action="reject-product-order" data-id="${escapeHTML(item.id)}">Tolak</button>`] : []),
        ...(item.status === 'ditolak' && item.receiptPath ? [`<button class="admin-button admin-button--danger" type="button" data-action="retry-delete-product-proof" data-id="${escapeHTML(item.id)}" data-path="${escapeHTML(item.receiptPath)}">Coba hapus bukti lagi</button>`] : []),
        `<button class="admin-button admin-button--quiet" type="button" data-action="edit-transaction" data-table="sales" data-id="${escapeHTML(item.id)}">Edit</button>`,
        item.status === 'Selesai' ? `<button class="admin-button admin-button--quiet" type="button" data-action="view-receipt" data-id="${escapeHTML(item.id)}" data-table="sales">Lihat struk</button>` : '',
        ...(isGuestOrder && item.status === 'Selesai' && item.receiptEmailStatus === 'failed' ? [`<button class="admin-button admin-button--quiet" type="button" data-action="retry-product-receipt" data-id="${escapeHTML(item.id)}">Kirim ulang struk</button>`] : []),
        `<button class="admin-button admin-button--danger" type="button" data-action="delete-transaction" data-table="sales" data-id="${escapeHTML(item.id)}">Hapus</button>`,
      ].filter(Boolean).join('');
      let customer = isGuestOrder ? item.guestName : item.customer || 'Non-member';
      if (isGuestOrder && item.guestEmail) customer += `<small class="admin-guest-email">${escapeHTML(item.guestEmail)}</small>`;
      const kind = isGuestOrder ? `Pesanan produk tamu · ${paymentMethod}` : isMemberOrder ? `Pesanan produk member · ${paymentMethod}` : `Penjualan produk · ${paymentMethod}`;
      const receiptStatus = isGuestOrder ? item.receiptEmailStatus === 'sent' ? 'Email terkirim' : item.receiptEmailStatus === 'failed' ? 'Pengiriman struk gagal' : item.status === 'Selesai' ? 'Struk email belum dikirim' : 'Struk dikirim setelah persetujuan' : '';
      const status = `${escapeHTML(item.status)}${receiptStatus ? `<small class="admin-guest-receipt-state${item.receiptEmailStatus === 'failed' ? ' is-failed' : ''}">${receiptStatus}</small>` : ''}`;
      records.push({ date: item.date, code: normalizeCode(item.code, item.id, item.date), kind, customer, details, total: item.total, status, actions });
    });

    const rows = records.map((record) => {
      const number = ++rowNumber;
      const search = `${record.code} ${record.customer} ${record.status} ${detailSearch(record.details)} ${record.kind}`;
      return `<tr data-transaction-row data-transaction-date="${escapeHTML(reportBusinessDate(record.date))}" data-search="${escapeHTML(search.toLowerCase())}"><td data-label="No.">${number}</td><td data-label="Kode"><b>${escapeHTML(record.code)}</b></td><td data-label="Jenis">${record.kind}</td><td data-label="Pembeli">${record.customer}</td><td data-label="Tanggal">${escapeHTML(record.date)}</td><td data-label="Rincian">${detailMarkup(record.details)}</td><td data-label="Total">${formatMoney(record.total)}</td><td data-label="Status">${record.status}</td><td data-label="Aksi" class="admin-row-actions">${record.actions}</td></tr>`;
    }).join('');
    const pending = serviceRows.filter((item) => item.status === 'menunggu').length
      + cashierRows.filter((item) => !item.cashierId && item.status === 'menunggu').length;
    return `<article class="admin-surface"><div class="admin-section-heading"><div><h2>Data Transaksi</h2><p>Periksa pembayaran layanan dan pesanan produk sebelum disetujui.</p></div><span class="admin-count">${pending} menunggu validasi</span></div><div class="admin-filter-row admin-filter-row--period-search">${adminDateFilterMarkup()}<label class="admin-field admin-filter-search"><span>Cari transaksi</span><input class="form-control" type="search" data-table-search placeholder="Kode, pembeli, atau status"></label></div><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>No.</th><th>Kode</th><th>Jenis</th><th>Pembeli</th><th>Tanggal</th><th>Rincian</th><th>Total</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${rows || '<tr><td class="admin-empty" colspan="9">Belum ada transaksi. Pembayaran member atau penjualan kasir akan muncul di sini.</td></tr>'}</tbody></table></div><p class="admin-notice" data-admin-notice role="status" aria-live="polite"></p></article>`;
  }

  function qrMarkup(data, role) {
    assertQrModuleAccess(role);
    const categories = Object.entries(QR_CATEGORIES);
    return `<div class="admin-qr-grid">${categories.map(([key, title]) => {
      const sources = getQrSourceRecords(key, data);
      const records = data.qrRecords.filter((entry) => entry.categoryKey === key);
      const rows = sources.map((source) => {
        const record = records.find((entry) => entry.recordId === source.recordId);
        return `<article class="admin-qr-record"><div class="admin-qr-record__identity"><strong>${escapeHTML(record?.name || source.name)}</strong><span>${escapeHTML(source.recordId)}</span></div>${record ? `<div class="admin-qr-code" data-qr-image data-qr-payload="${escapeHTML(record.payload)}" role="img" aria-label="Kode QR ${escapeHTML(record.name)}"></div><code>${escapeHTML(record.payload)}</code><form class="admin-qr-edit" data-qr-edit-form data-qr-id="${escapeHTML(record.id)}"><label class="admin-field"><span>Nama pada QR</span><input class="form-control" name="name" value="${escapeHTML(record.name)}" required></label><button class="admin-button admin-button--quiet" type="submit">Simpan nama</button></form><div class="admin-qr-record__actions"><button class="admin-button admin-button--quiet" type="button" data-action="generate-qr-record" data-category="${key}" data-id="${escapeHTML(source.recordId)}">Buat ulang tampilan</button><button class="admin-button admin-button--quiet" type="button" data-action="download-qr-image" data-qr-payload="${escapeHTML(record.payload)}" data-qr-name="${escapeHTML(record.name)}" data-qr-id="${escapeHTML(source.recordId)}">Unduh PNG</button><button class="admin-button admin-button--danger" type="button" data-action="delete-qr-record" data-qr-id="${escapeHTML(record.id)}">Hapus QR</button></div>` : `<p class="admin-empty">QR belum dibuat untuk identitas ini.</p><button class="admin-button" type="button" data-action="generate-qr-record" data-category="${key}" data-id="${escapeHTML(source.recordId)}">Buat QR</button>`}<p class="admin-qr-record__notice" data-qr-notice role="status" aria-live="polite"></p></article>`;
      }).join('');
      return `<section class="admin-surface admin-qr-category" data-qr-category="${key}"><div class="admin-section-heading"><div><h2>QR ${title}</h2><p>Payload identitas stabil selama record ini tidak diedit atau dihapus.</p></div><div class="admin-qr-category__actions"><button class="admin-button" type="button" data-action="generate-all-qr" data-category="${key}" ${sources.length ? '' : 'disabled'}>Generate All</button><button class="admin-button admin-button--quiet" type="button" data-action="download-qr-archive" data-category="${key}" ${records.length ? '' : 'disabled'}>Download All (.ZIP)</button></div></div><div class="admin-qr-records">${rows || '<p class="admin-empty">Belum ada identitas untuk kategori ini.</p>'}</div><p class="admin-notice" data-qr-category-notice role="status" aria-live="polite"></p></section>`;
    }).join('')}</div>`;
  }

  function reportsMarkup(data) {
    const today = localTimestamp().date;
    const cards = REPORT_DEFINITIONS.map((definition) => {
      const defaultPeriodType = definition.type === 'keuangan' ? 'monthly' : 'daily';
      const period = defaultPeriodType === 'monthly' ? today.slice(0, 7) : today;
      const filters = defaultPeriodType === 'monthly'
        ? { periodType: defaultPeriodType, month: period }
        : { periodType: defaultPeriodType, date: period };
      const report = buildReport(definition.type, filters, data);
      const selectedPeriod = resolveReportPeriod(filters);
      const manualRows = definition.type === 'pencairan-akhir'
        ? data.reportRows.filter((row) => reportDateMatches(row, selectedPeriod)) : [];
      const manualForm = definition.type === 'pencairan-akhir' ? `<form class="admin-pencairan-form" data-pencairan-form><label class="admin-field"><span>Tanggal pencairan</span><input class="form-control" name="date" type="date" value="${today}" data-payout-date required></label><label class="admin-field"><span>Nama</span><input class="form-control" name="name" type="text" required></label><label class="admin-field"><span>Jumlah (Rp)</span><input class="form-control" name="amount" type="number" min="0" step="1" required></label><label class="admin-field"><span>Metode bayar</span><select class="form-select" name="method"><option value="tunai">Tunai</option><option value="transfer">Transfer</option></select></label><button class="admin-button" type="submit">Tambah baris manual</button></form><div class="admin-pencairan-rows">${manualRows.map((row) => `<div class="admin-pencairan-row"><span>${escapeHTML(row.name)}</span><strong>${formatMoney(row.amount)}</strong><button class="admin-button admin-button--danger" type="button" data-action="delete-pencairan-row" data-id="${escapeHTML(row.id)}">Hapus</button></div>`).join('') || '<p class="admin-empty">Belum ada baris pencairan untuk periode ini.</p>'}</div>` : '';
      const emptyState = report.rows.length ? '' : '<p class="admin-empty">Belum ada data untuk periode ini. Pilih periode lain atau tambahkan data melalui modul terkait.</p>';
      return `<article class="admin-surface admin-report-card" data-report-card="${definition.type}"><div class="admin-section-heading"><div><h2>${definition.title}</h2><p>Periode: ${escapeHTML(report.periodLabel)}</p></div></div><div class="admin-report-period-controls"><label class="admin-field" for="report-period-type-${definition.type}"><span>Periode</span><select class="form-select" id="report-period-type-${definition.type}" data-report-period-type="${definition.type}" data-report-type="${definition.type}"><option value="daily"${defaultPeriodType === 'daily' ? ' selected' : ''}>Harian</option><option value="weekly"${defaultPeriodType === 'weekly' ? ' selected' : ''}>Mingguan</option><option value="monthly"${defaultPeriodType === 'monthly' ? ' selected' : ''}>Bulanan</option></select></label><label class="admin-field" for="report-date-${definition.type}"><span>Tanggal/Bulan acuan</span><input class="form-control" id="report-date-${definition.type}" type="${defaultPeriodType === 'monthly' ? 'month' : 'date'}" value="${period}" data-report-date="${definition.type}"></label></div>${emptyState}${manualForm}<div class="admin-report-card__actions"><button class="admin-button" type="button" data-action="report-preview" data-report-type="${definition.type}">Tampilkan laporan</button><button class="admin-button" type="button" data-action="report-pdf" data-report-type="${definition.type}">PDF / Cetak</button><button class="admin-button admin-button--quiet" type="button" data-action="report-doc" data-report-type="${definition.type}">Unduh DOC</button><button class="admin-button admin-button--quiet" type="button" data-action="report-csv" data-report-type="${definition.type}">Unduh CSV</button></div><p class="admin-report-notice" data-report-notice role="status" aria-live="polite" hidden></p></article>`;
    }).join('');
    return `<div class="admin-report-grid"><header class="admin-report-intro"><h2>Generate Laporan</h2><p>Setiap jenis laporan memiliki tanggal dan keluaran sendiri. PDF memakai dialog cetak browser, DOC kompatibel dengan Microsoft Word.</p></header>${cards}</div>`;
  }

  function settingsMarkup(settings) {
    const values = settings || {};
    const fields = [['gymName', 'Nama gym', 'text'], ['address', 'Alamat', 'text'], ['phone', 'Telepon', 'tel'], ['email', 'Email', 'email'], ['openingHours', 'Jam operasional', 'text']];
    const displayName = String(values.gymName || '3DGYM Performance').replace(/\bmax\s?gym\b/gi, '3DGYM');
    return `<article class="admin-surface"><div class="admin-section-heading"><div><h2>Pengaturan Gym</h2><p>Informasi ini dipakai bersama pada footer halaman member dan admin.</p></div></div><form class="admin-record-form" data-admin-form="settings"><div class="admin-form-grid">${fields.map((field) => fieldMarkup(field, field[0] === 'gymName' ? displayName : values[field[0]], field[0] !== 'email')).join('')}</div><div class="admin-form-actions"><button class="admin-button" type="submit">Simpan pengaturan</button><button class="admin-button admin-button--quiet" type="reset">Pulihkan nilai tersimpan</button></div></form><p class="admin-notice" data-admin-notice role="status" aria-live="polite"></p></article>`;
  }

  function scannerRecentAttendanceMarkup(data) {
    const employees = new Map((data.employees || []).map((employee) => [String(employee.id), employee.name]));
    const members = new Map((data.users || [])
      .filter((user) => user.role === 'member')
      .map((member) => [String(member.id_user), member.nama_lengkap]));
    const guards = new Map((data.staff || [])
      .map((staff) => [String(staff.staffAccountId), staff.name]));
    const today = localDate();
    const records = [
      ...(data.employeeAttendance || []).map((row) => ({
        ...row, category: 'Pegawai', name: employees.get(String(row.employeeId)) || 'Pegawai',
      })),
      ...(data.memberAttendance || []).map((row) => ({
        ...row, category: 'Member', name: members.get(String(row.memberId)) || 'Member',
      })),
      ...(data.guardAttendance || []).map((row) => ({
        ...row, category: 'Petugas', name: guards.get(String(row.recordId)) || 'Petugas',
      })),
    ].filter((row) => row.date === today)
      .sort((left, right) => `${right.date} ${right.time}`.localeCompare(`${left.date} ${left.time}`))
      .slice(0, 8);

    if (!records.length) {
      return '<p class="admin-scanner-recent-empty">Belum ada absensi tersimpan hari ini.</p>';
    }
    return `<ul class="admin-scanner-recent-list" data-scanner-recent>${records.map((record) => {
      const status = record.checkOutTime || record.status === 'Selesai' ? 'Selesai' : record.status || 'Hadir';
      return `<li data-scanner-recent-row><div><strong>${escapeHTML(record.name)}</strong><small>${escapeHTML(record.category)} · ${escapeHTML(record.time || '')}</small></div><span>${escapeHTML(status)}</span></li>`;
    }).join('')}</ul>`;
  }

  function attendanceScannerMarkup(data) {
    return `<div class="admin-scanner-grid">
      <section class="admin-surface admin-scanner-stage"><div><h2>Scanner absensi</h2><p>QR valid akan memilih masuk atau pulang dari catatan hari ini. Status selain hadir tidak diubah.</p></div>
        <div class="admin-scanner-camera" id="admin-scanner-camera" aria-label="Pratinjau kamera scanner absensi">Pratinjau kamera belum dimulai.</div>
        <p data-scanner-empty>Belum ada hasil pemindaian.</p>
        <div class="admin-scanner-identity" data-scanner-identity hidden><div class="admin-scanner-profile" data-scanner-photo hidden><img data-scanner-profile-image alt="" width="96" height="96" hidden><p data-scanner-photo-state role="status" aria-live="polite">Foto profil tidak tersedia.</p></div><dl><dt>Nama</dt><dd data-scanner-name></dd><dt>Kategori</dt><dd data-scanner-category></dd><dt>ID</dt><dd data-scanner-record-id></dd><dt>Status hari ini</dt><dd data-scanner-status></dd></dl></div>
        <p class="admin-scanner-feedback" data-scanner-feedback role="status" aria-live="polite">Belum ada QR yang dipindai.</p>
      </section>
      <section class="admin-surface admin-scanner-tools"><h2>Kontrol pemindaian</h2><div class="admin-scanner-controls">
        <form class="admin-scanner-control" data-scanner-payload-form><label class="admin-field" for="admin-scanner-hid-input"><span>Input scanner USB</span><input class="form-control" id="admin-scanner-hid-input" data-scanner-hid-input name="payload" type="text" autocomplete="off" spellcheck="false" aria-describedby="admin-scanner-hid-help" placeholder="Arahkan scanner ke sini" required></label><p class="admin-scanner-note" id="admin-scanner-hid-help">Scanner USB yang mengirim tombol Enter akan mengirim satu pemindaian. Kolom kembali fokus setelah hasil diterima.</p><button class="admin-button" type="submit">Kirim absensi</button></form>
        <div class="admin-scanner-control"><label class="admin-field" for="admin-scanner-camera-select"><span>Pilih kamera</span><select class="form-select" id="admin-scanner-camera-select" data-scanner-camera-select disabled><option value="">Muat daftar kamera dahulu</option></select></label><div class="admin-scanner-actions"><button class="admin-button admin-button--quiet" type="button" data-action="scanner-enumerate">Muat kamera</button><button class="admin-button" type="button" data-action="scanner-start" disabled aria-controls="admin-scanner-camera">Mulai kamera</button><button class="admin-button admin-button--quiet" type="button" data-action="scanner-stop" disabled aria-controls="admin-scanner-camera">Hentikan kamera</button></div><label class="admin-scanner-mirror"><input type="checkbox" data-scanner-mirror><span>Mirror pratinjau kamera</span></label></div>
        <label class="admin-field" for="admin-scanner-image"><span>Unggah gambar QR</span><input class="form-control" id="admin-scanner-image" type="file" accept="image/*" data-scanner-image></label><p class="admin-scanner-note">Setelah satu QR valid terbaca dari kamera, mulai ulang untuk memindai QR berikutnya. Kamera memakai jsQR 1.4.0; unggah gambar QR memakai Html5Qrcode. Scanner USB tetap dapat digunakan tanpa kamera.</p>
      </div></section>
      <section class="admin-surface admin-scanner-activity"><div class="admin-section-heading"><div><h2>Aktivitas absensi hari ini</h2><p>Catatan terbaru dari sistem untuk pegawai, member, dan petugas.</p></div></div>${scannerRecentAttendanceMarkup(data)}</section>
    </div>`;
  }

  function setScannerFeedback(container, message, isError = false) {
    const feedback = container?.querySelector?.('[data-scanner-feedback]');
    if (!feedback) return;
    feedback.textContent = message;
    feedback.classList.toggle('is-error', isError);
  }

  function resetAttendanceScan(container) {
    attendanceCameraDisarmed = true;
    attendancePhotoRequestSequence += 1;
    clearScannerProfilePhoto(container);
    const photoPanel = container?.querySelector?.('[data-scanner-photo]');
    if (photoPanel) photoPanel.hidden = true;
    const identityPanel = container?.querySelector?.('[data-scanner-identity]');
    const emptyState = container?.querySelector?.('[data-scanner-empty]');
    if (identityPanel) identityPanel.hidden = true;
    if (emptyState) { emptyState.hidden = false; emptyState.textContent = 'Belum ada hasil pemindaian.'; }
    setScannerFeedback(container, 'Belum ada QR yang dipindai.');
  }

  function findAdminAttendanceIdentity(decoded) {
    if (!decoded) return null;
    const recordId = String(decoded.recordId);
    if (decoded.category === 'penjaga') {
      const record = currentAdminData.staff.find((item) => String(item.staffAccountId) === recordId);
      return record ? { category: 'penjaga', recordId, name: record.name || 'Petugas' } : null;
    }
    if (decoded.category === 'pegawai') {
      const record = currentAdminData.employees.find((item) => String(item.id) === recordId);
      return record ? { category: 'pegawai', recordId, name: record.name || 'Pegawai' } : null;
    }
    if (decoded.category === 'member') {
      const record = currentAdminData.users.find((item) => item.role === 'member' && String(item.id_user) === recordId);
      return record ? {
        category: 'member',
        recordId,
        name: record.nama_lengkap || 'Member',
        profileImagePath: record.profileImagePath || null,
      } : null;
    }
    return null;
  }

  function getAdminTodayAttendance(identity) {
    if (!identity) return null;
    const date = localTimestamp().date;
    const rows = identity.category === 'pegawai' ? currentAdminData.employeeAttendance
      : identity.category === 'member' ? currentAdminData.memberAttendance
        : currentAdminData.guardAttendance;
    const idField = identity.category === 'pegawai' ? 'employeeId'
      : identity.category === 'member' ? 'memberId' : 'recordId';
    return rows.find((row) => row.date === date && String(row[idField]) === identity.recordId) || null;
  }

  function clearScannerProfilePhoto(container) {
    const image = container?.querySelector?.('[data-scanner-profile-image]');
    const state = container?.querySelector?.('[data-scanner-photo-state]');
    if (image) {
      if (typeof image.removeAttribute === 'function') image.removeAttribute('src');
      else image.src = '';
      image.alt = '';
      image.hidden = true;
    }
    if (state) {
      state.textContent = 'Foto profil tidak tersedia.';
      state.hidden = false;
    }
  }

  function loadScannerProfilePhoto(container, identity, requestSequence) {
    const photoPanel = container?.querySelector?.('[data-scanner-photo]');
    const image = container?.querySelector?.('[data-scanner-profile-image]');
    const state = container?.querySelector?.('[data-scanner-photo-state]');
    if (identity.category !== 'member') {
      if (photoPanel) photoPanel.hidden = true;
      return;
    }

    if (photoPanel) photoPanel.hidden = false;
    if (!identity.profileImagePath) return;
    if (state) state.textContent = 'Memuat foto profil...';

    void (async () => {
      try {
        const photo = unwrapAdminResult(await adminDataAccess().createMemberProfileImageUrl(identity.profileImagePath));
        if (requestSequence !== attendancePhotoRequestSequence) return;
        if (typeof photo?.url !== 'string' || !photo.url) {
          clearScannerProfilePhoto(container);
          return;
        }
        if (!image) return;
        image.onerror = () => {
          if (requestSequence !== attendancePhotoRequestSequence) return;
          image.onerror = null;
          clearScannerProfilePhoto(container);
        };
        image.src = photo.url;
        image.alt = `Foto profil ${identity.name}`;
        image.hidden = false;
        if (state) state.hidden = true;
      } catch {
        if (requestSequence !== attendancePhotoRequestSequence) return;
        clearScannerProfilePhoto(container);
      }
    })();
  }

  function displayAttendanceScan(container, payload) {
    const decoded = decodeAttendancePayload(payload);
    const identityPanel = container?.querySelector?.('[data-scanner-identity]');
    const emptyState = container?.querySelector?.('[data-scanner-empty]');
    const requestSequence = ++attendancePhotoRequestSequence;
    clearScannerProfilePhoto(container);
    const clearIdentity = (message) => {
      if (identityPanel) identityPanel.hidden = true;
      if (emptyState) { emptyState.hidden = false; emptyState.textContent = message; }
      const photoPanel = container?.querySelector?.('[data-scanner-photo]');
      if (photoPanel) photoPanel.hidden = true;
      setScannerFeedback(container, message, true);
    };
    if (!decoded) { clearIdentity('QR tidak valid. Periksa kategori dan ID pada kode tersebut.'); return null; }
    const identity = findAdminAttendanceIdentity(decoded);
    if (!identity) { clearIdentity('Format QR dikenali, tetapi identitas dengan kategori dan ID tersebut tidak ditemukan.'); return null; }
    loadScannerProfilePhoto(container, identity, requestSequence);
    identityPanel.hidden = false;
    emptyState.hidden = true;
    container.querySelector('[data-scanner-name]').textContent = identity.name;
    container.querySelector('[data-scanner-category]').textContent = identity.category;
    container.querySelector('[data-scanner-record-id]').textContent = identity.recordId;
    const record = getAdminTodayAttendance(identity);
    const isComplete = Boolean(record?.checkOutTime) || record?.status === 'Selesai';
    const isPresent = record?.status === 'Hadir';
    container.querySelector('[data-scanner-status]').textContent = !record ? 'Belum Absen Masuk'
      : isComplete ? `Masuk ${record.time}, sudah absen keluar`
        : isPresent ? `Masuk ${record.time}, belum Absen Pulang` : `Status absensi: ${record.status}`;
    const feedback = !record
      ? 'Identitas cocok. Absensi masuk akan dicatat saat pemindaian dikonfirmasi.'
      : isComplete
        ? 'Absensi hari ini sudah lengkap. Pemindaian ulang tidak mengubah catatan.'
        : isPresent
          ? 'Absen Masuk hari ini sudah tercatat. Pemindaian berikutnya akan mencatat Absen Pulang.'
          : `Status absensi hari ini ${record.status}; pemindaian tidak mengubah status tersebut.`;
    setScannerFeedback(container, feedback);
    return identity;
  }

  async function recordAttendanceScan(container, payload, options = {}) {
    if (options.fromCamera && attendanceCameraDisarmed) return null;
    if (attendanceScanInProgress) return null;
    const identity = displayAttendanceScan(container, payload);
    if (!identity) return null;
    if (options.fromCamera) {
      attendanceCameraDisarmed = true;
      void stopActiveAttendanceCamera(container);
    }

    attendanceScanInProgress = true;
    setScannerFeedback(container, 'Mencatat absensi...');
    let result;
    try {
      result = unwrapAdminResult(await adminDataAccess().scanAttendance({
        category: identity.category,
        recordId: identity.recordId,
        attendanceType: 'gym',
      }));
      if (!result || !['check_in', 'check_out', 'no_op'].includes(result.action)) {
        throw new Error('Sistem tidak mengembalikan hasil absensi yang dikenal.');
      }
    } catch (error) {
      setScannerFeedback(container, error.message || 'Absensi gagal disimpan.', true);
      attendanceScanInProgress = false;
      return null;
    }

    const successMessage = result.action === 'check_in'
      ? 'Absen masuk berhasil disimpan.'
      : result.action === 'check_out'
        ? 'Absen pulang berhasil disimpan.'
        : result.check_out || result.status === 'Selesai'
          ? 'Absensi hari ini sudah lengkap. Tidak ada perubahan.'
          : 'Status absensi hari ini tidak diubah.';
    try {
      await options.refresh?.();
      const scannerContent = options.document?.querySelector?.('[data-admin-module-panel="scanner"] [data-admin-content]')
        || container;
      displayAttendanceScan(scannerContent, payload);
      setScannerFeedback(scannerContent, successMessage);
    } catch (error) {
      setScannerFeedback(container, `${successMessage} Namun, status terbaru gagal dimuat: ${error.message}`, true);
    } finally {
      attendanceScanInProgress = false;
    }
    return result;
  }

  function html5QrCodeError() {
    return 'Pustaka html5-qrcode tidak tersedia. Periksa koneksi internet untuk unggah gambar QR.';
  }

  function cameraPermissionError(error) {
    const description = `${error?.name || ''} ${error?.message || ''}`;
    return /NotAllowedError|PermissionDeniedError|permission denied|not allowed/i.test(description)
      ? 'Izin kamera ditolak. Izinkan akses kamera di pengaturan browser, lalu coba lagi.'
      : 'Kamera tidak dapat dibuka. Pastikan kamera tersedia dan izinnya diaktifkan.';
  }

  async function stopActiveAttendanceCamera(container, options = {}) {
    container = container || activeAttendanceCamera?.container;
    if (options.incrementOperation !== false) attendanceCameraOperationSequence += 1;
    attendanceCameraDisarmed = true;
    const camera = activeAttendanceCamera;
    activeAttendanceCamera = null;
    if (camera?.animationFrame && typeof root.cancelAnimationFrame === 'function') {
      root.cancelAnimationFrame(camera.animationFrame);
    }
    camera?.stream?.getTracks?.().forEach((track) => track.stop?.());
    if (camera?.video) {
      try { camera.video.pause?.(); } catch {}
      camera.video.srcObject = null;
    }
    if (camera?.preview) {
      try {
        camera.preview.replaceChildren?.();
        camera.preview.textContent = 'Pratinjau kamera belum dimulai.';
      } catch {}
    }
    const scanner = activeHtml5QrCode;
    activeHtml5QrCode = null;
    if (scanner) {
      try { await scanner.stop(); } catch { /* The camera may not have started. */ }
      try { await scanner.clear(); } catch { /* The preview may already be cleared. */ }
    }
    const select = container?.querySelector?.('[data-scanner-camera-select]');
    const start = container?.querySelector?.('[data-action="scanner-start"]');
    const stop = container?.querySelector?.('[data-action="scanner-stop"]');
    if (start) start.disabled = !select?.value;
    if (stop) stop.disabled = true;
  }

  async function enumerateAttendanceCameras(container) {
    setScannerFeedback(container, 'Memuat daftar kamera...');
    try {
      if (!root.navigator?.mediaDevices?.enumerateDevices) {
        setScannerFeedback(container, 'Enumerasi kamera tidak tersedia pada browser ini.', true);
        return;
      }
      const devices = await root.navigator.mediaDevices.enumerateDevices();
      const cameras = devices.filter((device) => device.kind === 'videoinput');
      const select = container.querySelector('[data-scanner-camera-select]');
      select.replaceChildren();
      const ownerDocument = container.ownerDocument || root.document;
      const indexedCameras = cameras.map((camera, index) => ({ camera, index }));
      const isRearFacing = ({ camera }) => /(?:back|rear|environment|belakang)/i.test(camera.label || '');
      const rearCameras = indexedCameras.filter(isRearFacing);
      const orderedCameras = rearCameras.length
        ? [...rearCameras, ...indexedCameras.filter((entry) => !isRearFacing(entry))]
        : indexedCameras;
      orderedCameras.forEach(({ camera, index }) => {
        const option = ownerDocument.createElement('option');
        option.value = camera.deviceId || camera.id;
        option.textContent = camera.label || `Kamera ${index + 1}`;
        select.appendChild(option);
      });
      select.disabled = cameras.length === 0;
      container.querySelector('[data-action="scanner-start"]').disabled = cameras.length === 0;
      setScannerFeedback(container, cameras.length ? 'Daftar kamera siap. Pilih kamera lalu mulai pemindaian.' : 'Tidak ada kamera yang tersedia pada perangkat ini.', !cameras.length);
    } catch (error) { setScannerFeedback(container, cameraPermissionError(error), true); }
  }

  async function startAttendanceCamera(container, onScan) {
    resetAttendanceScan(container);
    if (typeof root.jsQR !== 'function') {
      setScannerFeedback(container, 'Pustaka jsQR tidak tersedia. Periksa koneksi internet lalu coba lagi.', true);
      return;
    }
    const cameraId = container.querySelector('[data-scanner-camera-select]')?.value;
    if (!cameraId) { setScannerFeedback(container, 'Muat daftar kamera dan pilih perangkat terlebih dahulu.', true); return; }
    const operationId = ++attendanceCameraOperationSequence;
    await stopActiveAttendanceCamera(container, { incrementOperation: false });
    setScannerFeedback(container, 'Mengaktifkan kamera...');
    try {
      if (!root.navigator?.mediaDevices?.getUserMedia) throw new Error('MediaDevices tidak tersedia.');
      const stream = await root.navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: cameraId } },
        audio: false,
      });
      if (operationId !== attendanceCameraOperationSequence) {
        stream.getTracks?.().forEach((track) => track.stop?.());
        return;
      }
      activeAttendanceCamera = { container, stream };
      const ownerDocument = container.ownerDocument || root.document;
      const video = ownerDocument?.createElement?.('video') || root.document?.createElement?.('video');
      if (!video) throw new Error('Elemen video tidak tersedia.');
      video.setAttribute?.('playsinline', '');
      video.setAttribute?.('muted', '');
      video.autoplay = true;
      video.muted = true;
      video.srcObject = stream;
      const preview = container.querySelector('#admin-scanner-camera');
      if (preview?.replaceChildren) preview.replaceChildren();
      preview?.appendChild?.(video);
      await video.play?.();
      if (operationId !== attendanceCameraOperationSequence) {
        stream.getTracks?.().forEach((track) => track.stop?.());
        video.srcObject = null;
        return;
      }
      const canvas = ownerDocument?.createElement?.('canvas') || root.document?.createElement?.('canvas');
      const context = canvas?.getContext?.('2d', { willReadFrequently: true });
      if (!canvas || !context) throw new Error('Canvas kamera tidak tersedia.');
      const camera = { container, stream, video, canvas, context, preview, animationFrame: null, isScanning: true };
      activeAttendanceCamera = camera;
      attendanceCameraDisarmed = false;
      const readFrame = () => {
        if (attendanceCameraDisarmed || activeAttendanceCamera !== camera || !camera.isScanning) return;
        const readyState = video.readyState;
        const enoughData = video.HAVE_ENOUGH_DATA ?? 4;
        if (readyState === enoughData) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          if (canvas.width && canvas.height) {
            try {
              context.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
              const code = root.jsQR(imageData.data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
              if (code && code.data) {
                camera.isScanning = false;
                void onScan(container, code.data, { fromCamera: true });
                return;
              }
            } catch {
              camera.isScanning = false;
              attendanceCameraDisarmed = true;
              void stopActiveAttendanceCamera(container);
              setScannerFeedback(container, 'Pemrosesan kamera gagal. Kamera dihentikan. Mulai ulang kamera untuk mencoba lagi.', true);
              return;
            }
          }
        }
        camera.animationFrame = root.requestAnimationFrame?.(readFrame) || null;
      };
      camera.animationFrame = root.requestAnimationFrame?.(readFrame) || null;
      container.querySelector('[data-action="scanner-start"]').disabled = true;
      container.querySelector('[data-action="scanner-stop"]').disabled = false;
      setScannerFeedback(container, 'Kamera aktif. Satu hasil QR valid akan dicatat otomatis.');
    } catch (error) {
      if (operationId !== attendanceCameraOperationSequence) return;
      attendanceCameraDisarmed = true;
      await stopActiveAttendanceCamera(container);
      setScannerFeedback(container, cameraPermissionError(error), true);
    }
  }

  async function decodeAttendanceImage(file, container, onScan) {
    if (!file) return;
    resetAttendanceScan(container);
    if (typeof root.Html5Qrcode !== 'function') {
      try { await loadOptionalScript('scanner'); } catch { setScannerFeedback(container, html5QrCodeError(), true); return; }
    }
    await stopActiveAttendanceCamera();
    setScannerFeedback(container, 'Membaca gambar QR...');
    let scanner;
    try {
      scanner = new root.Html5Qrcode('admin-scanner-camera');
      await onScan(container, await scanner.scanFile(file, true));
    } catch {
      resetAttendanceScan(container);
      setScannerFeedback(container, 'Gambar tidak dapat dibaca sebagai QR. Pilih gambar QR yang jelas lalu coba lagi.', true);
    }
    finally { try { await scanner?.clear?.(); } catch { /* Image scanning already releases its preview. */ } }
  }

  async function hydrateMemberTablePhotos(panel, doc) {
    if (!panel?.querySelectorAll) return;
    const requestSequence = ++memberTablePhotoRequestSequence;
    const photos = Array.from(panel.querySelectorAll('[data-member-photo][data-photo-path]'));
    await Promise.all(photos.map(async (photo) => {
      const path = photo.getAttribute?.('data-photo-path');
      if (!path) return;
      try {
        const signed = unwrapAdminResult(await adminDataAccess().createMemberProfileImageUrl(path));
        if (requestSequence !== memberTablePhotoRequestSequence || typeof signed?.url !== 'string' || !signed.url) return;
        const image = doc?.createElement?.('img') || root.document?.createElement?.('img');
        if (!image) return;
        image.src = signed.url;
        image.alt = `Foto profil ${photo.getAttribute('data-member-photo') || 'member'}`;
        image.width = 48;
        image.height = 48;
        image.loading = 'lazy';
        image.className = 'admin-member-table-image';
        photo.replaceChildren?.(image);
      } catch {
        if (requestSequence !== memberTablePhotoRequestSequence) return;
      }
    }));
  }

  function renderAdminModule(moduleId, options = {}) {
    if (!isValidAdminModule(moduleId)) return '';
    if (options.role && !canAccessAdminModule(options.role, moduleId)) return '';
    const data = options.data || readAdminData();
    let html = '';
    if (adminWorkspaceError) {
      html = `<article class="admin-surface"><p class="admin-notice admin-notice--error" role="alert">${escapeHTML(adminWorkspaceError)}</p></article>`;
    } else if (moduleId === 'overview' || moduleId === 'dashboard') html = overviewMarkup(data);
    else if (moduleId === 'employee-attendance') html = employeeAttendanceMarkup({ employees: data.employees, attendance: data.employeeAttendance });
    else if (moduleId === 'scanner') html = attendanceScannerMarkup(data);
    else if (moduleId === 'member-attendance') html = memberAttendanceMarkup(data, data.memberAttendance);
    else if (RECORD_MODULES[moduleId]) html = recordModuleMarkup(moduleId, data, options.role);
    else if (moduleId === 'cashier') html = cashierMarkup(data);
    else if (moduleId === 'transactions') html = transactionsMarkup(data);
    else if (moduleId === 'qr') html = qrMarkup(data, options.role);
    else if (moduleId === 'reports') html = reportsMarkup(data);
    else if (moduleId === 'settings') html = settingsMarkup(data.settings);
    const doc = options.document || root.document;
    const panel = doc?.querySelector?.(`[data-admin-module-panel="${moduleId}"] [data-admin-content]`);
    if (panel) {
      panel.innerHTML = html;
      if (moduleId === 'scanner') panel.querySelector?.('[data-scanner-hid-input]')?.focus?.();
      if (moduleId === 'members') hydrateMemberTablePhotos(panel, doc);
      if (moduleId === 'qr') renderQrPreviews(panel, doc);
      if (moduleId === 'reports') {
        const intro = panel.querySelector('.admin-report-intro');
        if (intro && doc?.createElement) {
          const exportButton = doc.createElement('button');
          exportButton.type = 'button';
          exportButton.className = 'admin-button admin-button--quiet';
          exportButton.dataset.action = 'export-report';
          exportButton.textContent = 'Unduh CSV ringkasan';
          intro.appendChild(exportButton);
        }
      }
    }
    return html;
  }

  function valuesFromForm(form) {
    return Object.fromEntries(Array.from(form.elements || [])
      .filter((element) => element.name)
      .map((element) => [element.name, element.value]));
  }

  function bindMemberPhotoPreview(input, preview, form, modal) {
    if (!input?.addEventListener || !preview || !form?.addEventListener) return;
    memberPhotoPreviewBindings.get(form)?.();

    let activeUrl = '';
    const clearPreview = () => {
      if (activeUrl) root.URL.revokeObjectURL(activeUrl);
      activeUrl = '';
      preview.removeAttribute?.('src');
      preview.hidden = true;
    };
    const handleChange = () => {
      clearPreview();
      const file = input.files?.[0];
      if (!file || typeof file.type !== 'string' || !file.type.startsWith('image/')) return;
      activeUrl = root.URL.createObjectURL(file);
      preview.src = activeUrl;
      preview.hidden = false;
    };
    const cleanup = () => {
      clearPreview();
      input.removeEventListener?.('change', handleChange);
      form.removeEventListener?.('reset', clearPreview);
      modal?.removeEventListener?.('hidden.bs.modal', clearPreview);
      if (modal && memberPhotoPreviewClearers.get(modal) === clearPreview) {
        memberPhotoPreviewClearers.delete(modal);
      }
      if (memberPhotoPreviewBindings.get(form) === cleanup) memberPhotoPreviewBindings.delete(form);
    };

    input.addEventListener('change', handleChange);
    form.addEventListener('reset', clearPreview);
    modal?.addEventListener?.('hidden.bs.modal', clearPreview);
    if (modal) memberPhotoPreviewClearers.set(modal, clearPreview);
    memberPhotoPreviewBindings.set(form, cleanup);
  }

  async function decodeMemberProfileImage(file) {
    if (typeof root.createImageBitmap === 'function') {
      try {
        const bitmap = await root.createImageBitmap(file);
        if (bitmap?.width && bitmap?.height) {
          return {
            image: bitmap,
            width: bitmap.width,
            height: bitmap.height,
            release: () => bitmap.close?.(),
          };
        }
        bitmap?.close?.();
      } catch {}
    }

    if (typeof root.Image !== 'function' || typeof root.URL?.createObjectURL !== 'function') {
      throw new Error('Foto profil tidak dapat dibaca sebagai gambar. Pilih gambar lain.');
    }
    const url = root.URL.createObjectURL(file);
    const image = new root.Image();
    try {
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = url;
      });
    } catch {
      root.URL.revokeObjectURL(url);
      throw new Error('Foto profil tidak dapat dibaca sebagai gambar. Pilih gambar lain.');
    }
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) {
      root.URL.revokeObjectURL(url);
      throw new Error('Foto profil tidak dapat dibaca sebagai gambar. Pilih gambar lain.');
    }
    return { image, width, height, release: () => root.URL.revokeObjectURL(url) };
  }

  async function convertMemberProfileImage(file) {
    if (!file || typeof file.type !== 'string' || !file.type.startsWith('image/')) {
      throw new Error('Pilih file gambar yang didukung untuk foto profil.');
    }
    const decoded = await decodeMemberProfileImage(file);
    const { image, width, height, release } = decoded;
    try {
      const canvas = typeof root.OffscreenCanvas === 'function'
        ? new root.OffscreenCanvas(width, height)
        : root.document?.createElement?.('canvas');
      if (!canvas) throw new Error('WebP tidak tersedia di browser ini. Lanjutkan tanpa foto profil.');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext?.('2d');
      if (!context) throw new Error('WebP tidak tersedia di browser ini. Lanjutkan tanpa foto profil.');
      try {
        context.drawImage(image, 0, 0, width, height);
      } catch {
        throw new Error('Foto profil tidak dapat diproses. Pilih gambar lain.');
      }

      let blob;
      try {
        if (typeof canvas.convertToBlob === 'function') {
          blob = await canvas.convertToBlob({ type: 'image/webp' });
        } else if (typeof canvas.toBlob === 'function') {
          blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp'));
        }
      } catch {
        throw new Error('WebP tidak tersedia di browser ini. Lanjutkan tanpa foto profil.');
      }
      if (blob?.type !== 'image/webp') {
        throw new Error('WebP tidak tersedia di browser ini. Lanjutkan tanpa foto profil.');
      }
      return blob;
    } finally {
      release();
    }
  }

  function setNotice(container, message, isError = false) {
    const notice = container?.querySelector?.('[data-admin-notice]');
    if (notice) {
      notice.textContent = message;
      notice.classList?.toggle?.('admin-notice--error', Boolean(isError));
    }
  }

  async function deleteRejectedProductProof(orderId, path, dataAccess = adminDataAccess()) {
    if (!path) throw new Error('Path bukti pesanan tidak tersedia.');
    unwrapAdminResult(await dataAccess.removePaymentProof(path));
    return unwrapAdminResult(await dataAccess.clearRejectedOrderProof(orderId));
  }

  async function openPaymentProof(path, dataAccess = adminDataAccess(), doc = root.document) {
    if (!path) throw new Error('Path bukti pembayaran tidak tersedia.');
    const result = unwrapAdminResult(await dataAccess.createPaymentProofUrl(path));
    if (!result?.url) throw new Error('URL bukti pembayaran tidak tersedia.');
    if (!doc?.createElement) throw new Error('Jendela bukti pembayaran tidak tersedia.');
    const link = doc.createElement('a');
    link.href = result.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.click();
    return result.url;
  }

  function unwrapAdminResult(result) {
    if (!result) throw new Error('Supabase tidak mengembalikan hasil operasi.');
    if (result.error) throw result.error;
    return result.data;
  }

  function adminDataAccess() {
    if (!root.MaxGymData) throw new Error('Layanan Supabase belum tersedia.');
    return root.MaxGymData;
  }

  async function saveAdminRecord(moduleId, values) {
    const dataAccess = adminDataAccess();
    const id = values.id || null;
    const save = (table, payload, idColumn = 'id') => id
      ? dataAccess.updateAdminRecord(table, id, payload, idColumn)
      : dataAccess.insertAdminRecord(table, payload);
    if (moduleId === 'settings') {
      return unwrapAdminResult(await dataAccess.saveGymSettings(values));
    }
    if (moduleId === 'members') {
      return unwrapAdminResult(await dataAccess.updateAdminMember({
        memberId: id,
        full_name: values.nama_lengkap,
        email: values.email,
        phone: values.no_telepon,
        birth_date: values.tanggal_lahir,
        birth_place: values.tempat_lahir,
        gender: values.jenis_kelamin,
        address: values.alamat,
        join_date: values.joinDate,
        expiration_date: values.expirationDate,
      }));
    }
    if (moduleId === 'staff') {
      const payload = {
        id,
        full_name: values.name,
        email: values.email,
        role: values.role,
        status: values.status,
        password: values.password || undefined,
      };
      return unwrapAdminResult(await dataAccess.saveStaffAccount(payload));
    }
    if (moduleId === 'products' && values.productType === 'service') {
      const name = String(values.name || '').trim();
      const price = Number(values.price);
      const durationValue = Number(values.durationValue);
      const gymBonusMonths = Number(values.gymBonusMonths);
      if (!name || !Number.isFinite(price) || price < 0
        || !Number.isInteger(durationValue) || durationValue < 1
        || !Number.isInteger(gymBonusMonths) || gymBonusMonths < 0
        || !['gym_activation', 'gym_extension', 'pt', 'daily_non_member'].includes(values.kind)
        || !['days', 'months'].includes(values.durationUnit)) {
        throw new Error('Lengkapi nama, harga, durasi, dan bonus layanan dengan nilai yang valid.');
      }
      if (values.kind !== 'pt' && gymBonusMonths > 0) {
        throw new Error('Bonus masa Gym hanya dapat diisi untuk layanan Personal Trainer.');
      }
      const input = {
        name,
        kind: values.kind,
        description: String(values.description || '').trim(),
        memberEffect: String(values.memberEffect || '').trim(),
        price,
        durationValue,
        durationUnit: values.durationUnit,
        gymBonusMonths,
        isActive: values.status === 'Aktif',
      };
      return unwrapAdminResult(await (id
        ? dataAccess.updateServiceProduct(id, input)
        : dataAccess.createServiceProduct(input)));
    }

    const tables = {
      employees: ['employees', {
        nip: values.nip,
        full_name: values.name,
        job_title: values.title,
        gender: values.gender || '',
        phone: values.phone || '',
        status: currentAdminData.employees.find((employee) => String(employee.id) === String(id))?.status || 'Aktif',
      }],
      products: ['products', {
        name: values.name,
        category: values.category,
        unit_price: Number(values.price),
        stock: Number(values.stock),
        status: values.status,
      }],
      expenses: ['expenses', {
        expense_date: values.date,
        category: values.category,
        description: values.description,
        amount: Number(values.amount),
        payment_method: String(values.method).toLowerCase(),
      }],
      payroll: ['payroll', {
        employee_id: values.employeeId,
        period: `${values.period}-01`,
        base_amount: Number(values.base),
        bonus_amount: Number(values.bonus || 0),
        status: values.status,
        paid_at: values.status === 'Dibayar' ? new Date().toISOString() : null,
      }],
    };
    const mapping = tables[moduleId];
    if (!mapping) throw new Error('Form admin tidak memiliki pemetaan Supabase.');
    const [table, payload, idColumn] = mapping;
    const needsActor = !id && ['expenses', 'payroll'].includes(table);
    const actorId = adminModalContext?.session?.id_user;
    if (needsActor && !actorId) throw new Error('Sesi petugas tidak ditemukan. Silakan masuk kembali.');
    const valuesToSave = needsActor ? { ...payload, created_by: actorId } : payload;
    return unwrapAdminResult(await save(table, valuesToSave, idColumn || 'id'));
  }

  async function deleteAdminRecord(moduleId, id, record) {
    if (moduleId === 'members') {
      unwrapAdminResult(await adminDataAccess().deleteAdminMember({ memberId: id }));
      return;
    }
    if (moduleId === 'staff') {
      unwrapAdminResult(await adminDataAccess().deleteAdminStaff({
        profileId: record?.id || null,
        staffAccountId: record?.staffAccountId || null,
      }));
      return;
    }
    const tables = {
      employees: 'employees',
      products: 'products',
      expenses: 'expenses',
      payroll: 'payroll',
    };
    const table = tables[moduleId];
    if (!table) throw new Error('Data ini tidak dapat dihapus langsung.');
    unwrapAdminResult(await adminDataAccess().deleteAdminRecord(table, id));
  }

  async function refreshAdminWorkspace(options, session, app, moduleId) {
    const doc = options.document || root.document;
    const activeModule = moduleId || doc.querySelector('[data-admin-module-panel]:not([hidden])')?.dataset.adminModulePanel;
    if (activeModule) setAdminModuleLoading(doc, activeModule, true);
    try {
      await reloadAdminData();
    } catch (error) {
      adminWorkspaceError = error?.message || 'Data admin gagal dimuat dari Supabase.';
      if (activeModule) renderAdminModule(activeModule, { document: doc, role: session?.role });
      if (activeModule) setAdminModuleLoading(doc, activeModule, false);
      throw error;
    }
    populateAdminLookups(doc);
    app?.renderGymFooters?.({ document: doc, settings: currentAdminData.settings });
    if (activeModule) renderAdminModule(activeModule, { document: doc, role: session?.role });
    if (activeModule) setAdminModuleLoading(doc, activeModule, false);
    return currentAdminData;
  }

  function populateAdminLookups(doc) {
    const employeeSelect = doc?.querySelector?.('[data-employee-attendance-select]');
    if (employeeSelect) {
      employeeSelect.innerHTML = currentAdminData.employees.map((employee) =>
        `<option value="${escapeHTML(employee.id)}">${escapeHTML(employee.name)} · ${escapeHTML(employee.title || 'Jabatan belum dicatat')}</option>`).join('');
    }
    const memberSelect = doc?.querySelector?.('[data-member-attendance-select]');
    if (memberSelect) {
      const members = currentAdminData.users.filter((user) => user.role === 'member' && user.status_akun === 'aktif');
      memberSelect.innerHTML = members.map((member) =>
        `<option value="${escapeHTML(member.id_user)}">${escapeHTML(member.nama_lengkap)} · ${escapeHTML(member.id_user)} · ${escapeHTML(member.no_telepon || 'Tanpa telepon')}</option>`).join('');
    }
  }

  function adminDateFilterMarkup() {
    return `<div class="admin-period-filter"><label class="admin-field"><span>Jenis periode</span><select class="form-select" data-admin-date-type><option value="daily">Harian</option><option value="weekly">Mingguan</option><option value="monthly">Bulanan</option></select></label><label class="admin-field"><span>Tanggal/Minggu/Bulan</span><input class="form-control" type="date" data-admin-date-value></label></div>`;
  }

  function adminDateMatches(value, type, selected) {
    if (!selected) return true;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(value || '').slice(0, 10))
      ? String(value).slice(0, 10)
      : reportBusinessDate(value);
    if (!date) return false;
    if (type === 'monthly') return date.slice(0, 7) === String(selected).slice(0, 7);
    if (type === 'weekly') {
      const anchor = new Date(`${String(selected).slice(0, 10)}T00:00:00Z`);
      if (Number.isNaN(anchor.getTime())) return true;
      const mondayOffset = (anchor.getUTCDay() + 6) % 7;
      const start = new Date(anchor.getTime() - mondayOffset * 86400000).toISOString().slice(0, 10);
      const end = new Date(anchor.getTime() + (6 - mondayOffset) * 86400000).toISOString().slice(0, 10);
      return date >= start && date <= end;
    }
    return date === String(selected).slice(0, 10);
  }

  function applyTableFilters(container) {
    const search = container.querySelector('[data-table-search]')?.value?.trim().toLowerCase() || '';
    const transactionDate = container.querySelector('[data-transaction-date-filter]')?.value || '';
    container.querySelectorAll('[data-transaction-row]').forEach((row) => {
      const adminDateType = container.querySelector('[data-admin-date-type]')?.value || 'daily';
      const adminDateValue = container.querySelector('[data-admin-date-value]')?.value || '';
      const matchesDate = adminDateMatches(row.dataset.transactionDate, adminDateType, adminDateValue);
      const matchesSearch = !search || String(row.dataset.search || row.textContent).toLowerCase().includes(search);
      row.hidden = !(matchesDate && matchesSearch);
    });
    const adminDateType = container.querySelector('[data-admin-date-type]')?.value || 'daily';
    const adminDateValue = container.querySelector('[data-admin-date-value]')?.value || '';
    container.querySelectorAll('[data-record-row]').forEach((row) => {
      const matchesSearch = !search || String(row.dataset.search || row.textContent).toLowerCase().includes(search);
      const matchesDate = !row.dataset.adminRowDate || adminDateMatches(row.dataset.adminRowDate, adminDateType, adminDateValue);
      row.hidden = !(matchesSearch && matchesDate);
    });
    const date = container.querySelector('[data-admin-date-value]')?.value || container.querySelector('[data-attendance-date]')?.value || '';
    const status = container.querySelector('[data-attendance-status]')?.value || '';
    const memberSearch = container.querySelector('[data-member-attendance-search]')?.value?.trim().toLowerCase() || '';
    container.querySelectorAll('[data-attendance-row]').forEach((row) => {
      const matchesDate = !date || adminDateMatches(row.dataset.date, container.querySelector('[data-admin-date-type]')?.value || 'daily', date);
      const matchesStatus = !status || row.dataset.status === status || row.textContent.includes(status);
      const matchesName = !memberSearch || String(row.dataset.search || '').includes(memberSearch);
      row.hidden = !(matchesDate && matchesStatus && matchesName);
    });
  }

  function persistAdminAttendance(storage, attendance) {
    writeAdminValue(storage, 'admin_employee_attendance', attendance);
  }

  function bindAdminContent(options, app, session, storage, main) {
    if (!main?.addEventListener || main.dataset.adminBound === 'true') return;
    main.dataset.adminBound = 'true';
    const pendingAdminSubmissions = new WeakSet();
    const pendingFilterTimers = new WeakMap();
    let pendingMemberImportRows = [];
    let pendingMemberImportErrors = [];
    const doc = options.document || root.document;
    const createMemberForm = doc.querySelector('#create-member-form');
    bindMemberPhotoPreview(
      doc.querySelector('#create-member-profile-image'),
      doc.querySelector('#create-member-profile-image-preview'),
      createMemberForm,
      doc.querySelector('#create-member-modal'),
    );
    if (createMemberForm && createMemberForm.dataset.adminCreateBound !== 'true') {
      createMemberForm.dataset.adminCreateBound = 'true';
      createMemberForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!canAccessAdminModule(normalizeAdminRole(session?.role), 'members')) return;
        if (pendingAdminSubmissions.has(createMemberForm)) return;
        pendingAdminSubmissions.add(createMemberForm);
        const message = (options.document || root.document).querySelector('#create-member-message');
        createMemberForm.setAttribute?.('aria-busy', 'true');
        try {
          const data = valuesFromForm(createMemberForm);
          const profileImageFile = createMemberForm.querySelector?.('[name="profile_image"]')?.files?.[0] || null;
          delete data.profile_image;
          if (message) {
            message.className = 'form-message';
            message.textContent = profileImageFile ? 'Mengubah foto profil dan menyimpan member...' : 'Menyimpan member...';
          }
          const profileImage = profileImageFile ? await convertMemberProfileImage(profileImageFile) : null;
          const createdMember = unwrapAdminResult(await adminDataAccess().createAdminMember(data));
          let profileImageError = null;
          if (profileImage) {
            try {
              const memberId = String(createdMember?.id || '');
              if (!memberId) throw new Error('ID member tidak tersedia untuk menyimpan foto profil.');
              const uploadedImage = unwrapAdminResult(
                await adminDataAccess().uploadMemberProfileImage(memberId, profileImage),
              );
              if (!uploadedImage?.path) throw new Error('Path foto profil tidak diterima setelah unggah.');
              unwrapAdminResult(
                await adminDataAccess().updateAdminMemberProfileImage(memberId, uploadedImage.path),
              );
            } catch (error) {
              profileImageError = error;
            }
          }
          await renderActive('members');
          let qrRecord = null;
          let qrError = null;
          try {
            const source = getQrSourceRecords('member', currentAdminData)
              .find((record) => record.recordId === String(createdMember?.id || ''));
            if (!source) throw new Error('Data member tersimpan, tetapi identitas QR tidak ditemukan.');
            qrRecord = await ensureQrRecord('member', source, session);
          } catch (error) {
            qrError = error;
          }
          createMemberForm.reset();
          if (message) { message.className = 'form-message'; message.textContent = ''; }
          (options.document || root.document).querySelector('#create-member-modal [data-bs-dismiss="modal"]')?.click();
          const notice = (options.document || root.document).querySelector('#admin-global-notice');
          if (notice) {
            notice.hidden = false;
            notice.className = qrError || profileImageError
              ? 'admin-notice admin-notice--error'
              : 'admin-notice alert alert-success';
            notice.textContent = profileImageError
              ? `Member berhasil didaftarkan, tetapi foto profil tidak tersimpan: ${profileImageError.message}${qrError ? ` QR otomatis gagal dibuat: ${qrError.message}` : ''}`
              : qrError
                ? `Member berhasil didaftarkan, tetapi QR otomatis gagal dibuat: ${qrError.message}`
                : 'Member berhasil didaftarkan.';
          }
          if (qrRecord) {
            try {
              const trigger = Array.from((options.document || root.document).querySelectorAll('[data-action="show-qr-record"]'))
                .find((button) => button.dataset.module === 'members' && button.dataset.id === qrRecord.recordId);
              openQrViewerModal(qrRecord, { document: options.document || root.document, role: session?.role, moduleId: 'members', trigger });
            } catch (error) {
              if (notice) {
                notice.className = 'admin-notice admin-notice--error';
                notice.textContent = profileImageError
                  ? `Member berhasil didaftarkan, tetapi foto profil tidak tersimpan: ${profileImageError.message} QR tidak dapat ditampilkan: ${error.message}`
                  : `Member berhasil didaftarkan, tetapi QR tidak dapat ditampilkan: ${error.message}`;
              }
            }
          }
        } catch (error) {
          if (message) { message.className = 'form-message alert alert-danger'; message.textContent = error.message; }
        } finally {
          pendingAdminSubmissions.delete(createMemberForm);
          createMemberForm.removeAttribute?.('aria-busy');
        }
      });
    }
    populateAdminLookups(doc);
    const employeeForm = doc.querySelector('#employee-attendance-form');
    if (employeeForm && employeeForm.dataset.adminBound !== 'true') {
      employeeForm.dataset.adminBound = 'true';
      employeeForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!canAccessAdminModule(normalizeAdminRole(session?.role), 'employee-attendance')) return;
        const values = valuesFromForm(employeeForm);
        try {
          const dataAccess = adminDataAccess();
          const result = values.id
            ? await dataAccess.updateManualAttendance({ attendanceId: values.id, category: 'pegawai', status: values.status === 'Alfa' ? 'Alpa' : values.status })
            : await dataAccess.recordManualAttendance({ category: 'pegawai', recordId: values.employeeId, status: values.status === 'Alfa' ? 'Alpa' : values.status });
          unwrapAdminResult(result);
          employeeForm.reset();
          employeeForm.elements.namedItem('id').value = '';
          doc.querySelector('#employee-attendance-modal-title').textContent = 'Tambah Absen Pegawai';
          closeAdminModal();
          await renderActive('employee-attendance');
        } catch (error) { setNotice(doc.querySelector('#employee-attendance-modal'), error.message); }
      });
    }
    const memberForm = doc.querySelector('#member-attendance-form');
    if (memberForm && memberForm.dataset.adminBound !== 'true') {
      memberForm.dataset.adminBound = 'true';
      memberForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!canAccessAdminModule(normalizeAdminRole(session?.role), 'member-attendance')) return;
        const values = valuesFromForm(memberForm);
        try {
          const dataAccess = adminDataAccess();
          const result = values.id
            ? await dataAccess.updateManualAttendance({ attendanceId: values.id, category: 'member', status: values.status === 'Alfa' ? 'Alpa' : values.status })
            : await dataAccess.recordManualAttendance({ category: 'member', recordId: values.memberId, status: values.status === 'Alfa' ? 'Alpa' : (values.status || 'Hadir') });
          unwrapAdminResult(result);
          memberForm.reset();
          memberForm.elements.namedItem('id').value = '';
          doc.querySelector('#member-attendance-modal-title').textContent = 'Tambah Absen Member';
          closeAdminModal();
          await renderActive('member-attendance');
        } catch (error) { setNotice(doc.querySelector('#member-attendance-modal'), error.message); }
      });
    }

    const renderActive = (moduleId) => refreshAdminWorkspace(options, session, app, moduleId);
    const handleAttendanceScan = (container, payload, scanOptions = {}) => recordAttendanceScan(
      container,
      payload,
      {
        ...scanOptions,
        refresh: () => renderActive('scanner'),
        document: doc,
      },
    );
    const clearPendingMemberImport = () => {
      pendingMemberImportRows.forEach((row) => { row.password = ''; });
      pendingMemberImportRows = [];
      pendingMemberImportErrors = [];
    };

    main.addEventListener('input', (event) => {
      const container = event.target.closest?.('[data-admin-content]');
      if (container && event.target.dataset?.cashierPaid !== undefined) {
        cashierPaidAmount = Math.max(0, Number(event.target.value) || 0);
        const total = cashierCart.reduce((sum, item) => sum + item.price * item.quantity, 0);
        const change = container.querySelector('[data-cashier-change]');
        if (change) change.textContent = formatMoney(Math.max(0, cashierPaidAmount - total));
        return;
      }
      if (container && event.target.matches?.('[data-table-search], [data-member-attendance-search], [data-transaction-date-filter], [data-admin-date-type], [data-admin-date-value]')) {
        const previousTimer = pendingFilterTimers.get(container);
        if (previousTimer) (root.clearTimeout || clearTimeout)(previousTimer);
        pendingFilterTimers.set(container, (root.setTimeout || setTimeout)(() => applyTableFilters(container), 150));
      }
    });
    main.addEventListener('change', async (event) => {
      const container = event.target.closest?.('[data-admin-content]');
      if (!container) return;
      if (event.target.matches?.('[data-scanner-mirror]')) {
        container.querySelector('#admin-scanner-camera')?.classList.toggle('is-mirrored', Boolean(event.target.checked));
        return;
      }
      if (event.target.matches?.('[data-cashier-member]')) {
        cashierMemberId = event.target.value || '';
        return;
      }
      if (event.target.matches?.('[data-cashier-method]')) {
        cashierPaymentMethod = event.target.value || 'tunai';
        return;
      }
      if (event.target.matches?.('[data-cashier-paid]')) {
        cashierPaidAmount = Math.max(0, Number(event.target.value) || 0);
        const total = cashierCart.reduce((sum, item) => sum + item.price * item.quantity, 0);
        const change = container.querySelector('[data-cashier-change]');
        if (change) change.textContent = formatMoney(Math.max(0, cashierPaidAmount - total));
        return;
      }
      if (event.target.matches?.('[data-member-import-file]')) {
        clearPendingMemberImport();
        const preview = container.querySelector('[data-member-import-preview]');
        const results = container.querySelector('[data-member-import-results]');
        const submitButton = container.querySelector('[data-member-import-submit]');
        if (preview) { preview.hidden = true; preview.innerHTML = ''; }
        if (results) {
          results.className = 'admin-member-import__results';
          results.setAttribute?.('role', 'status');
          results.textContent = '';
        }
        if (submitButton) submitButton.disabled = true;
        const file = event.target.files?.[0];
        if (!file) return;
        try {
          const parser = root.MaxGymMemberImport?.parseMemberCsv;
          if (typeof parser !== 'function') throw new Error('Parser CSV tidak tersedia. Muat ulang halaman admin.');
          if (typeof file.text !== 'function') throw new Error('File CSV tidak dapat dibaca di browser ini.');
          const parsed = parser(await file.text());
          pendingMemberImportRows = parsed.rows;
          pendingMemberImportErrors = parsed.errors;
          if (preview) {
            preview.innerHTML = memberImportPreviewMarkup(parsed);
            preview.hidden = false;
          }
          if (submitButton) {
            submitButton.disabled = parsed.rows.length === 0;
            submitButton.textContent = parsed.rows.length
              ? `Impor ${parsed.rows.length} baris valid`
              : 'Impor baris valid';
          }
        } catch (error) {
          if (results) {
            results.className = 'admin-member-import__results admin-notice admin-notice--error';
            results.setAttribute?.('role', 'alert');
            results.textContent = error.message || 'File CSV tidak dapat dibaca.';
          }
        }
        return;
      }
      if (event.target.matches?.('[data-scanner-image]')) {
        if (!canAccessAdminModule(normalizeAdminRole(session?.role), 'scanner')) return;
        await decodeAttendanceImage(event.target.files?.[0], container, handleAttendanceScan);
        event.target.value = '';
        return;
      }
      if (event.target.matches?.('[data-admin-date-type]')) {
        const dateInput = container.querySelector('[data-admin-date-value]');
        if (dateInput) {
          dateInput.type = event.target.value === 'monthly' ? 'month' : 'date';
          dateInput.value = '';
        }
        applyTableFilters(container);
      } else if (event.target.matches?.('[data-attendance-date], [data-attendance-status], [data-transaction-date-filter], [data-admin-date-value]')) applyTableFilters(container);
    });
    main.addEventListener('submit', async (event) => {
      const memberImportForm = event.target.closest?.('[data-member-import-form]');
      if (memberImportForm?.matches?.('[data-member-import-form]')) {
        event.preventDefault();
        if (!['kasir', 'super_admin'].includes(normalizeAdminRole(session?.role))) return;
        if (pendingAdminSubmissions.has(memberImportForm)) return;
        const container = memberImportForm.closest('[data-admin-content]');
        const results = container?.querySelector('[data-member-import-results]');
        if (!pendingMemberImportRows.length) {
          if (results) {
            results.className = 'admin-member-import__results admin-notice admin-notice--error';
            results.setAttribute?.('role', 'alert');
            results.textContent = 'Pilih file CSV dengan minimal satu baris valid sebelum mengimpor.';
          }
          return;
        }

        pendingAdminSubmissions.add(memberImportForm);
        memberImportForm.setAttribute?.('aria-busy', 'true');
        const importRows = pendingMemberImportRows.map((row) => ({ ...row }));
        const submitButton = memberImportForm.querySelector?.('[data-member-import-submit]');
        const cancelButton = memberImportForm.querySelector?.('[data-action="cancel-member-import"]');
        const fileInput = memberImportForm.querySelector?.('[data-member-import-file]');
        if (submitButton) {
          submitButton.disabled = true;
          submitButton.textContent = 'Mengimpor...';
        }
        if (cancelButton) cancelButton.disabled = true;
        if (fileInput) fileInput.disabled = true;
        if (results) {
          results.className = 'admin-member-import__results';
          results.setAttribute?.('role', 'status');
          results.textContent = 'Mengimpor member dan menyiapkan QR. Jangan tutup halaman sampai proses selesai.';
        }
        try {
          const outcomes = unwrapAdminResult(await adminDataAccess().importMembers(importRows));
          if (!Array.isArray(outcomes)) throw new Error('API impor tidak mengembalikan hasil per baris.');
          const rowByNumber = new Map(importRows.map((row) => [row.rowNumber, row]));
          for (const outcome of outcomes) {
            if (outcome.status !== 'success') continue;
            const row = rowByNumber.get(outcome.rowNumber);
            try {
              await ensureQrRecord('member', {
                recordId: String(outcome.memberId || ''),
                name: row?.nama_lengkap || 'Member',
              }, session);
            } catch (error) {
              outcome.qrError = error.message || 'QR tidak dapat dibuat.';
            }
          }

          const finalResults = [
            ...pendingMemberImportErrors.map((error) => ({ ...error, status: 'failed' })),
            ...outcomes,
          ];
          try {
            await renderActive('members');
          } catch (error) {
            const memberContent = doc.querySelector('[data-admin-module-panel="members"] [data-admin-content]');
            setNotice(memberContent, `Impor selesai, tetapi daftar member gagal dimuat ulang: ${error.message}`);
          }
          const refreshedResults = doc.querySelector('[data-admin-module-panel="members"] [data-admin-content] [data-member-import-results]');
          if (refreshedResults) {
            refreshedResults.className = 'admin-member-import__results';
            refreshedResults.setAttribute?.('role', 'status');
            refreshedResults.innerHTML = memberImportResultsMarkup(finalResults);
          }
        } catch (error) {
          const currentResults = doc.querySelector('[data-admin-module-panel="members"] [data-admin-content] [data-member-import-results]');
          if (currentResults) {
            currentResults.className = 'admin-member-import__results admin-notice admin-notice--error';
            currentResults.setAttribute?.('role', 'alert');
            currentResults.textContent = `Impor tidak memperoleh hasil: ${error.message} Periksa daftar member sebelum mengulang.`;
          }
        } finally {
          importRows.forEach((row) => { row.password = ''; });
          clearPendingMemberImport();
          if (fileInput) fileInput.value = '';
          if (fileInput) fileInput.disabled = false;
          memberImportForm.removeAttribute?.('aria-busy');
          pendingAdminSubmissions.delete(memberImportForm);
        }
        return;
      }
      const scannerForm = event.target.closest?.('[data-scanner-payload-form]');
      if (scannerForm?.matches?.('[data-scanner-payload-form]')) {
        event.preventDefault();
        if (!canAccessAdminModule(normalizeAdminRole(session?.role), 'scanner')) return;
        const container = scannerForm.closest('[data-admin-content]');
        const input = scannerForm.elements.namedItem('payload');
        const payload = input.value;
        input.value = '';
        await handleAttendanceScan(container, payload);
        const currentInput = container.querySelector('[data-scanner-hid-input]') || input;
        currentInput.value = '';
        currentInput.focus();
        return;
      }
      const form = event.target.closest?.('[data-admin-form]');
      if (!form) return;
      event.preventDefault();
      const moduleId = form.dataset.adminForm;
      if (moduleId && !canAccessAdminModule(normalizeAdminRole(session?.role), moduleId)) return;
      const values = valuesFromForm(form);
      if (moduleId === 'members' && !values.id) return;
      const memberProfileImageFile = moduleId === 'members'
        ? form.querySelector?.('[name="profile_image"]')?.files?.[0] || null
        : null;
      delete values.profile_image;
      if (pendingAdminSubmissions.has(form)) return;
      pendingAdminSubmissions.add(form);
      const submitButton = form.querySelector?.('button[type="submit"], input[type="submit"]');
      const previousButtonText = submitButton?.textContent;
      const previousButtonDisabled = submitButton?.disabled;
      form.setAttribute?.('aria-busy', 'true');
      if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = 'Menyimpan...';
      }
      try {
        let memberProfileImage = null;
        if (memberProfileImageFile) {
          try {
            memberProfileImage = await convertMemberProfileImage(memberProfileImageFile);
          } catch (error) {
            setNotice(form.closest('[data-admin-content]') || form.closest('#admin-record-modal'), error.message || 'Foto profil tidak dapat diproses.');
            throw error;
          }
        }
        const savedRecord = await saveAdminRecord(moduleId, values);
        let memberProfileImageError = null;
        if (memberProfileImage) {
          try {
            const existingMember = moduleId === 'members'
              ? currentAdminData.users.find((user) => user.role === 'member' && String(user.id_user) === String(values.id))
              : null;
            const existingPath = existingMember?.profileImagePath || null;
            const existingFixedMemberId = typeof existingPath === 'string'
              ? existingPath.match(/^(.+)\/profile\.webp$/)?.[1] || null
              : null;
            const memberId = String(
              existingMember?.memberId
              || existingFixedMemberId
              || savedRecord?.id
              || values.id
              || '',
            );
            if (!memberId) throw new Error('ID member tidak tersedia untuk menyimpan foto profil.');
            const uploadedImage = unwrapAdminResult(
              await adminDataAccess().uploadMemberProfileImage(memberId, memberProfileImage),
            );
            if (!uploadedImage?.path) throw new Error('Path foto profil tidak diterima setelah unggah.');
            if (existingPath !== `${memberId}/profile.webp`) {
              unwrapAdminResult(
                await adminDataAccess().updateAdminMemberProfileImage(memberId, uploadedImage.path),
              );
            }
          } catch (error) {
            memberProfileImageError = error;
          }
        }
        closeAdminModal();
        await renderActive(moduleId);
        const noticeContainer = (options.document || root.document)
          .querySelector(`[data-admin-module-panel="${moduleId}"] [data-admin-content]`);
        const resultNoticeContainer = noticeContainer || form.closest?.('#admin-record-modal');
        if (memberProfileImageError) {
          setNotice(resultNoticeContainer, `Perubahan member berhasil disimpan, tetapi foto profil tidak tersimpan: ${memberProfileImageError.message}`);
        } else {
          setNotice(resultNoticeContainer, 'Perubahan berhasil disimpan.');
        }
        if (!values.id && (moduleId === 'employees' || moduleId === 'staff')) {
          try {
            const category = moduleId === 'employees' ? 'pegawai' : 'penjaga';
            const source = moduleId === 'employees'
              ? getQrSourceRecords(category, currentAdminData).find((record) => record.recordId === String(savedRecord?.id || ''))
              : getQrSourceRecords(category, currentAdminData).find((record) =>
                String(currentAdminData.staff.find((staff) => String(staff.id) === String(savedRecord?.id))?.staffAccountId || '') === record.recordId);
            if (!source) throw new Error('Data tersimpan, tetapi identitas QR tidak ditemukan.');
            const qrRecord = await ensureQrRecord(category, source, session);
            const trigger = Array.from((options.document || root.document).querySelectorAll('[data-action="show-qr-record"]'))
              .find((button) => button.dataset.module === moduleId && button.dataset.id === String(savedRecord?.id || ''));
            openQrViewerModal(qrRecord, { document: options.document || root.document, role: session?.role, moduleId, trigger });
          } catch (error) {
            setNotice(noticeContainer, `Data berhasil disimpan, tetapi QR otomatis gagal dibuat atau ditampilkan: ${error.message}`);
          }
        }
      } catch (error) {
        setNotice(form.closest('[data-admin-content]') || form.closest('#admin-record-modal'), error.message || 'Perubahan gagal disimpan.', true);
      } finally {
        pendingAdminSubmissions.delete(form);
        form.removeAttribute?.('aria-busy');
        if (submitButton) {
          submitButton.disabled = previousButtonDisabled;
          submitButton.textContent = previousButtonText;
        }
      }
    });

    main.addEventListener('click', async (event) => {
      const doc = options.document || root.document;
      const target = event.target.closest?.('[data-action], [data-go-module]')
        || event.target.closest?.('[data-cashier-filter]');
      if (!target) return;
      const moduleId = target.dataset.module || target.dataset.goModule || main.querySelector('[data-admin-module-panel]:not([hidden])')?.dataset.adminModulePanel;
      if (moduleId && !canAccessAdminModule(normalizeAdminRole(session?.role), moduleId)) return;
      const currentContainer = target.closest('[data-admin-content]');
      if (target.matches?.('[data-cashier-filter]')) {
        cashierFilter = target.dataset.cashierFilter;
        await renderActive('cashier');
        return;
      }
      if (target.dataset.goModule) {
        const button = (options.document || root.document).querySelector(`[data-admin-module="${target.dataset.goModule}"]`);
        button?.click();
        return;
      }
      const action = target.dataset.action;
      const id = target.dataset.id;
      if (moduleId !== 'scanner') void stopActiveAttendanceCamera();
      if (action === 'cancel-member-import') {
        clearPendingMemberImport();
        const fileInput = currentContainer?.querySelector('[data-member-import-file]');
        const preview = currentContainer?.querySelector('[data-member-import-preview]');
        const results = currentContainer?.querySelector('[data-member-import-results]');
        const submitButton = currentContainer?.querySelector('[data-member-import-submit]');
        if (fileInput) fileInput.value = '';
        if (preview) { preview.innerHTML = ''; preview.hidden = true; }
        if (results) {
          results.className = 'admin-member-import__results';
          results.setAttribute?.('role', 'status');
          results.textContent = '';
        }
        if (submitButton) { submitButton.disabled = true; submitButton.textContent = 'Impor baris valid'; }
      } else if (action === 'scanner-enumerate') {
        void enumerateAttendanceCameras(currentContainer);
      } else if (action === 'scanner-start') {
        void startAttendanceCamera(currentContainer, handleAttendanceScan);
      } else if (action === 'scanner-stop') {
        void stopActiveAttendanceCamera().then(() => {
          currentContainer.querySelector('[data-action="scanner-stop"]').disabled = true;
          currentContainer.querySelector('[data-action="scanner-start"]').disabled = !currentContainer.querySelector('[data-scanner-camera-select]').value;
          setScannerFeedback(currentContainer, 'Kamera dihentikan. Identitas terakhir tetap ditampilkan.');
        });
      } else if (action === 'open-admin-modal') {
        if (adminModalContext) adminModalContext.trigger = target;
        openAdminModal(target.dataset.module);
      } else if (action === 'show-qr-record') {
        try {
          assertQrModuleAccess(session?.role);
          const recordModule = target.dataset.module;
          const category = recordModule === 'employees' ? 'pegawai'
            : recordModule === 'members' ? 'member'
              : recordModule === 'staff' ? 'penjaga' : '';
          if (!category) throw new Error('Kategori identitas QR tidak valid.');
          const source = getQrSourceRecords(category, currentAdminData).find((record) =>
            recordModule === 'staff'
              ? String(currentAdminData.staff.find((staff) => String(staff.id) === String(id))?.staffAccountId || '') === record.recordId
              : record.recordId === String(id));
          if (!source) throw new Error('Data identitas tidak ditemukan atau sudah dihapus.');
          const qrRecord = await ensureQrRecord(category, source, session);
          if (recordModule === 'members') target.textContent = 'Tampilkan QR';
          openQrViewerModal(qrRecord, { document: options.document || root.document, role: session?.role, moduleId: recordModule, trigger: target });
        } catch (error) {
          setNotice(currentContainer, error.message || 'QR tidak dapat ditampilkan.');
        }
      } else if (action === 'confirm-delete') {
        const actionToRun = pendingDeleteAction;
        pendingDeleteAction = null;
        root.bootstrap?.Modal?.getInstance(doc.querySelector('#admin-delete-confirm-modal'))?.hide?.();
        if (typeof actionToRun === 'function') await actionToRun();
      } else if (action === 'delete-transaction') {
        openDeleteConfirmation(
          'Hapus transaksi?',
          'Transaksi dan data terkait akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.',
          async () => {
            try {
              unwrapAdminResult(await adminDataAccess().deleteAdminTransaction(target.dataset.table, id));
              if (target.dataset.secondaryTable && target.dataset.secondaryId) {
                unwrapAdminResult(await adminDataAccess().deleteAdminTransaction(target.dataset.secondaryTable, target.dataset.secondaryId));
              }
              await renderActive('transactions');
            } catch (error) {
              setNotice(currentContainer, error.message || 'Transaksi tidak dapat dihapus.');
            }
          },
          doc,
        );
      } else if (action === 'edit-record' || action === 'delete-record') {
        const config = RECORD_MODULES[target.dataset.module];
        if (!config) return;
        const records = target.dataset.module === 'members' ? currentAdminData.users.filter((user) => user.role === 'member')
          : target.dataset.module === 'employees' ? currentAdminData.employees
            : target.dataset.module === 'products' ? currentAdminData.products
              : target.dataset.module === 'expenses' ? currentAdminData.expenses
                : target.dataset.module === 'payroll' ? currentAdminData.payroll
                  : currentAdminData.staff;
        const idKey = target.dataset.module === 'members' ? 'id_user' : 'id';
        const record = records.find((item) => String(target.dataset.module === 'staff'
          ? item.id || item.staffAccountId : item[idKey]) === String(id));
        if (!record) return;
        if (action === 'edit-record') {
          if (adminModalContext) adminModalContext.trigger = target;
          openAdminModal(target.dataset.module, id);
        } else {
          openDeleteConfirmation(
            'Hapus data?',
            `${record.nama_lengkap || record.name || record.description || 'Data ini'} akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.`,
            async () => {
              try {
                await deleteAdminRecord(target.dataset.module, id, record);
                await renderActive(target.dataset.module);
              } catch (error) { setNotice(currentContainer, error.message || 'Data gagal dihapus.'); }
            },
            doc,
          );
        }
      } else if (action === 'toggle-status-record') {
        const record = target.dataset.module === 'members'
          ? currentAdminData.users.find((user) => user.id_user === id)
          : currentAdminData.staff.find((staff) => staff.id === id);
        if (!record) return;
        try {
          if (target.dataset.module === 'members') {
            unwrapAdminResult(await adminDataAccess().setMemberStatus({
              memberId: id,
              accountStatus: record.status_akun === 'aktif' ? 'nonaktif' : 'aktif',
            }));
          } else {
            unwrapAdminResult(await adminDataAccess().saveStaffAccount({
              id: record.id,
              full_name: record.name,
              email: record.email,
              role: record.role,
              status: record.status === 'Aktif' ? 'Nonaktif' : 'Aktif',
              employee_id: record.employeeId,
            }));
          }
          await renderActive(target.dataset.module);
        } catch (error) { setNotice(currentContainer, error.message || 'Status gagal diperbarui.'); }

      } else if (action === 'open-employee-attendance') {
        if (adminModalContext) adminModalContext.trigger = target;
        openAdminModal('employee-attendance');
      } else if (action === 'open-member-attendance') {
        if (adminModalContext) adminModalContext.trigger = target;
        openAdminModal('member-attendance');
      } else if (action === 'edit-member-attendance' || action === 'delete-member-attendance') {
        const record = currentAdminData.memberAttendance.find((row) => row.id === id);
        if (!record) return;
        if (action === 'delete-member-attendance') {
          openDeleteConfirmation(
            'Hapus absensi member?',
            'Catatan absensi member ini akan dihapus permanen.',
            async () => {
              try {
                unwrapAdminResult(await adminDataAccess().deleteAttendanceRecord({ attendanceId: id, category: 'member' }));
                await renderActive('member-attendance');
              } catch (error) { setNotice(currentContainer, error.message || 'Absensi gagal dihapus.'); }
            },
            doc,
          );
        } else {
          if (adminModalContext) adminModalContext.trigger = target;
          openAdminModal('member-attendance', id);
        }
      } else if (action === 'edit-attendance' || action === 'delete-attendance') {
        const record = currentAdminData.employeeAttendance.find((row) => row.id === id);
        if (!record) return;
        if (action === 'delete-attendance') {
          openDeleteConfirmation(
            'Hapus absensi pegawai?',
            'Catatan absensi pegawai ini akan dihapus permanen.',
            async () => {
              try {
                unwrapAdminResult(await adminDataAccess().deleteAttendanceRecord({ attendanceId: id, category: 'pegawai' }));
                await renderActive('employee-attendance');
              } catch (error) { setNotice(currentContainer, error.message || 'Absensi gagal dihapus.'); }
            },
            doc,
          );
        } else {
          if (adminModalContext) adminModalContext.trigger = target;
          openAdminModal('employee-attendance', id);
        }
      } else if (action === 'approve-transaction' || action === 'reject-transaction') {
        try {
          const transactionId = target.dataset.id;
          unwrapAdminResult(await adminDataAccess().reviewServiceTransaction(
            transactionId,
            action === 'approve-transaction' ? 'approve' : 'reject',
          ));
          await renderActive('transactions');
        } catch (error) { setNotice(currentContainer, error.message); }
      } else if (action === 'view-payment-proof') {
        try {
          await openPaymentProof(target.dataset.path, adminDataAccess(), options.document || root.document);
        } catch (error) {
          setNotice(currentContainer, error.message || 'Bukti pembayaran tidak dapat dibuka.');
        }
      } else if (action === 'approve-product-order' || action === 'reject-product-order') {
        let approvalCompleted = false;
        let receiptFailure = false;
        try {
          const order = currentAdminData.sales.find((sale) => String(sale.id) === String(id));
          if (!order || order.status !== 'menunggu' || order.cashierId) {
            throw new Error('Pesanan tidak tersedia untuk ditinjau.');
          }
          const decision = action === 'approve-product-order' ? 'approve' : 'reject';
          unwrapAdminResult(await adminDataAccess().reviewProductOrder(id, decision));
          approvalCompleted = decision === 'approve';
          if (approvalCompleted) {
            order.status = 'Selesai';
            order.reviewedAt = new Date().toISOString();
          }
          if (approvalCompleted && order.guestOrder) {
            try {
              const delivery = unwrapAdminResult(await adminDataAccess().sendProductReceipt(id));
              order.receiptEmailStatus = delivery?.status || 'sent';
            } catch {
              order.receiptEmailStatus = 'failed';
              receiptFailure = true;
            }
          }
          if (decision === 'reject' && order.receiptPath) {
            await renderActive('transactions');
            await deleteRejectedProductProof(id, order.receiptPath);
          }
          if (receiptFailure) {
            renderAdminModule('transactions', {
              document: options.document || root.document,
              role: session?.role,
              data: currentAdminData,
            });
            setNotice(currentContainer, 'Pesanan telah disetujui, tetapi email struk gagal dikirim. Coba kirim ulang dari baris pesanan.');
            return;
          }
          await renderActive('transactions');
        } catch (error) {
          setNotice(currentContainer, approvalCompleted
            ? receiptFailure
              ? 'Pesanan telah disetujui, tetapi email struk gagal dikirim dan daftar transaksi gagal diperbarui.'
              : 'Pesanan telah disetujui, tetapi daftar transaksi gagal diperbarui.'
            : error.message || 'Pesanan tidak dapat diperbarui.');
        }
      } else if (action === 'retry-product-receipt') {
        const order = currentAdminData.sales.find((sale) => String(sale.id) === String(id));
        if (!order?.guestOrder || order.status !== 'Selesai' || order.receiptEmailStatus !== 'failed') {
          setNotice(currentContainer, 'Struk email ini tidak dapat dikirim ulang.');
          return;
        }
        let receiptError = null;
        try {
          const delivery = unwrapAdminResult(await adminDataAccess().sendProductReceipt(id));
          order.receiptEmailStatus = delivery?.status || 'sent';
        } catch (error) {
          order.receiptEmailStatus = 'failed';
          receiptError = error;
        }
        renderAdminModule('transactions', {
          document: options.document || root.document,
          role: session?.role,
          data: currentAdminData,
        });
        setNotice(currentContainer, receiptError
          ? 'Pesanan tetap disetujui, tetapi email struk belum terkirim. Coba lagi.'
          : 'Struk email berhasil dikirim.');
      } else if (action === 'retry-delete-product-proof') {
        try {
          await deleteRejectedProductProof(id, target.dataset.path);
          await renderActive('transactions');
          const panel = (options.document || root.document)
            .querySelector('[data-admin-module-panel="transactions"] [data-admin-content]');
          setNotice(panel, 'Bukti pesanan yang ditolak berhasil dihapus.');
        } catch (error) {
          setNotice(currentContainer, error.message || 'Bukti pesanan tidak dapat dihapus. Coba lagi.');
        }
      } else if (action === 'cashier-paid-option') {
        const total = cashierCart.reduce((sum, item) => sum + item.price * item.quantity, 0);
        cashierPaidAmount = target.dataset.cashierPaidOption === 'exact'
          ? total
          : Number(target.dataset.cashierPaidOption) || 0;
        renderActive('cashier');
      } else if (action === 'cart-add') {
        const product = currentAdminData.products.find((item) => item.id === id);
        if (!product || product.productType !== 'product' || product.status !== 'Aktif' || Number(product.stock) < 1) return;
        const cartKey = `product:${id}`;
        const inCart = cashierCart.find((item) => item.cartKey === cartKey);
        if (inCart) {
          if (inCart.quantity >= Number(product.stock)) return;
          inCart.quantity += 1;
        } else cashierCart.push({ id, cartKey, kind: 'product', name: product.name, price: Number(product.price), quantity: 1 });
        renderActive('cashier');
      } else if (action === 'service-cart-add') {
        const product = currentAdminData.products.find((item) => String(item.id) === String(id));
        if (!product || product.productType !== 'service' || product.status !== 'Aktif') return;
        const isGymOffer = ['gym_activation', 'gym_extension'].includes(product.serviceKind);
        const existingGymOffer = cashierCart.some((item) => ['gym_activation', 'gym_extension'].includes(item.serviceKind));
        if (isGymOffer && existingGymOffer && !cashierCart.some((item) => item.cartKey === `service:${id}`)) {
          setNotice(currentContainer, 'Satu transaksi hanya dapat berisi satu jenis layanan Gym. Layanan Personal Trainer tetap dapat ditambahkan.');
          return;
        }
        const cartKey = `service:${id}`;
        const inCart = cashierCart.find((item) => item.cartKey === cartKey);
        if (inCart) inCart.quantity += 1;
        else cashierCart.push({
          id, cartKey, kind: 'service', serviceKind: product.serviceKind,
          name: product.name, price: Number(product.price), quantity: 1,
        });
        renderActive('cashier');
      } else if (action === 'cart-remove') {
        cashierCart = cashierCart.filter((item) => item.cartKey !== target.dataset.cartKey);
        renderActive('cashier');
      } else if (action === 'checkout') {
        if (!cashierCart.length) return;
        try {
          const memberId = currentContainer.querySelector('[data-cashier-member]')?.value || cashierMemberId || null;
          const method = currentContainer.querySelector('[data-cashier-method]')?.value || cashierPaymentMethod;
          cashierMemberId = memberId || '';
          cashierPaymentMethod = method;
          const productItems = cashierCart
            .filter((item) => item.kind === 'product')
            .map((item) => ({ productId: item.id, quantity: item.quantity }));
          const serviceItems = cashierCart
            .filter((item) => item.kind === 'service')
            .map((item) => ({ productId: item.id, quantity: item.quantity }));
          const requiresMember = serviceItems.some((item) => {
            const offering = currentAdminData.products.find((product) => String(product.id) === String(item.productId));
            return offering?.serviceKind !== 'daily_non_member';
          });
          if (requiresMember && !memberId) {
            throw new Error('Pilih member untuk membeli layanan Gym, Personal Trainer, atau layanan berkeanggotaan.');
          }
          const result = unwrapAdminResult(await adminDataAccess().checkoutMixedCashierSale({
            productItems,
            serviceItems,
            memberId,
            paymentMethod: method,
          }));
          cashierCart = [];
          cashierMemberId = '';
          cashierPaymentMethod = 'tunai';
          cashierPaidAmount = 0;
          await renderActive('cashier');
          const saleIds = [result?.sale_id, result?.service_sale_id].filter(Boolean).map(String);
          const sales = [...currentAdminData.serviceSales, ...currentAdminData.sales]
            .filter((item) => saleIds.includes(String(item.id)));
          const cashierContent = (options.document || root.document).querySelector('[data-admin-module-panel="cashier"] [data-admin-content]');
          if (sales.length) openCashierReceiptModal(sales, currentAdminData, options.document || root.document);
          const saleCodes = sales.map((item) => item.code).filter(Boolean).join(' dan ');
          setNotice(cashierContent, saleCodes ? `Transaksi ${saleCodes} berhasil disimpan.` : 'Transaksi berhasil disimpan.');
        } catch (error) {
          setNotice(currentContainer, error.message || 'Transaksi kasir gagal disimpan.');
        }
      } else if (action === 'copy-qr') {
        const payload = currentContainer.dataset.qrPayload;
        if (payload && root.navigator?.clipboard?.writeText) root.navigator.clipboard.writeText(payload);
        setNotice(currentContainer, payload ? 'Payload QR disalin.' : 'Buat payload terlebih dahulu.');
      } else if (action === 'edit-transaction') {
        openTransactionEditModal(target.dataset.table, id, target.dataset.secondaryTable, target.dataset.secondaryId, currentAdminData, options.document || root.document);
      } else if (action === 'view-receipt') {
        const table = target.dataset.table;
        const record = table === 'service_transactions'
          ? currentAdminData.serviceTransactions.find((item) => String(item.id_transaksi) === String(id))
          : table === 'service_sales'
            ? currentAdminData.serviceSales.find((item) => String(item.id) === String(id))
            : currentAdminData.sales.find((item) => String(item.id) === String(id));
        if (record) {
          if (table === 'sales') {
            const secondary = target.dataset.secondaryTable === 'service_sales'
              ? currentAdminData.serviceSales.find((item) => String(item.id) === String(target.dataset.secondaryId))
              : null;
            openCashierReceiptModal(secondary ? [record, secondary] : record, currentAdminData, options.document || root.document);
          } else if (table === 'service_sales') {
            const linkedProduct = currentAdminData.sales.find((item) =>
              String(item.code) === String(record.code)
              && String(item.date || '').slice(0, 16) === String(record.date || '').slice(0, 16));
            openCashierReceiptModal(linkedProduct ? [record, linkedProduct] : record, currentAdminData, options.document || root.document);
          } else {
            openCashierReceiptModal(record, currentAdminData, options.document || root.document);
          }
        }
      } else if (action === 'print-receipt') {
        printReceipt(id, currentAdminData);
      } else if (action === 'print-cashier-receipt') {
        const receiptModal = (options.document || root.document).querySelector('#cashier-receipt-modal');
        if (receiptModal?.dataset.receiptMarkup) printReceiptMarkup(receiptModal.dataset.receiptMarkup);
        else printReceipt(receiptModal?.dataset.transactionId, currentAdminData);
      } else if (action === 'export-report') {
        const approved = currentAdminData.transactions
          .filter((item) => item.status === 'disetujui' || item.status === 'Selesai');
        const income = approved.reduce((sum, item) => sum + Number(item.total ?? item.total_bayar ?? 0), 0);
        const expenses = currentAdminData.expenses
          .reduce((sum, item) => sum + Number(item.amount || 0), 0);
        const csv = [
          ['Bagian', 'Nilai'],
          ['Member terdaftar', currentAdminData.users.filter((user) => user.role === 'member').length],
          ['Transaksi disetujui', approved.length],
          ['Pendapatan tercatat', income],
          ['Pengeluaran tercatat', expenses],
          ['Selisih pendapatan dan pengeluaran', income - expenses],
        ].map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const link = (options.document || root.document).createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'laporan-3dgym.csv';
        link.click();
        URL.revokeObjectURL(link.href);
      } else if (action === 'open-qr') {
        (options.document || root.document).querySelector('[data-admin-module="qr"]')?.click();
      }
    });
  }

  async function initAdminModules(options, session) {
    const doc = options.document || root.document;
    const storage = options.storage || root.localStorage;
    if (!doc) return;
    const main = doc.querySelector('#admin-main');
    if (!main) return;
    const app = options.app || root.MaxGymApp || (typeof require === 'function' ? require('./app.js') : null);
    const initialModule = doc.querySelector('[data-admin-module-panel]:not([hidden])')?.dataset.adminModulePanel || 'overview';
    setAdminModuleLoading(doc, initialModule, true);
    try {
      await reloadAdminData();
    } catch (error) {
      adminWorkspaceError = error?.message || 'Data admin gagal dimuat dari Supabase.';
    }
    bindAdminContent(options, app, session, storage, main);
    bindTaskSixActions(options, session, storage, main);
    populateAdminLookups(doc);
    app?.renderGymFooters?.({ document: doc, settings: currentAdminData.settings });
    const activeModule = doc.querySelector('[data-admin-module-panel]:not([hidden])')?.dataset.adminModulePanel || initialModule;
    if (activeModule === 'qr' && typeof root.QRCode !== 'function') {
      try { await loadOptionalScript('qr'); } catch { /* The QR view renders its retry message below. */ }
    }
    renderAdminModule(activeModule, { storage, document: doc, role: session?.role });
    ADMIN_MODULES.forEach((moduleId) => setAdminModuleLoading(doc, moduleId, false));
  }

  function normalizeQrCategory(category) {
    const key = String(category || '').trim().toLowerCase();
    if (!QR_CATEGORIES[key]) throw new Error('Kategori QR tidak valid.');
    return key;
  }

  function getQrSourceRecords(category, data = currentAdminData) {
    const key = normalizeQrCategory(category);
    const source = key === 'penjaga' ? data.staff || []
      : key === 'pegawai' ? data.employees || []
        : (data.users || []).filter((record) => record.role === 'member');
    return source.map((record) => ({
      recordId: String(key === 'penjaga' ? record.staffAccountId : record.id || record.id_user || ''),
      name: record.name || record.nama_lengkap || (key === 'penjaga' ? 'Petugas' : key === 'pegawai' ? 'Pegawai' : 'Member'),
    })).filter((record) => record.recordId);
  }

  async function ensureQrRecord(category, source, session) {
    const key = normalizeQrCategory(category);
    assertQrModuleAccess(session?.role);
    const recordId = String(source?.recordId || '').trim();
    if (!recordId) throw new Error('Identitas QR harus memiliki ID.');
    const existing = currentAdminData.qrRecords.find((record) =>
      record.categoryKey === key && String(record.recordId) === recordId);
    if (existing) return existing;

    const payload = `${QR_PAYLOAD_PREFIX}:${key}:${recordId}`;
    const identity = key === 'pegawai' ? { employee_id: recordId }
      : key === 'member' ? { member_id: recordId }
        : { staff_account_id: recordId };
    let result;
    try {
      result = unwrapAdminResult(await adminDataAccess().insertAdminRecord('qr_codes', {
        category: key,
        ...identity,
        payload,
        ...(session?.id_user ? { created_by: session.id_user } : {}),
      }));
    } catch (error) {
      if (error?.code !== '23505') throw error;
      await reloadAdminData();
      const racedRecord = currentAdminData.qrRecords.find((record) =>
        record.categoryKey === key && String(record.recordId) === recordId);
      if (racedRecord) return racedRecord;
      throw error;
    }

    const qrRecord = {
      id: result.id,
      category: QR_CATEGORIES[key],
      categoryKey: key,
      recordId,
      name: source.name || 'Identitas',
      payload: result.payload || payload,
      createdAt: result.created_at,
      updatedAt: result.updated_at,
    };
    currentAdminData.qrRecords.push(qrRecord);
    return qrRecord;
  }

  function makeQrRecord(category, source) {
    const key = normalizeQrCategory(category);
    const timestamp = new Date().toISOString();
    qrSequence += 1;
    return {
      id: `QR-${Date.now()}-${qrSequence}`,
      category: QR_CATEGORIES[key],
      recordId: source.recordId,
      name: source.name,
      payload: `${QR_PAYLOAD_PREFIX}:${key}:${source.recordId}`,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
  }

  function initializeQrRecords(storage) {
    if (storage.getItem(QR_STORAGE_KEY) !== null) return;
    const records = Object.keys(QR_CATEGORIES).flatMap((category) =>
      getQrSourceRecords(category, storage).map((source) => makeQrRecord(category, source)));
    writeAdminValue(storage, QR_STORAGE_KEY, records);
  }

  function assertQrModuleAccess(role) {
    if (!canAccessAdminModule(role, 'qr')) throw new Error('Akses modul QR ditolak.');
  }

  function openQrViewerModal(qrRecord, options = {}) {
    const context = adminModalContext || {};
    const doc = options.document || context.document || root.document;
    const role = normalizeAdminRole(options.role || context.role || context.session?.role);
    assertQrModuleAccess(role);
    const modal = doc?.querySelector?.('#qr-viewer-modal');
    if (!modal) throw new Error('Dialog QR tidak tersedia.');

    const payload = String(qrRecord?.payload || '');
    if (!payload) throw new Error('Payload QR tidak tersedia.');
    const image = modal.querySelector('[data-qr-viewer-image]');
    const name = modal.querySelector('[data-qr-viewer-name]');
    const category = modal.querySelector('[data-qr-viewer-category]');
    const payloadLabel = modal.querySelector('[data-qr-viewer-payload]');
    const downloadButton = modal.querySelector('[data-qr-viewer-download]');
    const notice = modal.querySelector('[data-qr-viewer-notice]');
    if (!image || !downloadButton) throw new Error('Konten dialog QR tidak lengkap.');

    image.dataset.qrPayload = payload;
    image.classList?.remove('admin-qr-fallback');
    image.removeAttribute?.('role');
    image.setAttribute?.('role', 'img');
    image.setAttribute?.('aria-label', `Kode QR ${qrRecord.name || payload}`);
    image.replaceChildren?.();
    if (name) name.textContent = qrRecord.name || 'Identitas';
    if (category) category.textContent = qrRecord.category || QR_CATEGORIES[qrRecord.categoryKey] || '';
    if (payloadLabel) payloadLabel.textContent = payload;
    downloadButton.dataset.qrPayload = payload;
    downloadButton.dataset.qrName = qrRecord.name || 'identitas';
    downloadButton.dataset.qrId = qrRecord.recordId || qrRecord.id || 'qr';
    downloadButton.dataset.module = 'qr';
    if (notice) {
      notice.hidden = true;
      notice.textContent = '';
      notice.className = 'admin-notice';
      notice.setAttribute?.('role', 'status');
    }

    const previousModal = activeAdminModal && activeAdminModal !== modal
      ? activeAdminModal
      : Array.from(doc.querySelectorAll?.('.modal.show') || []).find((candidate) => candidate !== modal);
    if (previousModal) {
      if (previousModal === activeAdminModal && activeAdminModalInstance?.hide) {
        previousModal.addEventListener?.('hidden.bs.modal', () => {
          openQrViewerModal(qrRecord, options);
        }, { once: true });
        closeAdminModal();
        return true;
      }
      if (previousModal !== activeAdminModal) {
        previousModal.addEventListener?.('hidden.bs.modal', () => {
          openQrViewerModal(qrRecord, options);
        }, { once: true });
        return true;
      }
      closeAdminModal();
    }

    modal.__adminModalShown = false;
    modal.__adminModalPendingClose = false;
    modal.__adminModalTrigger = options.trigger || doc.activeElement || null;
    modal.__adminModalTriggerData = modal.__adminModalTrigger?.dataset ? {
      action: modal.__adminModalTrigger.dataset.action,
      module: modal.__adminModalTrigger.dataset.module,
      id: modal.__adminModalTrigger.dataset.id,
    } : null;
    modal.__adminModalModule = options.moduleId || 'qr';
    bindAdminModalLifecycle(modal);
    bindAdminModalDocumentKeyboard(doc);
    activeAdminModal = modal;
    const Modal = root.bootstrap?.Modal;
    if (Modal?.getOrCreateInstance) {
      activeAdminModalInstance = Modal.getOrCreateInstance(modal);
      activeAdminModalInstance.show?.();
    } else {
      activeAdminModalInstance = null;
      modal.classList?.add('show');
      modal.setAttribute?.('aria-hidden', 'false');
      if (modal.style) modal.style.display = 'block';
      modal.__adminModalShown = true;
    }
    void loadOptionalScript('qr', { document: doc }).then(() => {
      renderQrPreviews(modal, doc);
      if (notice && image.classList?.contains('admin-qr-fallback')) {
        notice.hidden = false;
        notice.className = 'admin-notice admin-notice--error';
        notice.textContent = image.textContent || 'Gambar QR gagal dibuat. Coba muat ulang halaman.';
        notice.setAttribute?.('role', 'alert');
      }
    }).catch((error) => {
      if (!notice) return;
      notice.hidden = false;
      notice.className = 'admin-notice admin-notice--error';
      notice.textContent = error.message || 'Pustaka QR tidak tersedia. Periksa koneksi internet, lalu coba lagi.';
      notice.setAttribute?.('role', 'alert');
    });
    return true;
  }

  function getQrRecordsForRole(category, storage, role) {
    assertQrModuleAccess(role);
    const key = normalizeQrCategory(category);
    if (!storage) return [];
    initializeQrRecords(storage);
    return readAdminValue(storage, QR_STORAGE_KEY, []).filter((record) =>
      String(record.category || '').toLowerCase() === key);
  }

  function getQrRecords(category, storage = root.localStorage) {
    const role = getApp()?.getSession?.(storage)?.role;
    return getQrRecordsForRole(category, storage, role);
  }

  function generateQrForRecordForRole(category, recordId, storage, role) {
    assertQrModuleAccess(role);
    const key = normalizeQrCategory(category);
    if (!storage) throw new Error('Penyimpanan browser tidak tersedia.');
    const normalizedId = String(recordId || '').trim();
    if (!normalizedId) throw new Error('Identitas QR harus memiliki ID.');
    initializeQrRecords(storage);
    const source = getQrSourceRecords(key, storage).find((record) => record.recordId === normalizedId);
    if (!source) throw new Error('Data identitas tidak ditemukan atau sudah dihapus.');
    const records = readAdminValue(storage, QR_STORAGE_KEY, []);
    const existing = records.find((record) =>
      String(record.category || '').toLowerCase() === key && String(record.recordId) === normalizedId);
    if (existing) return existing;
    const qrRecord = makeQrRecord(key, source);
    records.push(qrRecord);
    writeAdminValue(storage, QR_STORAGE_KEY, records);
    return qrRecord;
  }

  function generateQrForRecord(category, recordId, storage = root.localStorage) {
    const role = getApp()?.getSession?.(storage)?.role;
    return generateQrForRecordForRole(category, recordId, storage, role);
  }

  function updateQrRecordName(id, name, storage) {
    const normalizedName = String(name || '').trim();
    if (!normalizedName) throw new Error('Nama QR harus diisi.');
    const records = readAdminValue(storage, QR_STORAGE_KEY, []);
    const record = records.find((entry) => entry.id === id);
    if (!record) throw new Error('QR yang dipilih tidak lagi tersedia.');
    record.name = normalizedName;
    record.updatedAt = new Date().toISOString();
    writeAdminValue(storage, QR_STORAGE_KEY, records);
    return record;
  }

  function deleteQrRecord(id, storage) {
    const records = readAdminValue(storage, QR_STORAGE_KEY, []);
    writeAdminValue(storage, QR_STORAGE_KEY, records.filter((record) => record.id !== id));
  }

  const REPORT_DEFINITIONS = [
    { type: 'absen-pegawai', title: 'Laporan Absen Pegawai', columns: ['Nama Pegawai', 'Tanggal', 'Absen Masuk', 'Status Keluar', 'Status'] },
    { type: 'absen-member', title: 'Laporan Absen Member', columns: ['Nama Member', 'Tanggal', 'Absen Masuk', 'Status Keluar', 'Status'] },
    { type: 'absen-member-pt', title: 'Laporan Absen Member PT', columns: ['Nama Member', 'Tanggal', 'Absen Masuk', 'Status Keluar', 'Status'] },
    { type: 'data-pegawai', title: 'Laporan Data Pegawai', columns: ['NIP', 'Nama', 'Jenis Kelamin (JK)', 'No HP', 'Jabatan'] },
    { type: 'data-member', title: 'Laporan Data Member', columns: ['Nomor Member', 'Nama Lengkap', 'Email', 'No Telepon', 'Tanggal Lahir', 'Tempat Lahir', 'Jenis Kelamin (JK)', 'Alamat', 'Tanggal Join', 'Tanggal Expired'] },
    { type: 'transaksi', title: 'Laporan Transaksi', columns: ['Kode', 'Jenis', 'Pembeli', 'Tanggal', 'Rincian', 'Total', 'Status'] },
    { type: 'keuangan', title: 'Laporan Keuangan', columns: ['Tanggal', 'Jenis', 'Keterangan', 'Pemasukan', 'Pengeluaran', 'Selisih'] },
    { type: 'gaji', title: 'Laporan Gaji', columns: ['Pegawai', 'Periode', 'Gaji Pokok', 'Bonus', 'Total', 'Status'] },
    { type: 'keseluruhan', title: 'Laporan Keseluruhan', columns: ['Tanggal', 'Bagian', 'ID', 'Nama atau Keterangan', 'Status', 'Nilai'] },
    { type: 'pencairan-akhir', title: 'Laporan Pencairan - Laporan Akhir', columns: ['Tanggal', 'Nama', 'Jumlah'] },
  ];

  function reportBusinessDate(value) {
    const text = String(value || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return text.slice(0, 10);
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(parsed);
    const businessDate = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
    return `${businessDate.year}-${businessDate.month}-${businessDate.day}`;
  }

  function resolveReportPeriod(filters = {}) {
    const type = ['daily', 'weekly', 'monthly'].includes(filters.periodType)
      ? filters.periodType
      : filters.month ? 'monthly' : 'daily';
    const selected = String(type === 'monthly'
      ? filters.month || filters.date || ''
      : filters.date || '').trim();
    if (!selected) {
      return { type, startDate: '', endDate: '', label: type === 'monthly' ? 'Semua bulan' : 'Semua tanggal' };
    }

    const month = selected.slice(0, 7);
    if (type === 'monthly') {
      const [year, monthNumber] = month.split('-').map(Number);
      const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
      const startDate = `${month}-01`;
      const endDate = `${month}-${String(lastDay).padStart(2, '0')}`;
      const label = new Intl.DateTimeFormat('id-ID', {
        month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta',
      }).format(new Date(`${startDate}T12:00:00+07:00`));
      return { type, startDate, endDate, label };
    }

    const anchor = selected.slice(0, 10);
    const anchorDate = new Date(`${anchor}T00:00:00Z`);
    const dayOffset = type === 'weekly' ? (anchorDate.getUTCDay() + 6) % 7 : 0;
    const start = new Date(anchorDate.getTime() - dayOffset * 86400000);
    const end = new Date(start.getTime() + (type === 'weekly' ? 6 : 0) * 86400000);
    const toDate = (date) => date.toISOString().slice(0, 10);
    const startDate = toDate(start);
    const endDate = toDate(end);
    const dateLabel = (value, options = { day: 'numeric', month: 'long', year: 'numeric' }) =>
      new Intl.DateTimeFormat('id-ID', { ...options, timeZone: 'Asia/Jakarta' })
        .format(new Date(`${value}T12:00:00+07:00`));
    const label = type === 'weekly'
      ? `${dateLabel(startDate)} - ${dateLabel(endDate)}`
      : dateLabel(startDate);
    return { type, startDate, endDate, label };
  }

  function reportDateMatches(record, period) {
    if (!period.startDate) return true;
    const value = record.date || record.tgl_transaksi || record.created_at || '';
    const date = reportBusinessDate(value);
    return date >= period.startDate && date <= period.endDate;
  }

  function isPayrollPaid(record) {
    return ['dibayar', 'paid', 'selesai'].includes(String(record.status || '').toLowerCase());
  }

  function formatFinancePrintTime(value) {
    const date = new Date(value);
    const validDate = Number.isNaN(date.getTime()) ? new Date() : date;
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: 'Asia/Jakarta',
    }).formatToParts(validDate).map(({ type, value: part }) => [type, part]));
    return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
  }

  function buildReport(type, filters = {}, source = currentAdminData) {
    const definition = REPORT_DEFINITIONS.find((item) => item.type === type);
    if (!definition) throw new Error('Jenis laporan tidak dikenal.');
    const selectedPeriod = resolveReportPeriod(filters);
    const date = selectedPeriod.startDate;
    const data = source || EMPTY_ADMIN_DATA;
    const users = data.users || [];
    const members = users.filter((record) => record.role === 'member');
    const employees = data.employees || [];
    const employeeAttendance = data.employeeAttendance || [];
    const memberAttendance = data.memberAttendance || [];
    const serviceTransactions = data.serviceTransactions || [];
    const serviceSales = data.serviceSales || [];
    const sales = data.sales || [];
    const normalizeReportCode = (code, id, date) => {
      const rawCode = String(code || id || '').trim();
      if (/^TRX-[A-Za-z0-9-]+$/i.test(rawCode)) return rawCode.toUpperCase();
      const raw = rawCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      const dateCode = String(date || '').slice(0, 10).replace(/-/g, '') || '00000000';
      const suffix = raw.match(/[A-Za-z0-9]{6,}$/)?.[0].slice(-8) || raw.slice(-8) || '00000000';
      return `TRX-${dateCode}-${suffix}`;
    };
    const linkedServiceTransactionIds = new Set(serviceSales.flatMap((sale) => sale.items || [])
      .map((item) => item.serviceTransactionId).filter(Boolean));
    const standaloneServiceTransactions = serviceTransactions.filter((record) =>
      !linkedServiceTransactionIds.has(record.id_transaksi || record.id));
    const transactions = [
      ...standaloneServiceTransactions.map((record) => ({
        sourceType: 'service-transaction',
        code: normalizeReportCode(record.kode_transaksi || record.id_transaksi || record.id, record.id_transaksi || record.id, record.tgl_transaksi || record.created_at),
        kind: record.jenis_transaksi === 'pt' ? 'Personal trainer' : record.jenis_transaksi === 'gym_baru' ? 'Gym baru' : 'Layanan gym',
        customer: users.find((user) => user.id_user === record.id_user)?.nama_lengkap || 'Member',
        date: record.tgl_transaksi || record.created_at,
        incomeDate: record.status === 'disetujui' && record.reviewedAt
          ? record.reviewedAt
          : record.tgl_transaksi || record.created_at,
        total: Number(record.total_bayar ?? record.total ?? 0),
        method: record.metode_bayar || record.paymentMethod || record.payment_method,
        status: record.status,
        items: [{ name: record.jenis_transaksi === 'pt' ? 'Personal trainer' : record.jenis_transaksi === 'gym_baru' ? 'Gym baru' : 'Layanan gym', quantity: 1, subtotal: Number(record.total_bayar ?? record.total ?? 0) }],
      })),
      ...serviceSales.map((record) => ({
        sourceType: 'service-sale',
        code: normalizeReportCode(record.code, record.id, record.date),
        kind: `Penjualan layanan · ${cashierPaymentLabel(record.method)}`,
        customer: record.customer || users.find((user) => user.id_user === record.memberId)?.nama_lengkap || 'Member',
        date: record.date,
        incomeDate: record.date,
        total: Number(record.total || 0),
        method: record.method,
        status: record.status || 'Selesai',
        cashierId: record.cashierId,
        items: record.items || [],
      })),
      ...sales.map((record) => ({
        sourceType: 'sale',
        code: normalizeReportCode(record.code, record.id, record.date),
        kind: `Penjualan produk · ${cashierPaymentLabel(record.method)}`,
        customer: record.customer || users.find((user) => user.id_user === (record.id_user || record.member_id))?.nama_lengkap || 'Non-member',
        date: record.date,
        incomeDate: record.cashierId ? record.date : record.reviewedAt || record.date,
        total: Number(record.total || 0),
        method: record.method,
        status: record.status || 'Selesai',
        cashierId: record.cashierId,
        items: record.items || [],
      })),
    ];
    const expenses = data.expenses || [];
    const transactionLines = transactions.flatMap((record) => {
      const items = record.items.length ? record.items : [{
        name: record.kind, quantity: 1, subtotal: record.total,
      }];
      return items.map((item) => ({
        ...record,
        itemName: item.name || record.kind,
        quantity: Number(item.quantity) || 1,
        subtotal: Number(item.subtotal ?? Number(item.price || 0) * (Number(item.quantity) || 1)),
      }));
    });
    const approvedTransactions = transactionLines.filter((record) => record.status === 'disetujui' || record.status === 'Selesai');
    const manualRows = data.reportRows || [];
    let rows = [];

    if (type === 'absen-pegawai') {
      rows = employeeAttendance.filter((record) => reportDateMatches(record, selectedPeriod)).map((record) => [
        employees.find((employee) => String(employee.id || employee.id_user) === String(record.employeeId))?.name || 'Pegawai',
        record.date || '', record.time || '', record.checkOutTime ? 'Sudah absen keluar' : 'Belum absen keluar', record.status || '',
      ]);
    } else if (type === 'absen-member' || type === 'absen-member-pt') {
      rows = memberAttendance.filter((record) => {
        const isPt = record.isPt === true || record.is_pt === true || record.category === 'pt'
          || record.type === 'pt' || record.jenis === 'pt' || record.jenis_transaksi === 'pt';
        return reportDateMatches(record, selectedPeriod) && (type === 'absen-member-pt' ? isPt : !isPt);
      }).map((record) => [
        record.name || members.find((member) => member.id_user === record.memberId)?.nama_lengkap || 'Member',
        record.date || '', record.time || '', record.checkOutTime ? 'Sudah absen keluar' : 'Belum absen keluar', record.status || '',
      ]);
    } else if (type === 'data-pegawai') {
      rows = employees.filter((record) => reportDateMatches({
        date: record.joinDate || record.createdAt || record.created_at,
      }, selectedPeriod)).map((record) => [record.nip || '', record.name || record.nama_lengkap || '', record.gender || record.jenis_kelamin || '', record.phone || record.no_telepon || '', record.title || record.jabatan || '']);
    } else if (type === 'data-member') {
      rows = members.filter((record) => reportDateMatches({
        date: record.joinDate || record.createdAt || record.created_at,
      }, selectedPeriod)).map((record) => [record.memberNumber ? `MEM-${record.memberNumber}` : '', record.nama_lengkap || '', record.email || '', record.no_telepon || '', record.tanggal_lahir || '', record.tempat_lahir || '', record.jenis_kelamin || '', record.alamat || '', record.joinDate || '', record.expirationDate || '']);
    } else if (type === 'transaksi') {
      const groupedTransactions = new Map();
      transactions
        .filter((record) => reportDateMatches(record, selectedPeriod))
        .forEach((record) => {
          const code = record.code || '';
          const customer = record.customer || 'Non-member';
          const dateKey = reportBusinessDate(record.date);
          const groupKey = `${code}|${customer}|${dateKey}`;
          const existing = groupedTransactions.get(groupKey);
          const items = record.items?.length ? record.items : [{
            name: record.kind,
            quantity: 1,
            subtotal: record.total,
          }];
          if (!existing) {
            groupedTransactions.set(groupKey, {
              code,
              kind: record.kind,
              customer,
              date: record.date,
              items,
              total: Number(record.total || 0),
              status: record.status || '',
              sourceTypes: [record.sourceType],
            });
            return;
          }
          items.forEach((item) => {
            const duplicate = existing.items.some((existingItem) =>
              String(existingItem.name || '').trim().toLowerCase() === String(item.name || '').trim().toLowerCase()
              && Number(existingItem.quantity) === Number(item.quantity)
              && Number(existingItem.subtotal ?? existingItem.price ?? 0) === Number(item.subtotal ?? item.price ?? 0));
            if (!duplicate) existing.items.push(item);
          });
          existing.total += Number(record.total || 0);
          existing.sourceTypes.push(record.sourceType);
          if (record.customer && record.customer !== 'Non-member') existing.customer = record.customer;
          if (!existing.status && record.status) existing.status = record.status;
          if (record.sourceTypes === undefined || existing.sourceTypes.length > 1) {
            existing.kind = 'Penjualan campuran';
          }
        });
      rows = [...groupedTransactions.values()].map((record) => {
        const detailLines = record.items.map((item) => {
          const quantity = Number(item.quantity) || 1;
          const subtotal = Number(item.subtotal ?? Number(item.price || 0) * quantity);
          return `${item.name || record.kind} × ${quantity} · ${formatMoney(subtotal)}`;
        });
        return [
          record.code,
          record.kind,
          record.customer,
          reportBusinessDate(record.date),
          detailLines.join('\n'),
          formatMoney(record.total),
          record.status,
        ];
      });
    } else if (type === 'keuangan') {
      rows = [
        ...approvedTransactions.filter((record) => reportDateMatches({ date: record.incomeDate }, selectedPeriod))
          .map((record) => [
            reportBusinessDate(record.incomeDate), 'Pemasukan',
            `${record.kind}: ${record.itemName}${record.kind === 'Penjualan produk' ? ` × ${record.quantity}` : ''}`,
            formatMoney(record.subtotal), formatMoney(0), formatMoney(record.subtotal),
          ]),
        ...expenses.filter((record) => reportDateMatches(record, selectedPeriod)).map((record) => [record.date || '', 'Pengeluaran', record.description || record.category || '', formatMoney(0), formatMoney(record.amount), formatMoney(-Number(record.amount || 0))]),
        ...(data.payroll || []).filter((record) => {
          const paid = ['dibayar', 'paid', 'selesai'].includes(String(record.status || '').toLowerCase());
          return paid && reportDateMatches({ date: record.paidAt }, selectedPeriod);
        }).map((record) => {
          const amount = Number(record.base || 0) + Number(record.bonus || 0);
          return [reportBusinessDate(record.paidAt), 'Pengeluaran', `Gaji ${record.employee || 'Pegawai'}`, formatMoney(0), formatMoney(amount), formatMoney(-amount)];
        }),
      ];
    } else if (type === 'gaji') {
      const month = selectedPeriod.startDate.slice(0, 7);
      rows = (data.payroll || []).filter((record) => selectedPeriod.type === 'monthly'
        ? String(record.period || '').slice(0, 7) === month
        : ['dibayar', 'paid', 'selesai'].includes(String(record.status || '').toLowerCase())
          && reportDateMatches({ date: record.paidAt }, selectedPeriod))
        .map((record) => {
          const base = Number(record.base || 0);
          const bonus = Number(record.bonus || 0);
          return [record.employee || employees.find((employee) => String(employee.id) === String(record.employeeId))?.name || 'Pegawai', String(record.period || '').slice(0, 7), formatMoney(base), formatMoney(bonus), formatMoney(base + bonus), record.status || ''];
        });
    } else if (type === 'pencairan-akhir') {
      rows = manualRows.filter((record) => reportDateMatches(record, selectedPeriod)).map((record) => [record.date || '', record.name || '', formatMoney(record.amount)]);
    } else {
      rows = [
        ...employeeAttendance.filter((record) => reportDateMatches(record, selectedPeriod)).map((record) => [record.date || '', 'Absensi Pegawai', record.id || '', employees.find((employee) => String(employee.id || employee.id_user) === String(record.employeeId))?.name || 'Pegawai', record.status || '', '']),
        ...memberAttendance.filter((record) => reportDateMatches(record, selectedPeriod)).map((record) => [record.date || '', 'Absensi Member', record.id || '', record.name || 'Member', record.status || '', '']),
        ...employees.filter((record) => reportDateMatches({
          date: record.joinDate || record.createdAt || record.created_at,
        }, selectedPeriod)).map((record) => [record.joinDate || record.createdAt || record.created_at || '', 'Data Pegawai', record.id || '', record.name || record.nama_lengkap || '', record.status || '', '']),
        ...members.filter((record) => reportDateMatches({
          date: record.joinDate || record.createdAt || record.created_at,
        }, selectedPeriod)).map((record) => [record.joinDate || record.createdAt || record.created_at || '', 'Data Member', record.id_user || '', record.nama_lengkap || '', record.status_akun || '', '']),
        ...transactions.filter((record) => reportDateMatches(record, selectedPeriod)).map((record) => [record.date || '', record.kind, record.code || '', record.customer, record.status || '', formatMoney(record.total)]),
        ...expenses.filter((record) => reportDateMatches(record, selectedPeriod)).map((record) => [record.date || '', 'Pengeluaran', record.id || '', record.description || record.category || '', '', formatMoney(record.amount)]),
        ...manualRows.filter((record) => reportDateMatches(record, selectedPeriod)).map((record) => [record.date || '', 'Pencairan-Akhir', record.id || '', record.name || '', '', formatMoney(record.amount)]),
      ];
    }
    const reportPeriod = selectedPeriod.type === 'monthly'
      ? selectedPeriod.startDate.slice(0, 7) || 'Semua bulan'
      : String(filters.date || '').trim() || 'Semua tanggal';
    let finance;
    if (type === 'keuangan') {
      const performanceRecords = transactions.filter((record) =>
        (record.status === 'disetujui' || record.status === 'Selesai')
        && reportDateMatches({ date: record.incomeDate }, selectedPeriod));
      const uniquePerformanceRecords = [...new Map(performanceRecords.map((record, index) => [
        `${record.sourceType}:${record.code || index}`,
        record,
      ])).values()];
      const incomeTotals = new Map();
      approvedTransactions.filter((record) => reportDateMatches({ date: record.incomeDate }, selectedPeriod))
        .forEach((record) => {
          const label = String(record.kind).toLowerCase().includes('produk') ? 'Penjualan Produk' : 'Layanan Gym';
          incomeTotals.set(label, (incomeTotals.get(label) || 0) + record.subtotal);
        });
      const income = ['Layanan Gym', 'Penjualan Produk']
        .filter((label) => incomeTotals.has(label))
        .map((label) => ({ label, amount: incomeTotals.get(label) }));
      const financeExpenses = expenses.filter((record) => reportDateMatches(record, selectedPeriod))
        .map((record) => ({
          date: reportBusinessDate(record.date),
          id: record.id || '',
          description: record.description || '',
          category: record.category || '',
          amount: Number(record.amount || 0),
        }));
      const financePayroll = (data.payroll || []).filter((record) =>
        isPayrollPaid(record) && reportDateMatches({ date: record.paidAt }, selectedPeriod))
        .map((record) => {
          const employee = employees.find((entry) => String(entry.id) === String(record.employeeId));
          return {
            period: String(record.period || '').slice(0, 7),
            name: record.employee || employee?.name || 'Pegawai',
            position: employee?.title || '',
            net: Number(record.base || 0) + Number(record.bonus || 0),
          };
        });
      const taxDiscountAmount = 0;
      const totals = {
        income: income.reduce((total, row) => total + row.amount, taxDiscountAmount),
        expenses: financeExpenses.reduce((total, row) => total + row.amount, 0),
        payroll: financePayroll.reduce((total, row) => total + row.net, 0),
      };
      totals.netProfit = totals.income - totals.expenses - totals.payroll;
      const paymentLabels = new Map([
        ['tunai', 'Tunai'],
        ['kartu', 'Kartu'],
        ['transfer', 'Transfer'],
        ['qris', 'QRIS'],
        ['gesek_tunai', 'Gesek Tunai'],
      ]);
      const paymentTotals = new Map([...paymentLabels.values()].map((label) => [
        label,
        { method: label, count: 0, amount: 0 },
      ]));
      uniquePerformanceRecords.forEach((record) => {
        const methodKey = String(record.method || '').trim().toLowerCase();
        const label = paymentLabels.get(methodKey) || (methodKey ? 'Lainnya' : 'Tidak tercatat');
        const summary = paymentTotals.get(label) || { method: label, count: 0, amount: 0 };
        summary.count += 1;
        summary.amount += Number(record.total || 0);
        paymentTotals.set(label, summary);
      });
      const expenseCount = financeExpenses.length;
      const performance = {
        transactionCount: uniquePerformanceRecords.length,
        averageTransaction: uniquePerformanceRecords.length
          ? totals.income / uniquePerformanceRecords.length : 0,
        paymentMethods: [...paymentTotals.values()],
        expenseCount,
        averageExpense: expenseCount ? totals.expenses / expenseCount : 0,
      };
      const periodWord = {
        daily: 'HARIAN',
        weekly: 'MINGGUAN',
        monthly: 'BULANAN',
      }[selectedPeriod.type];
      const csvColumns = ['Bagian', 'Tanggal', 'ID', 'Keterangan', 'Kategori', 'Jumlah (Rp)'];
      const csvRows = [
        ['Kinerja Keuangan', '', '', 'Jumlah Transaksi', '', String(performance.transactionCount)],
        ['Kinerja Keuangan', '', '', 'Rata-rata Transaksi', '', formatMoney(performance.averageTransaction)],
        ...performance.paymentMethods.map((row) => [
          'Metode Pembayaran', '', '', row.method, `${row.count} transaksi`, formatMoney(row.amount),
        ]),
        ['Kinerja Keuangan', '', '', 'Jumlah Item Pengeluaran', '', String(performance.expenseCount)],
        ['Kinerja Keuangan', '', '', 'Rata-rata Pengeluaran', '', formatMoney(performance.averageExpense)],
        ...income.map((row) => ['Pemasukan', '', '', row.label, '', formatMoney(row.amount)]),
        ['Pemasukan', '', '', 'PPN / Pajak / Diskon', '', formatMoney(taxDiscountAmount)],
        ['Pemasukan', '', '', 'Total Pemasukan', '', formatMoney(totals.income)],
        ...financeExpenses.map((row) => ['Pengeluaran Operasional', row.date, row.id, row.description, row.category, formatMoney(row.amount)]),
        ['Pengeluaran Operasional', '', '', 'Total Pengeluaran', '', formatMoney(totals.expenses)],
        ...financePayroll.map((row) => ['Gaji Pegawai', row.period, '', row.name, row.position, formatMoney(row.net)]),
        ['Gaji Pegawai', '', '', 'Total Gaji', '', formatMoney(totals.payroll)],
        ['Ringkasan', '', '', 'Total Pemasukan', '', formatMoney(totals.income)],
        ['Ringkasan', '', '', 'Total Pengeluaran', '', formatMoney(totals.expenses)],
        ['Ringkasan', '', '', 'Total Gaji', '', formatMoney(totals.payroll)],
        ['Ringkasan', '', '', 'LABA BERSIH', '', formatMoney(totals.netProfit)],
      ];
      finance = {
        gymName: data.settings?.gymName || '3D Gym',
        address: data.settings?.address || 'Sukabumi',
        statementHeading: `LAPORAN KEUANGAN ${periodWord}`,
        printedAt: formatFinancePrintTime(filters.printedAt || new Date().toISOString()),
        printedBy: filters.printedBy || 'Admin',
        income,
        taxDiscountAmount,
        expenses: financeExpenses,
        payroll: financePayroll,
        totals,
        performance,
        csvColumns,
        csvRows,
      };
    }
    return {
      title: definition.title,
      period: reportPeriod,
      periodType: selectedPeriod.type,
      periodLabel: selectedPeriod.label,
      columns: definition.columns,
      rows,
      ...(finance ? { finance } : {}),
    };
  }

  function renderQrPreviews(container, documentObject) {
    if (!container?.querySelectorAll) return;
    container.querySelectorAll('[data-qr-image]').forEach((target) => {
      const payload = target.dataset.qrPayload;
      try {
        if (typeof root.QRCode !== 'function') throw new Error('Pustaka QR tidak tersedia. Periksa koneksi internet, lalu muat ulang halaman.');
        target.replaceChildren();
        new root.QRCode(target, { text: payload, width: 220, height: 220, correctLevel: root.QRCode.CorrectLevel?.M });
        const image = target.querySelector('img');
        if (image) {
          image.alt = `Kode QR ${payload}`;
          image.width = 220;
          image.height = 220;
        }
        if (!target.querySelector('canvas, img')) throw new Error('Pustaka QR tidak menghasilkan gambar. Muat ulang halaman dan coba lagi.');
      } catch (error) {
        target.classList?.add('admin-qr-fallback');
        target.setAttribute?.('role', 'alert');
        target.innerHTML = `<p>${escapeHTML(error.message || 'Gambar QR gagal dibuat. Coba muat ulang halaman.')}</p>`;
      }
    });
  }

  function createQrDataUrl(payload, documentObject = root.document) {
    if (typeof root.QRCode !== 'function') throw new Error('Pustaka QR tidak tersedia. Periksa koneksi internet, lalu coba lagi.');
    const holder = documentObject.createElement('div');
    new root.QRCode(holder, { text: payload, width: 480, height: 480, correctLevel: root.QRCode.CorrectLevel?.M });
    const canvas = holder.querySelector('canvas');
    if (canvas?.toDataURL) return canvas.toDataURL('image/png');
    const image = holder.querySelector('img');
    if (image?.src?.startsWith('data:image/png')) return image.src;
    throw new Error('Pustaka QR tidak menghasilkan gambar yang dapat diarsipkan.');
  }

  async function downloadQrImage(payload, name, recordId, role, documentObject = root.document) {
    assertQrModuleAccess(role);
    try { await loadOptionalScript('qr', { document: documentObject }); } catch { throw new Error(OPTIONAL_ADMIN_SCRIPTS.qr.error); }
    if (!documentObject?.body || !documentObject.createElement) throw new Error('Browser tidak dapat menyiapkan unduhan PNG.');
    const dataUrl = createQrDataUrl(payload, documentObject);
    const safePart = (value) => String(value || '').trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'qr';
    const link = documentObject.createElement('a');
    link.href = dataUrl;
    link.download = `maxgym-qr-${safePart(name)}-${safePart(recordId)}.png`;
    documentObject.body.appendChild(link);
    link.click();
    link.remove?.();
  }

  async function downloadQrArchive(category, storage = root.localStorage) {
    const role = getApp()?.getSession?.(storage)?.role;
    return downloadQrArchiveForRole(category, storage, role);
  }

  async function downloadQrArchiveForRole(category, storage, role) {
    assertQrModuleAccess(role);
    const key = normalizeQrCategory(category);
    try { await loadOptionalScript('jszip'); } catch { throw new Error(OPTIONAL_ADMIN_SCRIPTS.jszip.error); }
    try { await loadOptionalScript('qr'); } catch { throw new Error(OPTIONAL_ADMIN_SCRIPTS.qr.error); }
    if (typeof root.JSZip !== 'function') throw new Error('Pustaka ZIP tidak tersedia. Periksa koneksi internet, lalu muat ulang halaman.');
    if (!storage || !root.document?.body || !root.URL?.createObjectURL) throw new Error('Browser tidak dapat menyiapkan unduhan ZIP.');
    const records = getQrRecordsForRole(QR_CATEGORIES[key], storage, role);
    const sources = getQrSourceRecords(key, storage);
    const activeRecords = records.filter((record) => sources.some((source) => source.recordId === record.recordId));
    if (!activeRecords.length) throw new Error(`Belum ada QR kategori ${QR_CATEGORIES[key]} untuk diunduh.`);
    const zip = new root.JSZip();
    activeRecords.forEach((record) => {
      const safeId = String(record.recordId).replace(/[^a-zA-Z0-9._-]/g, '_');
      const dataUrl = createQrDataUrl(record.payload);
      const base64 = dataUrl.split(',')[1];
      if (!base64) throw new Error(`Gambar QR ${record.name} tidak dapat dibaca.`);
      zip.file(`${key}/${safeId}.png`, base64, { base64: true });
      zip.file(`${key}/${safeId}.txt`, record.payload);
    });
    const blob = await zip.generateAsync({ type: 'blob' });
    const link = root.document.createElement('a');
    link.href = root.URL.createObjectURL(blob);
    link.download = `3dgym-qr-${key}.zip`;
    root.document.body.appendChild(link);
    link.click();
    link.remove?.();
    deferObjectUrlRevocation(link.href);
  }

  async function downloadQrArchiveFromData(category, data, role) {
    assertQrModuleAccess(role);
    const key = normalizeQrCategory(category);
    try { await loadOptionalScript('jszip'); } catch { throw new Error(OPTIONAL_ADMIN_SCRIPTS.jszip.error); }
    try { await loadOptionalScript('qr'); } catch { throw new Error(OPTIONAL_ADMIN_SCRIPTS.qr.error); }
    if (typeof root.JSZip !== 'function') throw new Error('Pustaka ZIP tidak tersedia. Periksa koneksi internet, lalu muat ulang halaman.');
    if (!root.document?.body || !root.URL?.createObjectURL) throw new Error('Browser tidak dapat menyiapkan unduhan ZIP.');
    const sources = getQrSourceRecords(key, data);
    const records = data.qrRecords.filter((record) =>
      record.categoryKey === key && sources.some((source) => source.recordId === record.recordId));
    if (!records.length) throw new Error(`Belum ada QR kategori ${QR_CATEGORIES[key]} untuk diunduh.`);
    const zip = new root.JSZip();
    records.forEach((record) => {
      const safeId = String(record.recordId).replace(/[^a-zA-Z0-9._-]/g, '_');
      const dataUrl = createQrDataUrl(record.payload);
      const base64 = dataUrl.split(',')[1];
      if (!base64) throw new Error(`Gambar QR ${record.name} tidak dapat dibaca.`);
      zip.file(`${key}/${safeId}.png`, base64, { base64: true });
      zip.file(`${key}/${safeId}.txt`, record.payload);
    });
    const blob = await zip.generateAsync({ type: 'blob' });
    const link = root.document.createElement('a');
    link.href = root.URL.createObjectURL(blob);
    link.download = `3dgym-qr-${key}.zip`;
    root.document.body.appendChild(link);
    link.click();
    link.remove?.();
    deferObjectUrlRevocation(link.href);
  }

  function deferObjectUrlRevocation(url) {
    (root.setTimeout || setTimeout)(() => root.URL.revokeObjectURL(url), 1000);
  }

  function reportWithRowNumbers(report) {
    return {
      ...report,
      columns: ['No.', ...report.columns],
      rows: report.rows.map((row, index) => [String(index + 1), ...row]),
    };
  }

  function financialStatementMarkup(report) {
    const { finance } = report;
    const formatAmount = (value) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Number(value) || 0);
    const formatPayrollPeriod = (value) => {
      const month = String(value || '').match(/^(\d{4})-(\d{2})$/);
      if (!month) return value || '';
      return new Intl.DateTimeFormat('id-ID', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(`${month[1]}-${month[2]}-01T00:00:00Z`));
    };
    const statementTable = (headers, rows, emptyMessage, totals = []) => {
      const tableClass = headers.length >= 5 ? ' admin-finance-table--wide' : '';
      const cells = (row) => row.map((cell) => `<td>${escapeHTML(cell)}</td>`).join('');
      const totalRows = totals.map((row) => {
        const rowClass = row[0] === 'LABA BERSIH' ? 'admin-finance-table__net' : 'admin-finance-table__total';
        return `<tr class="${rowClass}">${cells(row)}</tr>`;
      }).join('');
      const emptyRow = `<tr><td colspan="${headers.length}">${escapeHTML(emptyMessage)}</td></tr>`;
      return `<div class="admin-finance-table-wrap"><table class="admin-finance-table${tableClass}"><thead><tr>${headers.map((header) => `<th scope="col">${escapeHTML(header)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${cells(row)}</tr>`).join('') || emptyRow}${totalRows}</tbody></table></div>`;
    };
    const incomeRows = finance.income.map((row) => [row.label, formatAmount(row.amount)]);
    const expenseRows = finance.expenses.map((row) => [
      row.date, row.id, row.description, row.category, formatAmount(row.amount),
    ]);
    const payrollRows = finance.payroll.map((row) => [
      formatPayrollPeriod(row.period), row.name, row.position, formatAmount(row.net),
    ]);
    const summaryRows = [
      ['Total Pemasukan', formatAmount(finance.totals.income)],
      ['Total Pengeluaran', formatAmount(finance.totals.expenses)],
      ['Total Gaji', formatAmount(finance.totals.payroll)],
    ];
    const performanceMarkup = `<section class="admin-finance-performance"><h3>Ringkasan Kinerja Keuangan</h3>${statementTable(['Total Pendapatan (Rp)', 'Jumlah Transaksi', 'Rata-rata Transaksi (Rp)'], [[formatAmount(finance.totals.income), String(finance.performance.transactionCount), formatAmount(finance.performance.averageTransaction)]], '')}<h4>Metode Pembayaran</h4>${statementTable(['Metode Pembayaran', 'Jumlah Transaksi', 'Total Nominal (Rp)'], finance.performance.paymentMethods.map((row) => [row.method, String(row.count), formatAmount(row.amount)]), 'Tidak ada data')}${statementTable(['Total Pengeluaran (Rp)', 'Jumlah Item Pengeluaran', 'Rata-rata Pengeluaran (Rp)'], [[formatAmount(finance.totals.expenses), String(finance.performance.expenseCount), formatAmount(finance.performance.averageExpense)]], '')}</section>`;
    return `<article class="admin-finance-statement"><header class="admin-finance-statement__header"><h1>${escapeHTML(finance.gymName)}</h1><p>${escapeHTML(finance.address)}</p><h2>${escapeHTML(finance.statementHeading)}</h2><p>Periode: ${escapeHTML(report.periodLabel)} • Dicetak ${escapeHTML(finance.printedAt)} oleh ${escapeHTML(finance.printedBy)}</p></header><section><h3>Pemasukan (Penjualan Lunas)</h3>${statementTable(['Keterangan', 'Jumlah (Rp)'], incomeRows, 'Tidak ada data', [['PPN / Pajak / Diskon', formatAmount(finance.taxDiscountAmount)], ['Total Pemasukan', formatAmount(finance.totals.income)]])}</section><section><h3>Pengeluaran Operasional</h3>${statementTable(['Tanggal', 'ID', 'Deskripsi', 'Kategori', 'Jumlah (Rp)'], expenseRows, 'Tidak ada data', [['Total', '', '', '', formatAmount(finance.totals.expenses)]])}</section>${performanceMarkup}<section><h3>Gaji Pegawai</h3>${statementTable(['Bulan', 'Nama', 'Jabatan', 'Total Bersih (Rp)'], payrollRows, 'Tidak ada data', [['Total', '', '', formatAmount(finance.totals.payroll)]])}</section><section class="admin-finance-statement__summary"><h3>Ringkasan</h3>${statementTable(['Keterangan', 'Jumlah (Rp)'], summaryRows, '', [['LABA BERSIH', formatAmount(finance.totals.netProfit)]])}</section></article>`;
  }

  function reportTable(report) {
    if (report.finance) return financialStatementMarkup(report);
    const numberedReport = reportWithRowNumbers(report);
    const detailColumnIndex = numberedReport.columns.indexOf('Rincian');
    return `<table><caption>${escapeHTML(numberedReport.title)}: ${escapeHTML(report.periodLabel || numberedReport.period)}</caption><thead><tr>${numberedReport.columns.map((column) => `<th scope="col">${escapeHTML(column)}</th>`).join('')}</tr></thead><tbody>${numberedReport.rows.map((row) => `<tr>${row.map((cell, index) => `<td>${index === detailColumnIndex ? escapeHTML(cell).replace(/\n/g, '<br>') : escapeHTML(cell)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${numberedReport.columns.length}">Tidak ada data untuk periode ini.</td></tr>`}</tbody></table>`;
  }

  function downloadReportCsv(report) {
    if (!root.document?.body || !root.URL?.createObjectURL) throw new Error('Browser tidak dapat menyiapkan berkas CSV.');
    const escapeCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const numberedReport = reportWithRowNumbers(report);
    const columns = report.finance?.csvColumns || numberedReport.columns;
    const rows = report.finance?.csvRows || numberedReport.rows;
    const csv = [
      [numberedReport.title, `Periode: ${report.periodLabel || numberedReport.period}`],
      columns,
      ...rows,
    ].map((row) => row.map(escapeCell).join(',')).join('\r\n');
    const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' });
    const link = root.document.createElement('a');
    link.href = root.URL.createObjectURL(blob);
    link.download = `${report.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    root.document.body.appendChild(link);
    link.click();
    link.remove?.();
    deferObjectUrlRevocation(link.href);
  }

  function openReportPrint(report) {
    const popup = root.open?.('', '_blank');
    if (!popup) throw new Error('Jendela laporan tidak dapat dibuka. Izinkan pop-up lalu coba lagi.');
    const documentHeading = report.finance ? '' : `<h1>${escapeHTML(report.title)}</h1><p>Periode: ${escapeHTML(report.periodLabel || report.period)}</p>`;
    const financeStyles = report.finance
      ? '.admin-finance-statement{display:grid;gap:20px}.admin-finance-statement__header{text-align:center;border-bottom:2px solid #111827;padding-bottom:12px}.admin-finance-statement__header h1,.admin-finance-statement__header h2,.admin-finance-statement__header p{margin:4px}.admin-finance-statement h3{margin:0 0 8px}.admin-finance-table-wrap{overflow:visible}.admin-finance-table{font-size:12px}.admin-finance-table--wide{min-width:0}.admin-finance-table th,.admin-finance-table td{padding:6px}.admin-finance-table__total{font-weight:700}.admin-finance-table__net{font-size:16px;font-weight:800}'
      : '';
    popup.document.open();
    popup.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${escapeHTML(report.title)}</title><style>body{font:14px Arial,sans-serif;color:#111827;margin:32px}h1{font-size:24px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #b8c0cc;padding:8px;text-align:left}th{background:#eef1f5}${financeStyles}@media print{body{margin:12mm}}</style></head><body>${documentHeading}${reportTable(report)}</body></html>`);
    popup.document.close();
    popup.focus?.();
    popup.print?.();
  }

  function downloadReportDoc(report) {
    if (!root.document?.body || !root.URL?.createObjectURL) throw new Error('Browser tidak dapat menyiapkan dokumen DOC.');
    const documentHeading = report.finance ? '' : `<h1>${escapeHTML(report.title)}</h1><p>Periode: ${escapeHTML(report.periodLabel || report.period)}</p>`;
    const documentHtml = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${escapeHTML(report.title)}</title></head><body>${documentHeading}${reportTable(report)}</body></html>`;
    const blob = new Blob(['\ufeff', documentHtml], { type: 'application/msword;charset=utf-8' });
    const link = root.document.createElement('a');
    link.href = root.URL.createObjectURL(blob);
    link.download = `${report.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.doc`;
    root.document.body.appendChild(link);
    link.click();
    link.remove?.();
    deferObjectUrlRevocation(link.href);
  }

  function addPencairanRow(name, amount, date, storage) {
    const normalizedName = String(name || '').trim();
    const numericAmount = Number(amount);
    if (!normalizedName || !Number.isFinite(numericAmount) || numericAmount < 0) throw new Error('Nama dan jumlah pencairan harus valid.');
    const rows = readAdminValue(storage, 'admin_report_pencairan_akhir', []);
    rows.unshift({ id: `PCA-${Date.now()}-${++qrSequence}`, name: normalizedName, amount: numericAmount, date: date || localTimestamp().date });
    writeAdminValue(storage, 'admin_report_pencairan_akhir', rows);
  }

  function setTaskSixNotice(container, message, isError = false, selector = '[data-admin-notice]') {
    const notice = container?.querySelector?.(selector);
    if (!notice) return;
    notice.hidden = false;
    notice.textContent = message;
    notice.className = isError ? 'admin-notice admin-notice--error' : 'admin-notice';
    notice.setAttribute?.('role', isError ? 'alert' : 'status');
  }

  function bindTaskSixActions(options, session, storage, main) {
    if (!main?.addEventListener || main.dataset.taskSixBound === 'true') return;
    main.dataset.taskSixBound = 'true';
    const doc = options.document || root.document;
    const app = options.app || root.MaxGymApp || (typeof require === 'function' ? require('./app.js') : null);
    const renderActive = (moduleId) => refreshAdminWorkspace(options, session, app, moduleId);
    const qrViewerModal = doc.querySelector('#qr-viewer-modal');
    main.addEventListener('change', (event) => {
      const target = event.target;
      if (!target.matches?.('[data-report-period-type]')) return;
      const type = target.dataset.reportType;
      const input = target.closest('[data-report-card]')?.querySelector(`[data-report-date="${type}"]`);
      if (!input) return;
      if (target.value === 'monthly' && input.type !== 'month') {
        const month = input.value.slice(0, 7);
        input.value = '';
        input.type = 'month';
        input.value = month;
      } else if (target.value !== 'monthly' && input.type !== 'date') {
        const date = input.value ? `${input.value}-01` : localTimestamp().date;
        input.value = '';
        input.type = 'date';
        input.value = date;
      }
    });
    if (qrViewerModal && qrViewerModal.dataset.qrDownloadBound !== 'true') {
      qrViewerModal.dataset.qrDownloadBound = 'true';
      qrViewerModal.addEventListener('click', async (event) => {
        const target = event.target.closest?.('[data-action="download-qr-image"]');
        if (!target) return;
        try {
          assertQrModuleAccess(session?.role);
          await downloadQrImage(target.dataset.qrPayload, target.dataset.qrName, target.dataset.qrId, session?.role, doc);
          const notice = qrViewerModal.querySelector('[data-qr-viewer-notice]');
          if (notice) {
            notice.hidden = false;
            notice.className = 'admin-notice';
            notice.textContent = 'QR berhasil diunduh.';
            notice.setAttribute?.('role', 'status');
          }
        } catch (error) {
          const notice = qrViewerModal.querySelector('[data-qr-viewer-notice]');
          if (notice) {
            notice.hidden = false;
            notice.className = 'admin-notice admin-notice--error';
            notice.textContent = error.message || 'Unduhan PNG gagal.';
            notice.setAttribute?.('role', 'alert');
          }
        }
      });
    }
    main.addEventListener('submit', async (event) => {
      const form = event.target.closest?.('[data-qr-edit-form], [data-pencairan-form], #transaction-edit-form');
      if (!form) return;
      if (!form.matches?.('[data-qr-edit-form], [data-pencairan-form], #transaction-edit-form')) return;
      if (form.matches('#transaction-edit-form')) {
        event.preventDefault();
        const values = valuesFromForm(form);
        const table = String(values.table || '');
        const id = String(values.id || '');
        if (!id || !['sales', 'service_sales', 'service_transactions'].includes(table)) return;
        const memberId = String(values.memberId || '').trim() || null;
        const total = Number(values.total);
        if (!String(values.code || '').trim() || !Number.isFinite(total) || total < 0) {
          const message = form.querySelector('[data-transaction-edit-message]');
          if (message) message.textContent = 'Kode dan total transaksi harus valid.';
          return;
        }
        const updateValues = table === 'service_transactions'
          ? { code: String(values.code).trim(), member_id: memberId, payment_method: values.method, status: values.status, total_amount: total }
          : { code: String(values.code).trim(), member_id: memberId, payment_method: values.method, status: values.status, total_amount: total };
        try {
          unwrapAdminResult(await adminDataAccess().updateAdminRecord(table, id, updateValues));
          if (values.secondaryTable && values.secondaryId) {
            unwrapAdminResult(await adminDataAccess().updateAdminRecord(values.secondaryTable, values.secondaryId, {
              code: String(values.code).trim(),
              member_id: memberId,
              payment_method: values.method,
              status: values.status,
            }));
          }
          const modal = form.closest('#transaction-edit-modal');
          root.bootstrap?.Modal?.getInstance(modal)?.hide?.();
          await renderActive('transactions');
        } catch (error) {
          const message = form.querySelector('[data-transaction-edit-message]');
          if (message) message.textContent = error.message || 'Transaksi gagal diperbarui.';
        }
        return;
      }
      const formModule = form.matches('[data-qr-edit-form]') ? 'qr'
        : 'reports';
      if (!canAccessAdminModule(normalizeAdminRole(session?.role), formModule)) return;
      event.preventDefault();
      const container = form.closest('[data-admin-content]');
      try {
        if (form.matches('[data-qr-edit-form]')) {
          const label = String(valuesFromForm(form).name || '').trim();
          if (!label) throw new Error('Nama QR harus diisi.');
          const qrRecord = currentAdminData.qrRecords.find((entry) => String(entry.id) === String(form.dataset.qrId));
          if (!qrRecord) throw new Error('QR yang dipilih tidak lagi tersedia.');
          if (qrRecord.categoryKey === 'pegawai') {
            unwrapAdminResult(await adminDataAccess().updateAdminRecord('employees', qrRecord.recordId, { full_name: label }));
          } else if (qrRecord.categoryKey === 'member') {
            unwrapAdminResult(await adminDataAccess().updateAdminRecord('user_profiles', qrRecord.recordId, { full_name: label }));
          } else {
            unwrapAdminResult(await adminDataAccess().updateAdminRecord('staff_accounts', qrRecord.recordId, { full_name: label }));
          }
          await renderActive('qr');
        } else {
          const date = container.querySelector('[data-payout-date]')?.value || localTimestamp().date;
          const values = valuesFromForm(form);
          const name = String(values.name || '').trim();
          const amount = Number(values.amount);
          if (!name) throw new Error('Nama penerima pencairan harus diisi.');
          if (!Number.isFinite(amount) || amount < 0) throw new Error('Jumlah pencairan harus valid.');
          if (!date) throw new Error('Tanggal pencairan harus diisi.');
          const inserted = unwrapAdminResult(await adminDataAccess().insertAdminRecord('payout_report_rows', {
            payout_date: date,
            description: name,
            amount,
            payment_method: values.method,
          }));
          const insertedId = inserted?.id || `PCA-${Date.now()}`;
          currentAdminData.reportRows = [
            { id: insertedId, date, name, amount, method: values.method },
            ...(currentAdminData.reportRows || []).filter((row) => row.id !== insertedId),
          ];
          form.reset?.();
          renderAdminModule('reports', { document: doc, role: session?.role });
          const payoutCard = doc.querySelector('[data-admin-module-panel="reports"] [data-report-card="pencairan-akhir"]');
          setTaskSixNotice(payoutCard, 'Baris pencairan manual tersimpan.', false, '[data-report-notice]');
        }
      } catch (error) {
        const noticeSelector = form.matches('[data-pencairan-form]') ? '[data-report-notice]' : '[data-qr-category-notice]';
        setTaskSixNotice(container, error.message, true, noticeSelector);
      }
    });
    main.addEventListener('click', async (event) => {
      const target = event.target.closest?.('[data-action]');
      if (!target) return;
      const action = target.dataset.action;
      if (!['generate-all-qr', 'generate-qr-record', 'delete-qr-record', 'download-qr-archive', 'download-qr-image', 'report-preview', 'report-pdf', 'report-doc', 'report-csv', 'delete-pencairan-row'].includes(action)) return;
      const container = target.closest('[data-admin-content]');
      const moduleId = action.startsWith('report-') ? 'reports' : action.includes('pencairan') ? 'reports' : 'qr';
      if (!canAccessAdminModule(normalizeAdminRole(session?.role), moduleId)) return;
      try {
        if (action === 'generate-all-qr') {
          assertQrModuleAccess(session?.role);
          const key = normalizeQrCategory(target.dataset.category);
          for (const source of getQrSourceRecords(key, currentAdminData)) {
            await ensureQrRecord(key, source, session);
          }
          await renderActive('qr');
        } else if (action === 'generate-qr-record') {
          assertQrModuleAccess(session?.role);
          const key = normalizeQrCategory(target.dataset.category);
          const source = getQrSourceRecords(key, currentAdminData).find((record) => record.recordId === target.dataset.id);
          if (!source) throw new Error('Data identitas tidak ditemukan atau sudah dihapus.');
          await ensureQrRecord(key, source, session);
          await renderActive('qr');
        } else if (action === 'delete-qr-record') {
          assertQrModuleAccess(session?.role);
          openDeleteConfirmation(
            'Hapus QR?',
            'Record QR ini akan dihapus permanen.',
            async () => {
              unwrapAdminResult(await adminDataAccess().deleteAdminRecord('qr_codes', target.dataset.qrId));
              await renderActive('qr');
            },
            doc,
          );
        } else if (action === 'download-qr-archive') {
          assertQrModuleAccess(session?.role);
          await downloadQrArchiveFromData(target.dataset.category, currentAdminData, session?.role);
          setTaskSixNotice(target.closest('[data-qr-category]'), 'Arsip ZIP berhasil diunduh.', false, '[data-qr-category-notice]');
        } else if (action === 'download-qr-image') {
          assertQrModuleAccess(session?.role);
          await downloadQrImage(target.dataset.qrPayload, target.dataset.qrName, target.dataset.qrId, session?.role, doc);
          const modal = target.closest('#qr-viewer-modal');
          const notice = modal?.querySelector('[data-qr-viewer-notice]');
          if (notice) {
            notice.hidden = false;
            notice.className = 'admin-notice';
            notice.textContent = 'QR berhasil diunduh.';
            notice.setAttribute?.('role', 'status');
          } else {
            setTaskSixNotice(target.closest('[data-qr-category]'), 'QR berhasil diunduh.', false, '[data-qr-category-notice]');
          }
        } else if (action.startsWith('report-')) {
          const type = target.dataset.reportType;
          const card = target.closest('[data-report-card]');
          const periodType = card.querySelector(`[data-report-period-type="${type}"]`)?.value;
          const selectedValue = card.querySelector(`[data-report-date="${type}"]`)?.value || '';
          const resolvedType = periodType || (selectedValue.length === 7 ? 'monthly' : 'daily');
          const filters = resolvedType === 'monthly'
            ? { periodType: resolvedType, month: selectedValue }
            : { periodType: resolvedType, date: selectedValue };
          if (type === 'keuangan') {
            filters.printedAt = new Date().toISOString();
            filters.printedBy = session?.nama_lengkap || session?.name || session?.email || 'Admin';
          }
          const report = buildReport(type, filters, currentAdminData);
          if (action === 'report-preview') {
            const reportModal = doc.querySelector('#admin-report-modal');
            const modalTitle = reportModal?.querySelector('[data-report-modal-title]');
            const modalContent = reportModal?.querySelector('[data-report-modal-content]');
            if (!reportModal || !modalTitle || !modalContent) throw new Error('Popup laporan tidak tersedia.');
            const previewClass = report.finance ? ' admin-report-preview__table--finance' : '';
            modalTitle.textContent = `${report.title} · ${report.periodLabel || report.period}`;
            modalContent.innerHTML = `<div class="admin-report-preview__table${previewClass}" aria-label="${escapeHTML(`${report.title}, periode ${report.periodLabel || report.period}`)}">${reportTable(report)}</div>`;
            const Modal = root.bootstrap?.Modal;
            if (Modal?.getOrCreateInstance) Modal.getOrCreateInstance(reportModal).show?.();
            else {
              reportModal.classList?.add('show');
              reportModal.setAttribute?.('aria-hidden', 'false');
              if (reportModal.style) reportModal.style.display = 'block';
            }
          } else if (action === 'report-pdf') openReportPrint(report);
          else if (action === 'report-doc') downloadReportDoc(report);
          else downloadReportCsv(report);
        } else if (action === 'delete-pencairan-row') {
          openDeleteConfirmation(
            'Hapus baris pencairan?',
            'Baris pencairan manual ini akan dihapus permanen.',
            async () => {
              unwrapAdminResult(await adminDataAccess().deleteAdminRecord('payout_report_rows', target.dataset.id));
              await renderActive('reports');
            },
            doc,
          );
        }
      } catch (error) {
        if (action === 'download-qr-image') {
          const notice = target.closest('#qr-viewer-modal')?.querySelector('[data-qr-viewer-notice]');
          if (notice) {
            notice.hidden = false;
            notice.className = 'admin-notice admin-notice--error';
            notice.textContent = error.message || 'Unduhan PNG gagal.';
            notice.setAttribute?.('role', 'alert');
            return;
          }
        }
        const noticeSelector = action.startsWith('report-') ? '[data-report-notice]' : '[data-qr-category-notice]';
        setTaskSixNotice(action.startsWith('report-') ? target.closest('[data-report-card]') : target.closest('[data-qr-category]'), error.message || 'Operasi gagal. Coba lagi.', true, noticeSelector);
      }
    });
  }

  const api = {
    resolveAdminDestination,
    loginAdmin,
    initAdminLogin,
    isValidAdminModule,
    convertMemberProfileImage,
    switchAdminModule,
    initAdminShell,
    renderAdminModule,
    createEmployeeQrPayload,
    refreshEmployeeQr,
    buildReceipt,
    deleteRejectedProductProof,
    mapAdminWorkspace,
    printReceipt,
    ADMIN_MODULES,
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
    normalizeAttendanceTime,
    openAdminModal,
    closeAdminModal,
  };
  Object.assign(api, { getQrRecords, generateQrForRecord, downloadQrArchive, buildReport, loadOptionalScript, localDate, businessDate });
  root.MaxGymAdmin = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  if (root.document) {
    const start = () => {
      if (root.document.body?.dataset.page === 'admin-dashboard') {
        void initAdminShell().catch((error) => {
          const notice = root.document.querySelector('#admin-global-notice');
          if (notice) {
            notice.hidden = false;
            notice.textContent = error.message || 'Panel admin tidak dapat dimuat.';
            notice.setAttribute('role', 'alert');
          }
        });
      } else if (root.document.body?.dataset.page === 'admin-login') {
        void initAdminLogin().catch((error) => {
          showAdminError(root.document.querySelector('#admin-login-message'), error.message || 'Login gagal.');
        });
      }
    };
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', start);
    else start();
  }
})(typeof window !== 'undefined' ? window : globalThis);
