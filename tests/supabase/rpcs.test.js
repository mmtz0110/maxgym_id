const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { PGlite } = require('@electric-sql/pglite');

const schemaPath = path.join(__dirname, '../../supabase/migrations/20261206220000_initial_schema.sql');
const rpcsPath = path.join(__dirname, '../../supabase/migrations/20261206221000_business_rpcs.sql');
const memberOrdersMigrationPath = path.join(__dirname, '../../supabase/migrations/20261207230000_member_product_orders.sql');
const paymentProofMigrationPath = path.join(__dirname, '../../supabase/migrations/20261207231000_private_payment_proofs.sql');
const serviceProofMigrationPath = path.join(__dirname, '../../supabase/migrations/20261207232000_service_payment_proofs.sql');
const guestOrdersMigrationPath = path.join(__dirname, '../../supabase/migrations/20261207233000_guest_product_orders.sql');
const unifiedMemberRegistryMigrationPath = path.join(__dirname, '../../supabase/migrations/20261208000000_unified_member_registry.sql');
const atomicAttendanceScanMigrationPath = path.join(__dirname, '../../supabase/migrations/20261208001000_atomic_attendance_scan.sql');
const serviceCatalogMigrationPath = path.join(__dirname, '../../supabase/migrations/20261208002000_service_offerings.sql');
const serviceProductsMigrationPath = path.join(__dirname, '../../supabase/migrations/20261210000000_service_products.sql');
const mixedCashierCheckoutMigrationPath = path.join(__dirname, '../../supabase/migrations/20261211000000_mixed_cashier_checkout.sql');
const dailyNonMemberMigrationPath = path.join(__dirname, '../../supabase/migrations/20261212000000_daily_non_member_service.sql');
const ids = {
  member: '00000000-0000-0000-0000-000000000001',
  memberWithoutGym: '00000000-0000-0000-0000-000000000002',
  memberWithExpiredGym: '00000000-0000-0000-0000-000000000003',
  memberOverdue: '00000000-0000-0000-0000-000000000004',
  cashier: '00000000-0000-0000-0000-000000000005',
  superAdmin: '00000000-0000-0000-0000-000000000006',
};

async function asUser(db, userId, callback) {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [userId]);
  await db.exec('SET ROLE authenticated');
  try {
    return await callback();
  } finally {
    await db.exec('RESET ROLE');
  }
}

async function asAnon(db, callback) {
  await db.exec('SET ROLE anon');
  try {
    return await callback();
  } finally {
    await db.exec('RESET ROLE');
  }
}

async function createDatabase() {
  const db = new PGlite();
  await db.exec(`
    CREATE SCHEMA auth;
    CREATE SCHEMA storage;
    CREATE TABLE storage.buckets (
      id text PRIMARY KEY, name text NOT NULL, public boolean NOT NULL,
      file_size_limit bigint, allowed_mime_types text[]
    );
    CREATE TABLE storage.objects (bucket_id text NOT NULL, name text NOT NULL);
    CREATE FUNCTION storage.foldername(object_name text)
    RETURNS text[]
    LANGUAGE sql IMMUTABLE
    AS $$ SELECT string_to_array(object_name, '/') $$;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE FUNCTION auth.uid()
    RETURNS uuid
    LANGUAGE sql
    STABLE
    AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
  `);
  const schema = await readFile(schemaPath, 'utf8');
  const rpcs = await readFile(rpcsPath, 'utf8').catch(() => null);
  const memberOrdersMigration = await readFile(memberOrdersMigrationPath, 'utf8').catch(() => null);
  const paymentProofMigration = await readFile(paymentProofMigrationPath, 'utf8').catch(() => null);
  const serviceProofMigration = await readFile(serviceProofMigrationPath, 'utf8').catch(() => null);
  const guestOrdersMigration = await readFile(guestOrdersMigrationPath, 'utf8').catch(() => null);
  if (!rpcs || !memberOrdersMigration || !paymentProofMigration || !serviceProofMigration || !guestOrdersMigration) {
    await db.close();
    return null;
  }
  await db.exec(schema);
  await db.exec(rpcs);
  await db.exec(memberOrdersMigration);
  await db.exec(paymentProofMigration);
  await db.exec(serviceProofMigration);
  await db.exec(guestOrdersMigration);
  return db;
}

test('business RPCs enforce tariffs, approvals, attendance order, and atomic product stock', async (t) => {
  const migration = await readFile(rpcsPath, 'utf8').catch(() => null);
  assert.ok(migration, 'business RPC migration must exist');

  const db = await createDatabase();
  assert.ok(db, 'business RPC migration must execute');
  try {
    await db.exec(`
      INSERT INTO auth.users (id) VALUES
        ('${ids.member}'), ('${ids.memberWithoutGym}'), ('${ids.memberWithExpiredGym}'),
        ('${ids.memberOverdue}'), ('${ids.cashier}'), ('${ids.superAdmin}');
      INSERT INTO public.user_profiles (id, full_name, email, role) VALUES
        ('${ids.member}', 'Member One', 'member1@example.test', 'member'),
        ('${ids.memberWithoutGym}', 'Member Two', 'member2@example.test', 'member'),
        ('${ids.memberWithExpiredGym}', 'Member Three', 'member3@example.test', 'member'),
        ('${ids.memberOverdue}', 'Member Four', 'member4@example.test', 'member'),
        ('${ids.cashier}', 'Cashier One', 'cashier@example.test', 'kasir'),
        ('${ids.superAdmin}', 'Admin One', 'admin@example.test', 'super_admin');
      INSERT INTO public.gym_memberships
        (member_id, start_date, expiration_date, duration_months, membership_kind, status)
      VALUES (
        '${ids.memberWithExpiredGym}',
        ((now() AT TIME ZONE 'Asia/Jakarta')::date - interval '6 months')::date,
        ((now() AT TIME ZONE 'Asia/Jakarta')::date - interval '2 months')::date,
        4, 'baru', 'expired'
      );
      INSERT INTO public.gym_memberships
        (member_id, start_date, expiration_date, duration_months, membership_kind, status)
      VALUES (
        '${ids.memberOverdue}',
        ((now() AT TIME ZONE 'Asia/Jakarta')::date - interval '8 months')::date,
        ((now() AT TIME ZONE 'Asia/Jakarta')::date - interval '4 months')::date,
        4, 'baru', 'expired'
      );
      INSERT INTO public.products (name, category, unit_price, stock)
      VALUES ('Water', 'Drink', 5000, 3), ('Band', 'Equipment', 25000, 0);
      INSERT INTO public.employees (id, full_name, job_title)
      VALUES ('00000000-0000-0000-0000-000000000099', 'Trainer One', 'Trainer');
    `);

    await t.test('server calculates Gym registration and applies it only after approval', async () => {
      const transaction = await asUser(db, ids.member, async () => {
        return db.query(
          `SELECT public.create_service_transaction('gym_baru', 1, NULL, 'tunai', '', NULL) AS id`,
        );
      });
      const transactionId = transaction.rows[0].id;
      const pending = await db.query(
        `SELECT total_amount, registration_fee, status FROM public.service_transactions WHERE id = $1`,
        [transactionId],
      );
      assert.equal(pending.rows[0].total_amount, 250000);
      assert.equal(pending.rows[0].registration_fee, 50000);
      assert.equal(pending.rows[0].status, 'menunggu');
      assert.equal((await db.query('SELECT count(*)::integer AS count FROM public.gym_memberships WHERE member_id = $1', [ids.member])).rows[0].count, 0);

      await assert.rejects(
        asUser(db, ids.member, () => db.query(
          'SELECT public.approve_service_transaction($1)',
          [transactionId],
        )),
        /petugas|staff/i,
      );
      await asUser(db, ids.cashier, () => db.query(
        'SELECT public.approve_service_transaction($1) AS id',
        [transactionId],
      ));
      const membership = await db.query(
        `SELECT start_date, expiration_date, duration_months, status
         FROM public.gym_memberships WHERE member_id = $1`,
        [ids.member],
      );
      assert.equal(membership.rows.length, 1);
      assert.equal(membership.rows[0].duration_months, 1);
      assert.equal(membership.rows[0].status, 'aktif');
      assert.ok(membership.rows[0].expiration_date > membership.rows[0].start_date);
      await assert.rejects(
        asUser(db, ids.superAdmin, () => db.query(
          'SELECT public.approve_service_transaction($1)',
          [transactionId],
        )),
        /tidak tersedia|status|pending/i,
      );
    });

    await t.test('three-month Gym registration has no registration fee', async () => {
      const transaction = await asUser(db, ids.memberWithoutGym, () => db.query(
        `SELECT public.create_service_transaction('gym_baru', 3, NULL, 'tunai', '', NULL) AS id`,
      ));
      const totals = await db.query(
        'SELECT service_amount, registration_fee, total_amount FROM public.service_transactions WHERE id = $1',
        [transaction.rows[0].id],
      );
      assert.deepEqual(totals.rows[0], {
        service_amount: 600000,
        registration_fee: 0,
        total_amount: 600000,
      });
      await assert.rejects(
        asUser(db, ids.memberWithoutGym, () => db.query(
          `SELECT public.create_service_transaction('gym_baru', 1, NULL, 'tunai', '', $1)`,
          [ids.member],
        )),
        /sendiri|own account/i,
      );
    });

    await t.test('PT purchase requires active Gym and gives the existing four-month discount', async () => {
      await assert.rejects(
        asUser(db, ids.memberWithoutGym, () => db.query(
          `SELECT public.create_service_transaction('pt', 3, 'paket_3', 'tunai', '', NULL)`,
        )),
        /gym aktif/i,
      );

      const transaction = await asUser(db, ids.member, () => db.query(
        `SELECT public.create_service_transaction('pt', 4, 'paket_4', 'tunai', '', NULL) AS id`,
      ));
      const row = await db.query(
        'SELECT service_amount, discount, total_amount, gym_bonus_months FROM public.service_transactions WHERE id = $1',
        [transaction.rows[0].id],
      );
      assert.deepEqual(row.rows[0], {
        service_amount: 3200000,
        discount: 200000,
        total_amount: 3000000,
        gym_bonus_months: 1,
      });
      const before = await db.query(
        'SELECT expiration_date, bonus_months FROM public.gym_memberships WHERE member_id = $1',
        [ids.member],
      );
      await asUser(db, ids.superAdmin, () => db.query(
        'SELECT public.approve_service_transaction($1)',
        [transaction.rows[0].id],
      ));
      const after = await db.query(
        'SELECT expiration_date, bonus_months FROM public.gym_memberships WHERE member_id = $1',
        [ids.member],
      );
      assert.equal(after.rows[0].bonus_months, before.rows[0].bonus_months + 1);
      assert.ok(after.rows[0].expiration_date > before.rows[0].expiration_date);
      const ptCount = await db.query('SELECT count(*)::integer AS count FROM public.pt_memberships WHERE member_id = $1', [ids.member]);
      assert.equal(ptCount.rows[0].count, 1);
    });

    await t.test('monthly PT pricing does not add a Gym bonus', async () => {
      const before = await db.query(
        'SELECT expiration_date, bonus_months FROM public.gym_memberships WHERE member_id = $1',
        [ids.member],
      );
      const transaction = await asUser(db, ids.member, () => db.query(
        `SELECT public.create_service_transaction('pt', 2, 'bulanan', 'tunai', '', NULL) AS id`,
      ));
      const row = await db.query(
        'SELECT total_amount, gym_bonus_months FROM public.service_transactions WHERE id = $1',
        [transaction.rows[0].id],
      );
      assert.equal(row.rows[0].total_amount, 1600000);
      assert.equal(row.rows[0].gym_bonus_months, 0);
      await asUser(db, ids.superAdmin, () => db.query(
        'SELECT public.approve_service_transaction($1)',
        [transaction.rows[0].id],
      ));
      const after = await db.query(
        'SELECT expiration_date, bonus_months FROM public.gym_memberships WHERE member_id = $1',
        [ids.member],
      );
      assert.equal(after.rows[0].bonus_months, before.rows[0].bonus_months);
      assert.equal(after.rows[0].expiration_date.toISOString(), before.rows[0].expiration_date.toISOString());
    });

    await t.test('cashier service extension applies the existing late-extension fee atomically', async () => {
      const result = await asUser(db, ids.cashier, () => db.query(
        'SELECT public.process_cashier_service_transaction($1, 1, $2) AS id',
        [ids.memberWithExpiredGym, 'tunai'],
      ));
      const transaction = await db.query(
        'SELECT total_amount, extension_fee, status FROM public.service_transactions WHERE id = $1',
        [result.rows[0].id],
      );
      assert.equal(transaction.rows[0].total_amount, 225000);
      assert.equal(transaction.rows[0].extension_fee, 25000);
      assert.equal(transaction.rows[0].status, 'disetujui');
      const membership = await db.query(
        'SELECT status, duration_months FROM public.gym_memberships WHERE member_id = $1',
        [ids.memberWithExpiredGym],
      );
      assert.equal(membership.rows[0].status, 'aktif');
      assert.equal(membership.rows[0].duration_months, 5);
    });

    await t.test('extension after the three-month grace period uses the re-registration fee', async () => {
      const result = await asUser(db, ids.cashier, () => db.query(
        'SELECT public.process_cashier_service_transaction($1, 2, $2) AS id',
        [ids.memberOverdue, 'tunai'],
      ));
      const transaction = await db.query(
        'SELECT total_amount, re_registration_fee, status FROM public.service_transactions WHERE id = $1',
        [result.rows[0].id],
      );
      assert.equal(transaction.rows[0].total_amount, 450000);
      assert.equal(transaction.rows[0].re_registration_fee, 250000);
      assert.equal(transaction.rows[0].status, 'disetujui');
      const membership = await db.query(
        'SELECT start_date, duration_months, membership_kind FROM public.gym_memberships WHERE member_id = $1',
        [ids.memberOverdue],
      );
      const today = await db.query("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS today");
      assert.equal(membership.rows[0].start_date.toISOString(), today.rows[0].today.toISOString());
      assert.equal(membership.rows[0].duration_months, 2);
      assert.equal(membership.rows[0].membership_kind, 'daftar_ulang');
    });

    await t.test('attendance timestamps use business time and reject duplicate or misordered scans', async () => {
      const checkIn = await asUser(db, ids.cashier, () => db.query(
        `SELECT public.record_attendance('member', $1, 'check_in') AS result`,
        [ids.member],
      ));
      assert.equal(checkIn.rows[0].result.action, 'check_in');
      await assert.rejects(
        asUser(db, ids.cashier, () => db.query(
          `SELECT public.record_attendance('member', $1, 'check_in')`,
          [ids.member],
        )),
        /already|duplicate|attendance/i,
      );
      const checkOut = await asUser(db, ids.cashier, () => db.query(
        `SELECT public.record_attendance('member', $1, 'check_out') AS result`,
        [ids.member],
      ));
      assert.equal(checkOut.rows[0].result.action, 'check_out');
      await assert.rejects(
        asUser(db, ids.cashier, () => db.query(
          `SELECT public.record_attendance('pegawai', '00000000-0000-0000-0000-000000000099', 'check_out')`,
        )),
        /absen masuk|attendance/i,
      );
      const employeeManual = await asUser(db, ids.cashier, () => db.query(
        `SELECT public.record_manual_attendance('pegawai', '00000000-0000-0000-0000-000000000099', 'Izin') AS id`,
      ));
      const employeeRow = await db.query(
        'SELECT status, record_source, check_in FROM public.employee_attendance WHERE id = $1',
        [employeeManual.rows[0].id],
      );
      assert.equal(employeeRow.rows[0].status, 'Izin');
      assert.equal(employeeRow.rows[0].record_source, 'manual');
      assert.ok(employeeRow.rows[0].check_in);
      const manual = await asUser(db, ids.cashier, () => db.query(
        `SELECT public.record_manual_attendance('member', $1, 'Hadir', 'pt') AS id`,
        [ids.memberWithoutGym],
      ));
      const manualRow = await db.query(
        'SELECT attendance_type, attendance_date, check_in, record_source FROM public.member_attendance WHERE id = $1',
        [manual.rows[0].id],
      );
      assert.equal(manualRow.rows[0].attendance_type, 'pt');
      assert.equal(manualRow.rows[0].record_source, 'manual');
      await assert.rejects(
        asUser(db, ids.cashier, () => db.query(
          'UPDATE public.member_attendance SET attendance_date = current_date WHERE id = $1',
          [manual.rows[0].id],
        )),
        /permission denied/i,
      );
      await assert.rejects(
        asUser(db, ids.cashier, () => db.query(
          `SELECT public.record_attendance('member', $1, NULL, 'pt')`,
          [ids.memberWithoutGym],
        )),
        /aksi absensi|action/i,
      );
      const manualAfterInvalidAction = await db.query(
        'SELECT check_out FROM public.member_attendance WHERE id = $1',
        [manual.rows[0].id],
      );
      assert.equal(manualAfterInvalidAction.rows[0].check_out, null);
      await assert.rejects(
        asUser(db, ids.cashier, () => db.query(
          `SELECT public.record_manual_attendance('member', $1, 'Hadir', 'pt')`,
          [ids.memberWithoutGym],
        )),
        /already|duplicate|attendance/i,
      );
    });

    await t.test('manual attendance edits leave timestamps immutable', async () => {
      const attendance = await db.query(
        'SELECT id, attendance_date, check_in FROM public.member_attendance WHERE member_id = $1',
        [ids.memberWithoutGym],
      );
      const updated = await asUser(db, ids.cashier, () => db.query(
        `SELECT public.update_manual_attendance($1, 'member', 'Izin') AS id`,
        [attendance.rows[0].id],
      ));
      assert.equal(updated.rows[0].id, attendance.rows[0].id);
      const after = await db.query(
        'SELECT status, attendance_date, check_in FROM public.member_attendance WHERE id = $1',
        [attendance.rows[0].id],
      );
      assert.equal(after.rows[0].status, 'Izin');
      assert.equal(after.rows[0].attendance_date.toISOString(), attendance.rows[0].attendance_date.toISOString());
      assert.equal(after.rows[0].check_in, attendance.rows[0].check_in);
    });

    await t.test('POS derives price from products and rolls back all stock on insufficient inventory', async () => {
      const products = await db.query('SELECT id FROM public.products ORDER BY name');
      const waterId = products.rows[1].id;
      const bandId = products.rows[0].id;
      const sale = await asUser(db, ids.cashier, () => db.query(
        `SELECT public.checkout_product_sale($1::jsonb, NULL, 'tunai') AS id`,
        [JSON.stringify([{ product_id: waterId, quantity: 2, price: 0 }])],
      ));
      const saleRow = await db.query(
        'SELECT total_amount FROM public.sales WHERE id = $1',
        [sale.rows[0].id],
      );
      assert.equal(saleRow.rows[0].total_amount, 10000);
      const remaining = await db.query('SELECT stock FROM public.products WHERE id = $1', [waterId]);
      assert.equal(remaining.rows[0].stock, 1);

      await assert.rejects(
        asUser(db, ids.cashier, () => db.query(
          `SELECT public.checkout_product_sale($1::jsonb, NULL, 'tunai')`,
          [JSON.stringify([
            { product_id: waterId, quantity: 1 },
            { product_id: bandId, quantity: 1 },
          ])],
        )),
        /stock|stok|insufficient/i,
      );
      const afterFailure = await db.query('SELECT stock FROM public.products WHERE id = $1', [waterId]);
      assert.equal(afterFailure.rows[0].stock, 1);
      await assert.rejects(
        asUser(db, ids.cashier, () => db.query(
          `SELECT public.checkout_product_sale(NULL::jsonb, NULL, 'tunai')`,
        )),
        /keranjang|cart|empty/i,
      );
    });

    await t.test('member product orders snapshot server prices without reserving stock', async () => {
      const products = await db.query('SELECT id FROM public.products ORDER BY name');
      const waterId = products.rows[1].id;
      await db.query('UPDATE public.products SET stock = 3 WHERE id = $1', [waterId]);
      const order = await asUser(db, ids.member, () => db.query(
        'SELECT public.create_member_product_order($1::jsonb, $2, NULL) AS id',
        [JSON.stringify([{ product_id: waterId, quantity: 1, unit_price: 1, name: 'Forged name' }]), 'tunai'],
      ));
      const sale = await db.query(
        `SELECT member_id, cashier_id, payment_method, total_amount, status, reviewed_by, receipt_path
         FROM public.sales WHERE id = $1`,
        [order.rows[0].id],
      );
      assert.deepEqual(sale.rows[0], {
        member_id: ids.member,
        cashier_id: null,
        payment_method: 'tunai',
        total_amount: 5000,
        status: 'menunggu',
        reviewed_by: null,
        receipt_path: null,
      });
      const item = await db.query(
        'SELECT product_name, unit_price, quantity, subtotal FROM public.sale_items WHERE sale_id = $1',
        [order.rows[0].id],
      );
      assert.deepEqual(item.rows[0], {
        product_name: 'Water',
        unit_price: 5000,
        quantity: 1,
        subtotal: 5000,
      });
      assert.equal((await db.query('SELECT stock FROM public.products WHERE id = $1', [waterId])).rows[0].stock, 3);

      await assert.rejects(
        asUser(db, ids.cashier, () => db.query(
          'SELECT public.create_member_product_order($1::jsonb, $2, NULL)',
          [JSON.stringify([{ product_id: waterId, quantity: 1 }]), 'tunai'],
        )),
        /member|anggota|akun/i,
      );
      await assert.rejects(
        asUser(db, ids.member, () => db.query(
          'SELECT public.create_member_product_order($1::jsonb, $2, NULL)',
          [JSON.stringify([{ product_id: waterId, quantity: 1 }, { product_id: waterId, quantity: 1 }]), 'tunai'],
        )),
        /duplikat|duplicate/i,
      );
      await assert.rejects(
        asUser(db, ids.member, () => db.query(
          'SELECT public.create_member_product_order($1::jsonb, $2, NULL)',
          [JSON.stringify([{ product_id: waterId, quantity: 0 }]), 'tunai'],
        )),
        /jumlah|quantity|lebih dari nol/i,
      );

      const proofPath = `${ids.member}/order-proof.jpg`;
      await db.query(
        'INSERT INTO storage.objects (bucket_id, name) VALUES ($1, $2)',
        ['payment-proofs', proofPath],
      );
      const transferOrder = await asUser(db, ids.member, () => db.query(
        'SELECT public.create_member_product_order($1::jsonb, $2, $3) AS id',
        [JSON.stringify([{ product_id: waterId, quantity: 1 }]), 'transfer', proofPath],
      ));
      assert.equal((await db.query('SELECT receipt_path FROM public.sales WHERE id = $1', [transferOrder.rows[0].id])).rows[0].receipt_path, proofPath);
      await assert.rejects(
        asUser(db, ids.member, () => db.query(
          'SELECT public.create_member_product_order($1::jsonb, $2, $3)',
          [JSON.stringify([{ product_id: waterId, quantity: 1 }]), 'transfer', `${ids.memberWithoutGym}/other-member.jpg`],
        )),
        /bukti|proof|pemilik|path/i,
      );
      await assert.rejects(
        asUser(db, ids.member, () => db.query(
          'SELECT public.create_member_product_order($1::jsonb, $2, NULL)',
          [JSON.stringify([{ product_id: waterId, quantity: 1 }]), 'transfer'],
        )),
        /bukti|proof|wajib|required/i,
      );
    });

    await t.test('anonymous guests create cash and QRIS orders with database snapshots and cashier-only stock deduction', async () => {
      await db.exec(`
        INSERT INTO public.products (name, category, unit_price, stock, status) VALUES
          ('Guest Water', 'Drink', 7000, 5, 'Aktif'),
          ('Guest Inactive', 'Drink', 9000, 5, 'Nonaktif');
      `);
      const products = await db.query('SELECT id FROM public.products WHERE name = $1', ['Guest Water']);
      const waterId = products.rows[0].id;
      const items = JSON.stringify([{ product_id: waterId, quantity: 2, unit_price: 1, name: 'Forged name' }]);

      const cashOrder = await asAnon(db, () => db.query(
        'SELECT public.create_guest_product_order($1, $2, $3::jsonb, $4) AS code',
        ['Guest Buyer', 'Guest.Buyer+order@example.test', items, 'tunai'],
      ));
      const cashSale = await db.query(
        `SELECT id, code, member_id, cashier_id, guest_name, guest_email,
                payment_method, total_amount, status, receipt_email_status
         FROM public.sales WHERE code = $1`,
        [cashOrder.rows[0].code],
      );
      assert.match(cashSale.rows[0].code, /^SALE-\d{8}-[A-F0-9]{8}$/);
      assert.equal(cashOrder.rows[0].code, cashSale.rows[0].code);
      assert.deepEqual({
        member_id: cashSale.rows[0].member_id,
        cashier_id: cashSale.rows[0].cashier_id,
        guest_name: cashSale.rows[0].guest_name,
        guest_email: cashSale.rows[0].guest_email,
        payment_method: cashSale.rows[0].payment_method,
        total_amount: cashSale.rows[0].total_amount,
        status: cashSale.rows[0].status,
        receipt_email_status: cashSale.rows[0].receipt_email_status,
      }, {
        member_id: null,
        cashier_id: null,
        guest_name: 'Guest Buyer',
        guest_email: 'guest.buyer+order@example.test',
        payment_method: 'tunai',
        total_amount: 14000,
        status: 'menunggu',
        receipt_email_status: 'not_sent',
      });
      const item = await db.query(
        'SELECT product_name, unit_price, quantity, subtotal FROM public.sale_items WHERE sale_id = $1',
        [cashSale.rows[0].id],
      );
      assert.deepEqual(item.rows[0], {
        product_name: 'Guest Water',
        unit_price: 7000,
        quantity: 2,
        subtotal: 14000,
      });
      assert.equal((await db.query('SELECT stock FROM public.products WHERE id = $1', [waterId])).rows[0].stock, 5);

      await asUser(db, ids.cashier, () => db.query(
        "SELECT public.review_member_product_order($1, 'approve')",
        [cashSale.rows[0].id],
      ));
      assert.equal((await db.query('SELECT stock FROM public.products WHERE id = $1', [waterId])).rows[0].stock, 3);
      await db.query("UPDATE public.sales SET receipt_email_status = 'sent' WHERE id = $1", [cashSale.rows[0].id]);
      assert.equal((await db.query('SELECT receipt_email_status FROM public.sales WHERE id = $1', [cashSale.rows[0].id])).rows[0].receipt_email_status, 'sent');
      await assert.rejects(
        db.query("UPDATE public.sales SET receipt_email_status = 'sending' WHERE id = $1", [cashSale.rows[0].id]),
        /check constraint/i,
      );
      await assert.rejects(
        asUser(db, ids.cashier, () => db.query(
          "SELECT public.review_member_product_order($1, 'approve')",
          [cashSale.rows[0].id],
        )),
        /tidak tersedia|review|pending/i,
      );

      const qrisOrder = await asAnon(db, () => db.query(
        'SELECT public.create_guest_product_order($1, $2, $3::jsonb, $4) AS code',
        ['QR Guest', 'qris@example.test', JSON.stringify([{ product_id: waterId, quantity: 1 }]), 'qris'],
      ));
      const qrisSale = await db.query('SELECT id FROM public.sales WHERE code = $1', [qrisOrder.rows[0].code]);
      await asUser(db, ids.cashier, () => db.query(
        "SELECT public.review_member_product_order($1, 'reject')",
        [qrisSale.rows[0].id],
      ));
      assert.equal((await db.query('SELECT status FROM public.sales WHERE id = $1', [qrisSale.rows[0].id])).rows[0].status, 'ditolak');
      await db.query("UPDATE public.sales SET receipt_email_status = 'failed' WHERE id = $1", [qrisSale.rows[0].id]);
      assert.equal((await db.query('SELECT receipt_email_status FROM public.sales WHERE id = $1', [qrisSale.rows[0].id])).rows[0].receipt_email_status, 'failed');
      assert.equal((await db.query('SELECT stock FROM public.products WHERE id = $1', [waterId])).rows[0].stock, 3);
    });

    await t.test('invalid guest submissions create no sales', async () => {
      const products = await db.query('SELECT id FROM public.products WHERE name = $1', ['Guest Water']);
      const waterId = products.rows[0].id;
      const inactive = await db.query('SELECT id FROM public.products WHERE name = $1', ['Guest Inactive']);
      await db.exec(`
        INSERT INTO public.products (name, category, unit_price, stock, status)
        SELECT 'Oversized ' || n, 'Drink', 1000, 5, 'Aktif'
        FROM generate_series(1, 31) AS n;
      `);
      const oversizedProducts = await db.query(
        "SELECT id FROM public.products WHERE name LIKE 'Oversized %' ORDER BY name",
      );
      const guestOrder = (name, email, items, paymentMethod) => asAnon(db, () => db.query(
        'SELECT public.create_guest_product_order($1, $2, $3::jsonb, $4)',
        [name, email, JSON.stringify(items), paymentMethod],
      ));
      const invalidOrders = [
        ['Guest', 'guest@example.test', [], 'tunai'],
        ['Guest', 'guest@example.test', Array.from({ length: 31 }, (_, index) => ({ product_id: oversizedProducts.rows[index].id, quantity: 1 })), 'tunai'],
        ['', 'guest@example.test', [{ product_id: waterId, quantity: 1 }], 'tunai'],
        ['x'.repeat(121), 'guest@example.test', [{ product_id: waterId, quantity: 1 }], 'tunai'],
        ['Guest', 'not-an-email', [{ product_id: waterId, quantity: 1 }], 'tunai'],
        ['Guest', '.a@example.test', [{ product_id: waterId, quantity: 1 }], 'tunai'],
        ['Guest', 'a..b@example.test', [{ product_id: waterId, quantity: 1 }], 'tunai'],
        ['Guest', 'guest@-example.test', [{ product_id: waterId, quantity: 1 }], 'tunai'],
        ['Guest', `${'a'.repeat(243)}@example.test`, [{ product_id: waterId, quantity: 1 }], 'tunai'],
        ['Guest', 'guest@example.test', [{ product_id: waterId, quantity: 1 }], 'transfer'],
        ['Guest', 'guest@example.test', [{ product_id: waterId, quantity: 0 }], 'tunai'],
        ['Guest', 'guest@example.test', [{ product_id: waterId, quantity: 100 }], 'tunai'],
        ['Guest', 'guest@example.test', [{ product_id: waterId, quantity: 1 }, { product_id: waterId, quantity: 1 }], 'tunai'],
        ['Guest', 'guest@example.test', [{ product_id: inactive.rows[0].id, quantity: 1 }], 'tunai'],
        ['Guest', 'guest@example.test', [{ product_id: '00000000-0000-0000-0000-000000000099', quantity: 1 }], 'tunai'],
        ['Guest', 'guest@example.test', [{ product_id: waterId, quantity: 4 }], 'tunai'],
      ];
      const before = (await db.query('SELECT count(*)::integer AS count FROM public.sales')).rows[0].count;
      for (const [index, [name, email, items, paymentMethod]] of invalidOrders.entries()) {
        await assert.rejects(
          guestOrder(name, email, items, paymentMethod),
          undefined,
          `invalid guest order case ${index + 1} must be rejected`,
        );
      }
      const after = (await db.query('SELECT count(*)::integer AS count FROM public.sales')).rows[0].count;
      assert.equal(after, before);
    });

    await t.test('cashier approval rechecks stock and prevents two pending orders from overselling', async () => {
      const products = await db.query("SELECT id FROM public.products WHERE name = 'Water'");
      const waterId = products.rows[0].id;
      await db.query('UPDATE public.products SET stock = 3 WHERE id = $1', [waterId]);
      const createOrder = (memberId) => asUser(db, memberId, () => db.query(
        'SELECT public.create_member_product_order($1::jsonb, $2, NULL) AS id',
        [JSON.stringify([{ product_id: waterId, quantity: 2 }]), 'tunai'],
      ));
      const firstOrder = await createOrder(ids.member);
      const secondOrder = await createOrder(ids.memberWithoutGym);

      await asUser(db, ids.cashier, () => db.query(
        "SELECT public.review_member_product_order($1, 'approve')",
        [firstOrder.rows[0].id],
      ));
      const approved = await db.query(
        'SELECT status, reviewed_by, reviewed_at FROM public.sales WHERE id = $1',
        [firstOrder.rows[0].id],
      );
      assert.equal(approved.rows[0].status, 'Selesai');
      assert.equal(approved.rows[0].reviewed_by, ids.cashier);
      assert.ok(approved.rows[0].reviewed_at);
      assert.equal((await db.query('SELECT stock FROM public.products WHERE id = $1', [waterId])).rows[0].stock, 1);
      await assert.rejects(
        asUser(db, ids.cashier, () => db.query(
          "SELECT public.review_member_product_order($1, 'approve')",
          [secondOrder.rows[0].id],
        )),
        /stok|stock|mencukupi/i,
      );
      assert.equal((await db.query('SELECT status FROM public.sales WHERE id = $1', [secondOrder.rows[0].id])).rows[0].status, 'menunggu');
      assert.equal((await db.query('SELECT stock FROM public.products WHERE id = $1', [waterId])).rows[0].stock, 1);
      await assert.rejects(
        asUser(db, ids.member, () => db.query(
          "SELECT public.review_member_product_order($1, 'approve')",
          [firstOrder.rows[0].id],
        )),
        /petugas|staff/i,
      );
    });

    await t.test('rejection does not decrement stock and staff can clear its proof path', async () => {
      const products = await db.query("SELECT id FROM public.products WHERE name = 'Water'");
      const waterId = products.rows[0].id;
      await db.query('UPDATE public.products SET stock = 3 WHERE id = $1', [waterId]);
      const proofPath = `${ids.member}/rejected-order.jpg`;
      await db.query(
        'INSERT INTO storage.objects (bucket_id, name) VALUES ($1, $2)',
        ['payment-proofs', proofPath],
      );
      const order = await asUser(db, ids.member, () => db.query(
        'SELECT public.create_member_product_order($1::jsonb, $2, $3) AS id',
        [JSON.stringify([{ product_id: waterId, quantity: 1 }]), 'transfer', proofPath],
      ));
      await assert.rejects(
        asUser(db, ids.member, () => db.query(
          "SELECT public.review_member_product_order($1, 'reject')",
          [order.rows[0].id],
        )),
        /petugas|staff/i,
      );
      await asUser(db, ids.cashier, () => db.query(
        "SELECT public.review_member_product_order($1, 'reject')",
        [order.rows[0].id],
      ));
      const rejected = await db.query(
        'SELECT status, receipt_path FROM public.sales WHERE id = $1',
        [order.rows[0].id],
      );
      assert.equal(rejected.rows[0].status, 'ditolak');
      assert.equal(rejected.rows[0].receipt_path, proofPath);
      assert.equal((await db.query('SELECT stock FROM public.products WHERE id = $1', [waterId])).rows[0].stock, 3);
      await asUser(db, ids.cashier, () => db.query(
        'SELECT public.clear_rejected_order_proof($1)',
        [order.rows[0].id],
      ));
      assert.equal((await db.query('SELECT receipt_path FROM public.sales WHERE id = $1', [order.rows[0].id])).rows[0].receipt_path, null);
    });

    await t.test('member service transfers require an owned uploaded proof and save its private path', async () => {
      const proofPath = `${ids.memberWithoutGym}/service-proof.png`;
      await db.query(
        'INSERT INTO storage.objects (bucket_id, name) VALUES ($1, $2)',
        ['payment-proofs', proofPath],
      );
      const transaction = await asUser(db, ids.memberWithoutGym, () => db.query(
        `SELECT public.create_service_transaction(
          'gym_baru', 1, NULL, 'transfer', 'service-proof.png', NULL, $1
        ) AS id`,
        [proofPath],
      ));
      const saved = await db.query(
        'SELECT receipt_path, payment_method, status FROM public.service_transactions WHERE id = $1',
        [transaction.rows[0].id],
      );
      assert.deepEqual(saved.rows[0], {
        receipt_path: proofPath,
        payment_method: 'transfer',
        status: 'menunggu',
      });

      await assert.rejects(
        asUser(db, ids.memberWithoutGym, () => db.query(
          `SELECT public.create_service_transaction('gym_baru', 1, NULL, 'transfer', '', NULL)`,
        )),
        /bukti transfer|proof/i,
      );
      await assert.rejects(
        asUser(db, ids.memberWithoutGym, () => db.query(
          `SELECT public.create_service_transaction(
            'gym_baru', 1, NULL, 'transfer', 'foreign.png', NULL, $1
          )`,
          [`${ids.member}/foreign.png`],
        )),
        /bukti transfer|proof/i,
      );
    });

    await t.test('nine reporting views are available without duplicate report tables', async () => {
      const views = await db.query(
        `SELECT table_name FROM information_schema.views
         WHERE table_schema = 'public' AND table_name LIKE 'report_%'`,
      );
      assert.equal(views.rows.length, 9);
      assert.deepEqual(views.rows.map((row) => row.table_name).sort(), [
        'report_employee_attendance',
        'report_employees',
        'report_finance',
        'report_member_attendance',
        'report_members',
        'report_overall',
        'report_payouts',
        'report_pt_attendance',
        'report_transactions',
      ]);
      const cashierRows = await asUser(db, ids.cashier, () => db.query(
        'SELECT count(*)::integer AS count FROM public.report_employees',
      ));
      assert.equal(cashierRows.rows[0].count, 0, 'report views must respect underlying role-based RLS');
      const adminRows = await asUser(db, ids.superAdmin, () => db.query(
        'SELECT count(*)::integer AS count FROM public.report_employees',
      ));
      assert.equal(adminRows.rows[0].count, 1);
    });

    await t.test('RPCs are fixed-search-path security-definer functions unavailable to anon', async () => {
      const functions = await db.query(
        `SELECT proname, prosecdef, proconfig
         FROM pg_proc WHERE pronamespace = 'public'::regnamespace
         AND proname IN (
           'create_service_transaction', 'approve_service_transaction', 'reject_service_transaction',
           'process_cashier_service_transaction', 'record_attendance', 'record_manual_attendance',
           'update_manual_attendance', 'delete_attendance_record', 'checkout_product_sale',
           'create_member_product_order', 'review_member_product_order', 'clear_rejected_order_proof',
           'create_guest_product_order'
         )`,
      );
      assert.equal(functions.rows.length, 13);
      assert.ok(functions.rows.every((row) => row.prosecdef));
      assert.ok(functions.rows.every((row) => row.proconfig?.some((value) => value.includes('search_path'))));
      const privileges = await db.query(
        `SELECT
          has_function_privilege('anon', 'public.approve_service_transaction(uuid)', 'EXECUTE') AS anon_can_approve,
          has_function_privilege('authenticated', 'public.approve_service_transaction(uuid)', 'EXECUTE') AS auth_can_approve`,
      );
      assert.equal(privileges.rows[0].anon_can_approve, false);
      assert.equal(privileges.rows[0].auth_can_approve, true);
      const guestPrivileges = await db.query(
        `SELECT
          has_function_privilege('anon', 'public.create_guest_product_order(text,text,jsonb,text)', 'EXECUTE') AS anon_can_create_guest_order,
          has_function_privilege('authenticated', 'public.create_guest_product_order(text,text,jsonb,text)', 'EXECUTE') AS auth_can_create_guest_order`,
      );
      assert.equal(guestPrivileges.rows[0].anon_can_create_guest_order, true);
      assert.equal(guestPrivileges.rows[0].auth_can_create_guest_order, false);
    });
  } finally {
    await db.close();
  }
});

test('cashier attendance and product RPCs accept only active operational members', async () => {
  const registryMigration = await readFile(unifiedMemberRegistryMigrationPath, 'utf8').catch(() => null);
  assert.ok(registryMigration, 'unified member registry migration must exist');

  const db = await createDatabase();
  assert.ok(db, 'business migrations must execute');
  const cashierId = '00000000-0000-0000-0000-000000000201';
  const operationalMemberId = '00000000-0000-0000-0000-000000000202';
  const inactiveMemberId = '00000000-0000-0000-0000-000000000203';
  const productId = '00000000-0000-0000-0000-000000000204';
  try {
    await db.exec(registryMigration);
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${cashierId}');
      INSERT INTO public.user_profiles (id, full_name, email, role)
      VALUES ('${cashierId}', 'Cashier', 'registry-cashier@example.test', 'kasir');
      INSERT INTO public.members (id, full_name, phone, status, source) VALUES
        ('${operationalMemberId}', 'Member Operasional', '08120000202', 'aktif', 'import'),
        ('${inactiveMemberId}', 'Member Nonaktif', '08120000203', 'nonaktif', 'import');
      INSERT INTO public.products (id, name, category, unit_price, stock)
      VALUES ('${productId}', 'Air Mineral', 'F&B', 5000, 3);
    `);

    const manualAttendanceId = await asUser(db, cashierId, async () => {
      const { rows } = await db.query(
        `SELECT public.record_manual_attendance('member', $1, 'Hadir') AS attendance_id`,
        [operationalMemberId],
      );
      return rows[0].attendance_id;
    });
    const manualAttendance = await db.query(
      'SELECT member_id, status FROM public.member_attendance WHERE id = $1',
      [manualAttendanceId],
    );
    assert.deepEqual(manualAttendance.rows[0], { member_id: operationalMemberId, status: 'Hadir' });

    const scanResult = await asUser(db, cashierId, () => db.query(
      `SELECT public.record_attendance('member', $1, 'check_out') AS result`,
      [operationalMemberId],
    ));
    assert.equal(scanResult.rows[0].result.action, 'check_out');

    const saleId = await asUser(db, cashierId, async () => {
      const { rows } = await db.query(
        `SELECT public.checkout_product_sale(
          '[{"product_id":"${productId}","quantity":1}]'::jsonb, $1, 'tunai'
        ) AS sale_id`,
        [operationalMemberId],
      );
      return rows[0].sale_id;
    });
    const sale = await db.query('SELECT member_id FROM public.sales WHERE id = $1', [saleId]);
    assert.equal(sale.rows[0].member_id, operationalMemberId);

    await assert.rejects(
      asUser(db, cashierId, () => db.query(
        `SELECT public.record_manual_attendance('member', $1, 'Hadir')`,
        [inactiveMemberId],
      )),
      /Member aktif tidak ditemukan/i,
    );
    await assert.rejects(
      asUser(db, cashierId, () => db.query(
        `SELECT public.checkout_product_sale(
          '[{"product_id":"${productId}","quantity":1}]'::jsonb, $1, 'tunai'
        )`,
        [inactiveMemberId],
      )),
      /Member tidak aktif atau tidak ditemukan/i,
    );
    const remainingStock = await db.query('SELECT stock FROM public.products WHERE id = $1', [productId]);
    assert.equal(remainingStock.rows[0].stock, 2);
  } finally {
    await db.close();
  }
});

test('atomic attendance scans toggle active registry identities once and serialize concurrent scans', async (t) => {
  const registryMigration = await readFile(unifiedMemberRegistryMigrationPath, 'utf8').catch(() => null);
  const scanMigration = await readFile(atomicAttendanceScanMigrationPath, 'utf8').catch(() => null);
  assert.ok(registryMigration, 'unified member registry migration must exist');
  assert.ok(scanMigration, 'atomic attendance scan migration must exist');

  const db = await createDatabase();
  assert.ok(db, 'business migrations must execute');
  const cashierId = '00000000-0000-0000-0000-000000000221';
  const memberActorId = '00000000-0000-0000-0000-000000000222';
  const memberId = '00000000-0000-0000-0000-000000000223';
  const inactiveMemberId = '00000000-0000-0000-0000-000000000224';
  const employeeId = '00000000-0000-0000-0000-000000000225';
  const inactiveEmployeeId = '00000000-0000-0000-0000-000000000226';
  const guardId = '00000000-0000-0000-0000-000000000227';
  const racingMemberId = '00000000-0000-0000-0000-000000000228';
  try {
    await db.exec(registryMigration);
    await db.exec(scanMigration);
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${cashierId}'), ('${memberActorId}');
      INSERT INTO public.user_profiles (id, full_name, email, role) VALUES
        ('${cashierId}', 'Kasir Scanner', 'scanner-cashier@example.test', 'kasir'),
        ('${memberActorId}', 'Member Actor', 'scanner-member@example.test', 'member');
      INSERT INTO public.members (id, full_name, phone, status, source) VALUES
        ('${memberId}', 'Member Operasional', '08120000223', 'aktif', 'import'),
        ('${inactiveMemberId}', 'Member Nonaktif', '08120000224', 'nonaktif', 'import'),
        ('${racingMemberId}', 'Member Concurrent', '08120000228', 'aktif', 'import');
      INSERT INTO public.employees (id, full_name, job_title, status) VALUES
        ('${employeeId}', 'Pegawai Aktif', 'Trainer', 'Aktif'),
        ('${inactiveEmployeeId}', 'Pegawai Nonaktif', 'Trainer', 'Nonaktif');
      INSERT INTO public.staff_accounts (id, full_name, email, staff_type, status)
      VALUES ('${guardId}', 'Penjaga Aktif', 'guard-scanner@example.test', 'penjaga', 'Aktif');
    `);

    const scan = (category, recordId, attendanceType) => attendanceType === undefined
      ? db.query('SELECT public.scan_attendance($1, $2) AS result', [category, recordId])
      : db.query('SELECT public.scan_attendance($1, $2, $3) AS result', [category, recordId, attendanceType]);
    const asCashier = (category, recordId, attendanceType) => asUser(
      db,
      cashierId,
      () => scan(category, recordId, attendanceType),
    );

    await t.test('employee check-in, checkout, and completed rescan are explicit', async () => {
      const checkIn = await asCashier('pegawai', employeeId);
      assert.equal(checkIn.rows[0].result.action, 'check_in');
      assert.equal(checkIn.rows[0].result.record_id, employeeId);
      assert.equal(checkIn.rows[0].result.status, 'Hadir');
      assert.ok(checkIn.rows[0].result.timestamp);
      const checkOut = await asCashier('pegawai', employeeId);
      assert.equal(checkOut.rows[0].result.action, 'check_out');
      assert.ok(checkOut.rows[0].result.check_in);
      assert.ok(checkOut.rows[0].result.check_out);
      const completed = await asCashier('pegawai', employeeId);
      assert.equal(completed.rows[0].result.action, 'no_op');
      const attendance = await db.query(
        'SELECT count(*)::integer AS count FROM public.employee_attendance WHERE employee_id = $1',
        [employeeId],
      );
      assert.equal(attendance.rows[0].count, 1);
    });

    await t.test('operational members and guards scan without login accounts', async () => {
      const memberCheckIn = await asCashier('member', memberId);
      assert.equal(memberCheckIn.rows[0].result.action, 'check_in');
      assert.equal(memberCheckIn.rows[0].result.record_id, memberId);
      const memberAttendance = await db.query(
        'SELECT attendance_type, record_source FROM public.member_attendance WHERE member_id = $1',
        [memberId],
      );
      assert.deepEqual(memberAttendance.rows[0], { attendance_type: 'gym', record_source: 'scan' });
      assert.equal((await asCashier('member', memberId)).rows[0].result.action, 'check_out');

      assert.equal((await asCashier('penjaga', guardId)).rows[0].result.action, 'check_in');
      assert.equal((await asCashier('penjaga', guardId)).rows[0].result.action, 'check_out');
      const guardAttendance = await db.query(
        'SELECT count(*)::integer AS count FROM public.guard_attendance WHERE staff_account_id = $1',
        [guardId],
      );
      assert.equal(guardAttendance.rows[0].count, 1);
    });

    await t.test('inactive and missing identities and unauthorized actors are rejected', async () => {
      await assert.rejects(asCashier('member', inactiveMemberId), /Member aktif tidak ditemukan/i);
      await assert.rejects(asCashier('pegawai', inactiveEmployeeId), /Pegawai aktif tidak ditemukan/i);
      await assert.rejects(asCashier('penjaga', '00000000-0000-0000-0000-000000000229'), /Petugas jaga aktif tidak ditemukan/i);
      await assert.rejects(asCashier('pegawai', '00000000-0000-0000-0000-000000000230'), /Pegawai aktif tidak ditemukan/i);
      await assert.rejects(asCashier('unexpected', memberId), /Kategori/i);
      await assert.rejects(asCashier(null, memberId), /Kategori/i);
      await assert.rejects(
        asUser(db, memberActorId, () => scan('member', memberId)),
        /petugas/i,
      );
    });

    await t.test('concurrent scans cannot create duplicate daily attendance rows', async () => {
      const results = await asUser(db, cashierId, () => Promise.all([
        scan('member', racingMemberId),
        scan('member', racingMemberId),
      ]));
      assert.deepEqual(results.map(({ rows }) => rows[0].result.action).sort(), ['check_in', 'check_out']);
      const attendance = await db.query(
        'SELECT count(*)::integer AS count FROM public.member_attendance WHERE member_id = $1',
        [racingMemberId],
      );
      assert.equal(attendance.rows[0].count, 1);
    });
  } finally {
    await db.close();
  }
});

test('cashier service checkouts snapshot offers and apply exact day/month entitlements atomically', async (t) => {
  const registryMigration = await readFile(unifiedMemberRegistryMigrationPath, 'utf8').catch(() => null);
  const serviceMigration = await readFile(serviceCatalogMigrationPath, 'utf8').catch(() => null);
  const serviceProductsMigration = await readFile(serviceProductsMigrationPath, 'utf8').catch(() => null);
  const mixedCashierCheckoutMigration = await readFile(mixedCashierCheckoutMigrationPath, 'utf8').catch(() => null);
  const dailyNonMemberMigration = await readFile(dailyNonMemberMigrationPath, 'utf8').catch(() => null);
  assert.ok(registryMigration, 'unified member registry migration must exist');
  assert.ok(serviceMigration, 'service offering migration must exist');
  assert.ok(serviceProductsMigration, 'service products migration must exist');

  const db = await createDatabase();
  assert.ok(db, 'business migrations must execute');
  const cashierId = '00000000-0000-0000-0000-000000000401';
  const memberWithoutGymId = '00000000-0000-0000-0000-000000000402';
  const memberWithGymId = '00000000-0000-0000-0000-000000000403';
  const memberWithoutGymForPtId = '00000000-0000-0000-0000-000000000404';
  const inactiveMemberId = '00000000-0000-0000-0000-000000000405';
  const memberForGymAndPtBundleId = '00000000-0000-0000-0000-000000000406';
  const activationId = '00000000-0000-0000-0000-000000000411';
  const extensionId = '00000000-0000-0000-0000-000000000412';
  const ptId = '00000000-0000-0000-0000-000000000413';
  const inactiveOfferId = '00000000-0000-0000-0000-000000000414';
  const productId = '00000000-0000-0000-0000-000000000415';
  try {
    await db.exec(registryMigration);
    await db.exec(serviceMigration);
    await db.exec(serviceProductsMigration);
    if (mixedCashierCheckoutMigration) await db.exec(mixedCashierCheckoutMigration);
    if (dailyNonMemberMigration) await db.exec(dailyNonMemberMigration);
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${cashierId}');
      INSERT INTO public.user_profiles (id, full_name, email, role) VALUES
        ('${cashierId}', 'Kasir Catalog', 'catalog-rpc-cashier@example.test', 'kasir');
      INSERT INTO public.members (id, full_name, phone, status, source) VALUES
        ('${memberWithoutGymId}', 'Member Baru', '08120000402', 'aktif', 'import'),
        ('${memberWithGymId}', 'Member Aktif', '08120000403', 'aktif', 'import'),
        ('${memberWithoutGymForPtId}', 'Member Tanpa Gym', '08120000404', 'aktif', 'import'),
        ('${inactiveMemberId}', 'Member Nonaktif', '08120000405', 'nonaktif', 'import'),
        ('${memberForGymAndPtBundleId}', 'Member Paket Gym PT', '08120000406', 'aktif', 'import');
      INSERT INTO public.gym_memberships (
        member_id, start_date, expiration_date, duration_months, membership_kind, status
      ) VALUES
        ('${memberWithGymId}', (now() AT TIME ZONE 'Asia/Jakarta')::date,
          (date_trunc('month', now() AT TIME ZONE 'Asia/Jakarta') + interval '1 month - 1 day')::date,
          1, 'baru', 'aktif'),
        ('${inactiveMemberId}', (now() AT TIME ZONE 'Asia/Jakarta')::date - 60,
          (now() AT TIME ZONE 'Asia/Jakarta')::date - 1, 1, 'baru', 'expired');
      INSERT INTO public.service_offerings (
        id, name, kind, description, member_effect, price, duration_value, duration_unit, gym_bonus_months, is_active
      ) VALUES
        ('${activationId}', 'Aktivasi Gym 30 Hari', 'gym_activation', 'Akses Gym', 'Mulai membership hari ini', 100000, 30, 'days', 0, true),
        ('${extensionId}', 'Perpanjang Gym 1 Bulan', 'gym_extension', 'Perpanjangan Gym', 'Tambah masa membership', 75000, 1, 'months', 0, true),
        ('${ptId}', 'PT 7 Hari', 'pt', 'Sesi personal training', 'Akses PT', 80000, 7, 'days', 1, true),
        ('${inactiveOfferId}', 'PT Nonaktif', 'pt', 'Tidak dijual', 'Tidak aktif', 1, 1, 'months', 0, false);
      INSERT INTO public.products (
        id, name, category, unit_price, stock, status, product_type, service_kind,
        description, member_effect, duration_value, duration_unit, gym_bonus_months,
        source_service_offering_id
      )
      SELECT id, name, 'Layanan Gym', price, 0,
        CASE WHEN is_active THEN 'Aktif' ELSE 'Nonaktif' END,
        'service', kind, description, member_effect, duration_value, duration_unit,
        gym_bonus_months, id
      FROM public.service_offerings;
      INSERT INTO public.products (id, name, category, unit_price, stock)
      VALUES ('${productId}', 'Air Mineral', 'F&B', 5000, 3);
    `);

    const checkout = (memberId, items, paymentMethod = 'tunai') => db.query(
      'SELECT public.checkout_service_offerings($1, $2::jsonb, $3) AS result',
      [memberId, JSON.stringify(items), paymentMethod],
    );
    const asCashier = (memberId, items, paymentMethod) => asUser(
      db,
      cashierId,
      () => checkout(memberId, items, paymentMethod),
    );

    await t.test('Gym activation starts today and trusts the stored price and duration', async () => {
      const { rows } = await asCashier(memberWithoutGymId, [{
        product_id: activationId,
        quantity: 1,
        unit_price: 1,
        duration_value: 999,
        duration_unit: 'months',
      }], 'qris');
      const saleId = rows[0].result.service_sale_id;
      assert.equal(rows[0].result.total_amount, 100000);
      const today = await db.query("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS today");
      const membership = await db.query(
        `SELECT start_date, expiration_date, duration_value, duration_unit, status
         FROM public.gym_memberships WHERE member_id = $1`,
        [memberWithoutGymId],
      );
      assert.equal(membership.rows[0].start_date.toISOString(), today.rows[0].today.toISOString());
      assert.equal(membership.rows[0].expiration_date.toISOString(), (await db.query(
        "SELECT ((now() AT TIME ZONE 'Asia/Jakarta')::date + 30)::date AS expected",
      )).rows[0].expected.toISOString());
      assert.deepEqual({
        duration_value: membership.rows[0].duration_value,
        duration_unit: membership.rows[0].duration_unit,
        status: membership.rows[0].status,
      }, { duration_value: 30, duration_unit: 'days', status: 'aktif' });
      const sale = await db.query(
        `SELECT payment_method, total_amount FROM public.service_sales WHERE id = $1`,
        [saleId],
      );
      assert.deepEqual(sale.rows[0], { payment_method: 'qris', total_amount: 100000 });
      const item = await db.query(
        `SELECT product_id, offering_name, kind, unit_price, duration_value, duration_unit, quantity, subtotal
         FROM public.service_sale_items WHERE service_sale_id = $1`,
        [saleId],
      );
      assert.deepEqual(item.rows[0], {
        product_id: activationId,
        offering_name: 'Aktivasi Gym 30 Hari',
        kind: 'gym_activation',
        unit_price: 100000,
        duration_value: 30,
        duration_unit: 'days',
        quantity: 1,
        subtotal: 100000,
      });
      const serviceStock = await db.query(
        'SELECT stock FROM public.products WHERE id = $1',
        [activationId],
      );
      assert.equal(serviceStock.rows[0].stock, 0);
    });

    await t.test('Gym extension uses the later of today and expiration with calendar-month arithmetic', async () => {
      const saleDate = await db.query(
        `SELECT (date_trunc('month', now() AT TIME ZONE 'Asia/Jakarta') + interval '1 month - 1 day')::date AS month_end`,
      );
      const { rows } = await asCashier(memberWithGymId, [{ product_id: extensionId, quantity: 1 }], 'gesek_tunai');
      assert.equal(rows[0].result.total_amount, 75000);
      const extensionSaleId = rows[0].result.service_sale_id;
      const membership = await db.query(
        `SELECT start_date, expiration_date, duration_value, duration_unit
         FROM public.gym_memberships WHERE member_id = $1`,
        [memberWithGymId],
      );
      assert.equal(membership.rows[0].start_date.toISOString(), saleDate.rows[0].month_end.toISOString());
      const expectedExpiration = await db.query(
        `SELECT ($1::date + interval '1 month')::date AS expected`,
        [saleDate.rows[0].month_end],
      );
      assert.equal(membership.rows[0].expiration_date.toISOString(), expectedExpiration.rows[0].expected.toISOString());
      assert.deepEqual({
        duration_value: membership.rows[0].duration_value,
        duration_unit: membership.rows[0].duration_unit,
      }, { duration_value: 1, duration_unit: 'months' });
      const sale = await db.query(
        'SELECT payment_method FROM public.service_sales WHERE id = $1',
        [extensionSaleId],
      );
      assert.equal(sale.rows[0].payment_method, 'gesek_tunai');
    });

    await t.test('PT requires an active Gym membership, stores day duration, and applies the Gym bonus', async () => {
      const before = await db.query(
        'SELECT expiration_date FROM public.gym_memberships WHERE member_id = $1',
        [memberWithGymId],
      );
      const { rows } = await asCashier(memberWithGymId, [{ product_id: ptId, quantity: 1 }]);
      assert.equal(rows[0].result.total_amount, 80000);
      const ptMembership = await db.query(
        `SELECT membership.start_date, membership.end_date, membership.duration_value,
                membership.duration_unit, transaction.duration_value AS transaction_duration,
                transaction.duration_unit AS transaction_unit, transaction.status
         FROM public.pt_memberships AS membership
         JOIN public.service_transactions AS transaction
           ON transaction.id = membership.service_transaction_id
         WHERE membership.member_id = $1`,
        [memberWithGymId],
      );
      const today = await db.query("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS today");
      assert.equal(ptMembership.rows[0].start_date.toISOString(), today.rows[0].today.toISOString());
      const expectedPtEnd = await db.query("SELECT ($1::date + 7)::date AS expected", [today.rows[0].today]);
      assert.equal(ptMembership.rows[0].end_date.toISOString(), expectedPtEnd.rows[0].expected.toISOString());
      assert.deepEqual({
        duration_value: ptMembership.rows[0].duration_value,
        duration_unit: ptMembership.rows[0].duration_unit,
        transaction_duration: ptMembership.rows[0].transaction_duration,
        transaction_unit: ptMembership.rows[0].transaction_unit,
        status: ptMembership.rows[0].status,
      }, {
        duration_value: 7,
        duration_unit: 'days',
        transaction_duration: 7,
        transaction_unit: 'days',
        status: 'disetujui',
      });
      const expectedGymExpiration = await db.query(
        "SELECT ($1::date + interval '1 month')::date AS expected",
        [before.rows[0].expiration_date],
      );
      const gymMembership = await db.query(
        'SELECT expiration_date, bonus_months FROM public.gym_memberships WHERE member_id = $1',
        [memberWithGymId],
      );
      assert.equal(gymMembership.rows[0].expiration_date.toISOString(), expectedGymExpiration.rows[0].expected.toISOString());
      assert.equal(gymMembership.rows[0].bonus_months, 1);
      await assert.rejects(
        asCashier(memberWithoutGymForPtId, [{ product_id: ptId, quantity: 1 }]),
        /Gym|keanggotaan/i,
      );
      await assert.rejects(
        asCashier(inactiveMemberId, [{ product_id: ptId, quantity: 1 }]),
        /member aktif|Gym|keanggotaan/i,
      );
    });

    await t.test('Gym activation and PT in one service checkout apply Gym before PT', async () => {
      const { rows } = await asCashier(memberForGymAndPtBundleId, [
        { product_id: activationId, quantity: 1 },
        { product_id: ptId, quantity: 1 },
      ]);
      assert.equal(rows[0].result.total_amount, 180000);
      const today = await db.query("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS today");
      const expectedExpiration = await db.query(
        "SELECT (($1::date + 30) + interval '1 month')::date AS expected",
        [today.rows[0].today],
      );
      const gymMembership = await db.query(
        'SELECT expiration_date, bonus_months FROM public.gym_memberships WHERE member_id = $1',
        [memberForGymAndPtBundleId],
      );
      assert.equal(gymMembership.rows[0].expiration_date.toISOString(), expectedExpiration.rows[0].expected.toISOString());
      assert.equal(gymMembership.rows[0].bonus_months, 1);
      const ptMembership = await db.query(
        `SELECT membership.status, transaction.status AS transaction_status
         FROM public.pt_memberships AS membership
         JOIN public.service_transactions AS transaction
           ON transaction.id = membership.service_transaction_id
         WHERE membership.member_id = $1`,
        [memberForGymAndPtBundleId],
      );
      assert.deepEqual(ptMembership.rows[0], { status: 'aktif', transaction_status: 'disetujui' });
    });

    await t.test('service reports count paid cashier entitlements once', async () => {
      const finance = await db.query(
        `SELECT count(*)::integer AS count, sum(income)::bigint AS income
         FROM public.report_finance WHERE category = 'Layanan'`,
      );
      assert.deepEqual(finance.rows[0], { count: 4, income: 435000 });
      const transactions = await db.query(
        `SELECT count(*)::integer AS count, sum(total_amount)::bigint AS total
         FROM public.report_transactions WHERE kind = 'Penjualan layanan'`,
      );
      assert.deepEqual(transactions.rows[0], { count: 4, total: 435000 });
      const overall = await db.query(
        `SELECT count(*)::integer AS count, sum(value)::bigint AS total
         FROM public.report_overall WHERE section = 'Penjualan Layanan'`,
      );
      assert.deepEqual(overall.rows[0], { count: 4, total: 435000 });
    });

    await t.test('invalid service baskets roll back and cashiers cannot use member payment methods', async () => {
      const beforeSales = await db.query('SELECT count(*)::integer AS count FROM public.service_sales');
      const beforeMembership = await db.query(
        'SELECT expiration_date FROM public.gym_memberships WHERE member_id = $1',
        [memberWithGymId],
      );
      await assert.rejects(
        asCashier(memberWithGymId, [
          { product_id: extensionId, quantity: 1 },
          { product_id: inactiveOfferId, quantity: 1 },
        ]),
        /aktif|active/i,
      );
      await assert.rejects(
        asCashier(memberWithGymId, [{ product_id: extensionId, quantity: 1 }], 'transfer'),
        /metode|pembayaran/i,
      );
      await assert.rejects(
        asCashier(memberWithGymId, [{ product_id: extensionId, quantity: 0 }]),
        /jumlah|quantity/i,
      );
      await assert.rejects(
        asUser(db, cashierId, () => checkout(null, [{ product_id: extensionId, quantity: 1 }])),
        /member|anggota/i,
      );
      const afterSales = await db.query('SELECT count(*)::integer AS count FROM public.service_sales');
      const afterMembership = await db.query(
        'SELECT expiration_date FROM public.gym_memberships WHERE member_id = $1',
        [memberWithGymId],
      );
      assert.equal(afterSales.rows[0].count, beforeSales.rows[0].count);
      assert.equal(afterMembership.rows[0].expiration_date.toISOString(), beforeMembership.rows[0].expiration_date.toISOString());
    });

    await t.test('cashier product checkout accepts the three distinct cashier payment methods', async () => {
      for (const paymentMethod of ['tunai', 'qris', 'gesek_tunai']) {
        const sale = await asUser(db, cashierId, () => db.query(
          `SELECT public.checkout_product_sale(
            '[{"product_id":"${productId}","quantity":1}]'::jsonb, NULL, $1
          ) AS sale_id`,
          [paymentMethod],
        ));
        const stored = await db.query(
          'SELECT payment_method FROM public.sales WHERE id = $1',
          [sale.rows[0].sale_id],
        );
        assert.equal(stored.rows[0].payment_method, paymentMethod);
      }
    });

    await t.test('F&B checkout rejects service products', async () => {
      await assert.rejects(
        asUser(db, cashierId, () => db.query(
          `SELECT public.checkout_product_sale(
            '[{"product_id":"${activationId}","quantity":1}]'::jsonb, NULL, 'tunai'
          ) AS sale_id`,
        )),
        /Produk aktif tidak ditemukan/i,
      );
      const serviceStock = await db.query(
        'SELECT stock FROM public.products WHERE id = $1',
        [activationId],
      );
      assert.equal(serviceStock.rows[0].stock, 0);
    });

    await t.test('mixed cashier checkout writes both sale categories atomically', async () => {
      await db.query('UPDATE public.products SET stock = 3 WHERE id = $1', [productId]);
      const { rows } = await asUser(db, cashierId, () => db.query(
        `SELECT public.checkout_mixed_cashier_sale($1::jsonb, $2::jsonb, $3, $4) AS result`,
        [
          JSON.stringify([{ product_id: productId, quantity: 1 }]),
          JSON.stringify([{ product_id: ptId, quantity: 1 }]),
          memberWithGymId,
          'qris',
        ],
      ));
      const result = rows[0].result;
      assert.ok(result.sale_id);
      assert.ok(result.service_sale_id);
      assert.equal(result.service_code.startsWith('SERVICE-'), true);
      const [productSale, serviceSale, stock] = await Promise.all([
        db.query('SELECT total_amount FROM public.sales WHERE id = $1', [result.sale_id]),
        db.query('SELECT total_amount FROM public.service_sales WHERE id = $1', [result.service_sale_id]),
        db.query('SELECT stock FROM public.products WHERE id = $1', [productId]),
      ]);
      assert.equal(productSale.rows[0].total_amount, 5000);
      assert.equal(serviceSale.rows[0].total_amount, 80000);
      assert.equal(stock.rows[0].stock, 2);
    });

    await t.test('daily non-member service checkout succeeds without a membership', async () => {
      const dailyId = '00000000-0000-0000-0000-000000000416';
      await db.exec(`
        INSERT INTO public.products (
          id, name, category, unit_price, stock, status, product_type, service_kind,
          duration_value, duration_unit, gym_bonus_months
        ) VALUES (
          '${dailyId}', 'Gym Harian', 'Layanan Gym', 30000, 0, 'Aktif',
          'service', 'daily_non_member', 1, 'days', 0
        );
      `);
      const beforeMemberships = await db.query('SELECT count(*)::integer AS count FROM public.gym_memberships');
      const { rows } = await asUser(db, cashierId, () => db.query(
        `SELECT public.checkout_mixed_cashier_sale('[]'::jsonb, $1::jsonb, NULL, 'tunai') AS result`,
        [JSON.stringify([{ product_id: dailyId, quantity: 1 }])],
      ));
      assert.equal(rows[0].result.total_amount, 30000);
      const afterMemberships = await db.query('SELECT count(*)::integer AS count FROM public.gym_memberships');
      assert.equal(afterMemberships.rows[0].count, beforeMemberships.rows[0].count);
    });

    await t.test('mixed cashier checkout rolls back product stock when service validation fails', async () => {
      await db.query('UPDATE public.products SET stock = 3 WHERE id = $1', [productId]);
      const beforeSales = await db.query('SELECT count(*)::integer AS count FROM public.sales');
      const beforeServices = await db.query('SELECT count(*)::integer AS count FROM public.service_sales');
      const beforeStock = await db.query('SELECT stock FROM public.products WHERE id = $1', [productId]);
      await assert.rejects(
        asUser(db, cashierId, () => db.query(
          `SELECT public.checkout_mixed_cashier_sale($1::jsonb, $2::jsonb, $3, 'tunai') AS result`,
          [
            JSON.stringify([{ product_id: productId, quantity: 1 }]),
            JSON.stringify([{ product_id: inactiveOfferId, quantity: 1 }]),
            memberWithGymId,
          ],
        )),
        /aktif|active/i,
      );
      await assert.rejects(
        asUser(db, cashierId, () => db.query(
          `SELECT public.checkout_mixed_cashier_sale('[]'::jsonb, $1::jsonb, NULL, 'tunai') AS result`,
          [JSON.stringify([{ product_id: ptId, quantity: 1 }])],
        )),
        /member|anggota/i,
      );
      const [afterSales, afterServices, afterStock] = await Promise.all([
        db.query('SELECT count(*)::integer AS count FROM public.sales'),
        db.query('SELECT count(*)::integer AS count FROM public.service_sales'),
        db.query('SELECT stock FROM public.products WHERE id = $1', [productId]),
      ]);
      assert.equal(afterSales.rows[0].count, beforeSales.rows[0].count);
      assert.equal(afterServices.rows[0].count, beforeServices.rows[0].count);
      assert.equal(afterStock.rows[0].stock, beforeStock.rows[0].stock);
    });
  } finally {
    await db.close();
  }
});
