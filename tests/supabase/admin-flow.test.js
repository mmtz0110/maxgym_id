const assert = require('node:assert/strict');
const test = require('node:test');
const { createDataAccess } = require('../../assets/js/data-access.js');

function createClient() {
  const calls = [];
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'current-access-token' } }, error: null }),
    },
    functions: {
      invoke: async (name, options) => {
        calls.push({ type: 'function', name, options });
        return { data: { id: 'created-id' }, error: null };
      },
    },
    rpc: async (name, args) => {
      calls.push({ type: 'rpc', name, args });
      return { data: 'result-id', error: null };
    },
    from(table) {
      return {
        upsert(values, options) {
          calls.push({ type: 'upsert', table, values, options });
          return {
            select() { return this; },
            maybeSingle: async () => ({ data: values, error: null }),
          };
        },
      };
    },
  };
  return { client, calls };
}

test('cashier member creation posts to the same-origin API with profile fields only', async () => {
  const { client, calls } = createClient();
  const requests = [];
  const data = createDataAccess(() => client, undefined, () => async (url, options) => {
    requests.push({ url, options });
    return { ok: true, status: 201, json: async () => ({ data: { id: 'created-id' } }) };
  });
  const result = await data.createCashierMember({
    nama_lengkap: 'Member Baru',
    email: 'member@example.test',
    password: 'member-password',
    tempat_lahir: 'Sukabumi',
    tanggal_lahir: '2000-01-01',
    jenis_kelamin: 'L',
    no_telepon: '08000000000',
    alamat: 'Sukabumi',
    role: 'super_admin',
    cashierId: 'forged-cashier-id',
  });

  assert.deepEqual(result, { data: { id: 'created-id' }, error: null });
  assert.equal(requests[0].url, '/api/create-member');
  assert.equal(requests[0].options.headers.Authorization, 'Bearer current-access-token');
  assert.deepEqual(JSON.parse(requests[0].options.body), {
    nama_lengkap: 'Member Baru',
    email: 'member@example.test',
    password: 'member-password',
    tempat_lahir: 'Sukabumi',
    tanggal_lahir: '2000-01-01',
    jenis_kelamin: 'L',
    no_telepon: '08000000000',
    alamat: 'Sukabumi',
  });
  assert.deepEqual(calls, []);
});

test('member CSV imports post rows to the same-origin API and return row outcomes', async () => {
  const { client, calls } = createClient();
  const requests = [];
  const data = createDataAccess(() => client, undefined, () => async (url, options) => {
    requests.push({ url, options });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        results: [{ rowNumber: 2, status: 'success', memberId: 'member-id', accountType: 'operational' }],
      }),
    };
  });
  const rows = [{
    rowNumber: 2,
    nama_lengkap: 'Member Operasional',
    no_telepon: '081200000001',
    tanggal_lahir: '1995-02-03',
    email: '',
    password: '',
  }];

  const result = await data.importMembers(rows);

  assert.deepEqual(result, {
    data: [{ rowNumber: 2, status: 'success', memberId: 'member-id', accountType: 'operational' }],
    error: null,
  });
  assert.equal(requests[0].url, '/api/import-members');
  assert.deepEqual(JSON.parse(requests[0].options.body), { rows });
  assert.deepEqual(calls, []);
});

test('transaction review maps only supported decisions to server RPCs', async () => {
  const { client, calls } = createClient();
  const data = createDataAccess(() => client);

  assert.deepEqual(await data.reviewServiceTransaction('transaction-id', 'approve'), {
    data: 'result-id',
    error: null,
  });
  assert.deepEqual(await data.reviewServiceTransaction('transaction-id', 'reject'), {
    data: 'result-id',
    error: null,
  });
  assert.equal((await data.reviewServiceTransaction('transaction-id', 'delete')).error.message, 'Keputusan transaksi tidak valid.');
  assert.deepEqual(calls.map(({ name, args }) => ({ name, args })), [
    { name: 'approve_service_transaction', args: { p_transaction_id: 'transaction-id' } },
    { name: 'reject_service_transaction', args: { p_transaction_id: 'transaction-id' } },
  ]);
});

test('attendance and POS RPCs omit caller identity and client-calculated totals', async () => {
  const { client, calls } = createClient();
  const data = createDataAccess(() => client);

  await data.recordAttendance({
    category: 'member',
    recordId: 'member-id',
    action: 'check_in',
    attendanceType: 'pt',
    actorId: 'forged-actor-id',
    timestamp: '2001-01-01T00:00:00Z',
  });
  await data.checkoutProductSale({
    items: [{ productId: 'product-id', quantity: 2, price: 1 }],
    memberId: 'member-id',
    paymentMethod: 'tunai',
    totalAmount: 2,
    cashierId: 'forged-cashier-id',
  });

  assert.deepEqual(calls.map(({ name, args }) => ({ name, args })), [
    {
      name: 'record_attendance',
      args: {
        p_category: 'member',
        p_record_id: 'member-id',
        p_action: 'check_in',
        p_attendance_type: 'pt',
      },
    },
    {
      name: 'checkout_product_sale',
      args: {
        p_items: [{ product_id: 'product-id', quantity: 2 }],
        p_member_id: 'member-id',
        p_payment_method: 'tunai',
      },
    },
  ]);
});

test('Gym settings updates use the singleton row and exclude actor-supplied audit fields', async () => {
  const { client, calls } = createClient();
  const result = await createDataAccess(() => client).saveGymSettings({
    gymName: 'MaxGym Sukabumi',
    address: 'Sukabumi, Jawa Barat',
    phone: '08000000000',
    email: 'info@maxgym.test',
    openingHours: '06:00–22:00',
    updated_by: 'forged-admin-id',
  });

  assert.equal(result.error, null);
  assert.deepEqual(calls[0], {
    type: 'upsert',
    table: 'gym_settings',
    values: {
      id: 1,
      gym_name: 'MaxGym Sukabumi',
      address: 'Sukabumi, Jawa Barat',
      phone: '08000000000',
      email: 'info@maxgym.test',
      opening_hours: '06:00–22:00',
    },
    options: { onConflict: 'id' },
  });
});

test('admin workspace reads each admin table from Supabase without a local-data fallback', async () => {
  const tables = [];
  const expectedColumns = {
    user_profiles: 'id, full_name, birth_place, birth_date, gender, phone, email, address, role, account_status, created_at',
    members: 'id, profile_id, member_number, full_name, birth_place, birth_date, gender, phone, email, address, status, source, profile_image_path, created_at',
    gym_memberships: 'id, member_id, start_date, expiration_date, duration_months, membership_kind, status',
    employees: 'id, nip, full_name, gender, job_title, phone, status, created_at',
    staff_accounts: 'id, profile_id, full_name, email, staff_type, status, employee_id',
    employee_attendance: 'id, employee_id, attendance_date, check_in, check_out, status, record_source',
    member_attendance: 'id, member_id, attendance_date, check_in, check_out, status, attendance_type, record_source',
    guard_attendance: 'id, staff_account_id, attendance_date, check_in, check_out, status',
    products: 'id, name, category, unit_price, stock, status, product_type, service_kind, description, member_effect, duration_value, duration_unit, gym_bonus_months, source_service_offering_id',
    service_offerings: 'id, name, kind, description, member_effect, price, duration_value, duration_unit, gym_bonus_months, is_active, created_at, updated_at',
    service_sales: 'id, code, member_id, cashier_id, payment_method, total_amount, status, created_at',
    service_sale_items: 'service_sale_id, offering_id, product_id, service_transaction_id, offering_name, kind, description, member_effect, unit_price, quantity, duration_value, duration_unit, gym_bonus_months, subtotal',
    sales: 'id, code, member_id, guest_name, guest_email, cashier_id, created_at, reviewed_at, reviewed_by, payment_method, total_amount, status, receipt_path, receipt_email_status',
    sale_items: 'sale_id, product_id, product_name, unit_price, quantity, subtotal',
    service_transactions: 'id, code, member_id, kind, pt_package, duration_months, duration_value, duration_unit, total_amount, payment_method, receipt_name, receipt_path, status, created_at, reviewed_at',
    expenses: 'id, expense_date, category, description, amount, payment_method',
    payroll: 'id, employee_id, period, base_amount, bonus_amount, status, paid_at',
    gym_settings: 'id, gym_name, address, phone, email, opening_hours',
    qr_codes: 'id, category, employee_id, member_id, staff_account_id, payload, created_at, updated_at',
    payout_report_rows: 'id, payout_date, description, amount, payment_method',
  };
  const client = {
    from(table) {
      return {
        select(columns) {
          tables.push({ table, columns });
          return Promise.resolve({ data: [], error: null });
        },
      };
    },
  };

  const result = await createDataAccess(() => client).getAdminWorkspace();

  assert.equal(result.error, null);
  assert.deepEqual(result.data.user_profiles, []);
  assert.deepEqual(result.data.members, []);
  assert.deepEqual(result.data.gym_memberships, []);
  assert.deepEqual(result.data.service_offerings, []);
  assert.deepEqual(result.data.service_sales, []);
  assert.deepEqual(result.data.service_sale_items, []);
  assert.deepEqual(result.data.service_transactions, []);
  assert.deepEqual(result.data.sales, []);
  assert.deepEqual(tables.map(({ table, columns }) => [table, columns]), Object.entries(expectedColumns));
});

test('member profile image data access uploads, signs, persists, and removes WebP files', async () => {
  const memberId = '00000000-0000-0000-0000-000000000030';
  const path = `${memberId}/profile.webp`;
  const calls = [];
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'current-access-token' } }, error: null }),
    },
    storage: {
      from(bucket) {
        return {
          upload(objectPath, blob, options) {
            calls.push({ type: 'upload', bucket, path: objectPath, blob, options });
            return Promise.resolve({ data: { path: objectPath }, error: null });
          },
          createSignedUrl(objectPath, expiresIn) {
            calls.push({ type: 'signed-url', bucket, path: objectPath, expiresIn });
            return Promise.resolve({ data: { signedUrl: 'https://storage.example.test/signed.webp' }, error: null });
          },
          remove(paths) {
            calls.push({ type: 'remove', bucket, paths });
            return Promise.resolve({ data: [{ name: paths[0] }], error: null });
          },
        };
      },
    },
  };
  const requests = [];
  const data = createDataAccess(() => client, undefined, () => async (url, options) => {
    requests.push({ url, options });
    return { ok: true, status: 200, json: async () => ({ data: { id: memberId } }) };
  });
  const webpBlob = { type: 'image/webp', size: 1024 };

  assert.deepEqual(await data.uploadMemberProfileImage(memberId, webpBlob), {
    data: { path },
    error: null,
  });
  assert.deepEqual(calls[0], {
    type: 'upload',
    bucket: 'profile_images',
    path,
    blob: webpBlob,
    options: { contentType: 'image/webp', upsert: true },
  });

  assert.deepEqual(await data.createMemberProfileImageUrl(path), {
    data: { url: 'https://storage.example.test/signed.webp' },
    error: null,
  });
  assert.deepEqual(calls[1], {
    type: 'signed-url',
    bucket: 'profile_images',
    path,
    expiresIn: 300,
  });

  assert.deepEqual(await data.updateAdminMemberProfileImage(memberId, path), {
    data: { id: memberId },
    error: null,
  });
  assert.equal(requests[0].url, '/api/manage-member');
  assert.deepEqual(JSON.parse(requests[0].options.body), {
    action: 'set_profile_image',
    member_id: memberId,
    profile_image_path: path,
  });

  assert.deepEqual(await data.removeMemberProfileImage(path), {
    data: [{ name: path }],
    error: null,
  });
  assert.deepEqual(calls[2], {
    type: 'remove',
    bucket: 'profile_images',
    paths: [path],
  });
});

test('member photo edit contract keeps the fixed member WebP path for replacement', async () => {
  const memberId = '00000000-0000-0000-0000-000000000029';
  const path = `${memberId}/profile.webp`;
  const calls = [];
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'replacement-token' } }, error: null }),
    },
    storage: {
      from(bucket) {
        return {
          upload(objectPath, blob, options) {
            calls.push({ bucket, objectPath, blob, options });
            return Promise.resolve({ data: { path: objectPath }, error: null });
          },
          createSignedUrl: async () => ({ data: { signedUrl: 'https://storage.example.test/fixed.webp' }, error: null }),
        };
      },
    },
  };
  const data = createDataAccess(() => client);
  const webpBlob = { type: 'image/webp' };

  const result = await data.uploadMemberProfileImage(memberId, webpBlob);

  assert.equal(result.error, null);
  assert.equal(result.data.path, path);
  assert.deepEqual(calls, [{
    bucket: 'profile_images',
    objectPath: path,
    blob: webpBlob,
    options: { contentType: 'image/webp', upsert: true },
  }]);
});

test('member profile image upload is removed when staff path persistence fails', async () => {
  const memberId = '00000000-0000-0000-0000-000000000030';
  const path = `${memberId}/profile.webp`;
  const removals = [];
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'current-access-token' } }, error: null }),
    },
    storage: {
      from(bucket) {
        return {
          upload(objectPath, blob, options) {
            return Promise.resolve({ data: { path: objectPath }, error: null });
          },
          remove(paths) {
            removals.push({ bucket, paths });
            return Promise.resolve({ data: null, error: null });
          },
        };
      },
    },
  };
  const data = createDataAccess(() => client, undefined, () => async () => ({
    ok: false,
    status: 500,
    json: async () => ({ error: 'Path foto gagal disimpan.' }),
  }));

  assert.deepEqual(await data.uploadMemberProfileImage(memberId, { type: 'image/webp' }), {
    data: { path },
    error: null,
  });
  const result = await data.updateAdminMemberProfileImage(memberId, path);

  assert.equal(result.data, null);
  assert.equal(result.error.message, 'Path foto gagal disimpan.');
  assert.deepEqual(removals, [{ bucket: 'profile_images', paths: [path] }]);
});

test('member profile image upload is removed when the persistence fetch throws', async () => {
  const memberId = '00000000-0000-0000-0000-000000000031';
  const path = `${memberId}/profile.webp`;
  const removals = [];
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'current-access-token' } }, error: null }),
    },
    storage: {
      from(bucket) {
        return {
          remove(paths) {
            removals.push({ bucket, paths });
            return Promise.resolve({ data: null, error: new Error('Gagal menghapus objek.') });
          },
        };
      },
    },
  };
  const data = createDataAccess(() => client, undefined, () => async () => {
    throw new Error('Koneksi API terputus.');
  });

  const result = await data.updateAdminMemberProfileImage(memberId, path);

  assert.equal(result.data, null);
  assert.equal(
    result.error.message,
    'Koneksi API terputus. Objek foto sementara gagal dihapus: Gagal menghapus objek.',
  );
  assert.deepEqual(removals, [{ bucket: 'profile_images', paths: [path] }]);
});

test('member profile image methods surface Storage failures', async () => {
  const memberId = '00000000-0000-0000-0000-000000000030';
  const path = `${memberId}/profile.webp`;
  const storageError = new Error('Storage unavailable.');
  const client = {
    storage: {
      from() {
        return {
          upload: async () => ({ data: null, error: storageError }),
          createSignedUrl: async () => ({ data: null, error: storageError }),
          remove: async () => ({ data: null, error: storageError }),
        };
      },
    },
  };
  const data = createDataAccess(() => client);

  assert.equal((await data.uploadMemberProfileImage(memberId, { type: 'image/webp' })).error, storageError);
  assert.equal((await data.createMemberProfileImageUrl(path)).error, storageError);
  assert.equal((await data.removeMemberProfileImage(path)).error, storageError);
});

test('admin CRUD uses authenticated Supabase table operations and rejects unknown tables', async () => {
  const calls = [];
  const client = {
    from(table) {
      return {
        insert(values) {
          calls.push({ type: 'insert', table, values });
          return { select: () => ({ single: async () => ({ data: values, error: null }) }) };
        },
        update(values) {
          calls.push({ type: 'update', table, values });
          return {
            eq(column, id) {
              calls.push({ type: 'eq', column, id });
              return { select: () => ({ maybeSingle: async () => ({ data: values, error: null }) }) };
            },
          };
        },
        delete() {
          return {
            eq(column, id) {
              calls.push({ type: 'delete', table, column, id });
              return Promise.resolve({ data: null, error: null });
            },
          };
        },
      };
    },
  };
  const data = createDataAccess(() => client);

  assert.deepEqual(await data.insertAdminRecord('products', { name: 'Air mineral' }), {
    data: { name: 'Air mineral' },
    error: null,
  });
  assert.deepEqual(await data.updateAdminRecord('employees', 'employee-id', { full_name: 'Nama baru' }), {
    data: { full_name: 'Nama baru' },
    error: null,
  });
  assert.deepEqual(await data.deleteAdminRecord('expenses', 'expense-id'), { data: null, error: null });
  assert.match((await data.insertAdminRecord('auth.users', {})).error.message, /tidak dikenal/i);
  assert.deepEqual(calls, [
    { type: 'insert', table: 'products', values: { name: 'Air mineral' } },
    { type: 'update', table: 'employees', values: { full_name: 'Nama baru' } },
    { type: 'eq', column: 'id', id: 'employee-id' },
    { type: 'delete', table: 'expenses', column: 'id', id: 'expense-id' },
  ]);
});

test('transaction deletes use the role-checked database RPC', async () => {
  const { client, calls } = createClient();
  const result = await createDataAccess(() => client).deleteAdminTransaction('service_sales', 'sale-id');

  assert.deepEqual(result, { data: 'result-id', error: null });
  assert.deepEqual(calls, [{
    type: 'rpc',
    name: 'delete_admin_transaction',
    args: { p_table: 'service_sales', p_id: 'sale-id' },
  }]);
});

test('staff and member account writes use same-origin APIs with allowlisted fields', async () => {
  const { client, calls } = createClient();
  const requests = [];
  const data = createDataAccess(() => client, undefined, () => async (url, options) => {
    requests.push({ url, options });
    return { ok: true, status: 200, json: async () => ({ data: { id: 'updated-id' } }) };
  });

  await data.saveStaffAccount({
    id: 'profile-id',
    full_name: 'Kasir Baru',
    email: 'kasir@example.test',
    role: 'kasir',
    status: 'Aktif',
    employee_id: 'employee-id',
    password: 'initial-password',
    account_status: 'aktif',
  });
  await data.setMemberStatus({ memberId: 'member-id', accountStatus: 'nonaktif', role: 'super_admin' });

  assert.deepEqual(requests.map(({ url, options }) => ({ url, body: JSON.parse(options.body) })), [
    {
      url: '/api/manage-staff',
      body: {
        action: 'update',
        profile_id: 'profile-id',
        full_name: 'Kasir Baru',
        email: 'kasir@example.test',
        role: 'kasir',
        status: 'Aktif',
        employee_id: 'employee-id',
        password: 'initial-password',
      },
    },
    {
      url: '/api/manage-member',
      body: { member_id: 'member-id', account_status: 'nonaktif' },
    },
  ]);
  assert.deepEqual(calls, []);
});
