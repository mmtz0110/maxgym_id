const assert = require('node:assert/strict');
const test = require('node:test');
const { createAccountOperations } = require('../../api/_shared/account-operations.js');

const actorId = '00000000-0000-0000-0000-000000000001';
const memberId = '00000000-0000-0000-0000-000000000030';
const operationalMemberId = '00000000-0000-0000-0000-000000000031';
const staffId = '00000000-0000-0000-0000-000000000020';

function createFixture({
  role = 'kasir',
  accountStatus = 'aktif',
  authError = null,
  createUserError = null,
  deleteUserError = null,
  profileInsertError = null,
  rpcError = null,
  profileReadError = null,
  staffProfile = null,
  staffData = null,
  memberExists = true,
  operationalMemberExists = true,
  memberInsertError = null,
  memberUpdateError = null,
} = {}) {
  const calls = {
    keys: [],
    createUsers: [],
    deletedUsers: [],
    invitedUsers: [],
    updatedUsers: [],
    inserts: [],
    updates: [],
    memberImageFilters: [],
    deletes: [],
    rpcCalls: [],
  };
  const actorProfile = { id: actorId, role, account_status: accountStatus };
  const targetProfile = staffProfile || {
    id: staffId,
    full_name: 'Existing Staff',
    email: 'staff@example.test',
    role: 'kasir',
    account_status: 'aktif',
  };
  const authClient = {
    auth: {
      getUser: async (token) => (token === 'valid-token' && !authError
        ? { data: { user: { id: actorId } }, error: null }
        : { data: { user: null }, error: authError || new Error('Invalid JWT') }),
    },
    from(table) {
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: async () => ({ data: actorProfile, error: profileReadError }),
              };
            },
          };
        },
      };
    },
  };
  const adminClient = {
    auth: {
      admin: {
        createUser: async (input) => {
          calls.createUsers.push(input);
          return createUserError
            ? { data: { user: null }, error: createUserError }
            : { data: { user: { id: '00000000-0000-0000-0000-000000000010' } }, error: null };
        },
        deleteUser: async (id) => {
          calls.deletedUsers.push(id);
          return { data: {}, error: deleteUserError };
        },
        inviteUserByEmail: async (email, options) => {
          calls.invitedUsers.push({ email, options });
          return { data: { user: { id: staffId } }, error: null };
        },
        updateUserById: async (id, changes) => {
          calls.updatedUsers.push({ id, changes });
          return { data: { user: { id } }, error: null };
        },
      },
    },
    from(table) {
      const state = { filters: [], values: null, columns: '' };
      const query = {
        select(columns) { state.columns = columns; return this; },
        eq(column, value) {
          state.filters.push([column, value]);
          if (table === 'members' && state.values?.profile_image_path !== undefined) {
            calls.memberImageFilters.push([column, value]);
          }
          return this;
        },
        is(column, value) { state.filters.push([column, value]); return this; },
        maybeSingle: async () => ({
          data: table === 'staff_accounts'
            ? (staffData || { employee_id: null, status: 'Aktif' })
            : table === 'members'
              ? (operationalMemberExists
                ? { id: operationalMemberId, profile_id: null, status: state.values?.status || 'aktif' }
                : null)
              : (state.columns.includes('full_name')
                ? targetProfile
                : { id: memberId, account_status: state.values?.account_status }),
          error: table === 'members' ? memberUpdateError : null,
        }),
        insert(values) {
          state.values = values;
          calls.inserts.push({ table, values });
          if (table === 'members' || table === 'gym_memberships') return this;
          return Promise.resolve({ data: null, error: profileInsertError });
        },
        update(values) {
          state.values = values;
          calls.updates.push({ table, values });
          return this;
        },
        delete() {
          calls.deletes.push({ table, filters: state.filters });
          return this;
        },
        single: async () => ({
          data: memberInsertError ? null : { id: operationalMemberId },
          error: memberInsertError,
        }),
      };
      if (table === 'user_profiles') query.update = function update(values) {
        state.values = values;
        calls.updates.push({ table, values });
        return this;
      };
      if (table === 'user_profiles') query.maybeSingle = async () => ({
        data: state.columns.includes('full_name')
          ? targetProfile
          : (memberExists ? { id: memberId, account_status: state.values?.account_status } : null),
        error: null,
      });
      return query;
    },
    rpc: async (name, args) => {
      calls.rpcCalls.push({ name, args });
      return { data: staffId, error: rpcError };
    },
  };
  const env = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'public-test-key',
    SUPABASE_SECRET_KEY: 'server-only-test-key',
  };
  const createClient = (_url, key, options) => {
    calls.keys.push({ key, options });
    return key === env.SUPABASE_PUBLISHABLE_KEY ? authClient : adminClient;
  };
  const operations = createAccountOperations({ createClient, env });
  return { calls, operations };
}

function postRequest(body, token = 'valid-token') {
  return {
    method: 'POST',
    headers: new Headers(token ? { authorization: `Bearer ${token}` } : {}),
    json: async () => body,
  };
}

function validMember() {
  return {
    nama_lengkap: 'New Member',
    email: ' New.Member@example.test ',
    password: 'strong-pass',
    tanggal_lahir: '2000-01-02',
    no_telepon: '081200000000',
  };
}

test('rejects missing or invalid bearer tokens before creating a privileged client', async () => {
  const fixture = createFixture();
  const missing = await fixture.operations.createMember(postRequest(validMember(), null));
  const invalid = await fixture.operations.createMember(postRequest(validMember(), 'invalid-token'));

  assert.equal(missing.status, 401);
  assert.equal(invalid.status, 401);
  assert.equal(fixture.calls.keys.some(({ key }) => key === 'server-only-test-key'), false);
  assert.equal(fixture.calls.createUsers.length, 0);
});

test('cashier and Super Admin can create a member without trusting submitted role', async () => {
  for (const role of ['kasir', 'super_admin']) {
    const fixture = createFixture({ role });
    const result = await fixture.operations.createMember(postRequest({
      ...validMember(),
      role: 'super_admin',
    }));

    assert.equal(result.status, 201);
    assert.equal(result.body.data.role, 'member');
    assert.equal(result.body.data.email, 'new.member@example.test');
    assert.equal('password' in result.body.data, false);
    assert.equal(fixture.calls.inserts[0].values.role, 'member');
    assert.equal(fixture.calls.inserts[0].values.account_status, 'aktif');
  }
});

test('rejects inactive or unauthorized actors before making privileged calls', async () => {
  for (const fixture of [
    createFixture({ role: 'member' }),
    createFixture({ role: 'super_admin', accountStatus: 'nonaktif' }),
  ]) {
    const result = await fixture.operations.createMember(postRequest(validMember()));

    assert.equal(result.status, 403);
    assert.equal(fixture.calls.keys.some(({ key }) => key === 'server-only-test-key'), false);
  }
});

test('validates member input and maps duplicate email to a conflict', async () => {
  const invalidFixture = createFixture();
  const invalid = await invalidFixture.operations.createMember(postRequest({
    ...validMember(),
    tanggal_lahir: '2001-02-30',
  }));
  assert.equal(invalid.status, 400);
  assert.equal(invalidFixture.calls.createUsers.length, 0);

  const duplicateFixture = createFixture({
    createUserError: { code: 'email_exists', message: 'User already registered' },
  });
  const duplicate = await duplicateFixture.operations.createMember(postRequest(validMember()));
  assert.equal(duplicate.status, 409);
  assert.equal(duplicateFixture.calls.inserts.length, 0);
});

test('rejects future birth dates before creating an Auth account', async () => {
  const fixture = createFixture();
  const result = await fixture.operations.createMember(postRequest({
    ...validMember(),
    tanggal_lahir: '2999-12-31',
  }));

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Tanggal lahir tidak valid.');
  assert.equal(fixture.calls.createUsers.length, 0);
});

test('rolls back a newly created Auth member when profile persistence fails', async () => {
  const fixture = createFixture({ profileInsertError: new Error('database unavailable') });
  const result = await fixture.operations.createMember(postRequest(validMember()));

  assert.equal(result.status, 500);
  assert.deepEqual(fixture.calls.deletedUsers, ['00000000-0000-0000-0000-000000000010']);
});

test('imports account and operational members with per-row validation and no generated credentials', async () => {
  const fixture = createFixture();
  const result = await fixture.operations.importMembers(postRequest({
    rows: [
      {
        rowNumber: 2,
        nama_lengkap: 'Member Operasional',
        no_telepon: '081200000031',
        tanggal_lahir: '1995-01-02',
      },
      {
        rowNumber: 3,
        nama_lengkap: 'Member Portal',
        no_telepon: '081200000032',
        tanggal_lahir: '1994-02-03',
        email: 'portal@example.test',
        password: 'portal-secret-123',
      },
      {
        rowNumber: 4,
        nama_lengkap: 'Email Tanpa Password',
        no_telepon: '081200000033',
        tanggal_lahir: '1993-03-04',
        email: 'partial@example.test',
      },
      {
        rowNumber: 5,
        nama_lengkap: 'Password Tanpa Email',
        no_telepon: '081200000034',
        tanggal_lahir: '1992-04-05',
        password: 'portal-secret-456',
      },
      {
        rowNumber: 6,
        nama_lengkap: 'Tanggal Tidak Valid',
        no_telepon: '081200000035',
        tanggal_lahir: '2001-02-30',
      },
    ],
  }));

  assert.equal(result.status, 200);
  assert.deepEqual(result.body.results.map(({ rowNumber, status, memberId: id, accountType }) => ({
    rowNumber, status, memberId: id, accountType,
  })), [
    { rowNumber: 2, status: 'success', memberId: operationalMemberId, accountType: 'operational' },
    { rowNumber: 3, status: 'success', memberId: '00000000-0000-0000-0000-000000000010', accountType: 'account' },
    { rowNumber: 4, status: 'failed', memberId: null, accountType: null },
    { rowNumber: 5, status: 'failed', memberId: null, accountType: null },
    { rowNumber: 6, status: 'failed', memberId: null, accountType: null },
  ]);
  assert.match(result.body.results[2].error, /email dan password harus diisi bersama/i);
  assert.match(result.body.results[3].error, /email dan password harus diisi bersama/i);
  assert.match(result.body.results[4].error, /tanggal lahir tidak valid/i);
  assert.equal(fixture.calls.createUsers.length, 1);
  assert.equal(fixture.calls.inserts.filter(({ table }) => table === 'members').length, 1);
  assert.equal(fixture.calls.inserts.filter(({ table }) => table === 'user_profiles').length, 1);
  assert.equal(JSON.stringify(result.body).includes('portal-secret'), false);
  assert.ok(result.body.results.every((row) => !Object.hasOwn(row, 'password')));
});

test('imports only for cashier or Super Admin and preserves row-level duplicate and database failures', async () => {
  for (const fixture of [
    createFixture({ role: 'member' }),
    createFixture({ role: 'kasir', accountStatus: 'nonaktif' }),
  ]) {
    const denied = await fixture.operations.importMembers(postRequest({ rows: [validMember()] }));
    assert.equal(denied.status, 403);
    assert.equal(fixture.calls.keys.some(({ key }) => key === 'server-only-test-key'), false);
  }

  const duplicateFixture = createFixture({
    createUserError: { code: 'email_exists', message: 'User already registered' },
  });
  const duplicate = await duplicateFixture.operations.importMembers(postRequest({
    rows: [{
      ...validMember(),
      rowNumber: 2,
    }],
  }));
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.results[0].status, 'failed');
  assert.equal(duplicate.body.results[0].error, 'Email sudah terdaftar.');
  assert.equal(JSON.stringify(duplicate.body).includes(validMember().password), false);

  const failedMemberFixture = createFixture({
    memberInsertError: new Error('member registry unavailable'),
  });
  const rowFailure = await failedMemberFixture.operations.importMembers(postRequest({
    rows: [{
      rowNumber: 2,
      nama_lengkap: 'Member Gagal',
      no_telepon: '081200000036',
      tanggal_lahir: '1991-05-06',
    }],
  }));
  assert.equal(rowFailure.status, 200);
  assert.equal(rowFailure.body.results[0].status, 'failed');
  assert.match(rowFailure.body.results[0].error, /member tidak dapat disimpan/i);
});

test('rolls back imported login accounts when their member profile cannot be saved', async () => {
  const fixture = createFixture({ profileInsertError: new Error('database unavailable') });
  const result = await fixture.operations.importMembers(postRequest({
    rows: [{
      ...validMember(),
      rowNumber: 2,
    }],
  }));

  assert.equal(result.status, 200);
  assert.equal(result.body.results[0].status, 'failed');
  assert.deepEqual(fixture.calls.deletedUsers, ['00000000-0000-0000-0000-000000000010']);
  assert.equal(JSON.stringify(result.body).includes(validMember().password), false);
});

test('only cashier or Super Admin can update an existing member status', async () => {
  const fixture = createFixture({ role: 'super_admin' });
  const result = await fixture.operations.manageMember(postRequest({
    member_id: memberId,
    account_status: 'nonaktif',
  }));
  assert.equal(result.status, 200);
  assert.deepEqual(fixture.calls.updates[0].values, { account_status: 'nonaktif' });
});

test('admin can create an operational member record without a password', async () => {
  const fixture = createFixture({ role: 'super_admin' });
  const result = await fixture.operations.manageMember(postRequest({
    action: 'create',
    full_name: 'Member Manual',
    email: 'manual@example.test',
    phone: '081200000044',
    birth_date: '1998-04-12',
    birth_place: 'Sukabumi',
    gender: 'P',
    address: 'Jalan Merdeka',
    join_date: '2026-01-01',
    expiration_date: '2027-01-01',
  }));

  assert.equal(result.status, 201);
  assert.deepEqual(fixture.calls.inserts.at(-2), {
    table: 'members',
    values: {
      full_name: 'Member Manual',
      email: 'manual@example.test',
      phone: '081200000044',
      birth_date: '1998-04-12',
      birth_place: 'Sukabumi',
      gender: 'P',
      address: 'Jalan Merdeka',
      status: 'aktif',
      source: 'manual',
    },
  });
  assert.equal(result.body.data.id, operationalMemberId);
  assert.equal(JSON.stringify(result.body).includes('password'), false);
  assert.deepEqual(fixture.calls.inserts.at(-1), {
    table: 'gym_memberships',
    values: {
      member_id: operationalMemberId,
      start_date: '2026-01-01',
      expiration_date: '2027-01-01',
      duration_months: 12,
      bonus_months: 0,
      membership_kind: 'baru',
      status: 'aktif',
    },
  });
});

test('admin can edit an operational member and its membership dates', async () => {
  const fixture = createFixture({ role: 'super_admin', memberExists: false });
  const result = await fixture.operations.manageMember(postRequest({
    action: 'update',
    member_id: operationalMemberId,
    full_name: 'Member Diperbarui',
    email: 'updated@example.test',
    phone: '081200000055',
    birth_date: '1997-08-09',
    birth_place: 'Cianjur',
    gender: 'L',
    address: 'Jalan Baru',
    join_date: '2026-03-01',
    expiration_date: '2027-03-01',
  }));

  assert.equal(result.status, 200);
  assert.deepEqual(fixture.calls.updates, [
    {
      table: 'members',
      values: {
        full_name: 'Member Diperbarui',
        email: 'updated@example.test',
        phone: '081200000055',
        birth_date: '1997-08-09',
        birth_place: 'Cianjur',
        gender: 'L',
        address: 'Jalan Baru',
      },
    },
    {
      table: 'gym_memberships',
      values: {
        start_date: '2026-03-01',
        expiration_date: '2027-03-01',
        duration_months: 12,
        status: 'aktif',
      },
    },
  ]);
});

test('admin can delete an operational member record', async () => {
  const fixture = createFixture({ role: 'super_admin' });
  const result = await fixture.operations.manageMember(postRequest({
    action: 'delete',
    member_id: operationalMemberId,
  }));

  assert.equal(result.status, 200);
  assert.deepEqual(fixture.calls.deletes.at(-1), {
    table: 'members',
    filters: [['id', operationalMemberId]],
  });
});

test('only Super Admin can delete a staff account and its Auth identity', async () => {
  const fixture = createFixture({ role: 'super_admin' });
  const result = await fixture.operations.manageStaff(postRequest({
    action: 'delete',
    profile_id: staffId,
  }));

  assert.equal(result.status, 200);
  assert.deepEqual(fixture.calls.deletedUsers, [staffId]);
});

test('member status management updates operational-only registry records', async () => {
  const fixture = createFixture({ role: 'super_admin', memberExists: false });
  const result = await fixture.operations.manageMember(postRequest({
    member_id: operationalMemberId,
    account_status: 'nonaktif',
  }));

  assert.equal(result.status, 200);
  assert.deepEqual(fixture.calls.updates.at(-1), {
    table: 'members',
    values: { status: 'nonaktif' },
  });

  const missing = await createFixture({
    memberExists: false,
    operationalMemberExists: false,
  }).operations.manageMember(postRequest({
    member_id: memberId,
    account_status: 'aktif',
  }));
  assert.equal(missing.status, 404);
});

test('staff can set a member photo only at the exact member-scoped WebP path', async () => {
  const fixture = createFixture();
  const result = await fixture.operations.manageMember(postRequest({
    action: 'set_profile_image',
    member_id: memberId,
    profile_image_path: `${memberId}/profile.webp`,
  }));

  assert.equal(result.status, 200);
  assert.deepEqual(fixture.calls.updates.at(-1), {
    table: 'members',
    values: { profile_image_path: `${memberId}/profile.webp` },
  });
  assert.deepEqual(fixture.calls.memberImageFilters, [['id', memberId]]);

  for (const invalidPath of [
    `${memberId}/other.webp`,
    `${operationalMemberId}/profile.webp`,
    `${memberId}/profile.png`,
    `${memberId}/nested/profile.webp`,
    `${memberId}/profile.webp/extra`,
  ]) {
    const invalidFixture = createFixture();
    const invalid = await invalidFixture.operations.manageMember(postRequest({
      action: 'set_profile_image',
      member_id: memberId,
      profile_image_path: invalidPath,
    }));
    assert.equal(invalid.status, 400, invalidPath);
    assert.equal(invalidFixture.calls.updates.length, 0, invalidPath);
  }
});

test('set_profile_image rejects a missing member without updating a row', async () => {
  const fixture = createFixture({ operationalMemberExists: false });
  const result = await fixture.operations.manageMember(postRequest({
    action: 'set_profile_image',
    member_id: memberId,
    profile_image_path: `${memberId}/profile.webp`,
  }));

  assert.equal(result.status, 404);
  assert.deepEqual(fixture.calls.memberImageFilters, [['id', memberId]]);
});

test('only authenticated staff can set a member photo path', async () => {
  const fixture = createFixture({ role: 'member' });
  const result = await fixture.operations.manageMember(postRequest({
    action: 'set_profile_image',
    member_id: memberId,
    profile_image_path: `${memberId}/profile.webp`,
  }));

  assert.equal(result.status, 403);
  assert.equal(fixture.calls.updates.length, 0);
});

test('only Super Admin can create, invite, update, and deactivate staff accounts', async () => {
  const cashier = createFixture({ role: 'kasir' });
  const denied = await cashier.operations.manageStaff(postRequest({
    action: 'invite',
    full_name: 'Staff User',
    email: 'staff@example.test',
    role: 'kasir',
  }));
  assert.equal(denied.status, 403);
  assert.equal(cashier.calls.invitedUsers.length, 0);

  const admin = createFixture({ role: 'super_admin' });
  const created = await admin.operations.manageStaff(postRequest({
    action: 'create',
    full_name: 'New Cashier',
    email: 'newcashier@example.test',
    role: 'kasir',
    status: 'Aktif',
    password: 'initial-password',
  }));
  assert.equal(created.status, 201);
  assert.equal(admin.calls.rpcCalls[0].name, 'save_staff_account');

  const invitedFixture = createFixture({ role: 'super_admin' });
  const invited = await invitedFixture.operations.manageStaff(postRequest({
    action: 'invite',
    full_name: 'Invited Cashier',
    email: 'invited@example.test',
    role: 'kasir',
  }));
  assert.equal(invited.status, 201);
  assert.equal(invitedFixture.calls.rpcCalls[0].args.p_status, 'Aktif');

  const deactivatedFixture = createFixture({ role: 'super_admin' });
  const deactivated = await deactivatedFixture.operations.manageStaff(postRequest({
    action: 'deactivate',
    profile_id: staffId,
  }));
  assert.equal(deactivated.status, 200);
  assert.equal(deactivatedFixture.calls.rpcCalls[0].args.p_status, 'Nonaktif');
});

test('rolls back failed staff creation and restores email when staff RPC rejects an update', async () => {
  const createFixtureWithError = createFixture({
    role: 'super_admin',
    rpcError: { message: 'database unavailable' },
  });
  const failedCreate = await createFixtureWithError.operations.manageStaff(postRequest({
    action: 'create',
    full_name: 'New Cashier',
    email: 'newcashier@example.test',
    role: 'kasir',
    status: 'Aktif',
    password: 'initial-password',
  }));
  assert.equal(failedCreate.status, 500);
  assert.deepEqual(createFixtureWithError.calls.deletedUsers, ['00000000-0000-0000-0000-000000000010']);

  const updateFixture = createFixture({
    role: 'super_admin',
    rpcError: { message: 'last active Super Admin cannot be changed' },
  });
  const failedUpdate = await updateFixture.operations.manageStaff(postRequest({
    action: 'update',
    profile_id: staffId,
    email: 'changed@example.test',
  }));
  assert.equal(failedUpdate.status, 400);
  assert.deepEqual(updateFixture.calls.updatedUsers.map(({ changes }) => changes.email), [
    'changed@example.test',
    'staff@example.test',
  ]);
});

test('reports when a failed staff invitation cannot be rolled back', async () => {
  const fixture = createFixture({
    role: 'super_admin',
    rpcError: { message: 'database unavailable' },
    deleteUserError: new Error('Auth deletion failed'),
  });
  const result = await fixture.operations.manageStaff(postRequest({
    action: 'invite',
    full_name: 'Invited Cashier',
    email: 'invited@example.test',
    role: 'kasir',
  }));

  assert.equal(result.status, 500);
  assert.equal(result.body.error, 'Profil petugas gagal disimpan dan undangan Auth tidak dapat dibatalkan.');
});
