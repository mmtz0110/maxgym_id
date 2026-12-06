(function (root) {
  const tarif = root.MaxGymTarif || (typeof require === 'function' ? require('./tarif.js') : null);
  const DEMO_DATA = {
    users: [
      {
        id_user: 'USR-001',
        nama_lengkap: 'Rizky Pratama',
        tempat_lahir: 'Bandung',
        tanggal_lahir: '1998-06-12',
        jenis_kelamin: 'L',
        no_telepon: '081200000001',
        email: 'rizky@maxgym.id',
        alamat: 'Bandung',
        password: 'rizky123',
        role: 'member',
        status_akun: 'aktif',
        created_at: '2026-11-01T08:00:00.000Z',
      },
      {
        id_user: 'USR-002',
        nama_lengkap: 'Nadia Putri',
        tempat_lahir: 'Bandung',
        tanggal_lahir: '2000-03-20',
        jenis_kelamin: 'P',
        no_telepon: '081200000002',
        email: 'nadia@maxgym.id',
        alamat: 'Bandung',
        password: 'nadia123',
        role: 'member',
        status_akun: 'aktif',
        created_at: '2026-08-01T08:00:00.000Z',
      },
      {
        id_user: 'USR-003',
        nama_lengkap: 'Budi Santoso',
        tempat_lahir: 'Cimahi',
        tanggal_lahir: '1995-10-02',
        jenis_kelamin: 'L',
        no_telepon: '081200000003',
        email: 'budi@maxgym.id',
        alamat: 'Cimahi',
        password: 'budi123',
        role: 'member',
        status_akun: 'aktif',
        created_at: '2026-05-01T08:00:00.000Z',
      },
      {
        id_user: 'USR-004',
        nama_lengkap: 'Admin MaxGym',
        tempat_lahir: '',
        tanggal_lahir: '',
        jenis_kelamin: '',
        no_telepon: '',
        email: 'admin@maxgym.id',
        alamat: '',
        password: 'admin123',
        role: 'super_admin',
        status_akun: 'aktif',
        created_at: '2026-11-01T08:00:00.000Z',
      },
      {
        id_user: 'USR-005',
        nama_lengkap: 'Kasir MaxGym',
        tempat_lahir: '',
        tanggal_lahir: '',
        jenis_kelamin: '',
        no_telepon: '',
        email: 'kasir@maxgym.id',
        alamat: '',
        password: 'kasir123',
        role: 'kasir',
        status_akun: 'aktif',
        created_at: '2026-11-01T08:00:00.000Z',
      },
    ],
    member_gym: [
      {
        id_member_gym: 'GYM-001',
        id_user: 'USR-001',
        tgl_mulai: '2026-11-05',
        tgl_expired: '2027-01-05',
        durasi_bulan: 2,
        bulan_bonus: 0,
        jenis: 'baru',
        status: 'aktif',
      },
      {
        id_member_gym: 'GYM-002',
        id_user: 'USR-002',
        tgl_mulai: '2026-07-15',
        tgl_expired: '2026-10-15',
        durasi_bulan: 3,
        bulan_bonus: 0,
        jenis: 'baru',
        status: 'expired',
      },
      {
        id_member_gym: 'GYM-003',
        id_user: 'USR-003',
        tgl_mulai: '2026-04-01',
        tgl_expired: '2026-08-01',
        durasi_bulan: 4,
        bulan_bonus: 0,
        jenis: 'baru',
        status: 'expired',
      },
    ],
    paket_pt: [],
    transaksi: [],
    promo: [
      {
        id_promo: 'PROMO-001',
        id_admin: 'USR-004',
        judul: 'Contoh informasi MaxGym',
        deskripsi: 'Konten contoh. Admin dapat menggantinya melalui panel Info.',
        jenis_promo: 'informasi',
        nilai_diskon: 0,
        tgl_mulai: '2026-01-01',
        tgl_selesai: '2027-12-31',
        status_aktif: true,
      },
    ],
  };

  function normalizeAdminRole(role) {
    const normalized = String(role || '').trim().toLowerCase();
    if (normalized === 'super_admin' || normalized === 'admin') return 'super_admin';
    if (normalized === 'kasir') return 'kasir';
    return null;
  }

  function getAdminModules(role) {
    const normalizedRole = normalizeAdminRole(role);
    const kasirModules = [
      'dashboard', 'employee-attendance', 'member-attendance', 'scanner', 'members',
      'products', 'cashier', 'transactions', 'qr', 'reports', 'expenses', 'settings',
    ];
    if (normalizedRole === 'kasir') return [...kasirModules];
    if (normalizedRole === 'super_admin') return [...kasirModules, 'employees', 'payroll', 'staff'];
    return [];
  }

  function canAccessAdminModule(role, moduleId) {
    const canonicalModule = moduleId === 'overview' ? 'dashboard' : moduleId;
    return getAdminModules(role).includes(canonicalModule);
  }

  function initializeStore(storage = root.localStorage) {
    if (!storage) throw new Error('Penyimpanan browser tidak tersedia.');
    Object.entries(DEMO_DATA).forEach(([key, value]) => {
      if (storage.getItem(key) === null) storage.setItem(key, JSON.stringify(value));
    });
    const users = JSON.parse(storage.getItem('users') || '[]');
    DEMO_DATA.users.forEach((demoUser) => {
      if (!users.some((user) => user.id_user === demoUser.id_user)) users.push(demoUser);
    });
    users.forEach((user) => {
      const demoUser = DEMO_DATA.users.find((demo) =>
        demo.id_user === user.id_user || String(demo.email).toLowerCase() === String(user.email || '').toLowerCase()
      );
      if (demoUser) user.role = demoUser.role;
    });
    storage.setItem('users', JSON.stringify(users));
  }

  function login(email, password, storage = root.localStorage) {
    initializeStore(storage);
    const users = JSON.parse(storage.getItem('users'));
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const user = users.find((item) => item.email.toLowerCase() === normalizedEmail && item.password === password);
    if (!user || user.status_akun !== 'aktif') return null;

    const session = { id_user: user.id_user, role: user.role, nama_lengkap: user.nama_lengkap };
    storage.setItem('session', JSON.stringify(session));
    return session;
  }

  function loginMember(email, password, storage = root.localStorage) {
    const session = login(email, password, storage);
    if (!session || session.role !== 'member') {
      if (session) logout(storage);
      return null;
    }
    return session;
  }

  function getSession(storage = root.localStorage) {
    const session = JSON.parse(storage?.getItem('session') || 'null');
    if (!session) return null;

    const demoUser = DEMO_DATA.users.find((user) =>
      user.id_user === session.id_user
      || (session.email && user.email.toLowerCase() === String(session.email).toLowerCase())
    );
    if (demoUser && session.role !== demoUser.role) {
      session.role = demoUser.role;
      storage?.setItem('session', JSON.stringify(session));
    }
    return session;
  }

  function guardRoute(page, storage = root.localStorage) {
    if (!page || page === 'login' || page === 'admin-login' || page === 'admin-dashboard') return null;
    const session = getSession(storage);
    if (!session) return 'index.html';
    if (page === 'admin' && !normalizeAdminRole(session.role)) return 'dashboard.html';
    return null;
  }

  function guardAdminRoute(session, allowedRoles = ['super_admin', 'kasir']) {
    const role = normalizeAdminRole(session?.role);
    if (!role) return 'index.html';
    const allowed = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
    return allowed.some((allowedRole) => normalizeAdminRole(allowedRole) === role) ? null : 'index.html';
  }

  function logout(storage = root.localStorage) {
    storage?.removeItem('session');
  }

  function readList(storage, key) {
    return JSON.parse(storage.getItem(key) || '[]');
  }

  function writeList(storage, key, value) {
    storage.setItem(key, JSON.stringify(value));
  }

  function registerUser(data, storage = root.localStorage) {
    initializeStore(storage);
    const required = ['nama_lengkap', 'email', 'password', 'tanggal_lahir', 'no_telepon'];
    if (required.some((key) => !String(data[key] || '').trim())) {
      throw new Error('Lengkapi semua data wajib.');
    }

    const users = readList(storage, 'users');
    const email = data.email.trim().toLowerCase();
    if (users.some((user) => user.email.toLowerCase() === email)) {
      throw new Error('Email sudah terdaftar.');
    }
    if (data.password.length < 6) throw new Error('Password minimal 6 karakter.');

    const user = {
      id_user: `USR-${Date.now()}`,
      nama_lengkap: data.nama_lengkap.trim(),
      tempat_lahir: (data.tempat_lahir || '').trim(),
      tanggal_lahir: data.tanggal_lahir,
      jenis_kelamin: data.jenis_kelamin || '',
      no_telepon: data.no_telepon.trim(),
      email,
      alamat: (data.alamat || '').trim(),
      password: data.password,
      role: 'member',
      status_akun: 'menunggu',
      created_at: new Date().toISOString(),
    };
    users.push(user);
    writeList(storage, 'users', users);
    return { ...user, password: undefined };
  }

  function createMemberByCashier(data, cashierSession, storage = root.localStorage) {
    initializeStore(storage);
    if (!cashierSession || !canAccessAdminModule(cashierSession.role, 'members')) {
      throw new Error('Akses kasir diperlukan untuk membuat akun member.');
    }
    const required = ['nama_lengkap', 'email', 'no_telepon', 'password'];
    if (required.some((key) => !String(data[key] || '').trim())) {
      throw new Error('Lengkapi nama, email, nomor telepon, dan password.');
    }
    if (String(data.password).length < 6) throw new Error('Password minimal 6 karakter.');

    const users = readList(storage, 'users');
    const email = String(data.email).trim().toLowerCase();
    if (users.some((user) => String(user.email || '').toLowerCase() === email)) {
      throw new Error('Email sudah terdaftar.');
    }

    const user = {
      id_user: `USR-${Date.now()}`,
      nama_lengkap: String(data.nama_lengkap).trim(),
      tempat_lahir: String(data.tempat_lahir || '').trim(),
      tanggal_lahir: String(data.tanggal_lahir || '').trim(),
      jenis_kelamin: String(data.jenis_kelamin || '').trim(),
      no_telepon: String(data.no_telepon).trim(),
      email,
      alamat: String(data.alamat || '').trim(),
      password: String(data.password),
      role: 'member',
      status_akun: 'aktif',
      created_at: new Date().toISOString(),
    };
    users.push(user);
    writeList(storage, 'users', users);
    return { ...user, password: undefined };
  }

  function getMemberGym(userId, storage = root.localStorage) {
    return readList(storage, 'member_gym')
      .filter((member) => member.id_user === userId)
      .sort((left, right) => right.tgl_expired.localeCompare(left.tgl_expired))[0] || null;
  }

  function isGymActive(userId, storage = root.localStorage, today = new Date().toISOString().slice(0, 10)) {
    const member = getMemberGym(userId, storage);
    return Boolean(member && member.status === 'aktif' && member.tgl_expired >= today);
  }

  function createTransaction(data, storage = root.localStorage, today = new Date().toISOString().slice(0, 10)) {
    initializeStore(storage);
    const users = readList(storage, 'users');
    const user = users.find((item) => item.id_user === data.id_user);
    if (!user || user.status_akun !== 'aktif') throw new Error('Akun member belum aktif.');

    let biayaLayanan;
    let biayaAdmin = 0;
    let biayaRegistrasiExtend = 0;
    let biayaDaftarUlang = 0;
    let diskon = 0;
    let bonusGymBulan = 0;
    let totalBayar;
    let membership = getMemberGym(user.id_user, storage);
    const durasi = Number(data.durasi_bulan);

    if (data.jenis_transaksi === 'gym_baru') {
      if (membership) throw new Error('Akun ini sudah memiliki riwayat gym. Gunakan Perpanjang.');
      const rincian = tarif.hitungDaftarBaru(durasi);
      ({ biayaLayanan, biayaAdmin, totalBayar } = rincian);
    } else if (data.jenis_transaksi === 'gym_extend') {
      if (!membership) throw new Error('Data keanggotaan gym tidak ditemukan.');
      const rincian = tarif.hitungExtendGym(durasi, membership.tgl_expired, today);
      ({ biayaLayanan, biayaRegistrasiExtend, biayaDaftarUlang, totalBayar } = rincian);
    } else if (data.jenis_transaksi === 'pt') {
      if (!isGymActive(user.id_user, storage, today)) {
        throw new Error('Layanan PT hanya tersedia untuk member dengan gym aktif.');
      }
      const rincian = tarif.hitungPT(data.jenis_paket_pt, durasi);
      ({ biayaLayanan, diskon, bonusGymBulan, totalBayar } = rincian);
    } else {
      throw new Error('Jenis transaksi tidak dikenal.');
    }

    const transaksi = readList(storage, 'transaksi');
    const dateCode = today.replaceAll('-', '');
    const sequence = String(transaksi.filter((item) => item.kode_transaksi.startsWith(`TRX-${dateCode}`)).length + 1).padStart(3, '0');
    const transaction = {
      id_transaksi: `TRX-${dateCode}-${sequence}`,
      kode_transaksi: `TRX-${dateCode}-${sequence}`,
      id_user: user.id_user,
      id_admin: null,
      id_member_gym: membership?.id_member_gym || null,
      id_paket_pt: null,
      id_promo: null,
      jenis_transaksi: data.jenis_transaksi,
      jenis_paket_pt: data.jenis_paket_pt || null,
      durasi_bulan: durasi,
      biaya_layanan: biayaLayanan,
      biaya_admin: biayaAdmin,
      biaya_registrasi_extend: biayaRegistrasiExtend,
      biaya_daftar_ulang: biayaDaftarUlang,
      diskon,
      bonus_gym_bulan: bonusGymBulan,
      total_bayar: totalBayar,
      metode_bayar: data.metode_bayar || 'transfer',
      bukti_bayar: data.bukti_bayar || '',
      status: 'menunggu',
      tgl_transaksi: `${today}T12:00:00.000Z`,
    };
    transaksi.unshift(transaction);
    writeList(storage, 'transaksi', transaksi);
    return transaction;
  }

  function requireAdmin(admin) {
    if (!admin || !normalizeAdminRole(admin.role)) throw new Error('Aksi ini hanya untuk admin.');
  }

  function approveTransaction(transactionId, admin, storage = root.localStorage, today = new Date().toISOString().slice(0, 10)) {
    requireAdmin(admin);
    const transactions = readList(storage, 'transaksi');
    const transaction = transactions.find((item) => item.id_transaksi === transactionId);
    if (!transaction || transaction.status !== 'menunggu') throw new Error('Transaksi tidak tersedia untuk divalidasi.');

    const members = readList(storage, 'member_gym');
    const userMember = members.find((item) => item.id_member_gym === transaction.id_member_gym)
      || members.find((item) => item.id_user === transaction.id_user);

    if (transaction.jenis_transaksi === 'gym_baru') {
      const newMember = {
        id_member_gym: `GYM-${Date.now()}`,
        id_user: transaction.id_user,
        tgl_mulai: today,
        tgl_expired: tarif.tambahBulan(today, transaction.durasi_bulan),
        durasi_bulan: transaction.durasi_bulan,
        bulan_bonus: 0,
        jenis: 'baru',
        status: 'aktif',
      };
      members.push(newMember);
      transaction.id_member_gym = newMember.id_member_gym;
    } else if (transaction.jenis_transaksi === 'gym_extend') {
      if (!userMember) throw new Error('Data keanggotaan gym tidak ditemukan.');
      const reRegistration = transaction.biaya_daftar_ulang > 0;
      const start = !reRegistration && userMember.tgl_expired > today ? userMember.tgl_expired : today;
      userMember.tgl_mulai = start;
      userMember.tgl_expired = tarif.tambahBulan(start, transaction.durasi_bulan);
      userMember.durasi_bulan = reRegistration ? transaction.durasi_bulan : userMember.durasi_bulan + transaction.durasi_bulan;
      userMember.jenis = reRegistration ? 'daftar_ulang' : 'extend';
      userMember.status = 'aktif';
    } else if (transaction.jenis_transaksi === 'pt') {
      const paket = readList(storage, 'paket_pt');
      const start = today;
      paket.unshift({
        id_paket_pt: `PT-${Date.now()}`,
        id_user: transaction.id_user,
        jenis_paket: transaction.jenis_paket_pt,
        durasi_bulan: transaction.durasi_bulan,
        tgl_mulai: start,
        tgl_selesai: tarif.tambahBulan(start, transaction.durasi_bulan),
        harga_normal: transaction.biaya_layanan,
        diskon: transaction.diskon,
        bonus_gym_bulan: transaction.bonus_gym_bulan,
        status: 'aktif',
      });
      writeList(storage, 'paket_pt', paket);
      if (transaction.bonus_gym_bulan > 0) {
        if (!userMember) throw new Error('Data keanggotaan gym tidak ditemukan.');
        const baseDate = userMember.tgl_expired > today ? userMember.tgl_expired : today;
        userMember.tgl_expired = tarif.tambahBulan(baseDate, transaction.bonus_gym_bulan);
        userMember.bulan_bonus += transaction.bonus_gym_bulan;
        userMember.status = 'aktif';
      }
    }

    transaction.status = 'disetujui';
    transaction.id_admin = admin.id_user;
    writeList(storage, 'member_gym', members);
    writeList(storage, 'transaksi', transactions);
    return transaction;
  }

  function rejectTransaction(transactionId, admin, storage = root.localStorage) {
    requireAdmin(admin);
    const transactions = readList(storage, 'transaksi');
    const transaction = transactions.find((item) => item.id_transaksi === transactionId);
    if (!transaction || transaction.status !== 'menunggu') throw new Error('Transaksi tidak tersedia untuk divalidasi.');
    transaction.status = 'ditolak';
    transaction.id_admin = admin.id_user;
    writeList(storage, 'transaksi', transactions);
    return transaction;
  }

  function approveRegistration(userId, admin, storage = root.localStorage) {
    requireAdmin(admin);
    const users = readList(storage, 'users');
    const user = users.find((item) => item.id_user === userId && item.status_akun === 'menunggu');
    if (!user) throw new Error('Pendaftaran tidak tersedia untuk divalidasi.');
    user.status_akun = 'aktif';
    writeList(storage, 'users', users);
    return { ...user, password: undefined };
  }

  function rejectRegistration(userId, admin, storage = root.localStorage) {
    requireAdmin(admin);
    const users = readList(storage, 'users');
    const user = users.find((item) => item.id_user === userId && item.status_akun === 'menunggu');
    if (!user) throw new Error('Pendaftaran tidak tersedia untuk divalidasi.');
    user.status_akun = 'ditolak';
    writeList(storage, 'users', users);
    return { ...user, password: undefined };
  }

  function savePromo(data, admin, storage = root.localStorage) {
    requireAdmin(admin);
    const promos = readList(storage, 'promo');
    const promo = {
      id_promo: data.id_promo || `PROMO-${Date.now()}`,
      id_admin: admin.id_user,
      judul: String(data.judul || '').trim(),
      deskripsi: String(data.deskripsi || '').trim(),
      jenis_promo: data.jenis_promo || 'informasi',
      nilai_diskon: Number(data.nilai_diskon || 0),
      tgl_mulai: data.tgl_mulai,
      tgl_selesai: data.tgl_selesai,
      status_aktif: data.status_aktif !== false,
    };
    if (!promo.judul || !promo.deskripsi) throw new Error('Judul dan deskripsi promo wajib diisi.');
    const existingIndex = promos.findIndex((item) => item.id_promo === promo.id_promo);
    if (existingIndex >= 0) promos[existingIndex] = promo;
    else promos.unshift(promo);
    writeList(storage, 'promo', promos);
    return promo;
  }

  function setPromoStatus(promoId, active, admin, storage = root.localStorage) {
    requireAdmin(admin);
    const promos = readList(storage, 'promo');
    const promo = promos.find((item) => item.id_promo === promoId);
    if (!promo) throw new Error('Promo tidak ditemukan.');
    promo.status_aktif = Boolean(active);
    writeList(storage, 'promo', promos);
    return promo;
  }

  function updateProfile(userId, changes, storage = root.localStorage) {
    const users = readList(storage, 'users');
    const user = users.find((item) => item.id_user === userId);
    if (!user) throw new Error('Akun tidak ditemukan.');
    const email = String(changes.email || '').trim().toLowerCase();
    if (users.some((item) => item.id_user !== userId && item.email.toLowerCase() === email)) {
      throw new Error('Email sudah digunakan akun lain.');
    }
    ['nama_lengkap', 'tempat_lahir', 'tanggal_lahir', 'jenis_kelamin', 'no_telepon', 'email', 'alamat']
      .forEach((key) => { if (changes[key] !== undefined) user[key] = String(changes[key]).trim(); });
    writeList(storage, 'users', users);
    return { ...user, password: undefined };
  }

  function changePassword(userId, currentPassword, newPassword, storage = root.localStorage) {
    const users = readList(storage, 'users');
    const user = users.find((item) => item.id_user === userId);
    if (!user || user.password !== currentPassword) throw new Error('Password saat ini tidak sesuai.');
    if (String(newPassword).length < 6) throw new Error('Password baru minimal 6 karakter.');
    user.password = newPassword;
    writeList(storage, 'users', users);
  }

  function updateQueryString(search, key, value) {
    const params = new URLSearchParams(search);
    if (value === null || value === undefined || value === '') params.delete(key);
    else params.set(key, value);
    const query = params.toString();
    return query ? `?${query}` : '';
  }

  function updatePageQuery(key, value) {
    const url = new URL(root.location.href);
    url.search = updateQueryString(url.search, key, value);
    root.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }

  function shouldHideHeader(currentY, previousY, isHidden) {
    if (currentY <= 80) return false;
    if (currentY - previousY > 3) return true;
    if (previousY - currentY > 3) return false;
    return isHidden;
  }

  function showFormMessage(element, message, type) {
    element.textContent = message;
    element.className = `form-message alert alert-${type}`;
  }

  function clearFieldError(form, name) {
    const field = form.elements.namedItem(name);
    if (!field || typeof field.focus !== 'function') return;
    field.classList.remove('is-invalid');
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
    root.document.getElementById(`${field.id}-error`)?.remove();
  }

  function showFieldError(form, name, message) {
    const field = form.elements.namedItem(name);
    if (!field || typeof field.focus !== 'function' || !field.id) return false;
    clearFieldError(form, name);
    field.classList.add('is-invalid');
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', `${field.id}-error`);
    const error = root.document.createElement('div');
    error.id = `${field.id}-error`;
    error.className = 'invalid-feedback d-block field-error';
    error.setAttribute('role', 'alert');
    error.textContent = message;
    field.insertAdjacentElement('afterend', error);
    field.focus();
    return true;
  }

  function errorFieldName(form, message) {
    const text = message.toLowerCase();
    if (text.includes('email')) return 'email';
    if (text.includes('password saat ini')) return 'current_password';
    if (text.includes('password')) return form.elements.namedItem('new_password') ? 'new_password' : 'password';
    if (text.includes('tanggal akhir') || text.includes('tanggal mulai')) return 'tgl_selesai';
    if (text.includes('judul')) return 'judul';
    if (text.includes('deskripsi')) return 'deskripsi';
    return null;
  }

  function showFormError(form, messageElement, error) {
    const field = errorFieldName(form, error.message);
    if (field) showFieldError(form, field, error.message);
    showFormMessage(messageElement, error.message, 'danger');
  }

  function bindFieldErrorClearing(form) {
    form.querySelectorAll('input, select, textarea').forEach((field) => {
      const clearError = () => {
        clearFieldError(form, field.name);
        const summary = form.querySelector('.form-message');
        if (summary?.classList.contains('alert-danger')) {
          summary.textContent = '';
          summary.className = 'form-message';
        }
      };
      field.addEventListener('input', clearError);
      field.addEventListener('change', clearError);
    });
  }

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
  }

  function formatRupiah(value) {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency', currency: 'IDR', maximumFractionDigits: 0,
    }).format(value || 0);
  }

  function formatDate(value) {
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
    }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
  }

  function daysBetween(from, to) {
    return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
  }

  function todayString() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${now.getFullYear()}-${month}-${day}`;
  }
  function getGymSettings(storage = root.localStorage) {
    const defaults = { gymName: 'MaxGym Performance', address: 'Jl. Merdeka No. 18, Bandung', phone: '022-7000-0000', email: '', openingHours: '06:00–22:00' };
    let settings = {};
    try { settings = JSON.parse(storage?.getItem('admin_settings') || '{}'); } catch { settings = {}; }
    if (!settings || typeof settings !== 'object') settings = {};
    return Object.fromEntries(Object.keys(defaults).map((key) => [key, String(settings[key] ?? defaults[key])]));
  }

  function renderGymFooters(options = {}) {
    const doc = options.document || root.document;
    const settings = getGymSettings(options.storage || root.localStorage);
    if (!doc?.querySelectorAll) return settings;
    doc.querySelectorAll('footer[data-gym-footer]').forEach((footer) => {
      footer.dataset ||= {};
      if (!Object.prototype.hasOwnProperty.call(footer.dataset, 'gymFooterOriginal')) {
        footer.dataset.gymFooterOriginal = footer.innerHTML || '';
      }
      const details = [settings.gymName, settings.address, settings.phone, settings.email, settings.openingHours]
        .filter(Boolean).map(escapeHTML).join(' · ');
      footer.innerHTML = `${footer.dataset.gymFooterOriginal}<br><span class="gym-footer-details">${details}</span>`;
    });
    return settings;
  }


  function renderAppHeader() {
    const header = root.document.querySelector('[data-app-header]');
    const session = getSession();
    const initials = (session?.nama_lengkap || 'MG').split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
    header.innerHTML = `
      <a class="brand-lockup text-decoration-none" href="dashboard.html" aria-label="MaxGym Mobile, beranda">
        <span class="brand-mark" aria-hidden="true">MG</span>
        <span class="brand-name"><strong>MAXGYM</strong><small>PERFORMANCE</small></span>
      </a>
      <a class="header-action text-decoration-none" href="profil.html" aria-label="Buka profil ${escapeHTML(session?.nama_lengkap || 'member')}">
        <span class="header-initial" aria-hidden="true">${escapeHTML(initials)}</span>
      </a>`;
    if (!header.dataset.scrollBehaviorAttached) {
      header.dataset.scrollBehaviorAttached = 'true';
      let previousY = root.scrollY;
      let isHidden = false;
      root.addEventListener('scroll', () => {
        const currentY = Math.max(0, root.scrollY);
        if (root.matchMedia('(min-width: 1024px)').matches) {
          header.classList.remove('app-header--hidden');
          isHidden = false;
          previousY = currentY;
          return;
        }
        if (header.contains(root.document.activeElement)) {
          header.classList.remove('app-header--hidden');
          isHidden = false;
        } else {
          isHidden = shouldHideHeader(currentY, previousY, isHidden);
          header.classList.toggle('app-header--hidden', isHidden);
        }
        previousY = currentY;
      }, { passive: true });
    }
  }

  function initDashboard() {
    renderAppHeader();
    const session = getSession();
    const users = readList(root.localStorage, 'users');
    const user = users.find((item) => item.id_user === session.id_user);
    const today = todayString();
    const member = getMemberGym(session.id_user);
    const name = user?.nama_lengkap?.split(' ')[0] || 'Member';
    root.document.querySelector('#member-name').textContent = name;

    const membershipView = root.document.querySelector('#membership-view');
    if (!member) {
      membershipView.innerHTML = `<div class="empty-state"><i class="bi bi-calendar-plus" aria-hidden="true"></i><strong>Belum ada keanggotaan gym</strong><span>Pilih durasi untuk memulai membership MaxGym.</span><a class="btn btn-primary btn-block mt-3" href="layanan.html?jenis=gym&mode=new">Daftar gym</a></div>`;
    } else {
      const active = isGymActive(session.id_user, root.localStorage, today);
      const remaining = Math.max(0, daysBetween(today, member.tgl_expired) + 1);
      const total = Math.max(1, daysBetween(member.tgl_mulai, member.tgl_expired));
      const progress = Math.max(0, Math.min(100, Math.round((remaining / total) * 100)));
      membershipView.innerHTML = `
        <article class="membership-card">
          <div class="membership-card-top">
            <div><span class="small-label">KEANGGOTAAN GYM</span><h2>${active ? 'MaxGym Regular' : 'Masa aktif berakhir'}</h2></div>
            <span class="status-tag ${active ? 'status-tag--active' : 'status-tag--expired'}">${active ? 'Aktif' : 'Expired'}</span>
          </div>
          <div class="membership-days">${active ? remaining : 0} <small>hari tersisa</small></div>
          <div class="membership-progress" role="progressbar" aria-label="Sisa masa aktif gym" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}"><span style="width:${progress}%"></span></div>
          <div class="membership-meta"><span>Mulai ${formatDate(member.tgl_mulai)}</span><span>Berakhir ${formatDate(member.tgl_expired)}</span></div>
          <a class="btn ${active ? 'btn-outline-light' : 'btn-primary'} btn-block mt-3" href="layanan.html?jenis=gym&mode=extend">${active ? 'Perpanjang keanggotaan' : 'Aktifkan kembali gym'}</a>
        </article>`;
    }

    const ptPackage = readList(root.localStorage, 'paket_pt').find((item) => item.id_user === session.id_user && item.status === 'aktif' && item.tgl_selesai >= today);
    root.document.querySelector('#pt-membership-view').innerHTML = ptPackage
      ? `<div class="d-flex align-items-center justify-content-between gap-2"><div><strong>${ptPackage.jenis_paket === 'bulanan' ? 'PT Bulanan' : `Paket PT ${ptPackage.durasi_bulan} Bulan`}</strong><div class="small-label mt-1">Berlaku sampai ${formatDate(ptPackage.tgl_selesai)}</div></div><span class="status-tag status-tag--active">Aktif</span></div>`
      : `<div class="d-flex align-items-center justify-content-between gap-3"><div><strong class="d-block">Belum ada layanan PT</strong><span class="small-label">Gym harus aktif untuk memilih PT.</span></div><a class="btn btn-dark btn-sm" href="layanan.html?jenis=pt">Lihat opsi</a></div>`;

    const promos = readList(root.localStorage, 'promo').filter((promo) => promo.status_aktif && promo.tgl_mulai <= today && promo.tgl_selesai >= today);
    const promo = promos[0];
    root.document.querySelector('#promo-view').innerHTML = promo
      ? `<div class="promo-copy"><span class="small-label">INFO DEMO</span><h3>${escapeHTML(promo.judul)}</h3><p>${escapeHTML(promo.deskripsi)}</p></div><span class="promo-symbol" aria-hidden="true">MG</span>`
      : `<div class="promo-copy"><span class="small-label">INFO MEMBER</span><h3>Belum ada info aktif</h3><p>Informasi dari MaxGym akan tampil di sini.</p></div>`;

    const latest = readList(root.localStorage, 'transaksi').find((item) => item.id_user === session.id_user);
    const latestTitle = latest?.jenis_transaksi === 'pt'
      ? latest.jenis_paket_pt === 'bulanan' ? 'Personal Trainer bulanan' : `Paket Personal Trainer ${latest.durasi_bulan} bulan`
      : latest?.jenis_transaksi === 'gym_baru' ? 'Pendaftaran gym' : latest?.biaya_daftar_ulang ? 'Daftar ulang gym' : 'Perpanjangan gym';
    root.document.querySelector('#latest-transaction-view').innerHTML = latest
      ? `<div class="d-flex align-items-start justify-content-between gap-2"><div><strong class="d-block">${escapeHTML(latestTitle)}</strong><span class="transaction-code">${escapeHTML(latest.kode_transaksi)} · ${formatDate(latest.tgl_transaksi)}</span><div class="transaction-amount">${formatRupiah(latest.total_bayar)}</div></div><span class="status-tag status-tag--${latest.status === 'disetujui' ? 'approved' : latest.status === 'ditolak' ? 'rejected' : 'pending'}">${latest.status}</span></div>`
      : `<div class="empty-state"><strong>Belum ada transaksi</strong><span>Transaksi layananmu akan tercatat di sini.</span></div>`;
  }

  function initServices() {
    renderAppHeader();
    const session = getSession();
    const today = todayString();
    const member = getMemberGym(session.id_user);
    const serviceMessage = root.document.querySelector('#service-message');
    const gymMonths = root.document.querySelector('#gym-months');
    const ptMonths = root.document.querySelector('#pt-months');
    const checkoutModal = new root.bootstrap.Modal(root.document.querySelector('#checkout-modal'));
    if (tarif) {
      const gymOneMonth = tarif.hitungDaftarBaru(1);
      const ptMonthly = tarif.hitungPT('bulanan', 1);
      const ptThree = tarif.hitungPT('paket_3', 3);
      const ptFour = tarif.hitungPT('paket_4', 4);
      const setText = (selector, text) => { const element = root.document.querySelector(selector); if (element) element.textContent = text; };
      setText('#gym-rate-label', `${formatRupiah(tarif.TARIF.GYM_PER_BULAN)} / bulan`);
      setText('#gym-base-cost', formatRupiah(gymOneMonth.biayaLayanan));
      setText('#gym-admin-cost', formatRupiah(gymOneMonth.biayaAdmin));
      setText('#gym-total-cost', formatRupiah(gymOneMonth.totalBayar));
      setText('#pt-monthly-copy', `${formatRupiah(ptMonthly.totalBayar)} per bulan.`);
      setText('#pt-3-copy', `${formatRupiah(ptThree.totalBayar)}.`);
      setText('#pt-4-copy', `${formatRupiah(ptFour.totalBayar)} setelah diskon ${formatRupiah(ptFour.diskon)}.`);
      setText('#pt-base-cost', formatRupiah(ptMonthly.totalBayar));
      setText('#pt-total-cost', formatRupiah(ptMonthly.totalBayar));
    }
    let gymMode = new URLSearchParams(root.location.search).get('mode') === 'extend' || member ? 'extend' : 'new';
    let checkoutKind = 'gym';

    function showServiceMessage(message, type) {
      showFormMessage(serviceMessage, message, type);
    }

    function setService(name, syncUrl = true) {
      const active = name === 'pt' && isGymActive(session.id_user, root.localStorage, today);
      if (syncUrl) updatePageQuery('jenis', name);
      root.document.querySelectorAll('[data-service-tab]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.serviceTab === name));
      });
      root.document.querySelectorAll('[data-service-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.servicePanel !== name;
      });
      if (name === 'pt') {
        root.document.querySelector('#pt-locked').hidden = active;
        root.document.querySelector('#pt-options').hidden = !active;
      }
    }

    function setGymMode(mode, syncUrl = true) {
      gymMode = mode;
      if (syncUrl) {
        updatePageQuery('jenis', 'gym');
        updatePageQuery('mode', mode);
      }
      root.document.querySelectorAll('[data-gym-mode]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.gymMode === mode));
      });
      root.document.querySelector('#gym-mode-title').textContent = mode === 'new' ? 'Pendaftaran baru' : 'Perpanjangan gym';
      recalculateGym();
    }

    function recalculateGym() {
      const months = Number(gymMonths.value);
      const button = root.document.querySelector('[data-checkout="gym"]');
      const existingMembership = getMemberGym(session.id_user);
      let costs;
      try {
        if (!Number.isInteger(months) || months < 1) throw new RangeError('Durasi minimal 1 bulan.');
        if (gymMode === 'new') {
          if (existingMembership) throw new Error('Akun ini sudah memiliki riwayat gym. Gunakan Perpanjang.');
          costs = tarif.hitungDaftarBaru(months);
        } else {
          if (!existingMembership) throw new Error('Belum ada keanggotaan gym untuk diperpanjang.');
          costs = tarif.hitungExtendGym(months, existingMembership.tgl_expired, today);
        }
        showServiceMessage('', 'success');
        button.disabled = false;
      } catch (error) {
        costs = { biayaLayanan: 0, biayaAdmin: 0, biayaRegistrasiExtend: 0, biayaDaftarUlang: 0, totalBayar: 0 };
        showServiceMessage(error.message, 'danger');
        button.disabled = true;
      }

      root.document.querySelector('#gym-base-label').textContent = costs.biayaDaftarUlang
        ? 'Layanan bulan berikutnya'
        : 'Tarif keanggotaan';
      root.document.querySelector('#gym-base-cost').textContent = formatRupiah(costs.biayaLayanan);
      root.document.querySelector('#gym-admin-row').hidden = gymMode !== 'new' || !costs.biayaAdmin;
      root.document.querySelector('#gym-admin-cost').textContent = formatRupiah(costs.biayaAdmin);
      root.document.querySelector('#gym-extend-row').hidden = !costs.biayaRegistrasiExtend;
      root.document.querySelector('#gym-extend-cost').textContent = formatRupiah(costs.biayaRegistrasiExtend);
      root.document.querySelector('#gym-rereg-row').hidden = !costs.biayaDaftarUlang;
      root.document.querySelector('#gym-rereg-cost').textContent = formatRupiah(costs.biayaDaftarUlang);
      root.document.querySelector('#gym-total-cost').textContent = formatRupiah(costs.totalBayar);
      root.document.querySelector('#gym-cost-note').textContent = costs.biayaDaftarUlang
        ? 'Biaya daftar ulang sudah termasuk bulan pertama.'
        : gymMode === 'new' && months === 3
          ? 'Biaya admin gratis untuk pendaftaran 3 bulan.'
          : gymMode === 'extend' && costs.biayaRegistrasiExtend
            ? 'Biaya registrasi extend dikenakan sekali per transaksi.'
            : 'Rincian diperbarui sesuai durasi dan tanggal expired.';
      return costs;
    }

    function recalculatePT() {
      const option = root.document.querySelector('input[name="jenis_paket_pt"]:checked')?.value || 'bulanan';
      const isMonthly = option === 'bulanan';
      const months = isMonthly ? Number(ptMonths.value) : Number(option.slice(-1));
      const duration = root.document.querySelector('#pt-month-control');
      duration.hidden = !isMonthly;
      ptMonths.disabled = !isMonthly;
      root.document.querySelectorAll('[data-step-target="pt-months"]').forEach((button) => { button.disabled = !isMonthly; });
      let costs = { biayaLayanan: 0, diskon: 0, bonusGymBulan: 0, totalBayar: 0 };
      const checkoutButton = root.document.querySelector('[data-checkout="pt"]');
      try {
        if (!isGymActive(session.id_user, root.localStorage, today)) throw new Error('Layanan PT hanya tersedia untuk member dengan gym aktif.');
        costs = tarif.hitungPT(option, months);
        checkoutButton.disabled = false;
      } catch (error) {
        checkoutButton.disabled = true;
        if (isGymActive(session.id_user, root.localStorage, today)) {
          showServiceMessage(error.message, 'warning');
        }
      }
      root.document.querySelector('#pt-base-cost').textContent = formatRupiah(costs.biayaLayanan);
      root.document.querySelector('#pt-discount-row').hidden = !costs.diskon;
      root.document.querySelector('#pt-discount-cost').textContent = `−${formatRupiah(costs.diskon)}`;
      root.document.querySelector('#pt-bonus').textContent = `${costs.bonusGymBulan} bulan`;
      root.document.querySelector('#pt-total-cost').textContent = formatRupiah(costs.totalBayar);
      return { option, months, costs };
    }

    root.document.querySelectorAll('[data-service-tab]').forEach((button) => {
      button.addEventListener('click', () => setService(button.dataset.serviceTab));
    });
    root.document.querySelectorAll('[data-gym-mode]').forEach((button) => {
      button.addEventListener('click', () => setGymMode(button.dataset.gymMode));
    });
    root.document.querySelectorAll('[data-step-target]').forEach((button) => {
      button.addEventListener('click', () => {
        const input = root.document.getElementById(button.dataset.stepTarget);
        input.value = Math.max(1, (Number(input.value) || 1) + Number(button.dataset.step));
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });
    gymMonths.addEventListener('input', recalculateGym);
    ptMonths.addEventListener('input', recalculatePT);
    root.document.querySelectorAll('input[name="jenis_paket_pt"]').forEach((input) => input.addEventListener('change', recalculatePT));
    root.document.querySelector('[data-locked-extend]').addEventListener('click', () => {
      setService('gym');
      setGymMode('extend');
      showServiceMessage('Selesaikan perpanjangan gym sebelum memilih Personal Trainer.', 'warning');
    });

    root.document.querySelectorAll('[data-checkout]').forEach((button) => {
      button.addEventListener('click', () => {
        checkoutKind = button.dataset.checkout;
        if (checkoutKind === 'gym') {
          recalculateGym();
          if (button.disabled) return;
        }
        if (checkoutKind === 'pt') {
          const selection = recalculatePT();
          if (button.disabled || !selection.costs.totalBayar) return;
        }
        root.document.querySelector('#checkout-title').textContent = checkoutKind === 'gym'
          ? gymMode === 'new' ? 'Pembayaran gym baru' : 'Pembayaran perpanjangan gym'
          : 'Pembayaran Personal Trainer';
        root.document.querySelector('#checkout-message').textContent = '';
        checkoutModal.show();
      });
    });

    const proofInput = root.document.querySelector('#payment-proof');
    function syncProofField() {
      const transfer = root.document.querySelector('input[name="metode_bayar"]:checked').value === 'transfer';
      root.document.querySelector('#proof-field').hidden = !transfer;
      proofInput.required = transfer;
    }
    root.document.querySelectorAll('input[name="metode_bayar"]').forEach((input) => input.addEventListener('change', syncProofField));
    syncProofField();
    root.document.querySelector('#checkout-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (!form.reportValidity()) return;
      const method = new FormData(form).get('metode_bayar');
      const selection = checkoutKind === 'pt' ? recalculatePT() : null;
      try {
        const transaction = createTransaction({
          id_user: session.id_user,
          jenis_transaksi: checkoutKind === 'pt' ? 'pt' : gymMode === 'new' ? 'gym_baru' : 'gym_extend',
          jenis_paket_pt: selection?.option,
          durasi_bulan: selection?.months ?? Number(gymMonths.value),
          metode_bayar: method,
          bukti_bayar: method === 'transfer' ? proofInput.files[0]?.name : '',
        });
        checkoutModal.hide();
        form.reset();
        syncProofField();
        const message = root.document.querySelector('#service-message');
        showFormMessage(message, `Transaksi ${transaction.kode_transaksi} menunggu validasi admin.`, 'success');
      } catch (error) {
        showFormMessage(root.document.querySelector('#checkout-message'), error.message, 'danger');
      }
    });

    const params = new URLSearchParams(root.location.search);
    if (params.get('jenis') === 'pt') setService('pt', false);
    else setService('gym', false);
    setGymMode(gymMode, false);
    recalculatePT();
  }

  function initHistory() {
    renderAppHeader();
    const session = getSession();
    const list = root.document.querySelector('#transaction-list');
    const modal = new root.bootstrap.Modal(root.document.querySelector('#transaction-modal'));
    const filterParam = new URLSearchParams(root.location.search).get('filter');
    let activeFilter = ['gym', 'pt'].includes(filterParam) ? filterParam : 'all';
    root.document.querySelectorAll('[data-history-filter]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.historyFilter === activeFilter));
    });

    function renderTransactions() {
      const transactions = readList(root.localStorage, 'transaksi')
        .filter((item) => item.id_user === session.id_user)
        .filter((item) => activeFilter === 'all' || (activeFilter === 'pt' ? item.jenis_transaksi === 'pt' : item.jenis_transaksi !== 'pt'));
      if (!transactions.length) {
        list.innerHTML = `<div class="empty-state"><i class="bi bi-receipt" aria-hidden="true"></i><strong>Belum ada transaksi</strong><span>Transaksi layanan yang kamu kirim akan tampil di sini.</span><a class="btn btn-dark btn-sm mt-3" href="layanan.html">Pilih layanan</a></div>`;
        return;
      }
      list.innerHTML = transactions.map((item) => {
        const title = item.jenis_transaksi === 'pt'
          ? item.jenis_paket_pt === 'bulanan' ? 'Personal Trainer bulanan' : `Paket Personal Trainer ${item.durasi_bulan} bulan`
          : item.jenis_transaksi === 'gym_baru' ? 'Pendaftaran gym' : item.biaya_daftar_ulang ? 'Daftar ulang gym' : 'Perpanjangan gym';
        const status = item.status === 'disetujui' ? 'approved' : item.status === 'ditolak' ? 'rejected' : 'pending';
        return `<article class="transaction-row">
          <div><h2 class="transaction-title">${escapeHTML(title)}</h2><span class="transaction-code">${escapeHTML(item.kode_transaksi)} · ${formatDate(item.tgl_transaksi)}</span><div class="transaction-amount">${formatRupiah(item.total_bayar)}</div></div>
          <div class="transaction-actions"><span class="status-tag status-tag--${status}">${escapeHTML(item.status)}</span><button class="icon-button" type="button" data-transaction-details="${escapeHTML(item.id_transaksi)}" aria-label="Lihat detail ${escapeHTML(item.kode_transaksi)}"><i class="bi bi-eye" aria-hidden="true"></i></button></div>
        </article>`;
      }).join('');
      list.querySelectorAll('[data-transaction-details]').forEach((button) => {
        button.addEventListener('click', () => {
          const transaction = transactions.find((item) => item.id_transaksi === button.dataset.transactionDetails);
          const rows = [
            ['Tarif layanan', transaction.biaya_layanan],
            ['Biaya admin', transaction.biaya_admin],
            ['Registrasi extend', transaction.biaya_registrasi_extend],
            ['Daftar ulang', transaction.biaya_daftar_ulang],
            ['Diskon', -transaction.diskon],
            ['Bonus gym setelah validasi', transaction.bonus_gym_bulan ? `${transaction.bonus_gym_bulan} bulan` : '0 bulan'],
          ].filter(([, value]) => value && value !== '0 bulan');
          root.document.querySelector('#transaction-detail').innerHTML = `
            <div class="d-flex justify-content-between align-items-start gap-2 mb-3"><div><span class="eyebrow">KODE TRANSAKSI</span><strong class="d-block">${escapeHTML(transaction.kode_transaksi)}</strong></div><span class="status-tag status-tag--${transaction.status === 'disetujui' ? 'approved' : transaction.status === 'ditolak' ? 'rejected' : 'pending'}">${escapeHTML(transaction.status)}</span></div>
            <div class="breakdown-row"><span>Jenis layanan</span><strong>${transaction.jenis_transaksi === 'pt' ? 'Personal Trainer' : transaction.jenis_transaksi === 'gym_baru' ? 'Gym baru' : transaction.biaya_daftar_ulang ? 'Daftar ulang gym' : 'Perpanjangan gym'}</strong></div>
            <div class="breakdown-row"><span>Durasi</span><strong>${transaction.durasi_bulan} bulan</strong></div>
            <div class="breakdown-row"><span>Tanggal</span><strong>${formatDate(transaction.tgl_transaksi)}</strong></div>
            ${rows.map(([label, value]) => `<div class="breakdown-row"><span>${label}</span><strong>${typeof value === 'number' ? formatRupiah(value) : escapeHTML(value)}</strong></div>`).join('')}
            <div class="breakdown-row breakdown-row--total"><span>Total bayar</span><strong>${formatRupiah(transaction.total_bayar)}</strong></div>
            <div class="breakdown-row"><span>Metode bayar</span><strong>${escapeHTML(transaction.metode_bayar)}</strong></div>
            <div class="breakdown-row"><span>Bukti pembayaran</span><strong>${escapeHTML(transaction.bukti_bayar || 'Tidak dilampirkan')}</strong></div>
            <p class="breakdown-note">Bukti pembayaran berupa nama file demo yang tersimpan di browser, bukan file unggahan.</p>`;
          modal.show();
        });
      });
    }

    root.document.querySelectorAll('[data-history-filter]').forEach((button) => {
      button.addEventListener('click', () => {
        activeFilter = button.dataset.historyFilter;
        updatePageQuery('filter', activeFilter === 'all' ? null : activeFilter);
        root.document.querySelectorAll('[data-history-filter]').forEach((item) => {
          item.setAttribute('aria-pressed', String(item === button));
        });
        renderTransactions();
      });
    });
    renderTransactions();
  }

  function initProfile() {
    renderAppHeader();
    const session = getSession();
    const user = readList(root.localStorage, 'users').find((item) => item.id_user === session.id_user);
    const profileForm = root.document.querySelector('#profile-form');
    bindFieldErrorClearing(profileForm);
    Object.entries({
      nama_lengkap: 'profile-name',
      tempat_lahir: 'profile-birthplace',
      tanggal_lahir: 'profile-birthdate',
      jenis_kelamin: 'profile-gender',
      no_telepon: 'profile-phone',
      email: 'profile-email',
      alamat: 'profile-address',
    }).forEach(([key, id]) => { root.document.getElementById(id).value = user[key] || ''; });

    profileForm.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!profileForm.reportValidity()) return;
      try {
        const updated = updateProfile(session.id_user, Object.fromEntries(new FormData(profileForm).entries()));
        const currentSession = { ...session, nama_lengkap: updated.nama_lengkap };
        root.localStorage.setItem('session', JSON.stringify(currentSession));
        showFormMessage(root.document.querySelector('#profile-message'), 'Perubahan profil tersimpan di browser ini.', 'success');
        renderAppHeader();
      } catch (error) {
        showFormError(profileForm, root.document.querySelector('#profile-message'), error);
      }
    });

    const passwordForm = root.document.querySelector('#password-form');
    bindFieldErrorClearing(passwordForm);
    passwordForm.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!passwordForm.reportValidity()) return;
      const data = new FormData(passwordForm);
      try {
        changePassword(session.id_user, data.get('current_password'), data.get('new_password'));
        passwordForm.reset();
        showFormMessage(root.document.querySelector('#password-message'), 'Password berhasil diperbarui.', 'success');
      } catch (error) {
        showFormError(passwordForm, root.document.querySelector('#password-message'), error);
      }
    });

    const today = todayString();
    const promos = readList(root.localStorage, 'promo').filter((promo) => promo.status_aktif && promo.tgl_mulai <= today && promo.tgl_selesai >= today);
    root.document.querySelector('#profile-promo-view').innerHTML = promos.length
      ? promos.map((promo) => `<article class="surface-card surface-card--pad mb-2"><span class="eyebrow">INFO DEMO</span><h3 class="section-title mt-1">${escapeHTML(promo.judul)}</h3><p class="muted small mb-0">${escapeHTML(promo.deskripsi)}</p></article>`).join('')
      : `<div class="empty-state"><strong>Belum ada info aktif</strong><span>Belum ada informasi yang diterbitkan.</span></div>`;

    root.document.querySelector('[data-logout]').addEventListener('click', () => {
      logout();
      root.location.assign('index.html');
    });
  }

  function initAdmin() {
    renderAppHeader();
    const admin = getSession();
    const message = root.document.querySelector('#admin-message');
    const today = todayString();
    const tabs = [...root.document.querySelectorAll('[data-admin-tab]')];
    const panels = [...root.document.querySelectorAll('[data-admin-panel]')];
    const confirmModal = new root.bootstrap.Modal(root.document.querySelector('#admin-confirm-modal'));
    let pendingConfirmation = null;

    function showMessage(text, type = 'success') {
      showFormMessage(message, text, type);
    }

    function activateTab(name, syncUrl = true) {
      tabs.forEach((tab) => tab.setAttribute('aria-selected', String(tab.dataset.adminTab === name)));
      panels.forEach((panel) => { panel.hidden = panel.dataset.adminPanel !== name; });
      if (syncUrl) updatePageQuery('tab', name === 'validate' ? null : name);
    }
    const requestedTab = new URLSearchParams(root.location.search).get('tab');
    activateTab(tabs.some((tab) => tab.dataset.adminTab === requestedTab) ? requestedTab : 'validate', false);
    tabs.forEach((tab) => tab.addEventListener('click', () => activateTab(tab.dataset.adminTab)));

    function askForConfirmation(title, description, action) {
      root.document.querySelector('#admin-confirm-title').textContent = title;
      root.document.querySelector('#admin-confirm-description').textContent = description;
      pendingConfirmation = action;
      confirmModal.show();
    }

    root.document.querySelector('#admin-confirm-action').addEventListener('click', () => {
      const action = pendingConfirmation;
      pendingConfirmation = null;
      confirmModal.hide();
      action?.();
    });

    function renderRegistrations() {
      const users = readList(root.localStorage, 'users');
      const pending = users.filter((user) => user.role === 'member' && user.status_akun === 'menunggu');
      root.document.querySelector('#registration-count').textContent = `${pending.length} menunggu`;
      const list = root.document.querySelector('#pending-registrations');
      list.innerHTML = pending.length ? pending.map((user) => `
        <article class="admin-record">
          <div class="admin-record-head"><div><h3>${escapeHTML(user.nama_lengkap)}</h3><p>${escapeHTML(user.email)} · ${escapeHTML(user.no_telepon)}</p><p>${escapeHTML(user.alamat || 'Alamat belum diisi')}</p></div><span class="status-tag status-tag--pending">Menunggu</span></div>
          <div class="admin-record-actions"><button class="btn btn-success btn-sm" type="button" data-approve-registration="${escapeHTML(user.id_user)}">Setujui</button><button class="btn btn-outline-danger btn-sm" type="button" data-reject-registration="${escapeHTML(user.id_user)}">Tolak</button></div>
        </article>`).join('') : `<div class="empty-state"><strong>Tidak ada pendaftaran menunggu</strong><span>Pendaftaran mandiri baru akan muncul di sini.</span></div>`;
      list.querySelectorAll('[data-approve-registration]').forEach((button) => button.addEventListener('click', () => {
        try {
          const user = approveRegistration(button.dataset.approveRegistration, admin);
          showMessage(`Pendaftaran ${user.nama_lengkap} disetujui.`);
          renderRegistrations();
          renderMembers();
        } catch (error) { showMessage(error.message, 'danger'); }
      }));
      list.querySelectorAll('[data-reject-registration]').forEach((button) => button.addEventListener('click', () => {
        const user = users.find((item) => item.id_user === button.dataset.rejectRegistration);
        askForConfirmation('Tolak pendaftaran?', `Pendaftaran ${user?.nama_lengkap || 'member'} akan ditandai ditolak.`, () => {
          try {
            const rejected = rejectRegistration(button.dataset.rejectRegistration, admin);
            showMessage(`Pendaftaran ${rejected.nama_lengkap} ditolak.`);
            renderRegistrations();
            renderMembers();
          } catch (error) { showMessage(error.message, 'danger'); }
        });
      }));
    }

    function renderTransactions() {
      const transactions = readList(root.localStorage, 'transaksi').filter((item) => item.status === 'menunggu');
      const users = readList(root.localStorage, 'users');
      root.document.querySelector('#transaction-count').textContent = `${transactions.length} menunggu`;
      const list = root.document.querySelector('#pending-transactions');
      list.innerHTML = transactions.length ? transactions.map((item) => {
        const user = users.find((entry) => entry.id_user === item.id_user);
        const service = item.jenis_transaksi === 'pt'
          ? item.jenis_paket_pt === 'bulanan' ? 'PT bulanan' : `Paket PT ${item.durasi_bulan} bulan`
          : item.jenis_transaksi === 'gym_baru' ? 'Gym baru' : item.biaya_daftar_ulang ? 'Daftar ulang gym' : 'Extend gym';
        return `<article class="admin-record">
          <div class="admin-record-head"><div><h3>${escapeHTML(service)}</h3><p>${escapeHTML(user?.nama_lengkap || 'Member')} · ${escapeHTML(item.kode_transaksi)}</p><p>${item.durasi_bulan} bulan · ${escapeHTML(item.metode_bayar)}${item.bukti_bayar ? ` · Bukti: ${escapeHTML(item.bukti_bayar)}` : ''}</p></div><strong class="price">${formatRupiah(item.total_bayar)}</strong></div>
          <div class="admin-record-actions"><button class="btn btn-success btn-sm" type="button" data-approve-transaction="${escapeHTML(item.id_transaksi)}">Setujui pembayaran</button><button class="btn btn-outline-danger btn-sm" type="button" data-reject-transaction="${escapeHTML(item.id_transaksi)}">Tolak</button></div>
        </article>`;
      }).join('') : `<div class="empty-state"><strong>Tidak ada pembayaran menunggu</strong><span>Transaksi yang dikirim member akan muncul di sini.</span></div>`;
      list.querySelectorAll('[data-approve-transaction]').forEach((button) => button.addEventListener('click', () => {
        try {
          const transaction = approveTransaction(button.dataset.approveTransaction, admin, root.localStorage, todayString());
          showMessage(`Transaksi ${transaction.kode_transaksi} disetujui.`);
          renderTransactions();
          renderMembers();
        } catch (error) { showMessage(error.message, 'danger'); }
      }));
      list.querySelectorAll('[data-reject-transaction]').forEach((button) => button.addEventListener('click', () => {
        const transaction = transactions.find((item) => item.id_transaksi === button.dataset.rejectTransaction);
        askForConfirmation('Tolak pembayaran?', `Transaksi ${transaction?.kode_transaksi || ''} akan ditandai ditolak.`, () => {
          try {
            const rejected = rejectTransaction(button.dataset.rejectTransaction, admin);
            showMessage(`Transaksi ${rejected.kode_transaksi} ditolak.`);
            renderTransactions();
          } catch (error) { showMessage(error.message, 'danger'); }
        });
      }));
    }

    const memberSelect = root.document.querySelector('#cashier-member');
    const cashierMonths = root.document.querySelector('#cashier-months');
    function populateMemberSelect() {
      const users = readList(root.localStorage, 'users').filter((user) => user.role === 'member' && user.status_akun === 'aktif');
      const previous = memberSelect.value;
      memberSelect.innerHTML = '<option value="">Pilih member</option>' + users.map((user) => `<option value="${escapeHTML(user.id_user)}">${escapeHTML(user.nama_lengkap)}</option>`).join('');
      if (users.some((user) => user.id_user === previous)) memberSelect.value = previous;
    }

    function calculateCashier() {
      const userId = memberSelect.value;
      const months = Number(cashierMonths.value);
      const button = root.document.querySelector('#cashier-process');
      let costs = { biayaLayanan: 0, biayaRegistrasiExtend: 0, biayaDaftarUlang: 0, totalBayar: 0 };
      try {
        const member = getMemberGym(userId);
        if (!member) throw new Error('Pilih member yang memiliki data gym.');
        if (!Number.isInteger(months) || months < 1) throw new Error('Durasi minimal 1 bulan.');
        costs = tarif.hitungExtendGym(months, member.tgl_expired, today);
        button.disabled = false;
      } catch {
        button.disabled = true;
      }
      root.document.querySelector('#cashier-base-label').textContent = costs.biayaDaftarUlang
        ? 'Layanan bulan berikutnya'
        : 'Tarif keanggotaan';
      root.document.querySelector('#cashier-base').textContent = formatRupiah(costs.biayaLayanan);
      root.document.querySelector('#cashier-registration-row').hidden = !costs.biayaRegistrasiExtend;
      root.document.querySelector('#cashier-registration').textContent = formatRupiah(costs.biayaRegistrasiExtend);
      root.document.querySelector('#cashier-rereg-row').hidden = !costs.biayaDaftarUlang;
      root.document.querySelector('#cashier-rereg').textContent = formatRupiah(costs.biayaDaftarUlang);
      root.document.querySelector('#cashier-total').textContent = formatRupiah(costs.totalBayar);
      return costs;
    }

    memberSelect.addEventListener('change', calculateCashier);
    cashierMonths.addEventListener('input', calculateCashier);
    root.document.querySelectorAll('[data-step-target="cashier-months"]').forEach((button) => button.addEventListener('click', () => {
      cashierMonths.value = Math.max(1, (Number(cashierMonths.value) || 1) + Number(button.dataset.step));
      cashierMonths.dispatchEvent(new Event('input', { bubbles: true }));
    }));
    root.document.querySelector('#cashier-process').addEventListener('click', () => {
      if (!memberSelect.value || !calculateCashier()) return;
      try {
        const transaction = createTransaction({
          id_user: memberSelect.value,
          jenis_transaksi: 'gym_extend',
          durasi_bulan: Number(cashierMonths.value),
          metode_bayar: 'tunai',
        }, root.localStorage, todayString());
        approveTransaction(transaction.id_transaksi, admin, root.localStorage, todayString());
        showMessage(`Perpanjangan ${transaction.kode_transaksi} dicatat dan diaktifkan.`);
        renderMembers();
        populateMemberSelect();
        calculateCashier();
      } catch (error) { showMessage(error.message, 'danger'); }
    });

    function renderMembers() {
      const query = root.document.querySelector('#member-search').value.trim().toLowerCase();
      const users = readList(root.localStorage, 'users').filter((user) => user.role === 'member')
        .filter((user) => `${user.nama_lengkap} ${user.email}`.toLowerCase().includes(query));
      const directory = root.document.querySelector('#member-directory');
      directory.innerHTML = users.length ? users.map((user) => {
        const member = getMemberGym(user.id_user);
        const active = isGymActive(user.id_user, root.localStorage, todayString());
        const tag = user.status_akun !== 'aktif' ? user.status_akun : active ? 'aktif' : member ? 'expired' : 'belum gym';
        const className = tag === 'aktif' ? 'status-tag--active' : tag === 'menunggu' ? 'status-tag--pending' : 'status-tag--expired';
        return `<div class="table-line"><div><strong>${escapeHTML(user.nama_lengkap)}</strong><small>${escapeHTML(user.email)}${member ? ` · Berakhir ${formatDate(member.tgl_expired)}` : ''}</small></div><span class="status-tag ${className}">${escapeHTML(tag)}</span></div>`;
      }).join('') : `<div class="empty-state"><strong>Member tidak ditemukan</strong><span>Coba kata pencarian lain.</span></div>`;
    }
    root.document.querySelector('#member-search').addEventListener('input', renderMembers);

    const promoForm = root.document.querySelector('#promo-form');
    bindFieldErrorClearing(promoForm);
    function renderPromos() {
      const promos = readList(root.localStorage, 'promo');
      const directory = root.document.querySelector('#promo-directory');
      directory.innerHTML = promos.length ? promos.map((promo) => `
        <article class="admin-record">
          <div class="admin-record-head"><div><h3>${escapeHTML(promo.judul)}</h3><p>${escapeHTML(promo.deskripsi)}</p><p>${formatDate(promo.tgl_mulai)} - ${formatDate(promo.tgl_selesai)}</p></div><span class="status-tag ${promo.status_aktif ? 'status-tag--active' : 'status-tag--expired'}">${promo.status_aktif ? 'Aktif' : 'Nonaktif'}</span></div>
          <div class="admin-record-actions"><button class="btn btn-outline-dark btn-sm" type="button" data-edit-promo="${escapeHTML(promo.id_promo)}">Edit info</button><button class="btn btn-outline-dark btn-sm" type="button" data-toggle-promo="${escapeHTML(promo.id_promo)}" data-active="${String(promo.status_aktif)}">${promo.status_aktif ? 'Nonaktifkan' : 'Aktifkan'}</button></div>
        </article>`).join('') : `<div class="empty-state"><strong>Belum ada info</strong><span>Info yang diterbitkan akan tampil di sini.</span></div>`;
      directory.querySelectorAll('[data-edit-promo]').forEach((button) => button.addEventListener('click', () => {
        const promo = promos.find((item) => item.id_promo === button.dataset.editPromo);
        root.document.querySelector('#promo-id').value = promo.id_promo;
        root.document.querySelector('#promo-title').value = promo.judul;
        root.document.querySelector('#promo-description').value = promo.deskripsi;
        root.document.querySelector('#promo-start').value = promo.tgl_mulai;
        root.document.querySelector('#promo-end').value = promo.tgl_selesai;
        activateTab('promos');
        root.document.querySelector('#promo-title').focus();
      }));
      directory.querySelectorAll('[data-toggle-promo]').forEach((button) => button.addEventListener('click', () => {
        const activate = button.dataset.active !== 'true';
        const updateStatus = () => {
          try {
            setPromoStatus(button.dataset.togglePromo, activate, admin);
            renderPromos();
            showFormMessage(root.document.querySelector('#promo-message'), 'Status info diperbarui.', 'success');
          } catch (error) { showFormMessage(root.document.querySelector('#promo-message'), error.message, 'danger'); }
        };
        if (activate) updateStatus();
        else askForConfirmation('Nonaktifkan info?', 'Info ini tidak akan tampil lagi di halaman member.', updateStatus);
      }));
    }
    promoForm.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!promoForm.reportValidity()) return;
      const data = Object.fromEntries(new FormData(promoForm).entries());
      if (data.tgl_selesai < data.tgl_mulai) {
        const error = new Error('Tanggal akhir tidak boleh sebelum tanggal mulai.');
        showFieldError(promoForm, 'tgl_selesai', error.message);
        showFormMessage(root.document.querySelector('#promo-message'), error.message, 'danger');
        return;
      }
      const existing = readList(root.localStorage, 'promo').find((promo) => promo.id_promo === data.id_promo);
      try {
        savePromo({ ...data, status_aktif: existing?.status_aktif ?? true }, admin);
        promoForm.reset();
        root.document.querySelector('#promo-id').value = '';
        showFormMessage(root.document.querySelector('#promo-message'), 'Info tersimpan di browser ini.', 'success');
        renderPromos();
      } catch (error) { showFormError(promoForm, root.document.querySelector('#promo-message'), error); }
    });

    populateMemberSelect();
    calculateCashier();
    renderRegistrations();
    renderTransactions();
    renderMembers();
    renderPromos();
  }

  function initAuthPage() {
    const tabs = [...root.document.querySelectorAll('[data-auth-tab]')];
    const panels = [...root.document.querySelectorAll('[data-auth-panel]')];
    tabs.forEach((tab) => tab.addEventListener('click', () => {
      updatePageQuery('tab', tab.dataset.authTab === 'login' ? null : tab.dataset.authTab);
      tabs.forEach((item) => item.setAttribute('aria-selected', String(item === tab)));
      panels.forEach((panel) => { panel.hidden = panel.dataset.authPanel !== tab.dataset.authTab; });
    }));
    const requestedTab = new URLSearchParams(root.location.search).get('tab');
    const initialTab = tabs.find((tab) => tab.dataset.authTab === requestedTab);
    if (initialTab) initialTab.click();

    root.document.querySelectorAll('[data-demo-email]').forEach((button) => {
      button.addEventListener('click', () => {
        root.document.querySelector('#login-email').value = button.dataset.demoEmail;
        root.document.querySelector('#login-password').value = button.dataset.demoPassword;
        root.document.querySelector('#login-email').focus();
      });
    });

    const loginForm = root.document.querySelector('#login-form');
    bindFieldErrorClearing(loginForm);
    loginForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const message = root.document.querySelector('#login-message');
      if (!form.reportValidity()) return;
      const data = new FormData(form);
      const user = loginMember(data.get('email'), data.get('password'));
      if (!user) {
        showFieldError(form, 'password', 'Periksa email dan password, atau minta admin mengaktifkan akun.');
        showFormMessage(message, 'Email atau password salah, atau akun belum aktif.', 'danger');
        return;
      }
      root.location.assign('dashboard.html');
    });


  }

  const api = {
    DEMO_DATA,
    initializeStore,
    login,
    loginMember,
    getSession,
    guardRoute,
    guardAdminRoute,
    normalizeAdminRole,
    getAdminModules,
    canAccessAdminModule,
    logout,
    registerUser,
    createMemberByCashier,
    getMemberGym,
    isGymActive,
    createTransaction,
    approveTransaction,
    rejectTransaction,
    approveRegistration,
    rejectRegistration,
    savePromo,
    setPromoStatus,
    updateProfile,
    changePassword,
    updateQueryString,
    shouldHideHeader,
    initAuthPage,
    initDashboard,
    initServices,
    initHistory,
    initProfile,
  };
  Object.assign(api, { getGymSettings, renderGymFooters });
  root.MaxGymApp = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  if (root.document && root.localStorage) {
    initializeStore();
    renderGymFooters();
    const redirect = guardRoute(root.document.body?.dataset.page);
    if (redirect) root.location.replace(redirect);
    else if (root.document.body?.dataset.page === 'login') initAuthPage();
    else if (root.document.body?.dataset.page === 'dashboard') initDashboard();
    else if (root.document.body?.dataset.page === 'layanan') initServices();
    else if (root.document.body?.dataset.page === 'riwayat') initHistory();
    else if (root.document.body?.dataset.page === 'profil') initProfile();
    else if (root.document.body?.dataset.page === 'admin') initAdmin();
  }
})(globalThis);