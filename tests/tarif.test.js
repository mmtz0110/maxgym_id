const test = require('node:test');
const assert = require('node:assert/strict');
const { hitungDaftarBaru, hitungExtendGym, hitungPT } = require('../assets/js/tarif.js');

test('pendaftaran baru satu bulan mengenakan biaya admin', () => {
  assert.deepEqual(hitungDaftarBaru(1), {
    biayaLayanan: 200000,
    biayaAdmin: 50000,
    totalBayar: 250000,
  });
});

test('pendaftaran baru tiga bulan membebaskan biaya admin', () => {
  assert.deepEqual(hitungDaftarBaru(3), {
    biayaLayanan: 600000,
    biayaAdmin: 0,
    totalBayar: 600000,
  });
});

test('extend sampai tepat satu bulan dari expired tanpa biaya tambahan', () => {
  const active = hitungExtendGym(1, '2026-01-15', '2026-01-15');
  const boundary = hitungExtendGym(1, '2026-01-15', '2026-02-15');

  assert.equal(active.totalBayar, 200000);
  assert.equal(boundary.totalBayar, 200000);
  assert.equal(boundary.biayaRegistrasiExtend, 0);
});

test('extend lebih dari satu sampai tepat tiga bulan mengenakan biaya sekali', () => {
  const justOverOneMonth = hitungExtendGym(2, '2026-01-15', '2026-02-16');
  const exactThreeMonths = hitungExtendGym(2, '2026-01-15', '2026-04-15');

  assert.equal(justOverOneMonth.totalBayar, 425000);
  assert.equal(exactThreeMonths.totalBayar, 425000);
  assert.equal(exactThreeMonths.biayaRegistrasiExtend, 25000);
});

test('extend setelah tiga bulan memakai biaya daftar ulang termasuk bulan pertama', () => {
  const oneMonth = hitungExtendGym(1, '2026-01-15', '2026-04-16');
  const twoMonths = hitungExtendGym(2, '2026-01-15', '2026-04-16');

  assert.equal(oneMonth.totalBayar, 250000);
  assert.equal(twoMonths.totalBayar, 450000);
});

test('PT bulanan mengikuti durasi tanpa bonus gym', () => {
  assert.deepEqual(hitungPT('bulanan', 2), {
    biayaLayanan: 1600000,
    diskon: 0,
    bonusGymBulan: 0,
    totalBayar: 1600000,
  });
});

test('paket PT tiga bulan memberi bonus satu bulan gym', () => {
  assert.deepEqual(hitungPT('paket_3', 3), {
    biayaLayanan: 2400000,
    diskon: 0,
    bonusGymBulan: 1,
    totalBayar: 2400000,
  });
});

test('paket PT empat bulan memberi diskon dan bonus satu bulan gym', () => {
  assert.deepEqual(hitungPT('paket_4', 4), {
    biayaLayanan: 3200000,
    diskon: 200000,
    bonusGymBulan: 1,
    totalBayar: 3000000,
  });
});