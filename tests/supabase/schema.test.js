const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { PGlite } = require('@electric-sql/pglite');

const migrationPath = path.join(__dirname, '../../supabase/migrations/20261206220000_initial_schema.sql');
const businessRpcsPath = path.join(__dirname, '../../supabase/migrations/20261206221000_business_rpcs.sql');
const staffManagementMigrationPath = path.join(__dirname, '../../supabase/migrations/20261206222000_staff_management.sql');
const adminCrudMigrationPath = path.join(__dirname, '../../supabase/migrations/20261206223000_admin_direct_crud.sql');
const memberOrdersMigrationPath = path.join(__dirname, '../../supabase/migrations/20261207230000_member_product_orders.sql');
const paymentProofMigrationPath = path.join(__dirname, '../../supabase/migrations/20261207231000_private_payment_proofs.sql');
const serviceProofMigrationPath = path.join(__dirname, '../../supabase/migrations/20261207232000_service_payment_proofs.sql');
const guestOrdersMigrationPath = path.join(__dirname, '../../supabase/migrations/20261207233000_guest_product_orders.sql');
const unifiedMemberRegistryMigrationPath = path.join(__dirname, '../../supabase/migrations/20261208000000_unified_member_registry.sql');
const memberNumberMigrationPath = path.join(__dirname, '../../supabase/migrations/20261210001000_member_numbers.sql');
const employeeFieldsMigrationPath = path.join(__dirname, '../../supabase/migrations/20261210002000_employee_nip_gender.sql');
const transactionDeleteMigrationPath = path.join(__dirname, '../../supabase/migrations/20261210003000_admin_transaction_deletes.sql');
const atomicAttendanceScanMigrationPath = path.join(__dirname, '../../supabase/migrations/20261208001000_atomic_attendance_scan.sql');
const serviceCatalogMigrationPath = path.join(__dirname, '../../supabase/migrations/20261208002000_service_offerings.sql');
const standaloneServiceOfferingsMigrationPath = path.join(__dirname, '../../supabase/migrations/20261209000000_add_service_offerings_table.sql');
const serviceProductsMigrationPath = path.join(__dirname, '../../supabase/migrations/20261210000000_service_products.sql');
const memberProfileImagesMigrationPath = path.join(__dirname, '../../supabase/migrations/20261210004000_member_profile_images.sql');
const memberProfileImageUpdateMigrationPath = path.join(__dirname, '../../supabase/migrations/20261210005000_member_profile_image_upsert.sql');
const qrPrefixMigrationPath = path.join(__dirname, '../../supabase/migrations/20261210006000_3dgym_qr_prefix.sql');
const applicationTables = [
  'user_profiles',
  'gym_memberships',
  'pt_memberships',
  'service_transactions',
  'promotions',
  'employees',
  'staff_accounts',
  'employee_attendance',
  'member_attendance',
  'guard_attendance',
  'products',
  'sales',
  'sale_items',
  'expenses',
  'payroll',
  'gym_settings',
  'qr_codes',
  'payout_report_rows',
];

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
    CREATE ROLE service_role;
    GRANT USAGE ON SCHEMA storage TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE FUNCTION auth.uid()
    RETURNS uuid
    LANGUAGE sql
    STABLE
    AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
  `);
  return db;
}

test('member profile images use a private WebP bucket with authenticated staff-only access', async () => {
  const initialSchema = await readFile(migrationPath, 'utf8');
  const memberRegistryMigration = await readFile(unifiedMemberRegistryMigrationPath, 'utf8');
  const profileImagesMigration = await readFile(memberProfileImagesMigrationPath, 'utf8').catch(() => null);
  const profileImageUpdateMigration = await readFile(memberProfileImageUpdateMigrationPath, 'utf8').catch(() => null);
  assert.ok(profileImagesMigration, 'member profile image migration must exist');
  assert.ok(profileImageUpdateMigration, 'member profile image update migration must exist');

  const db = await createDatabase();
  try {
    await db.exec(initialSchema);
    await db.exec(memberRegistryMigration);
    await db.exec(`
      INSERT INTO storage.buckets (id, name, public, allowed_mime_types)
      VALUES ('profile_images', 'profile_images', true, ARRAY['image/png']);
    `);
    await db.exec(profileImagesMigration);
    await db.exec(profileImagesMigration);
    await db.exec(profileImageUpdateMigration);
    await db.exec(`
      INSERT INTO auth.users (id) VALUES
        ('00000000-0000-0000-0000-000000000041'),
        ('00000000-0000-0000-0000-000000000042'),
        ('00000000-0000-0000-0000-000000000043');
      INSERT INTO public.user_profiles (id, full_name, email, role) VALUES
        ('00000000-0000-0000-0000-000000000041', 'Cashier', 'cashier-profile-image@example.test', 'kasir'),
        ('00000000-0000-0000-0000-000000000042', 'Admin', 'admin-profile-image@example.test', 'super_admin'),
        ('00000000-0000-0000-0000-000000000043', 'Member', 'member-profile-image@example.test', 'member');
    `);

    const column = await db.query(
      `SELECT is_nullable, data_type FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'members' AND column_name = 'profile_image_path'`,
    );
    assert.deepEqual(column.rows, [{ is_nullable: 'YES', data_type: 'text' }]);

    const bucket = await db.query(
      `SELECT public, allowed_mime_types FROM storage.buckets WHERE id = 'profile_images'`,
    );
    assert.deepEqual(bucket.rows, [{ public: false, allowed_mime_types: ['image/webp'] }]);
    const policies = await db.query(
      `SELECT policyname, cmd FROM pg_policies
       WHERE schemaname = 'storage' AND tablename = 'objects'
         AND policyname LIKE 'member_profile_image_%'
       ORDER BY policyname`,
    );
    assert.deepEqual(policies.rows, [
      { policyname: 'member_profile_image_delete', cmd: 'DELETE' },
      { policyname: 'member_profile_image_insert', cmd: 'INSERT' },
      { policyname: 'member_profile_image_select', cmd: 'SELECT' },
      { policyname: 'member_profile_image_update', cmd: 'UPDATE' },
    ]);
    assert.deepEqual(await db.query(`
      SELECT has_table_privilege('authenticated', 'storage.objects', 'INSERT') AS can_insert,
        has_table_privilege('authenticated', 'storage.objects', 'SELECT') AS can_select,
        has_table_privilege('authenticated', 'storage.objects', 'DELETE') AS can_delete,
        has_table_privilege('authenticated', 'storage.objects', 'UPDATE') AS can_update
    `).then(({ rows }) => rows[0]), {
      can_insert: true,
      can_select: true,
      can_delete: true,
      can_update: true,
    });

    test('member profile image migrations rely on Supabase-managed Storage grants and RLS', async () => {
      const profileImagesMigration = await readFile(memberProfileImagesMigrationPath, 'utf8');
      const profileImageUpdateMigration = await readFile(memberProfileImageUpdateMigrationPath, 'utf8');

      assert.doesNotMatch(profileImagesMigration, /GRANT\s+[^;]*\sON\s+storage\.objects/i);
      assert.doesNotMatch(profileImageUpdateMigration, /GRANT\s+[^;]*\sON\s+storage\.objects/i);
      assert.doesNotMatch(profileImagesMigration, /ALTER\s+TABLE\s+storage\.objects\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i);
      assert.doesNotMatch(profileImageUpdateMigration, /ALTER\s+TABLE\s+storage\.objects\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i);
    });

    for (const userId of [
      '00000000-0000-0000-0000-000000000041',
      '00000000-0000-0000-0000-000000000042',
    ]) {
      await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [userId]);
      await db.exec('SET ROLE authenticated');
      try {
        const path = '00000000-0000-0000-0000-000000000040/profile.webp';
        await db.query(
          `INSERT INTO storage.objects (bucket_id, name) VALUES ('profile_images', $1)`,
          [path],
        );
        assert.deepEqual(
          (await db.query('SELECT name FROM storage.objects')).rows.map((row) => row.name),
          [path],
        );
        await assert.rejects(
          db.query(
            `INSERT INTO storage.objects (bucket_id, name)
             VALUES ('profile_images', '00000000-0000-0000-0000-000000000040/not-profile.webp')`,
          ),
          /row-level security|policy/i,
        );
        await assert.rejects(
          db.query(
            `UPDATE storage.objects
             SET name = '00000000-0000-0000-0000-000000000040/PROFILE.WEBP'
             WHERE bucket_id = 'profile_images' AND name = $1`,
            [path],
          ),
          /row-level security|policy/i,
        );
        await db.query(
          `UPDATE storage.objects SET name = $1
           WHERE bucket_id = 'profile_images' AND name = $1`,
          [path],
        );
        await assert.rejects(
          db.query(
            `UPDATE storage.objects
             SET name = '00000000-0000-0000-0000-000000000040/not-profile.webp'
             WHERE bucket_id = 'profile_images' AND name = $1`,
            [path],
          ),
          /row-level security|policy/i,
        );
        await db.query(
          'DELETE FROM storage.objects WHERE bucket_id = $1 AND name = $2',
          ['profile_images', path],
        );
        assert.deepEqual((await db.query('SELECT name FROM storage.objects')).rows, []);
      } finally {
        await db.exec('RESET ROLE');
      }
    }

    await db.exec(`
      INSERT INTO storage.objects (bucket_id, name)
      VALUES ('profile_images', '00000000-0000-0000-0000-000000000040/profile.webp');
    `);
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, ['00000000-0000-0000-0000-000000000043']);
    await db.exec('SET ROLE authenticated');
    try {
      await assert.rejects(
        db.query(
          `INSERT INTO storage.objects (bucket_id, name)
           VALUES ('profile_images', '00000000-0000-0000-0000-000000000040/member.webp')`,
        ),
        /row-level security|policy/i,
      );
      assert.deepEqual((await db.query('SELECT name FROM storage.objects')).rows, []);
      assert.deepEqual(
        (await db.query(
          `DELETE FROM storage.objects
           WHERE bucket_id = 'profile_images'
           RETURNING name`,
        )).rows,
        [],
      );
    } finally {
      await db.exec('RESET ROLE');
    }
    assert.deepEqual(
      (await db.query('SELECT name FROM storage.objects')).rows,
      [{ name: '00000000-0000-0000-0000-000000000040/profile.webp' }],
    );
  } finally {
    await db.close();
  }
});

test('member product catalog exposes active products to members and all products to staff', async () => {
  const initialSchema = await readFile(migrationPath, 'utf8');
  const memberOrdersMigration = await readFile(memberOrdersMigrationPath, 'utf8').catch(() => null);
  assert.ok(memberOrdersMigration, 'member product order migration must exist');

  const db = await createDatabase();
  try {
    await db.exec(initialSchema);
    await db.exec(memberOrdersMigration);
    await db.exec(`
      INSERT INTO auth.users (id) VALUES
        ('00000000-0000-0000-0000-000000000011'),
        ('00000000-0000-0000-0000-000000000012');
      INSERT INTO public.user_profiles (id, full_name, email, role) VALUES
        ('00000000-0000-0000-0000-000000000011', 'Member', 'member-products@example.test', 'member'),
        ('00000000-0000-0000-0000-000000000012', 'Cashier', 'cashier-products@example.test', 'kasir');
      INSERT INTO public.products (name, category, unit_price, stock, status) VALUES
        ('Active product', 'Drink', 10000, 4, 'Aktif'),
        ('Inactive product', 'Drink', 15000, 2, 'Nonaktif');
    `);

    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, ['00000000-0000-0000-0000-000000000011']);
    await db.exec('SET ROLE authenticated');
    try {
      const memberProducts = await db.query('SELECT name FROM public.products ORDER BY name');
      assert.deepEqual(memberProducts.rows.map((row) => row.name), ['Active product']);
    } finally {
      await db.exec('RESET ROLE');
    }

    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, ['00000000-0000-0000-0000-000000000012']);
    await db.exec('SET ROLE authenticated');
    try {
      const staffProducts = await db.query('SELECT name FROM public.products ORDER BY name');
      assert.deepEqual(staffProducts.rows.map((row) => row.name), ['Active product', 'Inactive product']);
    } finally {
      await db.exec('RESET ROLE');
    }
  } finally {
    await db.close();
  }
});

test('anonymous catalog access is limited to active product columns and exposes no sales data', async () => {
  const initialSchema = await readFile(migrationPath, 'utf8');
  const memberOrdersMigration = await readFile(memberOrdersMigrationPath, 'utf8');
  const guestOrdersMigration = await readFile(guestOrdersMigrationPath, 'utf8').catch(() => null);
  assert.ok(guestOrdersMigration, 'guest product order migration must exist');

  const db = await createDatabase();
  try {
    await db.exec(initialSchema);
    await db.exec(memberOrdersMigration);
    await db.exec(guestOrdersMigration);
    await db.exec(`
      INSERT INTO public.products (name, category, unit_price, stock, status) VALUES
        ('Active product', 'Drink', 10000, 4, 'Aktif'),
        ('Inactive product', 'Drink', 15000, 2, 'Nonaktif');
    `);

    await db.exec('SET ROLE anon');
    try {
      const products = await db.query(
        'SELECT id, name, category, unit_price, stock FROM public.products ORDER BY name',
      );
      assert.deepEqual(products.rows.map((row) => row.name), ['Active product']);
      await assert.rejects(
        db.query('SELECT status FROM public.products'),
        /permission denied/i,
      );
      await assert.rejects(
        db.query('SELECT * FROM public.sales'),
        /permission denied/i,
      );
      await assert.rejects(
        db.query('SELECT * FROM public.sale_items'),
        /permission denied/i,
      );
    } finally {
      await db.exec('RESET ROLE');
    }

    const privileges = await db.query(`
      SELECT
        has_table_privilege('anon', 'public.products', 'INSERT') AS products_insert,
        has_table_privilege('anon', 'public.products', 'UPDATE') AS products_update,
        has_table_privilege('anon', 'public.products', 'DELETE') AS products_delete,
        has_column_privilege('anon', 'public.products', 'status', 'SELECT') AS product_status_select,
        has_table_privilege('anon', 'public.sales', 'SELECT') AS sales_select,
        has_table_privilege('anon', 'public.sales', 'INSERT') AS sales_insert,
        has_table_privilege('anon', 'public.sales', 'UPDATE') AS sales_update,
        has_table_privilege('anon', 'public.sales', 'DELETE') AS sales_delete,
        has_table_privilege('anon', 'public.sale_items', 'SELECT') AS items_select,
        has_table_privilege('anon', 'public.sale_items', 'INSERT') AS items_insert,
        has_table_privilege('anon', 'public.sale_items', 'UPDATE') AS items_update,
        has_table_privilege('anon', 'public.sale_items', 'DELETE') AS items_delete
    `);
    assert.ok(Object.values(privileges.rows[0]).every((privilege) => !privilege));
  } finally {
    await db.close();
  }
});

test('guest receipt email constraint enforces local-part dot placement', async () => {
  const initialSchema = await readFile(migrationPath, 'utf8');
  const memberOrdersMigration = await readFile(memberOrdersMigrationPath, 'utf8');
  const guestOrdersMigration = await readFile(guestOrdersMigrationPath, 'utf8');

  const db = await createDatabase();
  try {
    await db.exec(initialSchema);
    await db.exec(memberOrdersMigration);
    await db.exec(guestOrdersMigration);

    for (const [index, email] of ['.a@example.test', 'a..b@example.test'].entries()) {
      await assert.rejects(
        db.query(
          `INSERT INTO public.sales (
             code, cashier_id, guest_name, guest_email, payment_method, total_amount, status
           ) VALUES ($1, NULL, 'Guest', $2, 'tunai', 1000, 'menunggu')`,
          [`INVALID-EMAIL-${index}`, email],
        ),
        /sales_guest_email_check/i,
        `${email} must fail the sales email constraint`,
      );
    }

    await db.query(
      `INSERT INTO public.sales (
         code, cashier_id, guest_name, guest_email, payment_method, total_amount, status
       ) VALUES ('VALID-EMAIL', NULL, 'Guest', $1, 'tunai', 1000, 'menunggu')`,
      ['first.last+tag@example.test'],
    );
    assert.equal(
      (await db.query("SELECT guest_email FROM public.sales WHERE code = 'VALID-EMAIL'")).rows[0].guest_email,
      'first.last+tag@example.test',
    );
  } finally {
    await db.close();
  }
});

test('payment proofs stay private, member-owned, limited, and non-deletable while referenced', async () => {
  const initialSchema = await readFile(migrationPath, 'utf8');
  const businessRpcs = await readFile(businessRpcsPath, 'utf8');
  const memberOrdersMigration = await readFile(memberOrdersMigrationPath, 'utf8');
  const proofMigration = await readFile(paymentProofMigrationPath, 'utf8').catch(() => null);
  assert.ok(proofMigration, 'private payment proof migration must exist');

  const db = await createDatabase();
  try {
    await db.exec(initialSchema);
    await db.exec(businessRpcs);
    await db.exec(memberOrdersMigration);
    await db.exec(proofMigration);
    await db.exec(`
      INSERT INTO auth.users (id) VALUES
        ('00000000-0000-0000-0000-000000000021'),
        ('00000000-0000-0000-0000-000000000022'),
        ('00000000-0000-0000-0000-000000000023');
      INSERT INTO public.user_profiles (id, full_name, email, role) VALUES
        ('00000000-0000-0000-0000-000000000021', 'Member One', 'member-proof@example.test', 'member'),
        ('00000000-0000-0000-0000-000000000022', 'Member Two', 'member-proof-2@example.test', 'member'),
        ('00000000-0000-0000-0000-000000000023', 'Cashier', 'cashier-proof@example.test', 'kasir');
      INSERT INTO storage.objects (bucket_id, name) VALUES
        ('payment-proofs', '00000000-0000-0000-0000-000000000021/linked-proof.jpg');
      INSERT INTO public.sales (
        code, member_id, cashier_id, payment_method, total_amount, status, receipt_path
      ) VALUES (
        'SALE-PROOF-1', '00000000-0000-0000-0000-000000000021', NULL,
        'transfer', 1000, 'menunggu', '00000000-0000-0000-0000-000000000021/linked-proof.jpg'
      );
    `);

    const bucket = await db.query(
      `SELECT public, file_size_limit, allowed_mime_types FROM storage.buckets WHERE id = 'payment-proofs'`,
    );
    assert.deepEqual(bucket.rows[0], {
      public: false,
      file_size_limit: 5242880,
      allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
    });
    const storagePolicies = await db.query(
      `SELECT policyname, cmd, qual FROM pg_policies
       WHERE schemaname = 'storage' AND tablename = 'objects'
       ORDER BY policyname`,
    );
    assert.equal(storagePolicies.rows.length, 5);

    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, ['00000000-0000-0000-0000-000000000021']);
    await db.exec('SET ROLE authenticated');
    try {
      await db.query(
        `INSERT INTO storage.objects (bucket_id, name)
         VALUES ('payment-proofs', '00000000-0000-0000-0000-000000000021/unreferenced.png')`,
      );
      await assert.rejects(
        db.query(
          `INSERT INTO storage.objects (bucket_id, name)
           VALUES ('payment-proofs', '00000000-0000-0000-0000-000000000022/foreign.png')`,
        ),
        /row-level security|policy/i,
      );
      const visibleObjects = await db.query('SELECT name FROM storage.objects ORDER BY name');
      assert.deepEqual(visibleObjects.rows.map((row) => row.name), [
        '00000000-0000-0000-0000-000000000021/linked-proof.jpg',
        '00000000-0000-0000-0000-000000000021/unreferenced.png',
      ]);
      const deleteConditions = await db.query(
        `SELECT bucket_id = 'payment-proofs' AS is_payment_proof,
          (storage.foldername(name))[1] = auth.uid()::text AS is_owner,
          public.has_app_role(ARRAY['member']) AS is_member,
          public.payment_proof_is_referenced(name) AS is_referenced
         FROM storage.objects
         WHERE name = '00000000-0000-0000-0000-000000000021/unreferenced.png'`,
      );
      assert.deepEqual(deleteConditions.rows[0], {
        is_payment_proof: true,
        is_owner: true,
        is_member: true,
        is_referenced: false,
      });
      await db.query(
        `DELETE FROM storage.objects
         WHERE bucket_id = 'payment-proofs'
           AND name = '00000000-0000-0000-0000-000000000021/linked-proof.jpg'`,
      );
      assert.deepEqual(
        (await db.query('SELECT name FROM storage.objects ORDER BY name')).rows.map((row) => row.name),
        [
          '00000000-0000-0000-0000-000000000021/linked-proof.jpg',
          '00000000-0000-0000-0000-000000000021/unreferenced.png',
        ],
      );
      const removed = await db.query(
        `DELETE FROM storage.objects
         WHERE bucket_id = 'payment-proofs'
           AND name = '00000000-0000-0000-0000-000000000021/unreferenced.png'
         RETURNING name`,
      );
      assert.deepEqual(removed.rows, [{ name: '00000000-0000-0000-0000-000000000021/unreferenced.png' }]);
      assert.deepEqual(
        (await db.query('SELECT name FROM storage.objects ORDER BY name')).rows.map((row) => row.name),
        ['00000000-0000-0000-0000-000000000021/linked-proof.jpg'],
      );
    } finally {
      await db.exec('RESET ROLE');
    }

    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, ['00000000-0000-0000-0000-000000000023']);
    await db.exec('SET ROLE authenticated');
    try {
      assert.deepEqual(
        (await db.query('SELECT name FROM storage.objects ORDER BY name')).rows.map((row) => row.name),
        ['00000000-0000-0000-0000-000000000021/linked-proof.jpg'],
      );
      await db.query('DELETE FROM storage.objects WHERE name = $1', ['00000000-0000-0000-0000-000000000021/linked-proof.jpg']);
      assert.deepEqual((await db.query('SELECT name FROM storage.objects')).rows, []);
    } finally {
      await db.exec('RESET ROLE');
    }
  } finally {
    await db.close();
  }
});

test('initial migration creates an empty role-safe schema with RLS and relationships', async () => {
  const migration = await readFile(migrationPath, 'utf8').catch(() => null);
  assert.ok(migration, 'initial Supabase migration must exist');

  const db = await createDatabase();
  try {
    await db.exec(migration);

    const tables = await db.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = ANY($1)`,
      [applicationTables],
    );
    assert.deepEqual(tables.rows.map((row) => row.tablename).sort(), [...applicationTables].sort());

    const passwordColumns = await db.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'user_profiles'
       AND column_name ILIKE '%password%'`,
    );
    assert.deepEqual(passwordColumns.rows, []);

    const rlsTables = await db.query(
      `SELECT tablename FROM pg_tables
       WHERE schemaname = 'public' AND tablename = ANY($1)
       AND rowsecurity = true`,
      [applicationTables],
    );
    assert.deepEqual(rlsTables.rows.map((row) => row.tablename).sort(), [...applicationTables].sort());

    const rowCounts = await Promise.all(applicationTables.map(async (table) => {
      const { rows } = await db.query(`SELECT count(*)::integer AS count FROM public."${table}"`);
      return rows[0].count;
    }));
    assert.ok(rowCounts.every((count) => count === 0), 'migration must not seed users or demo rows');
    const authUsers = await db.query('SELECT count(*)::integer AS count FROM auth.users');
    assert.equal(authUsers.rows[0].count, 0, 'migration must not create Auth accounts');

    const roles = await db.query(
      `SELECT enumlabel FROM pg_enum
       WHERE enumtypid = 'public.app_role'::regtype`,
    );
    assert.deepEqual(roles.rows.map((row) => row.enumlabel), ['member', 'kasir', 'super_admin']);

    const foreignKeys = await db.query(
      `SELECT count(*)::integer AS count FROM pg_constraint
       WHERE connamespace = 'public'::regnamespace AND contype = 'f'`,
    );
    assert.ok(foreignKeys.rows[0].count >= applicationTables.length, 'business relations must be protected by foreign keys');

    const uniqueConstraints = await db.query(
      `SELECT conrelid::regclass::text AS table_name, pg_get_constraintdef(oid) AS definition
       FROM pg_constraint
       WHERE connamespace = 'public'::regnamespace AND contype = 'u'`,
    );
    const uniqueDefinitions = uniqueConstraints.rows.map((row) => `${row.table_name} ${row.definition}`).join(' ');
    assert.match(uniqueDefinitions, /gym_memberships.*member_id/);
    assert.match(uniqueDefinitions, /employee_attendance.*employee_id.*attendance_date/);
    assert.match(uniqueDefinitions, /member_attendance.*member_id.*attendance_date/);
    assert.match(uniqueDefinitions, /guard_attendance.*staff_account_id.*attendance_date/);
    assert.match(uniqueDefinitions, /staff_accounts.*profile_id/);
    assert.match(uniqueDefinitions, /products.*legacy_id/);

    const qrIndexes = await db.query(
      `SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'qr_codes'`,
    );
    assert.ok(qrIndexes.rows.some((row) => /UNIQUE INDEX.*staff_account_id/.test(row.indexdef)));
    assert.ok(qrIndexes.rows.some((row) => /UNIQUE INDEX.*employee_id/.test(row.indexdef)));
    assert.ok(qrIndexes.rows.some((row) => /UNIQUE INDEX.*member_id/.test(row.indexdef)));
    const qrCategoryConstraint = await db.query(
      `SELECT pg_get_constraintdef(oid) AS definition
       FROM pg_constraint WHERE conrelid = 'public.qr_codes'::regclass
       AND conname = 'qr_codes_category_matches_identity'`,
    );
    assert.match(qrCategoryConstraint.rows[0].definition, /category/);

    const helpers = await db.query(
      `SELECT proname, prosecdef, proconfig
       FROM pg_proc WHERE pronamespace = 'public'::regnamespace
       AND proname IN ('current_app_role', 'has_app_role', 'can_access_module')`,
    );
    assert.equal(helpers.rows.length, 3);
    assert.ok(helpers.rows.every((row) => row.prosecdef && row.proconfig?.some((value) => value.includes('search_path'))));

    await db.exec(`
      INSERT INTO auth.users (id) VALUES
        ('00000000-0000-0000-0000-000000000001'),
        ('00000000-0000-0000-0000-000000000002'),
        ('00000000-0000-0000-0000-000000000003');
      INSERT INTO public.user_profiles (id, full_name, email, role) VALUES
        ('00000000-0000-0000-0000-000000000001', 'Member One', 'member@example.test', 'member'),
        ('00000000-0000-0000-0000-000000000002', 'Cashier One', 'cashier@example.test', 'kasir'),
        ('00000000-0000-0000-0000-000000000003', 'Admin One', 'admin@example.test', 'super_admin');
      INSERT INTO public.employees (full_name, job_title) VALUES ('Private Employee', 'Trainer');
    `);

    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, ['00000000-0000-0000-0000-000000000001']);
    await db.exec('SET ROLE authenticated');
    try {
      const ownProfile = await db.query('SELECT count(*)::integer AS count FROM public.user_profiles');
      assert.equal(ownProfile.rows[0].count, 1, 'member can only read their own profile');
      const restrictedRows = await db.query('SELECT count(*)::integer AS count FROM public.employees');
      assert.equal(restrictedRows.rows[0].count, 0, 'member cannot read employee records');
      await assert.rejects(
        db.query(`UPDATE public.user_profiles SET role = 'super_admin' WHERE id = auth.uid()`),
        /permission denied|row-level security/i,
      );
    } finally {
      await db.exec('RESET ROLE');
    }

    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, ['00000000-0000-0000-0000-000000000002']);
    await db.exec('SET ROLE authenticated');
    try {
      const restrictedRows = await db.query('SELECT count(*)::integer AS count FROM public.employees');
      assert.equal(restrictedRows.rows[0].count, 0, 'Kasir cannot read employee records');
    } finally {
      await db.exec('RESET ROLE');
    }

    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, ['00000000-0000-0000-0000-000000000003']);
    await db.exec('SET ROLE authenticated');
    try {
      const adminRows = await db.query('SELECT count(*)::integer AS count FROM public.employees');
      assert.equal(adminRows.rows[0].count, 1, 'Super Admin can read employee records');
    } finally {
      await db.exec('RESET ROLE');
    }
  } finally {
    await db.close();
  }
});

test('member registry backfills identities and preserves every member-owned relationship', async () => {
  const registryMigration = await readFile(unifiedMemberRegistryMigrationPath, 'utf8').catch(() => null);
  assert.ok(registryMigration, 'unified member registry migration must exist');

  const db = await createDatabase();
  const memberId = '00000000-0000-0000-0000-000000000101';
  const cashierId = '00000000-0000-0000-0000-000000000102';
  const operationalMemberId = '00000000-0000-0000-0000-000000000103';
  const gymMembershipId = '00000000-0000-0000-0000-000000000104';
  const serviceTransactionId = '00000000-0000-0000-0000-000000000105';
  const ptMembershipId = '00000000-0000-0000-0000-000000000106';
  const saleId = '00000000-0000-0000-0000-000000000107';
  try {
    for (const pathToMigration of [
      migrationPath,
      businessRpcsPath,
      staffManagementMigrationPath,
      adminCrudMigrationPath,
      memberOrdersMigrationPath,
      paymentProofMigrationPath,
      serviceProofMigrationPath,
      guestOrdersMigrationPath,
    ]) {
      await db.exec(await readFile(pathToMigration, 'utf8'));
    }

    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${memberId}'), ('${cashierId}');
      INSERT INTO public.user_profiles (id, full_name, email, role, phone, birth_date, legacy_id) VALUES
        ('${memberId}', 'Member Lama', 'member-registry@example.test', 'member', '08120000101', '1990-01-02', 'OLD-MEMBER-101'),
        ('${cashierId}', 'Kasir', 'cashier-registry@example.test', 'kasir', '08120000102', '1991-02-03', NULL);
      INSERT INTO public.gym_memberships (
        id, member_id, start_date, expiration_date, duration_months, membership_kind, status
      ) VALUES (
        '${gymMembershipId}', '${memberId}', '2026-01-01', '2027-01-01', 12, 'baru', 'aktif'
      );
      INSERT INTO public.service_transactions (
        id, code, member_id, created_by, kind, pt_package, duration_months,
        service_amount, total_amount, payment_method, status
      ) VALUES (
        '${serviceTransactionId}', 'REGISTRY-TRX-101', '${memberId}', '${cashierId}',
        'pt', 'bulanan', 1, 800000, 800000, 'tunai', 'disetujui'
      );
      INSERT INTO public.pt_memberships (
        id, member_id, service_transaction_id, package_type, duration_months,
        start_date, end_date, regular_price, status
      ) VALUES (
        '${ptMembershipId}', '${memberId}', '${serviceTransactionId}', 'bulanan', 1,
        '2026-01-01', '2026-02-01', 800000, 'aktif'
      );
      INSERT INTO public.member_attendance (
        member_id, attendance_type, attendance_date, check_in, status
      ) VALUES ('${memberId}', 'gym', '2026-01-02', '08:00', 'Hadir');
      INSERT INTO public.sales (
        id, code, member_id, cashier_id, payment_method, total_amount
      ) VALUES ('${saleId}', 'REGISTRY-SALE-101', '${memberId}', '${cashierId}', 'tunai', 10000);
      SELECT set_config('request.jwt.claim.sub', '${cashierId}', false);
      INSERT INTO public.qr_codes (category, member_id, payload, created_by)
      VALUES ('member', '${memberId}', 'MAXGYM:member:${memberId}', '${cashierId}');
    `);
    await db.exec(registryMigration);
    const memberNumberMigration = await readFile(memberNumberMigrationPath, 'utf8').catch(() => null);
    assert.ok(memberNumberMigration, 'member number migration must exist');
    await db.exec(memberNumberMigration);

    const migratedMember = await db.query(
      `SELECT id, profile_id, legacy_id, member_number, full_name, email, phone, birth_date, status, source
       FROM public.members WHERE id = $1`,
      [memberId],
    );
    assert.deepEqual(migratedMember.rows[0], {
      id: memberId,
      profile_id: memberId,
      legacy_id: 'OLD-MEMBER-101',
      member_number: 1,
      full_name: 'Member Lama',
      email: 'member-registry@example.test',
      phone: '08120000101',
      birth_date: new Date('1990-01-02T00:00:00.000Z'),
      status: 'aktif',
      source: 'account',
    });

    const preservedReferences = await db.query(
      `SELECT
         (SELECT member_id FROM public.gym_memberships WHERE id = $1) AS gym_member,
         (SELECT member_id FROM public.service_transactions WHERE id = $2) AS transaction_member,
         (SELECT member_id FROM public.pt_memberships WHERE id = $3) AS pt_member,
         (SELECT member_id FROM public.member_attendance WHERE member_id = $4 LIMIT 1) AS attendance_member,
         (SELECT member_id FROM public.sales WHERE id = $5) AS sale_member,
         (SELECT member_id FROM public.qr_codes WHERE payload = $6) AS qr_member`,
      [gymMembershipId, serviceTransactionId, ptMembershipId, memberId, saleId, `MAXGYM:member:${memberId}`],
    );
    assert.deepEqual(Object.values(preservedReferences.rows[0]), Array(6).fill(memberId));

    const memberForeignKeys = await db.query(
      `SELECT conname, confrelid = 'public.members'::regclass AS references_registry
       FROM pg_constraint
       WHERE contype = 'f' AND conname = ANY($1)
       ORDER BY conname`,
      [[
        'gym_memberships_member_id_fkey',
        'service_transactions_member_id_fkey',
        'pt_memberships_member_id_fkey',
        'member_attendance_member_id_fkey',
        'sales_member_id_fkey',
        'qr_codes_member_id_fkey',
      ]],
    );
    assert.equal(memberForeignKeys.rows.length, 6);
    assert.ok(memberForeignKeys.rows.every((row) => row.references_registry));

    await db.query(
      `INSERT INTO public.members (id, full_name, phone, birth_date, status, source)
       VALUES ($1, 'Member Operasional', '08120000103', '1992-03-04', 'aktif', 'import')`,
      [operationalMemberId],
    );
    const operationalMember = await db.query(
      'SELECT profile_id, member_number, email, full_name, status, source FROM public.members WHERE id = $1',
      [operationalMemberId],
    );
    assert.deepEqual(operationalMember.rows[0], {
      profile_id: null,
      member_number: 2,
      email: null,
      full_name: 'Member Operasional',
      status: 'aktif',
      source: 'import',
    });

    await db.query('UPDATE public.user_profiles SET full_name = $1 WHERE id = $2', ['Nama Terbaru', memberId]);
    const syncedMember = await db.query('SELECT full_name FROM public.members WHERE id = $1', [memberId]);
    assert.equal(syncedMember.rows[0].full_name, 'Nama Terbaru');

    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [memberId]);
    await db.exec('SET ROLE authenticated');
    try {
      const ownMembers = await db.query('SELECT id FROM public.members ORDER BY id');
      assert.deepEqual(ownMembers.rows.map((row) => row.id), [memberId]);
    } finally {
      await db.exec('RESET ROLE');
    }

    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [cashierId]);
    await db.exec('SET ROLE authenticated');
    try {
      const reportMembers = await db.query(
        'SELECT member_id, full_name FROM public.report_members ORDER BY member_id',
      );
      assert.deepEqual(reportMembers.rows, [
        { member_id: memberId, full_name: 'Nama Terbaru' },
        { member_id: operationalMemberId, full_name: 'Member Operasional' },
      ]);
    } finally {
      await db.exec('RESET ROLE');
    }
  } finally {
    await db.close();
  }
});

test('employees store NIP and gender without requiring a department field', async () => {
  const migration = await readFile(employeeFieldsMigrationPath, 'utf8').catch(() => null);
  assert.ok(migration, 'employee NIP and gender migration must exist');

  const db = await createDatabase();
  try {
    await db.exec(await readFile(migrationPath, 'utf8'));
    await db.exec(migration);
    const columns = await db.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'employees'
         AND column_name = ANY($1) ORDER BY column_name`,
      [['nip', 'gender', 'department']],
    );
    assert.deepEqual(columns.rows.map((row) => row.column_name), ['department', 'gender', 'nip']);
    await db.exec(`INSERT INTO public.employees (nip, full_name, gender, job_title)
      VALUES ('EMP-0001', 'Sari', 'P', 'Pelatih')`);
    await assert.rejects(
      db.exec(`INSERT INTO public.employees (nip, full_name, gender, job_title)
        VALUES ('EMP-0001', 'Duplikat', 'L', 'Pelatih')`),
      /duplicate key/i,
    );
  } finally {
    await db.close();
  }
});

test('admin transaction deletion removes dependent sale and PT records through a staff-only RPC', async () => {
  const migration = await readFile(transactionDeleteMigrationPath, 'utf8').catch(() => null);
  assert.ok(migration, 'admin transaction delete migration must exist');

  const db = await createDatabase();
  const memberId = '00000000-0000-0000-0000-000000000401';
  const cashierId = '00000000-0000-0000-0000-000000000402';
  const serviceSaleId = '00000000-0000-0000-0000-000000000403';
  const serviceTransactionId = '00000000-0000-0000-0000-000000000404';
  const productSaleId = '00000000-0000-0000-0000-000000000405';
  try {
    await db.exec(await readFile(migrationPath, 'utf8'));
    await db.exec(await readFile(businessRpcsPath, 'utf8'));
    await db.exec(await readFile(unifiedMemberRegistryMigrationPath, 'utf8'));
    await db.exec(await readFile(serviceCatalogMigrationPath, 'utf8'));
    await db.exec(migration);
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${memberId}'), ('${cashierId}');
      INSERT INTO public.user_profiles (id, full_name, email, role) VALUES
        ('${memberId}', 'Member', 'delete-member@example.test', 'member'),
        ('${cashierId}', 'Kasir', 'delete-cashier@example.test', 'kasir');
      INSERT INTO public.service_transactions (
        id, code, member_id, created_by, kind, pt_package, duration_months,
        service_amount, total_amount, payment_method, status
      ) VALUES (
        '${serviceTransactionId}', 'DELETE-PT', '${memberId}', '${cashierId}',
        'pt', 'bulanan', 1, 800000, 800000, 'tunai', 'disetujui'
      );
      INSERT INTO public.pt_memberships (
        member_id, service_transaction_id, package_type, duration_months,
        start_date, end_date, regular_price, status
      ) VALUES (
        '${memberId}', '${serviceTransactionId}', 'bulanan', 1,
        '2026-01-01', '2026-02-01', 800000, 'aktif'
      );
      INSERT INTO public.service_sales (id, code, member_id, cashier_id, payment_method, total_amount)
      VALUES ('${serviceSaleId}', 'DELETE-SALE', '${memberId}', '${cashierId}', 'tunai', 800000);
      INSERT INTO public.service_sale_items (
        service_sale_id, service_transaction_id, offering_name, kind, unit_price,
        quantity, duration_value, duration_unit, subtotal
      ) VALUES (
        '${serviceSaleId}', '${serviceTransactionId}', 'PT bulanan', 'pt', 800000,
        1, 1, 'months', 800000
      );
      INSERT INTO public.products (name, category, unit_price, stock)
      VALUES ('Air mineral', 'F&B', 5000, 1);
      INSERT INTO public.sales (id, code, cashier_id, payment_method, total_amount)
      VALUES ('${productSaleId}', 'DELETE-PRODUCT', '${cashierId}', 'tunai', 5000);
      INSERT INTO public.sale_items (sale_id, product_id, product_name, unit_price, quantity, subtotal)
      SELECT '${productSaleId}', id, name, 5000, 1, 5000 FROM public.products WHERE name = 'Air mineral';
      SELECT set_config('request.jwt.claim.sub', '${cashierId}', false);
      SET ROLE authenticated;
      SELECT public.delete_admin_transaction('service_sales', '${serviceSaleId}');
      SELECT public.delete_admin_transaction('sales', '${productSaleId}');
      RESET ROLE;
    `);

    const remaining = await db.query(`
      SELECT
        (SELECT count(*)::integer FROM public.service_sales WHERE id = $1) AS service_sales,
        (SELECT count(*)::integer FROM public.service_transactions WHERE id = $2) AS transactions,
        (SELECT count(*)::integer FROM public.pt_memberships WHERE service_transaction_id = $2) AS pt_memberships,
        (SELECT count(*)::integer FROM public.sales WHERE id = $3) AS sales,
        (SELECT count(*)::integer FROM public.sale_items WHERE sale_id = $3) AS sale_items
    `, [serviceSaleId, serviceTransactionId, productSaleId]);
    assert.deepEqual(remaining.rows[0], {
      service_sales: 0,
      transactions: 0,
      pt_memberships: 0,
      sales: 0,
      sale_items: 0,
    });
  } finally {
    await db.close();
  }
});

test('atomic attendance scan RPC is security-definer and callable only by authenticated users', async () => {
  const initialSchema = await readFile(migrationPath, 'utf8').catch(() => null);
  const businessRpcs = await readFile(businessRpcsPath, 'utf8').catch(() => null);
  const registryMigration = await readFile(unifiedMemberRegistryMigrationPath, 'utf8').catch(() => null);
  const scanMigration = await readFile(atomicAttendanceScanMigrationPath, 'utf8').catch(() => null);
  assert.ok(initialSchema, 'initial schema migration must exist');
  assert.ok(businessRpcs, 'business RPC migration must exist');
  assert.ok(registryMigration, 'unified member registry migration must exist');
  assert.ok(scanMigration, 'atomic attendance scan migration must exist');

  const db = await createDatabase();
  try {
    await db.exec(initialSchema);
    await db.exec(businessRpcs);
    await db.exec(registryMigration);
    await db.exec(scanMigration);

    const definition = await db.query(
      `SELECT prosecdef, proconfig
       FROM pg_proc
       WHERE oid = 'public.scan_attendance(text,uuid,text)'::regprocedure`,
    );
    assert.equal(definition.rows.length, 1);
    assert.equal(definition.rows[0].prosecdef, true);
    assert.ok(definition.rows[0].proconfig?.some((value) => value.includes('search_path')));

    const privileges = await db.query(
      `SELECT
        has_function_privilege('anon', 'public.scan_attendance(text,uuid,text)', 'EXECUTE') AS anon_can_scan,
        has_function_privilege('authenticated', 'public.scan_attendance(text,uuid,text)', 'EXECUTE') AS auth_can_scan`,
    );
    assert.equal(privileges.rows[0].anon_can_scan, false);
    assert.equal(privileges.rows[0].auth_can_scan, true);
  } finally {
    await db.close();
  }
});

test('3DGYM QR prefix migration updates legacy payloads idempotently and preserves identity relations', async () => {
  const migration = await readFile(qrPrefixMigrationPath, 'utf8').catch(() => null);
  assert.ok(migration, '3DGYM QR prefix migration must exist');

  const db = await createDatabase();
  try {
    await db.exec(await readFile(migrationPath, 'utf8'));
    await db.exec(`
      INSERT INTO auth.users (id) VALUES
        ('00000000-0000-0000-0000-000000000501'),
        ('00000000-0000-0000-0000-000000000502'),
        ('00000000-0000-0000-0000-000000000503');
      INSERT INTO public.user_profiles (id, full_name, email, role) VALUES
        ('00000000-0000-0000-0000-000000000501', 'Cashier', 'qr-prefix-cashier@example.test', 'kasir'),
        ('00000000-0000-0000-0000-000000000502', 'Member One', 'qr-prefix-member-one@example.test', 'member'),
        ('00000000-0000-0000-0000-000000000503', 'Member Two', 'qr-prefix-member-two@example.test', 'member');
    `);
    await db.exec(await readFile(unifiedMemberRegistryMigrationPath, 'utf8'));
    await db.exec(`
      INSERT INTO public.employees (id, full_name, job_title)
      VALUES ('00000000-0000-0000-0000-000000000504', 'Employee', 'Coach');
      INSERT INTO public.staff_accounts (id, full_name, email, staff_type)
      VALUES ('00000000-0000-0000-0000-000000000505', 'Guard', 'qr-prefix-guard@example.test', 'penjaga');
      INSERT INTO public.qr_codes (id, category, employee_id, payload, created_by)
      VALUES (
        '00000000-0000-0000-0000-000000000601', 'pegawai',
        '00000000-0000-0000-0000-000000000504',
        'MAXGYM:pegawai:00000000-0000-0000-0000-000000000504',
        '00000000-0000-0000-0000-000000000501'
      );
      INSERT INTO public.qr_codes (id, category, member_id, payload, created_by)
      VALUES
        (
          '00000000-0000-0000-0000-000000000602', 'member',
          '00000000-0000-0000-0000-000000000502',
          'MAXGYM:member:00000000-0000-0000-0000-000000000502',
          '00000000-0000-0000-0000-000000000501'
        ),
        (
          '00000000-0000-0000-0000-000000000603', 'member',
          '00000000-0000-0000-0000-000000000503',
          '3DGYM:member:00000000-0000-0000-0000-000000000503',
          '00000000-0000-0000-0000-000000000501'
        );
      INSERT INTO public.qr_codes (id, category, staff_account_id, payload, created_by)
      VALUES (
        '00000000-0000-0000-0000-000000000604', 'penjaga',
        '00000000-0000-0000-0000-000000000505',
        'MAXGYM:penjaga:00000000-0000-0000-0000-000000000505',
        '00000000-0000-0000-0000-000000000501'
      );
    `);

    await db.exec(migration);
    await db.exec(migration);

    const qrRecords = await db.query(
      `SELECT id, category, employee_id, member_id, staff_account_id, payload
       FROM public.qr_codes ORDER BY id`,
    );
    assert.deepEqual(qrRecords.rows, [
      {
        id: '00000000-0000-0000-0000-000000000601',
        category: 'pegawai',
        employee_id: '00000000-0000-0000-0000-000000000504',
        member_id: null,
        staff_account_id: null,
        payload: '3DGYM:pegawai:00000000-0000-0000-0000-000000000504',
      },
      {
        id: '00000000-0000-0000-0000-000000000602',
        category: 'member',
        employee_id: null,
        member_id: '00000000-0000-0000-0000-000000000502',
        staff_account_id: null,
        payload: '3DGYM:member:00000000-0000-0000-0000-000000000502',
      },
      {
        id: '00000000-0000-0000-0000-000000000603',
        category: 'member',
        employee_id: null,
        member_id: '00000000-0000-0000-0000-000000000503',
        staff_account_id: null,
        payload: '3DGYM:member:00000000-0000-0000-0000-000000000503',
      },
      {
        id: '00000000-0000-0000-0000-000000000604',
        category: 'penjaga',
        employee_id: null,
        member_id: null,
        staff_account_id: '00000000-0000-0000-0000-000000000505',
        payload: '3DGYM:penjaga:00000000-0000-0000-0000-000000000505',
      },
    ]);
  } finally {
    await db.close();
  }
});

test('service catalog stores structured durations and keeps its records behind staff access', async () => {
  const serviceMigration = await readFile(serviceCatalogMigrationPath, 'utf8').catch(() => null);
  assert.ok(serviceMigration, 'service offering migration must exist');

  const db = await createDatabase();
  try {
    await db.exec(await readFile(migrationPath, 'utf8'));
    await db.exec(await readFile(businessRpcsPath, 'utf8'));
    await db.exec(await readFile(unifiedMemberRegistryMigrationPath, 'utf8'));
    await db.exec(serviceMigration);
    await db.exec(`
      INSERT INTO auth.users (id) VALUES
        ('00000000-0000-0000-0000-000000000301'),
        ('00000000-0000-0000-0000-000000000302'),
        ('00000000-0000-0000-0000-000000000303');
      INSERT INTO public.user_profiles (id, full_name, email, role) VALUES
        ('00000000-0000-0000-0000-000000000301', 'Super Admin', 'catalog-admin@example.test', 'super_admin'),
        ('00000000-0000-0000-0000-000000000302', 'Kasir', 'catalog-cashier@example.test', 'kasir'),
        ('00000000-0000-0000-0000-000000000303', 'Member', 'catalog-member@example.test', 'member');
    `);

    const tables = await db.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name IN ('service_offerings', 'service_sales', 'service_sale_items')
       ORDER BY table_name`,
    );
    assert.deepEqual(tables.rows.map((row) => row.table_name), [
      'service_offerings', 'service_sale_items', 'service_sales',
    ]);

    const durationColumns = await db.query(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name IN ('service_sale_items', 'service_transactions', 'gym_memberships', 'pt_memberships')
         AND column_name IN ('duration_value', 'duration_unit')
       ORDER BY table_name, column_name`,
    );
    assert.equal(durationColumns.rows.length, 8);

    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, ['00000000-0000-0000-0000-000000000301']);
    await db.exec('SET ROLE authenticated');
    try {
      await db.query(
        `INSERT INTO public.service_offerings
          (name, kind, price, duration_value, duration_unit)
         VALUES ('Monthly Gym', 'gym_activation', 100000, 1, 'months')`,
      );
    } finally {
      await db.exec('RESET ROLE');
    }

    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, ['00000000-0000-0000-0000-000000000302']);
    await db.exec('SET ROLE authenticated');
    try {
      const visibleOffers = await db.query('SELECT count(*)::integer AS count FROM public.service_offerings');
      assert.equal(visibleOffers.rows[0].count, 1);
      await db.query(
        `INSERT INTO public.service_offerings
          (name, kind, price, duration_value, duration_unit)
         VALUES ('Cashier Gym', 'gym_extension', 50000, 1, 'months')`,
      );
      const afterInsert = await db.query('SELECT count(*)::integer AS count FROM public.service_offerings');
      assert.equal(afterInsert.rows[0].count, 2);
    } finally {
      await db.exec('RESET ROLE');
    }

    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, ['00000000-0000-0000-0000-000000000303']);
    await db.exec('SET ROLE authenticated');
    try {
      const memberRows = await db.query('SELECT count(*)::integer AS count FROM public.service_offerings');
      assert.equal(memberRows.rows[0].count, 0);
      await assert.rejects(
        db.query(
          `INSERT INTO public.service_offerings
            (name, kind, price, duration_value, duration_unit)
           VALUES ('Unauthorized Gym', 'gym_activation', 100000, 1, 'months')`,
        ),
        /row-level security|new row violates/i,
      );
    } finally {
      await db.exec('RESET ROLE');
    }
  } finally {
    await db.close();
  }
});

test('standalone service offerings migration creates its table idempotently', async () => {
  const migration = await readFile(standaloneServiceOfferingsMigrationPath, 'utf8').catch(() => null);
  assert.ok(migration, 'standalone service offerings migration must exist');

  const db = await createDatabase();
  try {
    await db.exec(await readFile(migrationPath, 'utf8'));
    await db.exec(migration);
    await db.exec(migration);

    const table = await db.query(
      `SELECT c.relrowsecurity AS row_security_enabled
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = 'service_offerings'`,
    );
    assert.deepEqual(table.rows, [{ row_security_enabled: true }]);

    const columns = await db.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'service_offerings'
       ORDER BY ordinal_position`,
    );
    assert.deepEqual(columns.rows.map((row) => row.column_name), [
      'id', 'name', 'kind', 'description', 'member_effect', 'price', 'duration_value',
      'duration_unit', 'gym_bonus_months', 'is_active', 'created_by', 'created_at', 'updated_at',
    ]);
  } finally {
    await db.close();
  }
});

test('full service catalog migration continues when service_offerings already exists', async () => {
  const db = await createDatabase();
  try {
    await db.exec(await readFile(migrationPath, 'utf8'));
    await db.exec(await readFile(businessRpcsPath, 'utf8'));
    await db.exec(await readFile(unifiedMemberRegistryMigrationPath, 'utf8'));
    await db.exec(await readFile(standaloneServiceOfferingsMigrationPath, 'utf8'));
    await db.exec(await readFile(serviceCatalogMigrationPath, 'utf8'));

    const tables = await db.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name IN ('service_offerings', 'service_sales', 'service_sale_items')
       ORDER BY table_name`,
    );
    assert.deepEqual(tables.rows.map((row) => row.table_name), [
      'service_offerings', 'service_sale_items', 'service_sales',
    ]);

    const checkoutFunction = await db.query(
      `SELECT to_regprocedure('public.checkout_service_offerings(uuid,jsonb,text)') IS NOT NULL AS exists`,
    );
    assert.equal(checkoutFunction.rows[0].exists, true);
  } finally {
    await db.close();
  }
});

test('service products migration backfills legacy offerings idempotently', async () => {
  const migration = await readFile(serviceProductsMigrationPath, 'utf8').catch(() => null);
  assert.ok(migration, 'service products migration must exist');

  const db = await createDatabase();
  try {
    await db.exec(await readFile(migrationPath, 'utf8'));
    await db.exec(await readFile(businessRpcsPath, 'utf8'));
    await db.exec(await readFile(unifiedMemberRegistryMigrationPath, 'utf8'));
    await db.exec(await readFile(serviceCatalogMigrationPath, 'utf8'));
    await db.exec(`
      INSERT INTO public.products (name, category, unit_price, stock)
      VALUES ('Air Mineral', 'F&B', 5000, 4);
      INSERT INTO public.service_offerings (
        id, name, kind, description, member_effect, price, duration_value,
        duration_unit, gym_bonus_months, is_active
      ) VALUES (
        '00000000-0000-0000-0000-000000000910', 'PT 7 Hari', 'pt',
        'Sesi personal training', 'Bonus Gym', 80000, 7, 'days', 1, true
      );
    `);

    await db.exec(migration);
    await db.exec(migration);

    const products = await db.query(
      `SELECT name, category, unit_price, stock, status, product_type, service_kind,
              description, member_effect, duration_value, duration_unit, gym_bonus_months
       FROM public.products
       WHERE source_service_offering_id = '00000000-0000-0000-0000-000000000910'`,
    );
    assert.deepEqual(products.rows, [{
      name: 'PT 7 Hari',
      category: 'Layanan Gym',
      unit_price: 80000,
      stock: 0,
      status: 'Aktif',
      product_type: 'service',
      service_kind: 'pt',
      description: 'Sesi personal training',
      member_effect: 'Bonus Gym',
      duration_value: 7,
      duration_unit: 'days',
      gym_bonus_months: 1,
    }]);

    const totals = await db.query(
      `SELECT count(*)::integer AS all_products,
              count(*) FILTER (WHERE product_type = 'service')::integer AS services,
              count(*) FILTER (WHERE product_type = 'product')::integer AS physical_products
       FROM public.products`,
    );
    assert.deepEqual(totals.rows[0], {
      all_products: 2,
      services: 1,
      physical_products: 1,
    });
    const legacy = await db.query(
      `SELECT count(*)::integer AS count FROM public.service_offerings
       WHERE id = '00000000-0000-0000-0000-000000000910'`,
    );
    assert.equal(legacy.rows[0].count, 1);
  } finally {
    await db.close();
  }
});

test('service products migration supports an empty legacy catalog', async () => {
  const migration = await readFile(serviceProductsMigrationPath, 'utf8').catch(() => null);
  assert.ok(migration, 'service products migration must exist');

  const db = await createDatabase();
  try {
    await db.exec(await readFile(migrationPath, 'utf8'));
    await db.exec(await readFile(businessRpcsPath, 'utf8'));
    await db.exec(await readFile(unifiedMemberRegistryMigrationPath, 'utf8'));
    await db.exec(await readFile(serviceCatalogMigrationPath, 'utf8'));
    await db.exec(migration);
    await db.exec(migration);

    const rows = await db.query(
      `SELECT count(*)::integer AS count FROM public.products WHERE product_type = 'service'`,
    );
    assert.equal(rows.rows[0].count, 0);
    const defaultType = await db.query(
      `INSERT INTO public.products (name, category, unit_price, stock)
       VALUES ('Air Mineral', 'F&B', 5000, 2)
       RETURNING product_type`,
    );
    assert.equal(defaultType.rows[0].product_type, 'product');
  } finally {
    await db.close();
  }
});
