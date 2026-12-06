(function (root) {
  const TARIF = Object.freeze({
    GYM_PER_BULAN: 200000,
    ADMIN_PENDAFTARAN: 50000,
    ADMIN_EXTEND: 25000,
    DAFTAR_ULANG: 250000,
    PT_PER_BULAN: 800000,
    DISKON_PT_4_PER_BULAN: 50000,
  });

  function validasiDurasi(bulan) {
    if (!Number.isInteger(bulan) || bulan < 1) {
      throw new RangeError('Durasi harus berupa bilangan bulat minimal 1 bulan.');
    }
  }

  function tambahBulan(tanggal, jumlahBulan) {
    const [tahun, bulan, hari] = tanggal.split('-').map(Number);
    const tanggalValid = new Date(Date.UTC(tahun, bulan - 1, hari));

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(tanggal) ||
      tanggalValid.toISOString().slice(0, 10) !== tanggal
    ) {
      throw new RangeError('Tanggal harus berformat YYYY-MM-DD dan valid.');
    }

    const bulanTujuan = bulan - 1 + jumlahBulan;
    const hariTerakhir = new Date(Date.UTC(tahun, bulanTujuan + 1, 0)).getUTCDate();
    return new Date(Date.UTC(tahun, bulanTujuan, Math.min(hari, hariTerakhir)))
      .toISOString()
      .slice(0, 10);
  }

  function hitungDaftarBaru(bulan) {
    validasiDurasi(bulan);
    const biayaLayanan = bulan * TARIF.GYM_PER_BULAN;
    const biayaAdmin = bulan === 3 ? 0 : TARIF.ADMIN_PENDAFTARAN;

    return { biayaLayanan, biayaAdmin, totalBayar: biayaLayanan + biayaAdmin };
  }

  function hitungExtendGym(bulan, tanggalExpired, hariIni) {
    validasiDurasi(bulan);
    tambahBulan(tanggalExpired, 0);
    tambahBulan(hariIni, 0);

    const biayaLayanan = bulan * TARIF.GYM_PER_BULAN;
    let biayaRegistrasiExtend = 0;
    let biayaDaftarUlang = 0;
    let jenis = 'extend';

    if (hariIni > tambahBulan(tanggalExpired, 3)) {
      biayaDaftarUlang = TARIF.DAFTAR_ULANG;
      jenis = 'daftar_ulang';
      return {
        biayaLayanan: (bulan - 1) * TARIF.GYM_PER_BULAN,
        biayaRegistrasiExtend,
        biayaDaftarUlang,
        jenis,
        totalBayar: biayaDaftarUlang + (bulan - 1) * TARIF.GYM_PER_BULAN,
      };
    }

    if (hariIni > tambahBulan(tanggalExpired, 1)) {
      biayaRegistrasiExtend = TARIF.ADMIN_EXTEND;
    }

    return {
      biayaLayanan,
      biayaRegistrasiExtend,
      biayaDaftarUlang,
      jenis,
      totalBayar: biayaLayanan + biayaRegistrasiExtend,
    };
  }

  function hitungPT(opsi, bulan) {
    if (opsi === 'bulanan') {
      validasiDurasi(bulan);
      const biayaLayanan = bulan * TARIF.PT_PER_BULAN;
      return { biayaLayanan, diskon: 0, bonusGymBulan: 0, totalBayar: biayaLayanan };
    }

    if (opsi === 'paket_3') {
      return {
        biayaLayanan: 3 * TARIF.PT_PER_BULAN,
        diskon: 0,
        bonusGymBulan: 1,
        totalBayar: 3 * TARIF.PT_PER_BULAN,
      };
    }

    if (opsi === 'paket_4') {
      const biayaLayanan = 4 * TARIF.PT_PER_BULAN;
      const diskon = 4 * TARIF.DISKON_PT_4_PER_BULAN;
      return { biayaLayanan, diskon, bonusGymBulan: 1, totalBayar: biayaLayanan - diskon };
    }

    throw new RangeError('Opsi PT tidak dikenal.');
  }

  const api = { TARIF, tambahBulan, hitungDaftarBaru, hitungExtendGym, hitungPT };
  root.MaxGymTarif = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);