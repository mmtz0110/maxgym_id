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
  let activeAttendanceScan = null;
  let activeHtml5QrCode = null;
  let adminModalContext = null;
  let activeAdminModal = null;
  let activeAdminModalInstance = null;
  const adminModalListeners = new WeakSet();
  const adminModalDocuments = new WeakSet();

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
      button.addEventListener('click', () => {
        switchAdminModule(button.dataset.adminModule, { role, document: doc, location: null });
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

    doc.querySelectorAll('[data-admin-logout]').forEach((button) => {
      button.addEventListener('click', async () => {
        try {
          await app?.logout?.();
          if (options.location) options.location.assign('index.html');
          else root.location?.assign('index.html');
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
  let qrSequence = 0;
  let cashierCart = [];
  let latestQrTimestamp = 0;
  const EMPTY_ADMIN_DATA = Object.freeze({
    users: [], employees: [], staff: [], employeeAttendance: [], memberAttendance: [],
    guardAttendance: [], products: [], expenses: [], payroll: [], serviceTransactions: [], sales: [],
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


  function localTimestamp(now = new Date()) {
    const date = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
    const dateValue = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const timeValue = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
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
    if (parts.length !== 3 || parts[0] !== 'MAXGYM') return null;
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
      return { ok: false, message: 'QR tidak dikenali. Gunakan payload MAXGYM yang valid.' };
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
        : `Absen Pulang ${identity.name} dicatat pukul ${timestamp.time}.`,
    };
  }

  function localDate(offset = 0) {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function mapAdminWorkspace(workspace = {}) {
    const users = (workspace.user_profiles || []).map((profile) => ({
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
    }));
    const employees = (workspace.employees || []).map((employee) => ({
      id: employee.id,
      name: employee.full_name,
      title: employee.job_title,
      department: employee.department,
      phone: employee.phone,
      status: employee.status,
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
      time: row.check_in,
      checkOutTime: row.check_out,
      status: row.status === 'Alpa' ? 'Alfa' : row.status,
      recordSource: row.record_source,
    }));
    const memberAttendance = (workspace.member_attendance || []).map((row) => ({
      id: row.id,
      memberId: row.member_id,
      date: row.attendance_date,
      time: row.check_in,
      checkOutTime: row.check_out,
      status: row.status === 'Alpa' ? 'Alfa' : row.status,
      isPt: row.attendance_type === 'pt',
      recordSource: row.record_source,
    }));
    const guardAttendance = (workspace.guard_attendance || []).map((row) => ({
      id: row.id,
      recordId: row.staff_account_id,
      date: row.attendance_date,
      time: row.check_in,
      checkOutTime: row.check_out,
      status: row.status,
    }));
    const products = (workspace.products || []).map((product) => ({
      id: product.id,
      name: product.name,
      category: product.category,
      price: product.unit_price,
      stock: product.stock,
      status: product.status,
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
    }));
    const serviceTransactions = (workspace.service_transactions || []).map((record) => ({
      id_transaksi: record.id,
      kode_transaksi: record.code,
      id_user: record.member_id,
      jenis_transaksi: record.kind,
      jenis_paket_pt: record.pt_package,
      durasi_bulan: record.duration_months,
      total_bayar: record.total_amount,
      metode_bayar: record.payment_method,
      status: record.status,
      tgl_transaksi: record.created_at,
    }));
    const saleItems = workspace.sale_items || [];
    const sales = (workspace.sales || []).map((sale) => ({
      id: sale.id,
      code: sale.code,
      id_user: sale.member_id,
      customer: users.find((user) => user.id_user === sale.member_id)?.nama_lengkap || 'Pembeli umum',
      date: sale.created_at,
      method: sale.payment_method,
      total: sale.total_amount,
      status: sale.status,
      items: saleItems.filter((item) => item.sale_id === sale.id).map((item) => ({
        id: item.product_id,
        name: item.product_name,
        price: item.unit_price,
        quantity: item.quantity,
        subtotal: item.subtotal,
      })),
    }));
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
      sales,
      transactions: [...serviceTransactions, ...sales],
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
    return `MAXGYM:pegawai:${id}`;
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

  function formatReceiptMoney(value) {
    return formatMoney(value).replace(/\s/g, '');
  }

  function buildReceipt(transaction, details = {}) {
    if (!transaction || typeof transaction !== 'object') return null;
    const code = transaction.code || transaction.kode_transaksi || transaction.id_transaksi || transaction.id || '—';
    const date = transaction.date || transaction.tgl_transaksi || transaction.created_at || '—';
    const total = Number(transaction.total ?? transaction.total_bayar ?? 0);
    const rawPaymentMethod = transaction.method
      || transaction.paymentMethod
      || transaction.payment_method
      || transaction.metode_bayar
      || transaction.metode_pembayaran
      || 'Tidak dicatat';
    const paymentMethod = ({
      tunai: 'Tunai',
      cash: 'Tunai',
      transfer: 'Transfer',
      kartu: 'Kartu',
      'kartu debit': 'Kartu debit',
      debit: 'Kartu debit',
    })[String(rawPaymentMethod).trim().toLowerCase()] || rawPaymentMethod;
    const member = details.member
      || transaction.member
      || transaction.memberName
      || transaction.customer
      || transaction.nama_member
      || 'Pembeli umum';
    const items = Array.isArray(transaction.items) ? transaction.items : [];
    const lines = items.map((item) => {
      const quantity = Number(item.quantity ?? item.qty ?? item.jumlah ?? 1);
      const unitPrice = Number(item.price ?? item.harga ?? 0);
      const subtotal = Number(item.subtotal ?? item.total ?? unitPrice * quantity);
      return `<tr><td>${escapeHTML(item.name || item.nama || item.description || 'Item')}</td><td>${quantity}</td><td>${formatReceiptMoney(subtotal)}</td></tr>`;
    });
    if (!lines.length) {
      const label = ({
        gym_baru: 'Pendaftaran gym',
        gym_extend: 'Perpanjangan gym',
        pt: 'Personal trainer',
      })[transaction.jenis_transaksi] || transaction.jenis_transaksi || 'Layanan gym';
      lines.push(`<tr><td>${escapeHTML(label)}</td><td>1</td><td>${formatReceiptMoney(total)}</td></tr>`);
    }

    return `<section class="admin-print-receipt" aria-label="Struk pembayaran">
      <header><h1>${escapeHTML(details.gymName || 'MaxGym Performance')}</h1><p>Bukti pembayaran</p></header>
      <dl><div><dt>Kode transaksi</dt><dd>${escapeHTML(code)}</dd></div><div><dt>Tanggal</dt><dd>${escapeHTML(date)}</dd></div><div><dt>Member</dt><dd>${escapeHTML(member)}</dd></div></dl>
      <table><thead><tr><th>Item / tarif</th><th>Jumlah</th><th>Subtotal</th></tr></thead><tbody>${lines.join('')}</tbody></table>
      <p class="admin-receipt-payment">Metode pembayaran: ${escapeHTML(paymentMethod)}</p>
      <p class="admin-receipt-total">Total <strong>${formatReceiptMoney(total)}</strong></p>
    </section>`;
  }

  function printReceipt(transactionId, data = currentAdminData, windowObject = root) {
    const transaction = (data.transactions || [])
      .find((item) => String(item.id) === String(transactionId)
        || String(item.id_transaksi) === String(transactionId));
    const documentObject = windowObject?.document || root.document;
    if (!transaction || typeof windowObject?.print !== 'function' || !documentObject?.body) return;

    const receipt = buildReceipt(transaction, {
      gymName: data.settings?.gymName || 'MaxGym Performance',
      member: transaction.customer,
    });
    documentObject.querySelector('.admin-print-receipt')?.remove();
    const receiptContainer = documentObject.createElement('div');
    receiptContainer.innerHTML = receipt;
    const receiptElement = receiptContainer.firstElementChild;
    if (!receiptElement) return;
    documentObject.body.appendChild(receiptElement);
    windowObject.print();
    receiptElement.remove();
  }

  const RECORD_MODULES = {
    employees: {
      key: ADMIN_STORAGE_KEYS.employees, title: 'Data Pegawai', description: 'Kelola profil pegawai dan status kerja.',
      fields: [
        ['name', 'Nama pegawai', 'text'], ['title', 'Jabatan', 'text'], ['department', 'Bagian', 'text'],
        ['phone', 'Nomor telepon', 'tel'], ['status', 'Status', 'select', ['Aktif', 'Nonaktif']],
      ],
      columns: [['name', 'Nama'], ['title', 'Jabatan'], ['department', 'Bagian'], ['phone', 'Telepon'], ['status', 'Status']],
    },
    members: {
      key: 'users', title: 'Data Member', description: 'Kelola profil member yang tersimpan di Supabase.',
      fields: [
        ['nama_lengkap', 'Nama member', 'text'], ['no_telepon', 'Nomor telepon', 'tel'],
        ['alamat', 'Alamat', 'text'],
      ],
      columns: [['nama_lengkap', 'Nama'], ['email', 'Email'], ['no_telepon', 'Telepon'], ['alamat', 'Alamat'], ['status_akun', 'Status']],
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
        ['date', 'Tanggal', 'date'], ['category', 'Kategori', 'text'], ['description', 'Keterangan', 'text'],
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
      form.dataset.adminForm = moduleId;
      const idField = form.elements?.namedItem?.('id');
      if (idField) idField.value = record ? String(record[idKey]) : '';
      const fields = modal.querySelector('[data-admin-modal-fields]');
      if (!fields) return false;
      const editableFields = moduleId === 'staff' && record
        ? config.fields.filter(([name]) => name !== 'password')
        : config.fields;
      fields.innerHTML = `<input type="hidden" name="id" value="${escapeHTML(record ? record[idKey] : '')}"><div class="admin-form-grid">${editableFields.map((field) => fieldMarkup(field, record?.[field[0]] ?? '')).join('')}</div>`;
      const title = modal.querySelector('[data-admin-modal-title]');
      if (title) title.textContent = `${record ? 'Ubah' : 'Tambah'} ${config.title.replace(/^Data /, '')}`;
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

  function recordModuleMarkup(moduleId, data) {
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
    const rows = records.map((record) => `<tr data-record-row data-search="${escapeHTML(config.columns.map(([key]) => record[key]).join(' ').toLowerCase())}">
      ${config.columns.map(([key, label, format]) => {
        const value = key === 'role'
          ? (record.role === 'super_admin' ? 'Super Admin' : record.role === 'kasir' ? 'Kasir' : record.role)
          : key === 'status_akun' ? (record.status_akun === 'aktif' ? 'Aktif' : 'Nonaktif')
            : record[key];
        return `<td data-label="${escapeHTML(label)}">${format === 'money' ? formatMoney(value) : escapeHTML(value)}</td>`;
      }).join('')}
      <td data-label="Aksi" class="admin-row-actions"><button class="admin-button admin-button--quiet" type="button" data-action="edit-record" data-module="${moduleId}" data-id="${escapeHTML(record.id || record.id_user)}">Ubah</button>${moduleId === 'members' || moduleId === 'staff'
        ? `<button class="admin-button admin-button--danger" type="button" data-action="toggle-status-record" data-module="${moduleId}" data-id="${escapeHTML(record.id || record.id_user)}" data-status="${escapeHTML(moduleId === 'members' ? record.status_akun : record.status)}">${(moduleId === 'members' ? record.status_akun === 'aktif' : record.status === 'Aktif') ? 'Nonaktifkan' : 'Aktifkan'}</button>`
        : `<button class="admin-button admin-button--danger" type="button" data-action="delete-record" data-module="${moduleId}" data-id="${escapeHTML(record.id)}">Hapus</button>`}</td>
    </tr>`).join('');
    const columns = config.columns.map(([, label]) => `<th scope="col">${escapeHTML(label)}</th>`).join('');
    const addLabels = {
      employees: 'Tambah Pegawai', members: 'Daftarkan Member', products: 'Tambah Produk',
      expenses: 'Tambah Pengeluaran', payroll: 'Tambah Gaji', staff: 'Tambah Petugas',
    };
    return `<article class="admin-surface"><div class="admin-section-heading"><div><h2>${config.title}</h2><p>${config.description}</p></div><div class="admin-section-actions"><button class="admin-button" type="button" data-action="open-admin-modal" data-module="${moduleId}">${addLabels[moduleId]}</button></div></div>
      <label class="admin-search"><span>Cari data</span><input class="form-control" type="search" data-table-search placeholder="Cari nama, kategori, atau status"></label>
      <div class="admin-table-wrap"><table class="admin-table"><thead><tr>${columns}<th scope="col">Aksi</th></tr></thead><tbody>${rows || `<tr><td class="admin-empty" colspan="${config.columns.length + 1}">Belum ada data. Pilih ${escapeHTML(addLabels[moduleId].toLowerCase())} untuk mulai.</td></tr>`}</tbody></table></div><p class="admin-notice" data-admin-notice role="status" aria-live="polite"></p></article>`;
  }

  function employeeAttendanceMarkup(data) {
    const rows = data.attendance.map((row) => {
      const employee = data.employees.find((entry) => String(entry.id || entry.id_user) === String(row.employeeId));
      return `<tr data-attendance-row data-date="${escapeHTML(row.date)}" data-status="${escapeHTML(row.status)}"><td data-label="Tanggal">${escapeHTML(row.date)}</td><td data-label="Pegawai">${escapeHTML(employee?.name || employee?.nama_lengkap || 'Pegawai dihapus')}</td><td data-label="Jabatan">${escapeHTML(employee?.title || employee?.jabatan || '—')}</td><td data-label="Jam masuk">${escapeHTML(row.time)}</td><td data-label="Status">${escapeHTML(row.status)}</td><td data-label="Aksi" class="admin-row-actions">${row.recordSource === 'manual' ? `<button class="admin-button admin-button--quiet" type="button" data-action="edit-attendance" data-id="${escapeHTML(row.id)}" aria-label="Ubah absensi pegawai">Ubah</button>` : ''}<button class="admin-button admin-button--danger" type="button" data-action="delete-attendance" data-id="${escapeHTML(row.id)}" aria-label="Hapus absensi pegawai">Hapus</button></td></tr>`;
    }).join('');
    return `<article class="admin-surface"><div class="admin-section-heading"><div><h2>Absensi Pegawai</h2><p>Catat kehadiran pegawai. Waktu dibuat otomatis dan tidak dapat diubah.</p></div><div class="admin-section-actions"><button class="admin-button" type="button" data-action="open-employee-attendance">Tambah Absen Pegawai</button><button class="admin-button admin-button--quiet" type="button" data-action="open-qr">Generate QR pegawai</button></div></div><div class="admin-filter-row"><label class="admin-field"><span>Filter tanggal</span><input class="form-control" type="date" data-attendance-date></label><label class="admin-field"><span>Filter status</span><select class="form-select" data-attendance-status><option value="">Semua status</option><option>Hadir</option><option>Sakit</option><option>Izin</option><option>Alfa</option></select></label></div><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Tanggal</th><th>Pegawai</th><th>Jabatan</th><th>Jam masuk</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${rows || '<tr><td class="admin-empty" colspan="6">Belum ada catatan absensi pegawai.</td></tr>'}</tbody></table></div><p class="admin-notice" data-admin-notice role="status" aria-live="polite"></p></article>`;
  }


  function memberAttendanceMarkup(data, rows) {
    const users = data.users.filter((user) => user.role === 'member');
    const tableRows = rows.map((row) => {
      const member = users.find((user) => String(user.id_user) === String(row.memberId));
      const name = row.name || member?.nama_lengkap || 'Member';
      return `<tr data-attendance-row data-date="${escapeHTML(row.date)}" data-status="${escapeHTML(row.status)}" data-search="${escapeHTML(`${name} ${row.memberId} ${member?.no_telepon || ''}`.toLowerCase())}"><td data-label="Tanggal">${escapeHTML(row.date)}</td><td data-label="Member">${escapeHTML(name)}</td><td data-label="ID Member">${escapeHTML(row.memberId)}</td><td data-label="Jam masuk">${escapeHTML(row.time)}</td><td data-label="Status">${escapeHTML(row.status)}</td><td data-label="Aksi" class="admin-row-actions">${row.recordSource === 'manual' ? `<button class="admin-button admin-button--quiet" type="button" data-action="edit-member-attendance" data-id="${escapeHTML(row.id)}">Ubah</button>` : ''}<button class="admin-button admin-button--danger" type="button" data-action="delete-member-attendance" data-id="${escapeHTML(row.id)}">Hapus</button></td></tr>`;
    }).join('');
    const lookupOptions = users.map((user) => `<option value="${escapeHTML(user.id_user)}" data-name="${escapeHTML(user.nama_lengkap)}" data-phone="${escapeHTML(user.no_telepon || '')}">${escapeHTML(user.nama_lengkap)} · ${escapeHTML(user.id_user)} · ${escapeHTML(user.no_telepon || 'Tanpa telepon')}</option>`).join('');
    return `<article class="admin-surface"><div class="admin-section-heading"><div><h2>Absensi Member</h2><p>Catatan kehadiran disimpan di Supabase. Waktu tidak dapat diedit.</p></div><button class="admin-button" type="button" data-action="open-member-attendance">Tambah Absen Member</button></div><div class="admin-filter-row"><label class="admin-field"><span>Cari member</span><input class="form-control" type="search" data-member-attendance-search placeholder="Nama, ID, atau nomor telepon"></label><label class="admin-field"><span>Filter tanggal</span><input class="form-control" type="date" data-attendance-date></label><label class="admin-field"><span>Filter status</span><select class="form-select" data-attendance-status><option value="">Semua status</option><option>Hadir</option><option>Selesai</option></select></label></div><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Tanggal</th><th>Member</th><th>ID Member</th><th>Jam masuk</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${tableRows || '<tr><td class="admin-empty" colspan="6">Belum ada catatan kehadiran member.</td></tr>'}</tbody></table></div><p class="admin-notice" data-admin-notice role="status" aria-live="polite"></p></article><template data-member-options>${lookupOptions}</template>`;
  }


  function overviewMarkup(data) {
    const users = data.users;
    const transactions = data.transactions;
    const todayTransactions = transactions.filter((item) => (item.date || item.tgl_transaksi || '').slice(0, 10) === localDate());
    const revenue = transactions.filter((item) => item.status === 'disetujui' || item.status === 'Selesai').reduce((sum, item) => sum + Number(item.total ?? item.total_bayar ?? 0), 0);
    const pending = data.serviceTransactions.filter((item) => item.status === 'menunggu').length;
    const counts = getDashboardCounts(data);
    return `<div class="admin-stat-grid"><article><span>Total Member</span><strong>${users.filter((user) => user.role === 'member').length}</strong><small>Semua status akun</small></article><article><span>Transaksi Hari Ini</span><strong>${todayTransactions.length}</strong><small>Data transaksi layanan dan kasir</small></article><article><span>Pendapatan Tercatat</span><strong>${formatMoney(revenue)}</strong><small>Transaksi yang sudah disetujui</small></article></div><article class="admin-surface"><div class="admin-section-heading"><div><h2>Ringkasan Operasional</h2><p>Gunakan pintasan untuk membuka pekerjaan yang perlu ditangani.</p></div><span class="admin-count">${pending} transaksi menunggu</span></div><div class="admin-stat-grid admin-stat-grid--operational"><article><span>Petugas</span><strong>${counts.petugas}</strong><small>Super admin dan kasir</small></article><article><span>Pegawai</span><strong>${counts.pegawai}</strong><small>Data pegawai tercatat</small></article><article><span>Petugas Absensi</span><strong>${counts.petugasAbsensi}</strong><small>Pengguna berperan kasir</small></article><article><span>Member</span><strong>${counts.member}</strong><small>Akun dengan peran member</small></article></div><div class="admin-shortcuts">${[['members', 'Data member'], ['transactions', 'Periksa transaksi'], ['cashier', 'Buka kasir'], ['employee-attendance', 'Catat absensi']].map(([id, label]) => `<button class="admin-shortcut" type="button" data-go-module="${id}">${label}</button>`).join('')}</div><div class="admin-overview-meta"><span>${data.employees.length} pegawai</span><span>${data.products.length} produk pada katalog</span><span>${data.expenses.length} catatan pengeluaran</span></div></article>`;
  }


  function cashierMarkup(data) {
    const available = data.products.filter((product) => product.status === 'Aktif' && Number(product.stock) > 0);
    const users = data.users.filter((user) => user.role === 'member' && user.status_akun === 'aktif');
    const selected = users.map((user) => `<option value="${escapeHTML(user.id_user)}">${escapeHTML(user.nama_lengkap)}</option>`).join('');
    const cartRows = cashierCart.map((item) => `<tr><td data-label="Produk">${escapeHTML(item.name)}</td><td data-label="Jumlah">${item.quantity}</td><td data-label="Subtotal">${formatMoney(item.price * item.quantity)}</td><td data-label="Aksi"><button class="admin-button admin-button--danger" type="button" data-action="cart-remove" data-id="${escapeHTML(item.id)}" aria-label="Hapus ${escapeHTML(item.name)}">Hapus</button></td></tr>`).join('');
    const total = cashierCart.reduce((sum, item) => sum + item.price * item.quantity, 0);
    return `<div class="admin-cashier-layout"><article class="admin-surface"><div class="admin-section-heading"><div><h2>Katalog</h2><p>Pilih produk untuk memasukkannya ke keranjang.</p></div></div><div class="admin-product-list">${available.map((product) => `<div class="admin-product-row"><div><strong>${escapeHTML(product.name)}</strong><small>${escapeHTML(product.category)} · Stok ${product.stock}</small></div><strong>${formatMoney(product.price)}</strong><button class="admin-button" type="button" data-action="cart-add" data-id="${escapeHTML(product.id)}">Tambah</button></div>`).join('') || '<p class="admin-empty">Tidak ada produk aktif dengan stok tersedia. Perbarui katalog produk terlebih dahulu.</p>'}</div></article><article class="admin-surface"><div class="admin-section-heading"><div><h2>Keranjang dan pembayaran</h2><p>Transaksi kasir tersimpan terpisah dari antrean pembayaran member.</p></div></div><label class="admin-field"><span>Member (opsional)</span><select class="form-select" data-cashier-member><option value="">Pembeli umum</option>${selected}</select></label><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Produk</th><th>Jumlah</th><th>Subtotal</th><th>Aksi</th></tr></thead><tbody>${cartRows || '<tr><td class="admin-empty" colspan="4">Keranjang masih kosong. Pilih produk dari katalog.</td></tr>'}</tbody></table></div><div class="admin-checkout"><label class="admin-field"><span>Metode bayar</span><select class="form-select" data-cashier-method><option>Tunai</option><option>Transfer</option><option>Kartu debit</option></select></label><div><span>Total</span><strong>${formatMoney(total)}</strong></div><button class="admin-button" type="button" data-action="checkout" ${total ? '' : 'disabled'}>Selesaikan transaksi</button><p class="admin-notice" data-admin-notice role="status" aria-live="polite"></p></div></article></div>`;
  }

  function transactionsMarkup(data) {
    const serviceRows = data.serviceTransactions;
    const cashierRows = data.sales;
    const users = data.users;
    const rows = [
      ...serviceRows.map((item) => {
        const user = users.find((entry) => entry.id_user === item.id_user);
        const title = item.jenis_transaksi === 'pt' ? 'Personal trainer' : item.jenis_transaksi === 'gym_baru' ? 'Gym baru' : item.biaya_daftar_ulang ? 'Daftar ulang' : 'Perpanjangan gym';
        const actions = item.status === 'menunggu' ? `<button class="admin-button" type="button" data-action="approve-transaction" data-id="${escapeHTML(item.id_transaksi)}">Setujui</button><button class="admin-button admin-button--danger" type="button" data-action="reject-transaction" data-id="${escapeHTML(item.id_transaksi)}">Tolak</button>` : '';
        return `<tr><td data-label="Kode">${escapeHTML(item.kode_transaksi)}</td><td data-label="Jenis">${title}</td><td data-label="Pembeli">${escapeHTML(user?.nama_lengkap || 'Member')}</td><td data-label="Tanggal">${escapeHTML(item.tgl_transaksi)}</td><td data-label="Total">${formatMoney(item.total_bayar)}</td><td data-label="Status">${escapeHTML(item.status)}</td><td data-label="Aksi" class="admin-row-actions">${actions}</td></tr>`;
      }),
      ...cashierRows.map((item) => `<tr><td data-label="Kode">${escapeHTML(item.code)}</td><td data-label="Jenis">Penjualan produk</td><td data-label="Pembeli">${escapeHTML(item.customer || 'Pembeli umum')}</td><td data-label="Tanggal">${escapeHTML(item.date)}</td><td data-label="Total">${formatMoney(item.total)}</td><td data-label="Status">Selesai</td><td data-label="Aksi"><button class="admin-button admin-button--quiet" type="button" data-action="print-receipt" data-id="${escapeHTML(item.id)}">Cetak struk</button></td></tr>`),
    ].join('');
    return `<article class="admin-surface"><div class="admin-section-heading"><div><h2>Data Transaksi</h2><p>Antrean pembayaran layanan tetap memakai data dan persetujuan aplikasi yang sudah ada.</p></div><span class="admin-count">${serviceRows.filter((item) => item.status === 'menunggu').length} menunggu validasi</span></div><label class="admin-search"><span>Cari transaksi</span><input class="form-control" type="search" data-table-search placeholder="Kode, pembeli, atau status"></label><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Kode</th><th>Jenis</th><th>Pembeli</th><th>Tanggal</th><th>Total</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${rows || '<tr><td class="admin-empty" colspan="7">Belum ada transaksi. Pembayaran member atau penjualan kasir akan muncul di sini.</td></tr>'}</tbody></table></div><p class="admin-notice" data-admin-notice role="status" aria-live="polite"></p></article>`;
  }

  function qrMarkup(data, role) {
    assertQrModuleAccess(role);
    const categories = Object.entries(QR_CATEGORIES);
    return `<div class="admin-qr-grid">${categories.map(([key, title]) => {
      const sources = getQrSourceRecords(key, data);
      const records = data.qrRecords.filter((entry) => entry.categoryKey === key);
      const rows = sources.map((source) => {
        const record = records.find((entry) => entry.recordId === source.recordId);
        return `<article class="admin-qr-record"><div class="admin-qr-record__identity"><strong>${escapeHTML(record?.name || source.name)}</strong><span>${escapeHTML(source.recordId)}</span></div>${record ? `<div class="admin-qr-code" data-qr-image data-qr-payload="${escapeHTML(record.payload)}" role="img" aria-label="Kode QR ${escapeHTML(record.name)}"></div><code>${escapeHTML(record.payload)}</code><form class="admin-qr-edit" data-qr-edit-form data-qr-id="${escapeHTML(record.id)}"><label class="admin-field"><span>Nama pada QR</span><input class="form-control" name="name" value="${escapeHTML(record.name)}" required></label><button class="admin-button admin-button--quiet" type="submit">Simpan nama</button></form><div class="admin-qr-record__actions"><button class="admin-button admin-button--quiet" type="button" data-action="generate-qr-record" data-category="${key}" data-id="${escapeHTML(source.recordId)}">Buat ulang tampilan</button><button class="admin-button admin-button--danger" type="button" data-action="delete-qr-record" data-qr-id="${escapeHTML(record.id)}">Hapus QR</button></div>` : `<p class="admin-empty">QR belum dibuat untuk identitas ini.</p><button class="admin-button" type="button" data-action="generate-qr-record" data-category="${key}" data-id="${escapeHTML(source.recordId)}">Buat QR</button>`}<p class="admin-qr-record__notice" data-qr-notice role="status" aria-live="polite"></p></article>`;
      }).join('');
      return `<section class="admin-surface admin-qr-category" data-qr-category="${key}"><div class="admin-section-heading"><div><h2>QR ${title}</h2><p>Payload identitas stabil selama record ini tidak diedit atau dihapus.</p></div><div class="admin-qr-category__actions"><button class="admin-button" type="button" data-action="generate-all-qr" data-category="${key}" ${sources.length ? '' : 'disabled'}>Generate All</button><button class="admin-button admin-button--quiet" type="button" data-action="download-qr-archive" data-category="${key}" ${records.length ? '' : 'disabled'}>Download All (.ZIP)</button></div></div><div class="admin-qr-records">${rows || '<p class="admin-empty">Belum ada identitas untuk kategori ini.</p>'}</div><p class="admin-notice" data-qr-category-notice role="status" aria-live="polite"></p></section>`;
    }).join('')}</div>`;
  }

  function reportsMarkup(data) {
    const today = localTimestamp().date;
    const cards = REPORT_DEFINITIONS.map((definition) => {
      const report = buildReport(definition.type, { date: today }, data);
      const manualRows = definition.type === 'pencairan-akhir'
        ? data.reportRows.filter((row) => row.date === today) : [];
      const manualForm = definition.type === 'pencairan-akhir' ? `<form class="admin-pencairan-form" data-pencairan-form><label class="admin-field"><span>Nama</span><input class="form-control" name="name" type="text" required></label><label class="admin-field"><span>Jumlah (Rp)</span><input class="form-control" name="amount" type="number" min="0" step="1" required></label><label class="admin-field"><span>Metode bayar</span><select class="form-select" name="method"><option value="tunai">Tunai</option><option value="transfer">Transfer</option></select></label><button class="admin-button" type="submit">Tambah baris manual</button></form><div class="admin-pencairan-rows">${manualRows.map((row) => `<div class="admin-pencairan-row"><span>${escapeHTML(row.name)}</span><strong>${formatMoney(row.amount)}</strong><button class="admin-button admin-button--danger" type="button" data-action="delete-pencairan-row" data-id="${escapeHTML(row.id)}">Hapus</button></div>`).join('') || '<p class="admin-empty">Belum ada baris pencairan manual untuk tanggal ini.</p>'}</div>` : '';
      const emptyState = report.rows.length ? '' : '<p class="admin-empty">Belum ada data untuk tanggal ini. Pilih tanggal lain atau tambahkan data melalui modul terkait.</p>';
      return `<article class="admin-surface admin-report-card" data-report-card="${definition.type}"><div class="admin-section-heading"><div><h2>${definition.title}</h2><p>Periode: ${today}</p></div></div><label class="admin-field" for="report-date-${definition.type}"><span>Tanggal laporan</span><input class="form-control" id="report-date-${definition.type}" type="date" value="${today}" data-report-date="${definition.type}"></label>${emptyState}${manualForm}<div class="admin-report-card__actions"><button class="admin-button" type="button" data-action="report-pdf" data-report-type="${definition.type}">PDF / Cetak</button><button class="admin-button admin-button--quiet" type="button" data-action="report-doc" data-report-type="${definition.type}">Unduh DOC</button></div><p class="admin-report-notice" data-report-notice role="status" aria-live="polite" hidden></p></article>`;
    }).join('');
    return `<div class="admin-report-grid"><header class="admin-report-intro"><h2>Generate Laporan</h2><p>Setiap jenis laporan memiliki tanggal dan keluaran sendiri. PDF memakai dialog cetak browser, DOC kompatibel dengan Microsoft Word.</p></header>${cards}</div>`;
  }

  function settingsMarkup(settings) {
    const values = settings || {};
    const fields = [['gymName', 'Nama gym', 'text'], ['address', 'Alamat', 'text'], ['phone', 'Telepon', 'tel'], ['email', 'Email', 'email'], ['openingHours', 'Jam operasional', 'text']];
    return `<article class="admin-surface"><div class="admin-section-heading"><div><h2>Pengaturan Gym</h2><p>Informasi ini dipakai bersama pada footer halaman member dan admin.</p></div></div><form class="admin-record-form" data-admin-form="settings"><div class="admin-form-grid">${fields.map((field) => fieldMarkup(field, values[field[0]], field[0] !== 'email')).join('')}</div><div class="admin-form-actions"><button class="admin-button" type="submit">Simpan pengaturan</button><button class="admin-button admin-button--quiet" type="reset">Pulihkan nilai tersimpan</button></div></form><p class="admin-notice" data-admin-notice role="status" aria-live="polite"></p></article>`;
  }

  function attendanceScannerMarkup() {
    return `<div class="admin-scanner-grid">
      <section class="admin-surface"><h2>Petunjuk pemindaian</h2><p>Pindai kode QR untuk memastikan identitas. Pilih tindakan absensi hanya setelah nama dan kategori cocok.</p><ol class="admin-scanner-tips"><li>Hubungkan scanner USB, lalu pindai ke kolom input.</li><li>Untuk kamera, muat daftar kamera, pilih perangkat, lalu mulai pemindaian.</li><li>Untuk gambar QR, pilih berkas gambar yang jelas.</li><li>Periksa identitas sebelum menekan Absen Masuk atau Absen Pulang.</li></ol></section>
      <section class="admin-surface"><h2>Orang terdeteksi</h2><p>Identitas yang cocok akan tampil di sini. Memindai tidak mengubah data absensi.</p><p data-scanner-empty>Belum ada hasil pemindaian.</p>
        <div class="admin-scanner-identity" data-scanner-identity hidden><dl><dt>Nama</dt><dd data-scanner-name></dd><dt>Kategori</dt><dd data-scanner-category></dd><dt>ID</dt><dd data-scanner-record-id></dd><dt>Status hari ini</dt><dd data-scanner-status></dd></dl><div class="admin-scanner-actions"><button class="admin-button" type="button" data-action="scanner-check-in" disabled>Absen Masuk</button><button class="admin-button admin-button--quiet" type="button" data-action="scanner-check-out" disabled>Absen Pulang</button></div></div>
        <p class="admin-scanner-feedback" data-scanner-feedback role="status" aria-live="polite">Belum ada QR yang dipindai.</p></section>
      <section class="admin-surface"><h2>Kamera dan input QR</h2><div class="admin-scanner-controls">
        <form class="admin-scanner-control" data-scanner-payload-form><label class="admin-field"><span>Input scanner USB</span><input class="form-control" name="payload" type="text" autocomplete="off" spellcheck="false" placeholder="MAXGYM:member:ID" required></label><button class="admin-button" type="submit">Cocokkan identitas</button></form>
        <div class="admin-scanner-control"><label class="admin-field"><span>Pilih kamera</span><select class="form-select" data-scanner-camera-select disabled><option value="">Muat daftar kamera dahulu</option></select></label><div class="admin-scanner-actions"><button class="admin-button admin-button--quiet" type="button" data-action="scanner-enumerate">Muat kamera</button><button class="admin-button" type="button" data-action="scanner-start" disabled>Mulai kamera</button><button class="admin-button admin-button--quiet" type="button" data-action="scanner-stop" disabled>Hentikan kamera</button></div><div class="admin-scanner-camera" id="admin-scanner-camera" aria-label="Pratinjau pemindaian kamera">Pratinjau kamera belum dimulai.</div></div>
        <label class="admin-field"><span>Unggah gambar QR</span><input class="form-control" type="file" accept="image/*" data-scanner-image></label><p class="admin-scanner-note">Kamera dan gambar memakai html5-qrcode dari CDN. Scanner USB tetap dapat dipakai bila pustaka tidak tersedia.</p>
      </div></section>
    </div>`;
  }

  function setScannerFeedback(container, message, isError = false) {
    const feedback = container?.querySelector?.('[data-scanner-feedback]');
    if (!feedback) return;
    feedback.textContent = message;
    feedback.classList.toggle('is-error', isError);
  }

  function resetAttendanceScan(container) {
    activeAttendanceScan = null;
    const identityPanel = container?.querySelector?.('[data-scanner-identity]');
    const emptyState = container?.querySelector?.('[data-scanner-empty]');
    if (identityPanel) identityPanel.hidden = true;
    if (emptyState) { emptyState.hidden = false; emptyState.textContent = 'Belum ada hasil pemindaian.'; }
    container?.querySelectorAll?.('[data-action="scanner-check-in"], [data-action="scanner-check-out"]').forEach((button) => { button.disabled = true; });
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
      return record ? { category: 'member', recordId, name: record.nama_lengkap || 'Member' } : null;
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

  function displayAttendanceScan(container, payload) {
    const decoded = decodeAttendancePayload(payload);
    const identityPanel = container?.querySelector?.('[data-scanner-identity]');
    const emptyState = container?.querySelector?.('[data-scanner-empty]');
    const clearIdentity = (message) => {
      activeAttendanceScan = null;
      if (identityPanel) identityPanel.hidden = true;
      if (emptyState) { emptyState.hidden = false; emptyState.textContent = message; }
      container?.querySelectorAll?.('[data-action="scanner-check-in"], [data-action="scanner-check-out"]').forEach((button) => { button.disabled = true; });
      setScannerFeedback(container, message, true);
    };
    if (!decoded) { clearIdentity('QR tidak valid. Format harus MAXGYM:<kategori>:<id> dengan kategori lowercase yang didukung.'); return null; }
    const identity = findAdminAttendanceIdentity(decoded);
    if (!identity) { clearIdentity('Format QR dikenali, tetapi identitas dengan kategori dan ID tersebut tidak ditemukan.'); return null; }
    activeAttendanceScan = decoded;
    identityPanel.hidden = false;
    emptyState.hidden = true;
    container.querySelector('[data-scanner-name]').textContent = identity.name;
    container.querySelector('[data-scanner-category]').textContent = identity.category;
    container.querySelector('[data-scanner-record-id]').textContent = identity.recordId;
    const record = getAdminTodayAttendance(identity);
    container.querySelector('[data-scanner-status]').textContent = !record ? 'Belum Absen Masuk'
      : record.checkOutTime ? `Masuk ${record.time}, pulang ${record.checkOutTime}` : `Masuk ${record.time}, belum Absen Pulang`;
    container.querySelector('[data-action="scanner-check-in"]').disabled = Boolean(record);
    container.querySelector('[data-action="scanner-check-out"]').disabled = !record || Boolean(record.checkOutTime);
    const feedback = !record
      ? 'Identitas cocok. Absen Pulang belum tersedia; catat Absen Masuk terlebih dahulu.'
      : record.checkOutTime
        ? 'Absensi hari ini sudah lengkap. Pemindaian ulang tidak mengubah catatan.'
        : 'Absen Masuk hari ini sudah tercatat. Pemindaian ulang tidak membuat catatan duplikat; Absen Pulang tersedia.';
    setScannerFeedback(container, feedback);
    return identity;
  }

  function html5QrCodeError() {
    return 'Pustaka html5-qrcode tidak tersedia. Periksa koneksi internet untuk memakai kamera atau unggah gambar QR.';
  }

  function cameraPermissionError(error) {
    const description = `${error?.name || ''} ${error?.message || ''}`;
    return /NotAllowedError|PermissionDeniedError|permission denied|not allowed/i.test(description)
      ? 'Izin kamera ditolak. Izinkan akses kamera di pengaturan browser, lalu coba lagi.'
      : 'Kamera tidak dapat dibuka. Pastikan kamera tersedia dan izinnya diaktifkan.';
  }

  async function stopActiveAttendanceCamera(container) {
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
    if (typeof root.Html5Qrcode !== 'function' || typeof root.Html5Qrcode.getCameras !== 'function') { setScannerFeedback(container, html5QrCodeError(), true); return; }
    setScannerFeedback(container, 'Memuat daftar kamera...');
    try {
      const cameras = await root.Html5Qrcode.getCameras();
      const select = container.querySelector('[data-scanner-camera-select]');
      select.replaceChildren();
      const ownerDocument = container.ownerDocument || root.document;
      cameras.forEach((camera, index) => {
        const option = ownerDocument.createElement('option');
        option.value = camera.id;
        option.textContent = camera.label || `Kamera ${index + 1}`;
        select.appendChild(option);
      });
      select.disabled = cameras.length === 0;
      container.querySelector('[data-action="scanner-start"]').disabled = cameras.length === 0;
      setScannerFeedback(container, cameras.length ? 'Daftar kamera siap. Pilih kamera lalu mulai pemindaian.' : 'Tidak ada kamera yang tersedia pada perangkat ini.', !cameras.length);
    } catch (error) { setScannerFeedback(container, cameraPermissionError(error), true); }
  }

  async function startAttendanceCamera(container, storage) {
    displayAttendanceScan(container, '', storage);
    if (typeof root.Html5Qrcode !== 'function') { setScannerFeedback(container, html5QrCodeError(), true); return; }
    const cameraId = container.querySelector('[data-scanner-camera-select]')?.value;
    if (!cameraId) { setScannerFeedback(container, 'Muat daftar kamera dan pilih perangkat terlebih dahulu.', true); return; }
    await stopActiveAttendanceCamera();
    setScannerFeedback(container, 'Mengaktifkan kamera...');
    try {
      const scanner = new root.Html5Qrcode('admin-scanner-camera');
      activeHtml5QrCode = scanner;
      await scanner.start(cameraId, { fps: 10, qrbox: { width: 220, height: 180 } }, (text) => displayAttendanceScan(container, text, storage), () => {});
      container.querySelector('[data-action="scanner-start"]').disabled = true;
      container.querySelector('[data-action="scanner-stop"]').disabled = false;
      setScannerFeedback(container, 'Kamera aktif. Hasil pindai hanya menampilkan identitas.');
    } catch (error) {
      await stopActiveAttendanceCamera();
      setScannerFeedback(container, cameraPermissionError(error), true);
    }
  }

  async function decodeAttendanceImage(file, container, storage) {
    if (!file) return;
    displayAttendanceScan(container, '', storage);
    if (typeof root.Html5Qrcode !== 'function') { setScannerFeedback(container, html5QrCodeError(), true); return; }
    await stopActiveAttendanceCamera();
    setScannerFeedback(container, 'Membaca gambar QR...');
    let scanner;
    try {
      scanner = new root.Html5Qrcode('admin-scanner-camera');
      displayAttendanceScan(container, await scanner.scanFile(file, true), storage);
    } catch {
      displayAttendanceScan(container, '', storage);
      setScannerFeedback(container, 'Gambar tidak dapat dibaca sebagai QR. Pilih gambar QR yang jelas lalu coba lagi.', true);
    }
    finally { try { await scanner?.clear?.(); } catch { /* Image scanning already releases its preview. */ } }
  }

  function renderAdminModule(moduleId, options = {}) {
    if (!isValidAdminModule(moduleId)) return '';
    if (options.role && !canAccessAdminModule(options.role, moduleId)) return '';
    const data = options.data || readAdminData();
    let html = '';
    if (adminWorkspaceError) {
      html = `<article class="admin-surface"><p class="admin-notice admin-notice--error" role="alert">${escapeHTML(adminWorkspaceError)}</p><button class="admin-button" type="button" data-action="reload-admin-data">Coba lagi</button></article>`;
    } else if (moduleId === 'overview' || moduleId === 'dashboard') html = overviewMarkup(data);
    else if (moduleId === 'employee-attendance') html = employeeAttendanceMarkup({ employees: data.employees, attendance: data.employeeAttendance });
    else if (moduleId === 'scanner') html = attendanceScannerMarkup();
    else if (moduleId === 'member-attendance') html = memberAttendanceMarkup(data, data.memberAttendance);
    else if (RECORD_MODULES[moduleId]) html = recordModuleMarkup(moduleId, data);
    else if (moduleId === 'cashier') html = cashierMarkup(data);
    else if (moduleId === 'transactions') html = transactionsMarkup(data);
    else if (moduleId === 'qr') html = qrMarkup(data, options.role);
    else if (moduleId === 'reports') html = reportsMarkup(data);
    else if (moduleId === 'settings') html = settingsMarkup(data.settings);
    const doc = options.document || root.document;
    const panel = doc?.querySelector?.(`[data-admin-module-panel="${moduleId}"] [data-admin-content]`);
    if (panel) {
      panel.innerHTML = html;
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

  function setNotice(container, message) {
    const notice = container?.querySelector?.('[data-admin-notice]');
    if (notice) notice.textContent = message;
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

    const tables = {
      employees: ['employees', {
        full_name: values.name,
        job_title: values.title,
        department: values.department || '',
        phone: values.phone || '',
        status: values.status,
      }],
      members: ['user_profiles', {
        full_name: values.nama_lengkap,
        phone: values.no_telepon || '',
        address: values.alamat || '',
      }, 'id'],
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
    return unwrapAdminResult(await save(table, payload, idColumn || 'id'));
  }

  async function deleteAdminRecord(moduleId, id) {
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
    try {
      await reloadAdminData();
    } catch (error) {
      adminWorkspaceError = error?.message || 'Data admin gagal dimuat dari Supabase.';
      ADMIN_MODULES.forEach((id) => renderAdminModule(id, { document: doc, role: session?.role }));
      if (moduleId) renderAdminModule(moduleId, { document: doc, role: session?.role });
      throw error;
    }
    populateAdminLookups(doc);
    app?.renderGymFooters?.({ document: doc, settings: currentAdminData.settings });
    ADMIN_MODULES.forEach((id) => renderAdminModule(id, { document: doc, role: session?.role }));
    if (moduleId) renderAdminModule(moduleId, { document: doc, role: session?.role });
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

  function applyTableFilters(container) {
    const search = container.querySelector('[data-table-search]')?.value?.trim().toLowerCase() || '';
    container.querySelectorAll('[data-record-row]').forEach((row) => {
      row.hidden = !String(row.dataset.search || row.textContent).toLowerCase().includes(search);
    });
    const date = container.querySelector('[data-attendance-date]')?.value || '';
    const status = container.querySelector('[data-attendance-status]')?.value || '';
    const memberSearch = container.querySelector('[data-member-attendance-search]')?.value?.trim().toLowerCase() || '';
    container.querySelectorAll('[data-attendance-row]').forEach((row) => {
      const matchesDate = !date || row.dataset.date === date;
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
    const createMemberForm = (options.document || root.document).querySelector('#create-member-form');
    if (createMemberForm && createMemberForm.dataset.adminCreateBound !== 'true') {
      createMemberForm.dataset.adminCreateBound = 'true';
      createMemberForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!canAccessAdminModule(normalizeAdminRole(session?.role), 'members')) return;
        const data = valuesFromForm(createMemberForm);
        const message = (options.document || root.document).querySelector('#create-member-message');
        try {
          unwrapAdminResult(await adminDataAccess().createCashierMember(data));
          await renderActive('members');
          createMemberForm.reset();
          if (message) { message.className = 'form-message'; message.textContent = ''; }
          (options.document || root.document).querySelector('#create-member-modal [data-bs-dismiss="modal"]')?.click();
          const notice = (options.document || root.document).querySelector('#admin-global-notice');
          if (notice) {
            notice.hidden = false;
            notice.className = 'admin-notice alert alert-success';
            notice.textContent = 'Member berhasil didaftarkan dan sudah dapat login.';
          }
        } catch (error) {
          if (message) { message.className = 'form-message alert alert-danger'; message.textContent = error.message; }
        }
      });
    }
    const doc = options.document || root.document;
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

    main.addEventListener('input', (event) => {
      const container = event.target.closest?.('[data-admin-content]');
      if (container && (event.target.matches?.('[data-table-search], [data-member-attendance-search]'))) applyTableFilters(container);
    });
    main.addEventListener('change', async (event) => {
      const container = event.target.closest?.('[data-admin-content]');
      if (!container) return;
      if (event.target.matches?.('[data-scanner-image]')) {
        if (!canAccessAdminModule(normalizeAdminRole(session?.role), 'scanner')) return;
        await decodeAttendanceImage(event.target.files?.[0], container, storage);
        event.target.value = '';
        return;
      }
      if (event.target.matches?.('[data-attendance-date], [data-attendance-status]')) applyTableFilters(container);
    });
    main.addEventListener('submit', async (event) => {
      const scannerForm = event.target.closest?.('[data-scanner-payload-form]');
      if (scannerForm?.matches?.('[data-scanner-payload-form]')) {
        event.preventDefault();
        if (!canAccessAdminModule(normalizeAdminRole(session?.role), 'scanner')) return;
        const container = scannerForm.closest('[data-admin-content]');
        const input = scannerForm.elements.namedItem('payload');
        displayAttendanceScan(container, input.value);
        input.value = '';
        input.focus();
        return;
      }
      const form = event.target.closest?.('[data-admin-form]');
      if (!form) return;
      event.preventDefault();
      const moduleId = form.dataset.adminForm;
      if (moduleId && !canAccessAdminModule(normalizeAdminRole(session?.role), moduleId)) return;
      const values = valuesFromForm(form);
      if (moduleId === 'members' && !values.id) return;
      try {
        await saveAdminRecord(moduleId, values);
        closeAdminModal();
        await renderActive(moduleId);
        const noticeContainer = (options.document || root.document)
          .querySelector(`[data-admin-module-panel="${moduleId}"] [data-admin-content]`);
        setNotice(noticeContainer, 'Perubahan berhasil disimpan ke Supabase.');
      } catch (error) {
        setNotice(form.closest('[data-admin-content]') || form.closest('#admin-record-modal'), error.message || 'Perubahan gagal disimpan.');
      }
    });

    main.addEventListener('click', async (event) => {
      const target = event.target.closest?.('[data-action], [data-go-module]');
      if (!target) return;
      const moduleId = target.dataset.module || target.dataset.goModule || main.querySelector('[data-admin-module-panel]:not([hidden])')?.dataset.adminModulePanel;
      if (moduleId && !canAccessAdminModule(normalizeAdminRole(session?.role), moduleId)) return;
      const currentContainer = target.closest('[data-admin-content]');
      if (target.dataset.goModule) {
        const button = (options.document || root.document).querySelector(`[data-admin-module="${target.dataset.goModule}"]`);
        button?.click();
        return;
      }
      const action = target.dataset.action;
      const id = target.dataset.id;
      if (moduleId !== 'scanner') void stopActiveAttendanceCamera();
      if (action === 'reload-admin-data') {
        try { await renderActive(moduleId); } catch (error) { setNotice(currentContainer, error.message); }
      } else if (action === 'scanner-enumerate') {
        void enumerateAttendanceCameras(currentContainer);
      } else if (action === 'scanner-start') {
        void startAttendanceCamera(currentContainer, storage);
      } else if (action === 'scanner-stop') {
        void stopActiveAttendanceCamera().then(() => {
          currentContainer.querySelector('[data-action="scanner-stop"]').disabled = true;
          currentContainer.querySelector('[data-action="scanner-start"]').disabled = !currentContainer.querySelector('[data-scanner-camera-select]').value;
          setScannerFeedback(currentContainer, 'Kamera dihentikan. Identitas terakhir tetap ditampilkan.');
        });
      } else if (action === 'scanner-check-in' || action === 'scanner-check-out') {
        const decoded = activeAttendanceScan;
        const attendanceAction = action === 'scanner-check-in' ? 'check_in' : 'check_out';
        try {
          if (!decoded) throw new Error('Pindai identitas sebelum mencatat absensi.');
          unwrapAdminResult(await adminDataAccess().recordAttendance({
            category: decoded.category,
            recordId: decoded.recordId,
            action: attendanceAction,
          }));
          await renderActive('scanner');
          const scannerContent = (options.document || root.document)
            .querySelector('[data-admin-module-panel="scanner"] [data-admin-content]');
          displayAttendanceScan(scannerContent, `MAXGYM:${decoded.category}:${decoded.recordId}`);
          setScannerFeedback(scannerContent, attendanceAction === 'check_in' ? 'Absen masuk berhasil disimpan.' : 'Absen pulang berhasil disimpan.');
        } catch (error) {
          setScannerFeedback(currentContainer, error.message || 'Absensi gagal disimpan.', true);
        }
      } else if (action === 'open-admin-modal') {
        if (adminModalContext) adminModalContext.trigger = target;
        openAdminModal(target.dataset.module);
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
        const record = records.find((item) => String(item[idKey]) === String(id));
        if (!record) return;
        if (action === 'edit-record') {
          if (adminModalContext) adminModalContext.trigger = target;
          openAdminModal(target.dataset.module, id);
        } else {
          try {
            await deleteAdminRecord(target.dataset.module, id);
            await renderActive(target.dataset.module);
          } catch (error) { setNotice(currentContainer, error.message || 'Data gagal dihapus.'); }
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
          try {
            unwrapAdminResult(await adminDataAccess().deleteAttendanceRecord({ attendanceId: id, category: 'member' }));
            await renderActive('member-attendance');
          } catch (error) { setNotice(currentContainer, error.message || 'Absensi gagal dihapus.'); }
        } else {
          if (adminModalContext) adminModalContext.trigger = target;
          openAdminModal('member-attendance', id);
        }
      } else if (action === 'edit-attendance' || action === 'delete-attendance') {
        const record = currentAdminData.employeeAttendance.find((row) => row.id === id);
        if (!record) return;
        if (action === 'delete-attendance') {
          try {
            unwrapAdminResult(await adminDataAccess().deleteAttendanceRecord({ attendanceId: id, category: 'pegawai' }));
            await renderActive('employee-attendance');
          } catch (error) { setNotice(currentContainer, error.message || 'Absensi gagal dihapus.'); }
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
      } else if (action === 'cart-add') {
        const product = currentAdminData.products.find((item) => item.id === id);
        if (!product || product.status !== 'Aktif' || Number(product.stock) < 1) return;
        const inCart = cashierCart.find((item) => item.id === id);
        if (inCart) {
          if (inCart.quantity >= Number(product.stock)) return;
          inCart.quantity += 1;
        } else cashierCart.push({ id, name: product.name, price: Number(product.price), quantity: 1 });
        renderActive('cashier');
      } else if (action === 'cart-remove') {
        cashierCart = cashierCart.filter((item) => item.id !== id);
        renderActive('cashier');
      } else if (action === 'checkout') {
        if (!cashierCart.length) return;
        try {
          const memberId = currentContainer.querySelector('[data-cashier-member]')?.value || null;
          const method = (currentContainer.querySelector('[data-cashier-method]')?.value || 'Tunai').toLowerCase();
          const saleId = unwrapAdminResult(await adminDataAccess().checkoutProductSale({
            items: cashierCart.map((item) => ({ productId: item.id, quantity: item.quantity })),
            memberId,
            paymentMethod: method.includes('kartu') ? 'kartu' : method,
          }));
          cashierCart = [];
          await renderActive('cashier');
          const sale = currentAdminData.sales.find((item) => item.id === saleId);
          const cashierContent = (options.document || root.document).querySelector('[data-admin-module-panel="cashier"] [data-admin-content]');
          setNotice(cashierContent, sale ? `Transaksi ${sale.code} berhasil disimpan.` : 'Transaksi berhasil disimpan ke Supabase.');
        } catch (error) {
          setNotice(currentContainer, error.message || 'Transaksi kasir gagal disimpan.');
        }
      } else if (action === 'copy-qr') {
        const payload = currentContainer.dataset.qrPayload;
        if (payload && root.navigator?.clipboard?.writeText) root.navigator.clipboard.writeText(payload);
        setNotice(currentContainer, payload ? 'Payload QR disalin.' : 'Buat payload terlebih dahulu.');
      } else if (action === 'print-receipt') {
        printReceipt(id, currentAdminData);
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
        link.download = 'laporan-maxgym.csv';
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
    const activeModule = doc.querySelector('[data-admin-module-panel]:not([hidden])')?.dataset.adminModulePanel || 'overview';
    try {
      await reloadAdminData();
    } catch (error) {
      adminWorkspaceError = error?.message || 'Data admin gagal dimuat dari Supabase.';
    }
    bindAdminContent(options, app, session, storage, main);
    bindTaskSixActions(options, session, storage, main);
    populateAdminLookups(doc);
    app?.renderGymFooters?.({ document: doc, settings: currentAdminData.settings });
    ADMIN_MODULES.forEach((moduleId) => renderAdminModule(moduleId, { storage, document: doc, role: session?.role }));
    renderAdminModule(activeModule, { storage, document: doc, role: session?.role });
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

  function makeQrRecord(category, source) {
    const key = normalizeQrCategory(category);
    const timestamp = new Date().toISOString();
    qrSequence += 1;
    return {
      id: `QR-${Date.now()}-${qrSequence}`,
      category: QR_CATEGORIES[key],
      recordId: source.recordId,
      name: source.name,
      payload: `MAXGYM:${key}:${source.recordId}`,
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
    { type: 'absen-pegawai', title: 'Laporan Absen Pegawai', columns: ['Nama Pegawai', 'Tanggal', 'Absen Masuk', 'Absen Pulang', 'Status'] },
    { type: 'absen-member', title: 'Laporan Absen Member', columns: ['Nama Member', 'Tanggal', 'Absen Masuk', 'Absen Pulang', 'Status'] },
    { type: 'absen-member-pt', title: 'Laporan Absen Member PT', columns: ['Nama Member', 'Tanggal', 'Absen Masuk', 'Absen Pulang', 'Status'] },
    { type: 'data-pegawai', title: 'Laporan Data Pegawai', columns: ['ID Pegawai', 'Nama', 'Jabatan', 'Bagian', 'Telepon', 'Status'] },
    { type: 'data-member', title: 'Laporan Data Member', columns: ['ID Member', 'Nama', 'Email', 'Telepon', 'Status'] },
    { type: 'transaksi', title: 'Laporan Transaksi', columns: ['Kode', 'Jenis', 'Pembeli', 'Tanggal', 'Total', 'Status'] },
    { type: 'keuangan', title: 'Laporan Keuangan', columns: ['Tanggal', 'Jenis', 'Keterangan', 'Pemasukan', 'Pengeluaran', 'Selisih'] },
    { type: 'keseluruhan', title: 'Laporan Keseluruhan', columns: ['Tanggal', 'Bagian', 'ID', 'Nama atau Keterangan', 'Status', 'Nilai'] },
    { type: 'pencairan-akhir', title: 'Laporan Pencairan - Laporan Akhir', columns: ['Tanggal', 'Nama', 'Jumlah'] },
  ];

  function reportDateMatches(record, date) {
    if (!date) return true;
    const value = record.date || record.tgl_transaksi || record.created_at || '';
    return String(value).slice(0, 10) === date;
  }

  function buildReport(type, filters = {}, source = currentAdminData) {
    const definition = REPORT_DEFINITIONS.find((item) => item.type === type);
    if (!definition) throw new Error('Jenis laporan tidak dikenal.');
    const date = String(filters.date || '').trim();
    const data = source || EMPTY_ADMIN_DATA;
    const users = data.users || [];
    const members = users.filter((record) => record.role === 'member');
    const employees = data.employees || [];
    const employeeAttendance = data.employeeAttendance || [];
    const memberAttendance = data.memberAttendance || [];
    const serviceTransactions = data.serviceTransactions || [];
    const sales = data.sales || [];
    const transactions = [
      ...serviceTransactions.map((record) => ({
        code: record.kode_transaksi || record.id_transaksi || record.id,
        kind: record.jenis_transaksi === 'pt' ? 'Personal trainer' : record.jenis_transaksi === 'gym_baru' ? 'Gym baru' : 'Layanan gym',
        customer: users.find((user) => user.id_user === record.id_user)?.nama_lengkap || 'Member',
        date: record.tgl_transaksi || record.created_at,
        total: Number(record.total_bayar ?? record.total ?? 0),
        status: record.status,
      })),
      ...sales.map((record) => ({
        code: record.code || record.id,
        kind: 'Penjualan produk',
        customer: record.customer || 'Pembeli umum',
        date: record.date,
        total: Number(record.total || 0),
        status: record.status || 'Selesai',
      })),
    ];
    const expenses = data.expenses || [];
    const approvedTransactions = transactions.filter((record) => record.status === 'disetujui' || record.status === 'Selesai');
    const manualRows = data.reportRows || [];
    let rows = [];

    if (type === 'absen-pegawai') {
      rows = employeeAttendance.filter((record) => reportDateMatches(record, date)).map((record) => [
        employees.find((employee) => String(employee.id || employee.id_user) === String(record.employeeId))?.name || 'Pegawai',
        record.date || '', record.time || '', record.checkOutTime || '', record.status || '',
      ]);
    } else if (type === 'absen-member' || type === 'absen-member-pt') {
      rows = memberAttendance.filter((record) => {
        const isPt = record.isPt === true || record.is_pt === true || record.category === 'pt'
          || record.type === 'pt' || record.jenis === 'pt' || record.jenis_transaksi === 'pt';
        return reportDateMatches(record, date) && (type === 'absen-member-pt' ? isPt : !isPt);
      }).map((record) => [
        record.name || members.find((member) => member.id_user === record.memberId)?.nama_lengkap || 'Member',
        record.date || '', record.time || '', record.checkOutTime || '', record.status || '',
      ]);
    } else if (type === 'data-pegawai') {
      rows = employees.map((record) => [record.id || record.id_user || '', record.name || record.nama_lengkap || '', record.title || record.jabatan || '', record.department || record.bagian || '', record.phone || record.no_telepon || '', record.status || '']);
    } else if (type === 'data-member') {
      rows = members.map((record) => [record.id_user || '', record.nama_lengkap || '', record.email || '', record.no_telepon || '', record.status_akun || '']);
    } else if (type === 'transaksi') {
      rows = transactions.filter((record) => reportDateMatches(record, date)).map((record) => [record.code || '', record.kind, record.customer, record.date || '', formatMoney(record.total), record.status || '']);
    } else if (type === 'keuangan') {
      rows = [
        ...approvedTransactions.filter((record) => reportDateMatches(record, date)).map((record) => [record.date || '', 'Pemasukan', record.kind, formatMoney(record.total), formatMoney(0), formatMoney(record.total)]),
        ...expenses.filter((record) => reportDateMatches(record, date)).map((record) => [record.date || '', 'Pengeluaran', record.description || record.category || '', formatMoney(0), formatMoney(record.amount), formatMoney(-Number(record.amount || 0))]),
      ];
    } else if (type === 'pencairan-akhir') {
      rows = manualRows.filter((record) => reportDateMatches(record, date)).map((record) => [record.date || '', record.name || '', formatMoney(record.amount)]);
    } else {
      rows = [
        ...employeeAttendance.filter((record) => reportDateMatches(record, date)).map((record) => [record.date || '', 'Absensi Pegawai', record.id || '', employees.find((employee) => String(employee.id || employee.id_user) === String(record.employeeId))?.name || 'Pegawai', record.status || '', '']),
        ...memberAttendance.filter((record) => reportDateMatches(record, date)).map((record) => [record.date || '', 'Absensi Member', record.id || '', record.name || 'Member', record.status || '', '']),
        ...employees.map((record) => ['', 'Data Pegawai', record.id || '', record.name || record.nama_lengkap || '', record.status || '', '']),
        ...members.map((record) => ['', 'Data Member', record.id_user || '', record.nama_lengkap || '', record.status_akun || '', '']),
        ...transactions.filter((record) => reportDateMatches(record, date)).map((record) => [record.date || '', record.kind, record.code || '', record.customer, record.status || '', formatMoney(record.total)]),
        ...expenses.filter((record) => reportDateMatches(record, date)).map((record) => [record.date || '', 'Pengeluaran', record.id || '', record.description || record.category || '', '', formatMoney(record.amount)]),
        ...manualRows.filter((record) => reportDateMatches(record, date)).map((record) => [record.date || '', 'Pencairan-Akhir', record.id || '', record.name || '', '', formatMoney(record.amount)]),
      ];
    }
    return { title: definition.title, period: date || 'Semua tanggal', columns: definition.columns, rows };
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

  async function downloadQrArchive(category, storage = root.localStorage) {
    const role = getApp()?.getSession?.(storage)?.role;
    return downloadQrArchiveForRole(category, storage, role);
  }

  async function downloadQrArchiveForRole(category, storage, role) {
    assertQrModuleAccess(role);
    const key = normalizeQrCategory(category);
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
    link.download = `maxgym-qr-${key}.zip`;
    root.document.body.appendChild(link);
    link.click();
    link.remove?.();
    deferObjectUrlRevocation(link.href);
  }

  async function downloadQrArchiveFromData(category, data, role) {
    assertQrModuleAccess(role);
    const key = normalizeQrCategory(category);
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
    link.download = `maxgym-qr-${key}.zip`;
    root.document.body.appendChild(link);
    link.click();
    link.remove?.();
    deferObjectUrlRevocation(link.href);
  }

  function deferObjectUrlRevocation(url) {
    (root.setTimeout || setTimeout)(() => root.URL.revokeObjectURL(url), 1000);
  }

  function reportTable(report) {
    return `<table><thead><tr>${report.columns.map((column) => `<th>${escapeHTML(column)}</th>`).join('')}</tr></thead><tbody>${report.rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHTML(cell)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${report.columns.length}">Tidak ada data untuk periode ini.</td></tr>`}</tbody></table>`;
  }

  function openReportPrint(report) {
    const popup = root.open?.('', '_blank');
    if (!popup) throw new Error('Jendela laporan tidak dapat dibuka. Izinkan pop-up lalu coba lagi.');
    popup.document.open();
    popup.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${escapeHTML(report.title)}</title><style>body{font:14px Arial,sans-serif;color:#111827;margin:32px}h1{font-size:24px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #b8c0cc;padding:8px;text-align:left}th{background:#eef1f5}@media print{body{margin:12mm}}</style></head><body><h1>${escapeHTML(report.title)}</h1><p>Periode: ${escapeHTML(report.period)}</p>${reportTable(report)}</body></html>`);
    popup.document.close();
    popup.focus?.();
    popup.print?.();
  }

  function downloadReportDoc(report) {
    if (!root.document?.body || !root.URL?.createObjectURL) throw new Error('Browser tidak dapat menyiapkan dokumen DOC.');
    const documentHtml = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${escapeHTML(report.title)}</title></head><body><h1>${escapeHTML(report.title)}</h1><p>Periode: ${escapeHTML(report.period)}</p>${reportTable(report)}</body></html>`;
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
    const ensureQrRecord = async (category, source) => {
      const key = normalizeQrCategory(category);
      const existing = currentAdminData.qrRecords.find((record) =>
        record.categoryKey === key && record.recordId === source.recordId);
      if (existing) return existing;
      const payload = `MAXGYM:${key}:${source.recordId}`;
      const identity = key === 'pegawai' ? { employee_id: source.recordId }
        : key === 'member' ? { member_id: source.recordId }
          : { staff_account_id: source.recordId };
      return unwrapAdminResult(await adminDataAccess().insertAdminRecord('qr_codes', {
        category: key,
        ...identity,
        payload,
        ...(session?.id_user ? { created_by: session.id_user } : {}),
      }));
    };
    main.addEventListener('submit', async (event) => {
      const form = event.target.closest?.('[data-qr-edit-form], [data-pencairan-form]');
      if (!form) return;
      if (!form.matches?.('[data-qr-edit-form], [data-pencairan-form]')) return;
      const formModule = form.matches('[data-qr-edit-form]') ? 'qr' : 'reports';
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
          const date = container.querySelector('[data-report-date="pencairan-akhir"]')?.value || localTimestamp().date;
          const values = valuesFromForm(form);
          unwrapAdminResult(await adminDataAccess().insertAdminRecord('payout_report_rows', {
            payout_date: date,
            description: values.name.trim(),
            amount: Number(values.amount),
            payment_method: values.method,
          }));
          await renderActive('reports');
          setTaskSixNotice(doc.querySelector('[data-admin-module-panel="reports"] [data-admin-content]'), 'Baris pencairan manual tersimpan di Supabase.', false, '[data-report-notice]');
        }
      } catch (error) {
        setTaskSixNotice(container, error.message, true, form.matches('[data-pencairan-form]') ? '[data-report-notice]' : '[data-qr-category-notice]');
      }
    });
    main.addEventListener('click', async (event) => {
      const target = event.target.closest?.('[data-action]');
      if (!target) return;
      const action = target.dataset.action;
      if (!['generate-all-qr', 'generate-qr-record', 'delete-qr-record', 'download-qr-archive', 'report-pdf', 'report-doc', 'delete-pencairan-row'].includes(action)) return;
      const container = target.closest('[data-admin-content]');
      const moduleId = action.startsWith('report-') ? 'reports' : action.includes('pencairan') ? 'reports' : 'qr';
      if (!canAccessAdminModule(normalizeAdminRole(session?.role), moduleId)) return;
      try {
        if (action === 'generate-all-qr') {
          assertQrModuleAccess(session?.role);
          const key = normalizeQrCategory(target.dataset.category);
          for (const source of getQrSourceRecords(key, currentAdminData)) {
            await ensureQrRecord(key, source);
          }
          await renderActive('qr');
        } else if (action === 'generate-qr-record') {
          assertQrModuleAccess(session?.role);
          const key = normalizeQrCategory(target.dataset.category);
          const source = getQrSourceRecords(key, currentAdminData).find((record) => record.recordId === target.dataset.id);
          if (!source) throw new Error('Data identitas tidak ditemukan atau sudah dihapus.');
          await ensureQrRecord(key, source);
          await renderActive('qr');
        } else if (action === 'delete-qr-record') {
          assertQrModuleAccess(session?.role);
          unwrapAdminResult(await adminDataAccess().deleteAdminRecord('qr_codes', target.dataset.qrId));
          await renderActive('qr');
        } else if (action === 'download-qr-archive') {
          assertQrModuleAccess(session?.role);
          await downloadQrArchiveFromData(target.dataset.category, currentAdminData, session?.role);
          setTaskSixNotice(target.closest('[data-qr-category]'), 'Arsip ZIP berhasil diunduh.', false, '[data-qr-category-notice]');
        } else if (action === 'report-pdf' || action === 'report-doc') {
          const type = target.dataset.reportType;
          const card = target.closest('[data-report-card]');
          const date = card.querySelector(`[data-report-date="${type}"]`)?.value || '';
          const report = buildReport(type, { date }, currentAdminData);
          if (action === 'report-pdf') openReportPrint(report);
          else downloadReportDoc(report);
        } else if (action === 'delete-pencairan-row') {
          unwrapAdminResult(await adminDataAccess().deleteAdminRecord('payout_report_rows', target.dataset.id));
          await renderActive('reports');
        }
      } catch (error) {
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
    switchAdminModule,
    initAdminShell,
    renderAdminModule,
    createEmployeeQrPayload,
    refreshEmployeeQr,
    buildReceipt,
    printReceipt,
    ADMIN_MODULES,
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
  };
  Object.assign(api, { getQrRecords, generateQrForRecord, downloadQrArchive, buildReport });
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
