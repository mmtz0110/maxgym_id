const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { createDataAccess } = require('../../assets/js/data-access.js');
const app = require('../../assets/js/app.js');

function createClient({ profile, rows = {}, errors = {}, auth = {} }) {
  const queries = [];
  const updates = [];
  const client = {
    auth: {
      getUser: auth.getUser || (async () => ({ data: { user: { id: 'member-1', email: 'member@example.test' } }, error: null })),
      signInWithPassword: async (credentials) => {
        auth.signIn = credentials;
        return { data: { user: { id: 'member-1' } }, error: null };
      },
      updateUser: async (changes) => {
        auth.updateUser = changes;
        return { data: { user: { id: 'member-1' } }, error: null };
      },
    },
    from(table) {
      const query = {
        table,
        filters: [],
        select(columns) { query.columns = columns; return query; },
        eq(column, value) { query.filters.push([column, value]); return query; },
        lte(column, value) { query.filters.push([column, '<=', value]); return query; },
        gte(column, value) { query.filters.push([column, '>=', value]); return query; },
        order(column, options) { query.orderBy = [column, options]; return query; },
        update(values) { updates.push({ table, values }); return query; },
        maybeSingle: async () => ({
          data: table === 'user_profiles' ? profile : (rows[table] || [])[0] || null,
          error: errors[table] || null,
        }),
        then(resolve, reject) {
          queries.push(query);
          return Promise.resolve({ data: rows[table] || [], error: errors[table] || null }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  return { client, queries, updates, auth };
}

test('missing Supabase auth session is treated as an anonymous visitor', async () => {
  const missingSession = new Error('Auth session missing!');
  missingSession.name = 'AuthSessionMissingError';
  const { client } = createClient({
    auth: {
      getUser: async () => ({ data: { user: null }, error: missingSession }),
    },
  });

  assert.deepEqual(await createDataAccess(() => client).getCurrentProfile(), {
    data: null,
    error: null,
  });
});

test('thrown missing-session errors do not block the admin login page', async () => {
  const missingSession = new Error('Auth session missing!');
  missingSession.name = 'AuthSessionMissingError';
  const { client } = createClient({
    auth: {
      getUser: async () => { throw missingSession; },
    },
  });

  assert.deepEqual(await createDataAccess(() => client).getCurrentProfile(), {
    data: null,
    error: null,
  });
});

test('member dashboard distinguishes an empty account from a query failure', async () => {
  const { client, queries } = createClient({
    profile: { id: 'member-1', full_name: 'Member', role: 'member', account_status: 'aktif' },
  });
  const result = await createDataAccess(() => client).getMemberDashboard();

  assert.equal(result.error, null);
  assert.equal(result.data.membership, null);
  assert.deepEqual(result.data.ptMemberships, []);
  assert.deepEqual(result.data.transactions, []);
  assert.deepEqual(result.data.promotions, []);
  assert.ok(queries.some((query) => query.table === 'service_transactions'
    && query.filters.some(([column, value]) => column === 'member_id' && value === 'member-1')));
});

test('member dashboard maps the authenticated member records and surfaces read failures', async () => {
  const { client, queries } = createClient({
    profile: {
      id: 'member-1',
      full_name: 'Member One',
      email: 'member@example.test',
      role: 'member',
      account_status: 'aktif',
    },
    rows: {
      gym_memberships: [{
        id: 'gym-1', member_id: 'member-1', start_date: '2026-01-01',
        expiration_date: '2026-12-31', duration_months: 12, status: 'aktif',
      }],
      service_transactions: [{
        id: 'transaction-1', code: 'TRX-1', member_id: 'member-1',
        kind: 'gym_baru', duration_months: 1, total_amount: 250000,
        payment_method: 'transfer', status: 'menunggu', created_at: '2026-01-01T00:00:00Z',
      }],
      sales: [{
        id: 'sale-1', code: 'SALE-1', member_id: 'member-1',
        total_amount: 10000, payment_method: 'transfer', status: 'Selesai',
        receipt_path: 'member-1/proof.png', created_at: '2026-01-02T00:00:00Z',
      }],
      sale_items: [{
        sale_id: 'sale-1', product_name: 'Air mineral',
        unit_price: 5000, quantity: 2, subtotal: 10000,
      }],
    },
  });
  const result = await createDataAccess(() => client).getMemberDashboard();

  assert.equal(result.error, null);
  assert.equal(result.data.profile.nama_lengkap, 'Member One');
  assert.equal(result.data.membership.tgl_expired, '2026-12-31');
  assert.ok(result.data.transactions.some((transaction) => transaction.kode_transaksi === 'TRX-1'));
  const productSale = result.data.transactions.find((transaction) => transaction.jenis_transaksi === 'produk');
  assert.equal(productSale.kode_transaksi, 'SALE-1');
  assert.equal(productSale.status, 'Selesai');
  assert.equal(productSale.metode_bayar, 'transfer');
  assert.equal(productSale.receiptPath, 'member-1/proof.png');
  assert.deepEqual(productSale.items, [{
    name: 'Air mineral',
    quantity: 2,
    price: 5000,
    subtotal: 10000,
  }]);
  for (const table of ['pt_memberships', 'service_transactions', 'sales']) {
    const query = queries.find((entry) => entry.table === table);
    assert.ok(query, `${table} should be queried for the authenticated member`);
    assert.ok(query.filters.some(([column, value]) => column === 'member_id' && value === 'member-1'),
      `${table} should use the stable registry ID`);
  }

  const failingClient = createClient({
    profile: { id: 'member-1', role: 'member', account_status: 'aktif' },
    errors: { service_transactions: new Error('transaction query failed') },
  }).client;
  const failed = await createDataAccess(() => failingClient).getMemberDashboard();
  assert.equal(failed.data, null);
  assert.match(failed.error.message, /transaction query failed/);
});

test('PT access requires an active Gym membership', () => {
  assert.equal(app.isMembershipActive({
    status: 'aktif',
    tgl_expired: '2026-12-31',
  }, '2026-06-01'), true);
  assert.equal(app.isMembershipActive({
    status: 'expired',
    tgl_expired: '2026-12-31',
  }, '2026-06-01'), false);
  assert.equal(app.isMembershipActive({
    status: 'aktif',
    tgl_expired: '2026-05-31',
  }, '2026-06-01'), false);
});

test('member footer settings are fetched from Supabase without reading localStorage', async () => {
  const { client } = createClient({
    profile: { id: 'member-1', role: 'member', account_status: 'aktif' },
    rows: {
      gym_settings: [{
        gym_name: 'MaxGym Sukabumi',
        address: 'Sukabumi, Jawa Barat',
        phone: '08000000000',
        email: 'info@maxgym.test',
        opening_hours: '06:00–22:00',
      }],
    },
  });
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('member footer settings must not read localStorage'); },
  });

  try {
    const result = await createDataAccess(() => client).getGymSettings();
    assert.deepEqual(result, {
      data: {
        gymName: 'MaxGym Sukabumi',
        address: 'Sukabumi, Jawa Barat',
        phone: '08000000000',
        email: 'info@maxgym.test',
        openingHours: '06:00–22:00',
      },
      error: null,
    });
    const footer = { innerHTML: 'Layanan 3DGYM.', dataset: {} };
    app.renderGymFooters({
      document: { querySelectorAll: () => [footer] },
      settings: result.data,
    });
    assert.match(footer.innerHTML, /3DGYM Sukabumi/);
  } finally {
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
    else delete globalThis.localStorage;
  }
});

test('service proof uploads are removed when transaction creation fails', async () => {
  const calls = [];
  const transactionError = new Error('transaction creation failed');
  await assert.rejects(app.submitWithPaymentProof({
    paymentMethod: 'transfer',
    proofFile: { type: 'image/png', size: 12 },
    dataAccess: {
      uploadPaymentProof: async () => {
        calls.push('upload');
        return { data: { path: 'member-1/proof.png' }, error: null };
      },
      removePaymentProof: async (path) => {
        calls.push(['remove', path]);
        return { data: [], error: null };
      },
    },
    submit: async (receiptPath) => {
      calls.push(['submit', receiptPath]);
      return { data: null, error: transactionError };
    },
  }), /transaction creation failed/);
  assert.deepEqual(calls, ['upload', ['submit', 'member-1/proof.png'], ['remove', 'member-1/proof.png']]);
});

test('service proof cleanup failures preserve both transaction and cleanup errors', async () => {
  const calls = [];
  await assert.rejects(app.submitWithPaymentProof({
    paymentMethod: 'transfer',
    proofFile: { type: 'image/png', size: 12 },
    dataAccess: {
      uploadPaymentProof: async () => ({ data: { path: 'member-1/proof.png' }, error: null }),
      removePaymentProof: async () => {
        calls.push('remove');
        return { data: null, error: new Error('cleanup failed') };
      },
    },
    submit: async () => ({ data: null, error: new Error('transaction failed') }),
  }), (error) => {
    assert.match(error.message, /transaction failed/);
    assert.match(error.message, /cleanup failed/);
    return true;
  });
  assert.deepEqual(calls, ['remove']);
});

test('cash service payments do not upload payment proofs', async () => {
  let uploaded = false;
  const result = await app.submitWithPaymentProof({
    paymentMethod: 'tunai',
    dataAccess: { uploadPaymentProof: async () => { uploaded = true; return { data: null, error: null }; } },
    submit: async (receiptPath) => ({ data: { receiptPath }, error: null }),
  });

  assert.equal(uploaded, false);
  assert.deepEqual(result, { data: { receiptPath: null }, error: null });
});

test('member service payment choices remain separate from cashier-only payment methods', () => {
  const servicePage = fs.readFileSync(path.join(__dirname, '../../layanan.html'), 'utf8');
  assert.match(servicePage, /name="metode_bayar" value="transfer"/);
  assert.match(servicePage, /name="metode_bayar" value="tunai"/);
  assert.doesNotMatch(servicePage, /name="metode_bayar" value="(?:qris|gesek_tunai)"/);
});

test('member product orders submit only product IDs and quantities after any required proof upload', async () => {
  const calls = [];
  const result = await app.submitMemberProductOrder({
    items: [{ productId: 'product-1', quantity: 2, name: 'Water', unitPrice: 1 }],
    paymentMethod: 'transfer',
    proofFile: { type: 'application/pdf', size: 12 },
    dataAccess: {
      uploadPaymentProof: async () => {
        calls.push('upload');
        return { data: { path: 'member-1/proof.pdf' }, error: null };
      },
      removePaymentProof: async () => ({ data: [], error: null }),
      createMemberProductOrder: async (input) => {
        calls.push(input);
        return { data: 'sale-1', error: null };
      },
    },
  });

  assert.deepEqual(result, { data: 'sale-1', error: null });
  assert.deepEqual(calls, [
    'upload',
    {
      items: [{ productId: 'product-1', quantity: 2 }],
      paymentMethod: 'transfer',
      receiptPath: 'member-1/proof.pdf',
    },
  ]);
});

test('cash member product orders do not require or upload a proof', async () => {
  let uploaded = false;
  const result = await app.submitMemberProductOrder({
    items: [{ productId: 'product-1', quantity: 1, unitPrice: 1 }],
    paymentMethod: 'tunai',
    dataAccess: {
      uploadPaymentProof: async () => {
        uploaded = true;
        return { data: null, error: null };
      },
      createMemberProductOrder: async (input) => ({ data: input, error: null }),
    },
  });

  assert.equal(uploaded, false);
  assert.deepEqual(result, {
    data: {
      items: [{ productId: 'product-1', quantity: 1 }],
      paymentMethod: 'tunai',
      receiptPath: null,
    },
    error: null,
  });
});

test('member profile updates use authenticated ID and only editable profile columns', async () => {
  const { client, updates } = createClient({
    profile: { id: 'member-1', full_name: 'Member', role: 'member', account_status: 'aktif' },
  });
  const result = await createDataAccess(() => client).updateCurrentProfile({
    nama_lengkap: 'Nama Baru',
    no_telepon: '08123456789',
    email: 'attacker@example.test',
    role: 'super_admin',
    account_status: 'aktif',
  });

  assert.equal(result.error, null);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].table, 'user_profiles');
  assert.deepEqual(updates[0].values, { full_name: 'Nama Baru', phone: '08123456789' });
});

test('member password changes verify the existing password through Supabase Auth', async () => {
  const { client, auth } = createClient({});
  const result = await createDataAccess(() => client).changeCurrentPassword('old-password', 'new-password');

  assert.equal(result.error, null);
  assert.deepEqual(auth.signIn, { email: 'member@example.test', password: 'old-password' });
  assert.deepEqual(auth.updateUser, { password: 'new-password' });
});
