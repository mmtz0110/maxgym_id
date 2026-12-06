const test = require('node:test');
const assert = require('node:assert/strict');
const {
  initializeStore,
  login,
  registerUser,
  createTransaction,
  approveTransaction,
  approveRegistration,
  rejectRegistration,
  rejectTransaction,
  savePromo,
  setPromoStatus,
} = require('../assets/js/app.js');

function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test('self-registration creates a pending member account', () => {
  const storage = createStorage();
  initializeStore(storage);

  const user = registerUser({
    nama_lengkap: 'Sari Wulandari',
    tempat_lahir: 'Bandung',
    tanggal_lahir: '2001-04-12',
    jenis_kelamin: 'P',
    no_telepon: '081200000005',
    email: 'sari@maxgym.id',
    alamat: 'Bandung',
    password: 'sari123',
  }, storage);

  assert.equal(user.status_akun, 'menunggu');
  assert.throws(() => registerUser({
    nama_lengkap: 'Sari Wulandari',
    tanggal_lahir: '2001-04-12',
    no_telepon: '081200000005',
    email: user.email,
    password: 'sari123',
  }, storage), /email/i);
});

test('PT purchase is blocked for an expired gym membership', () => {
  const storage = createStorage();
  initializeStore(storage);

  assert.throws(() => createTransaction({
    id_user: 'USR-002',
    jenis_transaksi: 'pt',
    jenis_paket_pt: 'paket_4',
    durasi_bulan: 4,
    metode_bayar: 'transfer',
    bukti_bayar: 'bukti.png',
  }, storage, '2026-12-05'), /gym aktif/i);
});

test('expired members cannot bypass extension rules with a new-member purchase', () => {
  const storage = createStorage();
  initializeStore(storage);

  assert.throws(() => createTransaction({
    id_user: 'USR-002',
    jenis_transaksi: 'gym_baru',
    durasi_bulan: 1,
    metode_bayar: 'tunai',
  }, storage, '2026-12-05'), /Gunakan Perpanjang/i);
});

test('PT bonus is applied only after an admin approves the transaction', () => {
  const storage = createStorage();
  initializeStore(storage);
  const memberBefore = JSON.parse(storage.getItem('member_gym'))[0];
  const transaction = createTransaction({
    id_user: 'USR-001',
    jenis_transaksi: 'pt',
    jenis_paket_pt: 'paket_4',
    durasi_bulan: 4,
    metode_bayar: 'transfer',
    bukti_bayar: 'bukti.png',
  }, storage, '2026-12-05');

  assert.equal(JSON.parse(storage.getItem('member_gym'))[0].tgl_expired, memberBefore.tgl_expired);

  const admin = login('admin@maxgym.id', 'admin123', storage);
  approveTransaction(transaction.id_transaksi, admin, storage, '2026-12-05');

  const memberAfter = JSON.parse(storage.getItem('member_gym'))[0];
  const approved = JSON.parse(storage.getItem('transaksi'))[0];
  assert.equal(memberAfter.tgl_expired, '2027-02-05');
  assert.equal(memberAfter.bulan_bonus, 1);
  assert.equal(approved.status, 'disetujui');
});

test('only an admin can approve a transaction', () => {
  const storage = createStorage();
  initializeStore(storage);
  const transaction = createTransaction({
    id_user: 'USR-001',
    jenis_transaksi: 'gym_extend',
    durasi_bulan: 1,
    metode_bayar: 'transfer',
    bukti_bayar: 'bukti.png',
  }, storage, '2026-12-05');

  assert.throws(() => approveTransaction(transaction.id_transaksi, {
    id_user: 'USR-001',
    role: 'member',
  }, storage, '2026-12-05'), /admin/i);
});

test('approved re-registration records its type and starts a fresh membership', () => {
  const storage = createStorage();
  initializeStore(storage);
  const transaction = createTransaction({
    id_user: 'USR-003',
    jenis_transaksi: 'gym_extend',
    durasi_bulan: 2,
    metode_bayar: 'tunai',
  }, storage, '2026-12-05');
  const admin = login('admin@maxgym.id', 'admin123', storage);

  approveTransaction(transaction.id_transaksi, admin, storage, '2026-12-05');

  const member = JSON.parse(storage.getItem('member_gym')).find((item) => item.id_user === 'USR-003');
  assert.equal(transaction.total_bayar, 450000);
  assert.equal(member.tgl_mulai, '2026-12-05');
  assert.equal(member.tgl_expired, '2027-02-05');
  assert.equal(member.jenis, 'daftar_ulang');
  assert.equal(member.durasi_bulan, 2);
});

test('admin can approve a pending registration', () => {
  const storage = createStorage();
  initializeStore(storage);
  const user = registerUser({
    nama_lengkap: 'Sari Wulandari',
    tanggal_lahir: '2001-04-12',
    no_telepon: '081200000005',
    email: 'sari@maxgym.id',
    password: 'sari123',
  }, storage);
  const admin = login('admin@maxgym.id', 'admin123', storage);

  approveRegistration(user.id_user, admin, storage);

  const savedUser = JSON.parse(storage.getItem('users')).find((item) => item.id_user === user.id_user);
  assert.equal(savedUser.status_akun, 'aktif');
});

test('admin can reject a pending registration', () => {
  const storage = createStorage();
  initializeStore(storage);
  const user = registerUser({
    nama_lengkap: 'Sari Wulandari',
    tanggal_lahir: '2001-04-12',
    no_telepon: '081200000005',
    email: 'sari@maxgym.id',
    password: 'sari123',
  }, storage);
  const admin = login('admin@maxgym.id', 'admin123', storage);

  rejectRegistration(user.id_user, admin, storage);

  const savedUser = JSON.parse(storage.getItem('users')).find((item) => item.id_user === user.id_user);
  assert.equal(savedUser.status_akun, 'ditolak');
});

test('rejected transaction leaves membership unchanged', () => {
  const storage = createStorage();
  initializeStore(storage);
  const before = JSON.parse(storage.getItem('member_gym'))[0].tgl_expired;
  const transaction = createTransaction({
    id_user: 'USR-001',
    jenis_transaksi: 'gym_extend',
    durasi_bulan: 1,
    metode_bayar: 'tunai',
  }, storage, '2026-12-05');
  const admin = login('admin@maxgym.id', 'admin123', storage);

  rejectTransaction(transaction.id_transaksi, admin, storage);

  assert.equal(JSON.parse(storage.getItem('member_gym'))[0].tgl_expired, before);
  assert.equal(JSON.parse(storage.getItem('transaksi'))[0].status, 'ditolak');
});

test('admin can publish and deactivate an information promo', () => {
  const storage = createStorage();
  initializeStore(storage);
  const admin = login('admin@maxgym.id', 'admin123', storage);
  const promo = savePromo({
    judul: 'Jadwal kelas',
    deskripsi: 'Tanyakan jadwal kelas kepada front office.',
    tgl_mulai: '2026-12-01',
    tgl_selesai: '2026-12-31',
  }, admin, storage);

  setPromoStatus(promo.id_promo, false, admin, storage);

  const savedPromo = JSON.parse(storage.getItem('promo')).find((item) => item.id_promo === promo.id_promo);
  assert.equal(savedPromo.status_aktif, false);
});