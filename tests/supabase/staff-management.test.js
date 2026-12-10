const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { readFile } = require('node:fs/promises');
const { PGlite } = require('@electric-sql/pglite');

const migrationDir = path.join(__dirname, '../../supabase/migrations');

test('staff profile RPC keeps Auth profile and staff record consistent and protects the last Super Admin', async () => {
  const migration = await readFile(path.join(migrationDir, '20261206222000_staff_management.sql'), 'utf8').catch(() => null);
  assert.ok(migration, 'staff management migration must exist');
  const directCrudMigration = await readFile(path.join(migrationDir, '20261206223000_admin_direct_crud.sql'), 'utf8').catch(() => null);
  assert.ok(directCrudMigration, 'admin direct CRUD migration must exist');

  const db = new PGlite();
  try {
    await db.exec(`
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role;
      CREATE FUNCTION auth.uid()
      RETURNS uuid LANGUAGE sql STABLE
      AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
      GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
    `);
    for (const migrationName of [
      '20261206220000_initial_schema.sql',
      '20261206221000_business_rpcs.sql',
    ]) {
      await db.exec(await readFile(path.join(migrationDir, migrationName), 'utf8'));
    }
    await db.exec(migration);
    await db.exec(directCrudMigration);
    await db.exec(`
      INSERT INTO auth.users (id) VALUES
        ('00000000-0000-0000-0000-000000000001'),
        ('00000000-0000-0000-0000-000000000020'),
        ('00000000-0000-0000-0000-000000000021');
      INSERT INTO public.user_profiles (id, full_name, email, role)
      VALUES
        ('00000000-0000-0000-0000-000000000001', 'Only Admin', 'admin@example.test', 'super_admin'),
        ('00000000-0000-0000-0000-000000000020', 'Old Cashier', 'oldcashier@example.test', 'kasir'),
        ('00000000-0000-0000-0000-000000000021', 'Member', 'member@example.test', 'member');
      INSERT INTO public.staff_accounts (profile_id, full_name, email, staff_type, status)
      VALUES ('00000000-0000-0000-0000-000000000020', 'Old Cashier', 'oldcashier@example.test', 'kasir', 'Aktif');
    `);

    await db.exec("SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false)");
    await db.exec('SET ROLE authenticated');
    try {
      await db.exec(`
        INSERT INTO public.expenses (expense_date, category, description, amount, payment_method, created_by)
        VALUES ('2026-12-06', 'Operasional', 'Test actor stamping', 1000, 'tunai', '00000000-0000-0000-0000-000000000020')
      `);
    } finally {
      await db.exec('RESET ROLE');
    }
    const stampedExpense = await db.query(`SELECT created_by::text FROM public.expenses WHERE description = 'Test actor stamping'`);
    assert.equal(stampedExpense.rows[0].created_by, '00000000-0000-0000-0000-000000000001');

    await db.exec('SET ROLE service_role');
    try {
      await db.query(
        `SELECT public.save_staff_account($1, $2, $3, $4, $5, NULL)`,
        ['00000000-0000-0000-0000-000000000020', 'Invited Cashier', 'cashier@example.test', 'kasir', 'Aktif'],
      );
      await assert.rejects(
        db.query(
          `SELECT public.save_staff_account($1, $2, $3, $4, $5, NULL)`,
          ['00000000-0000-0000-0000-000000000021', 'Member', 'member@example.test', 'kasir', 'Aktif'],
        ),
        /Akun member tidak dapat diubah menjadi akun petugas/i,
      );
      await assert.rejects(
        db.query(
          `SELECT public.save_staff_account($1, $2, $3, $4, $5, NULL)`,
          ['00000000-0000-0000-0000-000000000001', 'Only Admin', 'admin@example.test', 'super_admin', 'Nonaktif'],
        ),
        /Super Admin aktif yang terakhir/i,
      );
    } finally {
      await db.exec('RESET ROLE');
    }

    const saved = await db.query(
      `SELECT profile.full_name, profile.email, profile.role::text AS role, profile.account_status, staff.full_name AS staff_name, staff.email AS staff_email, staff.staff_type, staff.status
       FROM public.user_profiles AS profile
       JOIN public.staff_accounts AS staff ON staff.profile_id = profile.id
       WHERE profile.id = '00000000-0000-0000-0000-000000000020'`,
    );
    assert.deepEqual(saved.rows[0], {
      full_name: 'Invited Cashier',
      email: 'cashier@example.test',
      role: 'kasir',
      account_status: 'aktif',
      staff_name: 'Invited Cashier',
      staff_email: 'cashier@example.test',
      staff_type: 'kasir',
      status: 'Aktif',
    });
    const privileges = await db.query(
      `SELECT
        has_function_privilege('authenticated', 'public.save_staff_account(uuid,text,text,app_role,text,uuid)', 'EXECUTE') AS auth_can_manage,
        has_function_privilege('service_role', 'public.save_staff_account(uuid,text,text,app_role,text,uuid)', 'EXECUTE') AS service_can_manage`,
    );
    assert.equal(privileges.rows[0].auth_can_manage, false);
    assert.equal(privileges.rows[0].service_can_manage, true);
  } finally {
    await db.close();
  }
});
