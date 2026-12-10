const assert = require('node:assert/strict');
const test = require('node:test');
const { createDataAccess } = require('../../assets/js/data-access.js');

function createBrowserFixture({ response = { data: { id: 'created-id' } }, status = 201, session = true } = {}) {
  const calls = { requests: [], invokes: [] };
  const client = {
    auth: {
      getSession: async () => ({
        data: { session: session ? { access_token: 'user-access-token' } : null },
        error: null,
      }),
    },
    functions: {
      invoke: async (...args) => {
        calls.invokes.push(args);
        return { data: null, error: new Error('Edge Functions must not be used.') };
      },
    },
  };
  const fetcher = async (url, options) => {
    calls.requests.push({ url, options });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => response,
    };
  };
  const data = createDataAccess(() => client, () => null, () => fetcher);
  return { calls, data };
}

test('member creation posts allowlisted fields and forwards the current bearer token', async () => {
  const fixture = createBrowserFixture({ response: { data: { id: 'member-id' } } });
  const result = await fixture.data.createCashierMember({
    nama_lengkap: 'Member Baru',
    email: 'member@example.test',
    password: 'member-password',
    tanggal_lahir: '2000-01-01',
    no_telepon: '08000000000',
    role: 'super_admin',
    actorId: 'forged-actor',
  });

  assert.deepEqual(result, { data: { id: 'member-id' }, error: null });
  assert.equal(fixture.calls.requests[0].url, '/api/create-member');
  assert.equal(fixture.calls.requests[0].options.headers.Authorization, 'Bearer user-access-token');
  assert.deepEqual(JSON.parse(fixture.calls.requests[0].options.body), {
    nama_lengkap: 'Member Baru',
    email: 'member@example.test',
    password: 'member-password',
    tanggal_lahir: '2000-01-01',
    no_telepon: '08000000000',
  });
  assert.deepEqual(fixture.calls.invokes, []);
});

test('admin member records post profile fields without password to the management API', async () => {
  const fixture = createBrowserFixture({ response: { data: { id: 'member-id', member_number: 1 } } });
  const result = await fixture.data.createAdminMember({
    full_name: 'Member Manual',
    email: 'manual@example.test',
    phone: '081200000044',
    birth_date: '1998-04-12',
    birth_place: 'Sukabumi',
    gender: 'P',
    address: 'Jalan Merdeka',
  });

  assert.deepEqual(result, { data: { id: 'member-id', member_number: 1 }, error: null });
  assert.equal(fixture.calls.requests[0].url, '/api/manage-member');
  assert.deepEqual(JSON.parse(fixture.calls.requests[0].options.body), {
    action: 'create',
    full_name: 'Member Manual',
    email: 'manual@example.test',
    phone: '081200000044',
    birth_date: '1998-04-12',
    birth_place: 'Sukabumi',
    gender: 'P',
    address: 'Jalan Merdeka',
  });
});

test('admin member edits post profile and membership fields to the management API', async () => {
  const fixture = createBrowserFixture({ response: { data: { id: 'member-id' } }, status: 200 });
  const result = await fixture.data.updateAdminMember({
    memberId: 'member-id',
    full_name: 'Member Baru',
    email: 'member@example.test',
    phone: '081200000044',
    birth_date: '1998-04-12',
    birth_place: 'Sukabumi',
    gender: 'P',
    address: 'Jalan Merdeka',
    join_date: '2026-01-01',
    expiration_date: '2027-01-01',
  });

  assert.deepEqual(result, { data: { id: 'member-id' }, error: null });
  assert.deepEqual(JSON.parse(fixture.calls.requests[0].options.body), {
    action: 'update',
    member_id: 'member-id',
    full_name: 'Member Baru',
    email: 'member@example.test',
    phone: '081200000044',
    birth_date: '1998-04-12',
    birth_place: 'Sukabumi',
    gender: 'P',
    address: 'Jalan Merdeka',
    join_date: '2026-01-01',
    expiration_date: '2027-01-01',
  });
});

test('admin member and staff deletes use their same-origin management APIs', async () => {
  const fixture = createBrowserFixture({ response: { data: { id: 'record-id' } }, status: 200 });
  await fixture.data.deleteAdminMember({ memberId: 'member-id' });
  await fixture.data.deleteAdminStaff({ profileId: 'staff-profile-id' });

  assert.deepEqual(fixture.calls.requests.map(({ url, options }) => ({
    url,
    body: JSON.parse(options.body),
  })), [
    { url: '/api/manage-member', body: { action: 'delete', member_id: 'member-id' } },
    { url: '/api/manage-staff', body: { action: 'delete', profile_id: 'staff-profile-id' } },
  ]);
});

test('staff and member status operations use same-origin endpoints and omit spoof fields', async () => {
  const fixture = createBrowserFixture({ response: { data: { id: 'saved-id' } }, status: 200 });
  await fixture.data.saveStaffAccount({
    id: 'profile-id',
    full_name: 'Kasir Baru',
    email: 'kasir@example.test',
    role: 'kasir',
    status: 'Aktif',
    employee_id: 'employee-id',
    password: 'initial-password',
    actorId: 'forged-actor',
  });
  await fixture.data.setMemberStatus({
    memberId: 'member-id',
    accountStatus: 'nonaktif',
    role: 'super_admin',
  });

  assert.deepEqual(fixture.calls.requests.map(({ url, options }) => ({
    url,
    body: JSON.parse(options.body),
  })), [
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
  assert.deepEqual(fixture.calls.invokes, []);
});

test('non-success API response is returned as a visible error', async () => {
  const fixture = createBrowserFixture({
    response: { error: 'Email sudah terdaftar.' },
    status: 409,
  });
  const result = await fixture.data.createCashierMember({
    nama_lengkap: 'Member',
    email: 'taken@example.test',
    password: 'member-password',
    tanggal_lahir: '2000-01-01',
    no_telepon: '08000000000',
  });

  assert.equal(result.data, null);
  assert.equal(result.error.message, 'Email sudah terdaftar.');
  assert.equal(result.error.status, 409);
});

test('missing Supabase session prevents the request and reports an error', async () => {
  const fixture = createBrowserFixture({ session: false });
  const result = await fixture.data.setMemberStatus({
    memberId: 'member-id',
    accountStatus: 'aktif',
  });

  assert.equal(result.data, null);
  assert.match(result.error.message, /sesi login/i);
  assert.deepEqual(fixture.calls.requests, []);
  assert.deepEqual(fixture.calls.invokes, []);
});
