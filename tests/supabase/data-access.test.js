const assert = require('node:assert/strict');
const test = require('node:test');
const { createSupabaseClient } = require('../../assets/js/supabase-client.js');
const { createDataAccess } = require('../../assets/js/data-access.js');

function createQueryResult({ data, error = null }) {
  const query = {
    select() { return this; },
    eq(column, value) {
      query.filters.push([column, value]);
      return this;
    },
    maybeSingle() { return Promise.resolve({ data, error }); },
    then(resolve, reject) { return Promise.resolve({ data, error }).then(resolve, reject); },
    filters: [],
  };
  return query;
}

test('missing Supabase configuration is returned as an explicit setup error', async () => {
  const initialized = createSupabaseClient({
    config: { url: '', publishableKey: '' },
    sdk: { createClient() { throw new Error('must not initialize an incomplete client'); } },
  });
  const data = createDataAccess(() => initialized.client, () => initialized.error);

  const result = await data.getCurrentProfile();

  assert.equal(result.data, null);
  assert.match(result.error.message, /URL dan publishable key Supabase/i);
});

test('empty query results remain distinct from backend errors', async () => {
  const emptyData = createDataAccess(() => ({
    from: () => createQueryResult({ data: [] }),
  }));
  const failedData = createDataAccess(() => ({
    from: () => createQueryResult({ data: null, error: { message: 'database unavailable' } }),
  }));

  assert.deepEqual(await emptyData.list('promotions'), { data: [], error: null });
  const failed = await failedData.list('promotions');
  assert.equal(failed.data, null);
  assert.equal(failed.error.message, 'database unavailable');
});

test('current profile is resolved from the authenticated user and canonical role row', async () => {
  const filters = [];
  const client = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'auth-user-id' } }, error: null }),
    },
    from(table) {
      assert.equal(table, 'user_profiles');
      return {
        select() { return this; },
        eq(column, value) {
          filters.push([column, value]);
          return this;
        },
        maybeSingle: async () => ({
          data: { id: 'auth-user-id', full_name: 'Kasir', role: 'kasir', account_status: 'aktif' },
          error: null,
        }),
      };
    },
  };

  const result = await createDataAccess(() => client).getCurrentProfile();

  assert.equal(result.data.role, 'kasir');
  assert.deepEqual(filters, [['id', 'auth-user-id']]);
});

test('business operations do not access browser localStorage', async () => {
  const client = {
    from: () => createQueryResult({ data: [] }),
    rpc: async () => ({ data: 'transaction-id', error: null }),
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('business data must not use localStorage'); },
  });

  try {
    const data = createDataAccess(() => client);
    assert.deepEqual(await data.list('products'), { data: [], error: null });
    assert.deepEqual(await data.createServiceTransaction({
      kind: 'gym_baru',
      durationMonths: 1,
      paymentMethod: 'transfer',
      memberId: 'target-member-id',
      userId: 'untrusted-actor-id',
      total: 1,
    }), { data: 'transaction-id', error: null });
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
});

test('service transaction RPC omits caller-supplied actor IDs and prices', async () => {
  let call;
  const data = createDataAccess(() => ({
    rpc: async (name, args) => {
      call = { name, args };
      return { data: 'transaction-id', error: null };
    },
  }));

  const result = await data.createServiceTransaction({
    kind: 'pt',
    durationMonths: 4,
    ptPackage: 'paket_4',
    paymentMethod: 'tunai',
    receiptName: 'bukti.jpg',
    receiptPath: 'member-id/proof.jpg',
    memberId: 'member-id',
    actorId: 'forged-actor-id',
    total: 1,
  });

  assert.equal(result.data, 'transaction-id');
  assert.equal(call.name, 'create_service_transaction');
  assert.deepEqual(call.args, {
    p_kind: 'pt',
    p_duration_months: 4,
    p_pt_package: 'paket_4',
    p_payment_method: 'tunai',
    p_receipt_name: 'bukti.jpg',
    p_member_id: 'member-id',
    p_receipt_path: 'member-id/proof.jpg',
  });
});

test('legacy service offer CRUD maps fields while checkout sends product IDs and quantities', async () => {
  const calls = [];
  const client = {
    from(table) {
      return {
        insert(values) {
          calls.push({ type: 'insert', table, values });
          return {
            select(columns) {
              calls.push({ type: 'select', columns });
              return { single: async () => ({ data: values, error: null }) };
            },
          };
        },
        update(values) {
          calls.push({ type: 'update', table, values });
          return {
            eq(column, value) {
              calls.push({ type: 'eq', column, value });
              return {
                select(columns) {
                  calls.push({ type: 'select', columns });
                  return { maybeSingle: async () => ({ data: values, error: null }) };
                },
              };
            },
          };
        },
        delete() {
          return {
            eq(column, value) {
              calls.push({ type: 'delete', table, column, value });
              return Promise.resolve({ data: null, error: null });
            },
          };
        },
      };
    },
    rpc(name, args) {
      calls.push({ type: 'rpc', name, args });
      return Promise.resolve({ data: { service_sale_id: 'service-sale-1', total_amount: 250000 }, error: null });
    },
  };
  const data = createDataAccess(() => client);
  const offering = {
    name: 'Gym 3 Bulan',
    kind: 'gym_activation',
    description: 'Akses gym',
    memberEffect: 'Aktif tiga bulan',
    price: 250000,
    durationValue: 3,
    durationUnit: 'months',
    gymBonusMonths: 0,
    isActive: true,
    createdBy: 'untrusted-actor-id',
  };
  const expectedValues = {
    name: 'Gym 3 Bulan',
    kind: 'gym_activation',
    description: 'Akses gym',
    member_effect: 'Aktif tiga bulan',
    price: 250000,
    duration_value: 3,
    duration_unit: 'months',
    gym_bonus_months: 0,
    is_active: true,
  };

  assert.deepEqual(await data.createServiceOffering(offering), { data: expectedValues, error: null });
  assert.deepEqual(await data.updateServiceOffering('offering-1', {
    ...offering,
    name: 'Gym 4 Bulan',
    durationValue: 4,
  }), {
    data: { ...expectedValues, name: 'Gym 4 Bulan', duration_value: 4 },
    error: null,
  });
  assert.deepEqual(await data.deleteServiceOffering('offering-1'), { data: null, error: null });
  assert.deepEqual(await data.checkoutServiceOfferings({
    memberId: 'member-1',
    items: [{ productId: 'offering-1', quantity: 1, unitPrice: 1, durationValue: 999 }],
    paymentMethod: 'gesek_tunai',
  }), {
    data: { service_sale_id: 'service-sale-1', total_amount: 250000 },
    error: null,
  });
  assert.deepEqual(calls, [
    { type: 'insert', table: 'service_offerings', values: expectedValues },
    { type: 'select', columns: '*' },
    { type: 'update', table: 'service_offerings', values: { ...expectedValues, name: 'Gym 4 Bulan', duration_value: 4 } },
    { type: 'eq', column: 'id', value: 'offering-1' },
    { type: 'select', columns: '*' },
    { type: 'delete', table: 'service_offerings', column: 'id', value: 'offering-1' },
    {
      type: 'rpc',
      name: 'checkout_service_offerings',
      args: {
        p_member_id: 'member-1',
        p_items: [{ product_id: 'offering-1', quantity: 1 }],
        p_payment_method: 'gesek_tunai',
      },
    },
  ]);
});

test('mixed cashier checkout maps both item categories to one RPC', async () => {
  let call;
  const data = createDataAccess(() => ({
    rpc: async (name, args) => {
      call = { name, args };
      return {
        data: { sale_id: 'sale-1', service_sale_id: 'service-sale-1', service_code: 'SVC-001' },
        error: null,
      };
    },
  }));

  const result = await data.checkoutMixedCashierSale({
    productItems: [{ productId: 'product-1', quantity: 2, price: 999 }],
    serviceItems: [{ productId: 'service-1', quantity: 1, durationValue: 999 }],
    memberId: 'member-1',
    paymentMethod: 'qris',
  });

  assert.deepEqual(result, {
    data: { sale_id: 'sale-1', service_sale_id: 'service-sale-1', service_code: 'SVC-001' },
    error: null,
  });
  assert.deepEqual(call, {
    name: 'checkout_mixed_cashier_sale',
    args: {
      p_product_items: [{ product_id: 'product-1', quantity: 2 }],
      p_service_items: [{ product_id: 'service-1', quantity: 1 }],
      p_member_id: 'member-1',
      p_payment_method: 'qris',
    },
  });
});

test('service products save to products and service checkout sends product IDs', async () => {
  const calls = [];
  const persistedService = {
    id: 'service-1',
    name: 'Gym 3 Bulan',
    category: 'Layanan Gym',
    unit_price: 250000,
    stock: 0,
    status: 'Aktif',
    product_type: 'service',
    service_kind: 'gym_activation',
    description: 'Akses gym',
    member_effect: 'Aktif tiga bulan',
    duration_value: 3,
    duration_unit: 'months',
    gym_bonus_months: 0,
  };
  const client = {
    from(table) {
      return {
        insert(values) {
          calls.push({ type: 'insert', table, values });
          return this;
        },
        update(values) {
          calls.push({ type: 'update', table, values });
          return this;
        },
        eq(column, value) {
          calls.push({ type: 'eq', column, value });
          return this;
        },
        select(columns) {
          calls.push({ type: 'select', columns });
          return this;
        },
        single: async () => ({ data: persistedService, error: null }),
        maybeSingle: async () => ({ data: persistedService, error: null }),
      };
    },
    rpc: async (name, args) => {
      calls.push({ type: 'rpc', name, args });
      return { data: { service_sale_id: 'sale-1', total_amount: 250000 }, error: null };
    },
  };
  const data = createDataAccess(() => client);

  assert.deepEqual(await data.createServiceProduct({
    name: 'Gym 3 Bulan',
    kind: 'gym_activation',
    description: 'Akses gym',
    memberEffect: 'Aktif tiga bulan',
    price: 250000,
    durationValue: 3,
    durationUnit: 'months',
    gymBonusMonths: 0,
    isActive: true,
    category: 'F&B',
    stock: 99,
  }), { data: persistedService, error: null });
  assert.deepEqual(await data.updateServiceProduct('service-1', {
    name: 'Gym 3 Bulan',
    kind: 'gym_activation',
    description: 'Akses gym',
    memberEffect: 'Aktif tiga bulan',
    price: 250000,
    durationValue: 3,
    durationUnit: 'months',
    gymBonusMonths: 0,
    isActive: false,
    category: 'F&B',
    stock: 99,
  }), { data: persistedService, error: null });
  assert.deepEqual(await data.checkoutServiceOfferings({
    memberId: 'member-1',
    items: [{ productId: 'service-1', quantity: 1, unitPrice: 1, durationValue: 999 }],
    paymentMethod: 'gesek_tunai',
  }), {
    data: { service_sale_id: 'sale-1', total_amount: 250000 },
    error: null,
  });
  assert.deepEqual(calls, [
    {
      type: 'insert',
      table: 'products',
      values: {
        name: 'Gym 3 Bulan',
        category: 'Layanan Gym',
        unit_price: 250000,
        stock: 0,
        status: 'Aktif',
        product_type: 'service',
        service_kind: 'gym_activation',
        description: 'Akses gym',
        member_effect: 'Aktif tiga bulan',
        duration_value: 3,
        duration_unit: 'months',
        gym_bonus_months: 0,
      },
    },
    { type: 'select', columns: '*' },
    {
      type: 'update',
      table: 'products',
      values: {
        name: 'Gym 3 Bulan',
        category: 'Layanan Gym',
        unit_price: 250000,
        stock: 0,
        status: 'Nonaktif',
        product_type: 'service',
        service_kind: 'gym_activation',
        description: 'Akses gym',
        member_effect: 'Aktif tiga bulan',
        duration_value: 3,
        duration_unit: 'months',
        gym_bonus_months: 0,
      },
    },
    { type: 'eq', column: 'id', value: 'service-1' },
    { type: 'select', columns: '*' },
    {
      type: 'rpc',
      name: 'checkout_service_offerings',
      args: {
        p_member_id: 'member-1',
        p_items: [{ product_id: 'service-1', quantity: 1 }],
        p_payment_method: 'gesek_tunai',
      },
    },
  ]);
});

test('service offering save and checkout failures remain explicit', async () => {
  const error = new Error('service catalog unavailable');
  const client = {
    from: () => ({
      insert: () => ({ select: () => ({ single: async () => ({ data: null, error }) }) }),
    }),
    rpc: async () => ({ data: null, error }),
  };
  const data = createDataAccess(() => client);

  const save = await data.createServiceOffering({
    name: 'Gym',
    kind: 'gym_activation',
    price: 100000,
    durationValue: 1,
    durationUnit: 'months',
  });
  const checkout = await data.checkoutServiceOfferings({
    memberId: 'member-1',
    items: [{ offeringId: 'offering-1', quantity: 1 }],
    paymentMethod: 'tunai',
  });
  assert.deepEqual(save, { data: null, error });
  assert.deepEqual(checkout, { data: null, error });
});

test('member product data access scopes active products and omits trusted order values', async () => {
  const calls = [];
  const activeProducts = [{ id: 'product-1', name: 'Water', unit_price: 5000, stock: 3, status: 'Aktif' }];
  const client = {
    from(table) {
      calls.push({ type: 'from', table });
      return {
        select(columns) {
          calls.push({ type: 'select', columns });
          return this;
        },
        eq(column, value) {
          calls.push({ type: 'eq', column, value });
          return Promise.resolve({ data: activeProducts, error: null });
        },
      };
    },
    rpc(name, args) {
      calls.push({ type: 'rpc', name, args });
      return Promise.resolve({ data: name === 'create_member_product_order' ? 'sale-1' : null, error: null });
    },
  };
  const data = createDataAccess(() => client);

  const products = await data.getMemberProducts();
  const order = await data.createMemberProductOrder({
    items: [{ productId: 'product-1', quantity: 2, unitPrice: 1, name: 'Forged name' }],
    paymentMethod: 'transfer',
    receiptPath: 'member-id/proof.jpg',
    memberId: 'forged-member-id',
    actorId: 'forged-actor-id',
  });
  await data.reviewProductOrder('sale-1', 'approve');
  await data.clearRejectedOrderProof('sale-1');

  assert.deepEqual(products, { data: activeProducts, error: null });
  assert.deepEqual(order, { data: 'sale-1', error: null });
  assert.deepEqual(calls, [
    { type: 'from', table: 'products' },
    { type: 'select', columns: 'id, name, category, unit_price, stock' },
    { type: 'eq', column: 'status', value: 'Aktif' },
    {
      type: 'rpc',
      name: 'create_member_product_order',
      args: {
        p_items: [{ product_id: 'product-1', quantity: 2 }],
        p_payment_method: 'transfer',
        p_receipt_path: 'member-id/proof.jpg',
      },
    },
    { type: 'rpc', name: 'review_member_product_order', args: { p_sale_id: 'sale-1', p_decision: 'approve' } },
    { type: 'rpc', name: 'clear_rejected_order_proof', args: { p_sale_id: 'sale-1' } },
  ]);
});

test('member product query and order failures remain explicit', async () => {
  const error = new Error('member products unavailable');
  const data = createDataAccess(() => ({
    from: () => ({
      select() { return this; },
      eq() { return Promise.resolve({ data: null, error }); },
    }),
    rpc: async () => ({ data: null, error }),
  }));

  assert.deepEqual(await data.getMemberProducts(), { data: null, error });
  assert.deepEqual(await data.createMemberProductOrder({
    items: [{ productId: 'product-1', quantity: 1 }],
    paymentMethod: 'tunai',
  }), { data: null, error });
});

test('guest product order sends only contact details, item IDs, quantities, and payment method', async () => {
  let call;
  const data = createDataAccess(() => ({
    rpc: async (name, args) => {
      call = { name, args };
      return { data: 'SALE-GUEST-1', error: null };
    },
  }));

  const result = await data.createGuestProductOrder({
    guestName: 'Tamu Gym',
    guestEmail: 'guest@example.test',
    items: [{ productId: 'product-1', quantity: 2, unitPrice: 1, name: 'Forged name' }],
    paymentMethod: 'qris',
    status: 'approved',
    cashierId: 'forged-cashier',
  });

  assert.deepEqual(result, { data: 'SALE-GUEST-1', error: null });
  assert.deepEqual(call, {
    name: 'create_guest_product_order',
    args: {
      p_guest_name: 'Tamu Gym',
      p_guest_email: 'guest@example.test',
      p_items: [{ product_id: 'product-1', quantity: 2 }],
      p_payment_method: 'qris',
    },
  });
});

test('guest product order returns RPC errors explicitly', async () => {
  const error = new Error('guest checkout unavailable');
  const data = createDataAccess(() => ({
    rpc: async (name) => {
      assert.equal(name, 'create_guest_product_order');
      return { data: null, error };
    },
  }));

  assert.deepEqual(await data.createGuestProductOrder({
    guestName: 'Tamu Gym',
    guestEmail: 'guest@example.test',
    items: [{ productId: 'product-1', quantity: 1 }],
    paymentMethod: 'tunai',
  }), { data: null, error });
});

test('receipt delivery posts only the sale ID with the authenticated bearer token', async () => {
  const requests = [];
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'current-access-token' } }, error: null }),
    },
  };
  const data = createDataAccess(() => client, undefined, () => async (url, options) => {
    requests.push({ url, options });
    return { ok: true, status: 200, json: async () => ({ data: { status: 'sent' } }) };
  });

  const result = await data.sendProductReceipt('sale-guest-1');

  assert.deepEqual(result, { data: { status: 'sent' }, error: null });
  assert.equal(requests[0].url, '/api/send-product-receipt');
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[0].options.headers.Authorization, 'Bearer current-access-token');
  assert.deepEqual(JSON.parse(requests[0].options.body), { saleId: 'sale-guest-1' });
});

test('receipt delivery reports API and login errors explicitly', async () => {
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'current-access-token' } }, error: null }),
    },
  };
  const apiError = await createDataAccess(
    () => client,
    undefined,
    () => async () => ({ ok: false, status: 503, json: async () => ({ error: 'Email service unavailable.' }) }),
  ).sendProductReceipt('sale-guest-1');

  assert.equal(apiError.data, null);
  assert.equal(apiError.error.message, 'Email service unavailable.');
  assert.equal(apiError.error.status, 503);

  const noSession = await createDataAccess(
    () => ({ auth: { getSession: async () => ({ data: { session: null }, error: null }) } }),
    undefined,
    () => assert.fail('API request must not run without an authenticated session'),
  ).sendProductReceipt('sale-guest-1');
  assert.match(noSession.error.message, /Sesi login tidak ditemukan/);
});

test('member dashboard keeps guest and other member sales out of the signed-in member view', async () => {
  const queries = [];
  const rows = {
    sales: [
      { id: 'member-sale', code: 'MEM-1', member_id: 'member-1', status: 'Selesai', total_amount: 10000 },
      { id: 'guest-sale', code: 'GUEST-1', member_id: null, guest_name: 'Tamu Gym', guest_email: 'guest@example.test' },
      { id: 'other-sale', code: 'MEM-2', member_id: 'member-2', status: 'Selesai', total_amount: 20000 },
    ],
    sale_items: [],
  };
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'member-1' } }, error: null }) },
    from(table) {
      const query = {
        filters: [],
        select() { return this; },
        eq(column, value) { this.filters.push([column, value]); return this; },
        order() { return this; },
        maybeSingle: async () => ({
          data: table === 'user_profiles'
            ? { id: 'member-1', full_name: 'Member', role: 'member', account_status: 'aktif' }
            : null,
          error: null,
        }),
        then(resolve, reject) {
          queries.push({ table, filters: this.filters });
          const result = (rows[table] || []).filter((row) => this.filters.every(([column, value]) => row[column] === value));
          return Promise.resolve({ data: result, error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };

  const result = await createDataAccess(() => client).getMemberDashboard();

  assert.equal(result.error, null);
  assert.deepEqual(result.data.transactions.map((transaction) => transaction.kode_transaksi), ['MEM-1']);
  assert.ok(queries.some(({ table, filters }) => table === 'sales'
    && filters.some(([column, value]) => column === 'member_id' && value === 'member-1')));
});

function createProofClient({ userId = 'member-id', role = 'member', accountStatus = 'aktif', storageResults = {} } = {}) {
  const calls = [];
  const client = {
    auth: {
      getUser: async () => ({
        data: { user: userId ? { id: userId } : null },
        error: null,
      }),
    },
    from(table) {
      assert.equal(table, 'user_profiles');
      return {
        select(columns) {
          calls.push({ type: 'select', columns });
          return this;
        },
        eq(column, value) {
          calls.push({ type: 'eq', column, value });
          return this;
        },
        maybeSingle: async () => ({
          data: userId ? { id: userId, role, account_status: accountStatus } : null,
          error: null,
        }),
      };
    },
    storage: {
      from(bucket) {
        calls.push({ type: 'bucket', bucket });
        return {
          upload(path, file, options) {
            calls.push({ type: 'upload', path, file, options });
            return Promise.resolve(storageResults.upload || { data: { path }, error: null });
          },
          createSignedUrl(path, expiresIn) {
            calls.push({ type: 'signed-url', path, expiresIn });
            return Promise.resolve(storageResults.signedUrl || { data: { signedUrl: 'https://storage.example.test/signed' }, error: null });
          },
          remove(paths) {
            calls.push({ type: 'remove', paths });
            return Promise.resolve(storageResults.remove || { data: [], error: null });
          },
        };
      },
    },
  };
  return { client, calls };
}

test('payment proofs use generated member-owned paths and accept only allowed files under 5 MB', async () => {
  const { client, calls } = createProofClient();
  const data = createDataAccess(
    () => client,
    undefined,
    undefined,
    () => ({ randomUUID: () => 'generated-uuid' }),
  );
  const file = { name: 'untrusted-name.pdf', type: 'image/png', size: 1024 };

  const result = await data.uploadPaymentProof(file);

  assert.deepEqual(result, { data: { path: 'member-id/generated-uuid.png' }, error: null });
  assert.ok(calls.some((call) => call.type === 'upload'
    && call.path === 'member-id/generated-uuid.png'
    && call.file === file
    && call.options.contentType === 'image/png'
    && call.options.upsert === false));
  assert.ok(!calls.some((call) => call.path?.includes('untrusted-name')));

  for (const invalidFile of [
    { type: 'image/gif', size: 100 },
    { type: 'application/pdf', size: 5 * 1024 * 1024 + 1 },
  ]) {
    const invalid = await data.uploadPaymentProof(invalidFile);
    assert.equal(invalid.data, null);
    assert.match(invalid.error.message, /format|ukuran|5 MB/i);
  }
  assert.equal(calls.filter((call) => call.type === 'upload').length, 1);
});

test('payment proof access creates short-lived signed URLs only for the owner or staff', async () => {
  const { client, calls } = createProofClient();
  const data = createDataAccess(() => client);

  const owned = await data.createPaymentProofUrl('member-id/proof.jpg');
  assert.deepEqual(owned, { data: { url: 'https://storage.example.test/signed' }, error: null });
  assert.ok(calls.some((call) => call.type === 'signed-url' && call.expiresIn <= 300));

  const signedCalls = calls.filter((call) => call.type === 'signed-url').length;
  const foreign = await data.createPaymentProofUrl('another-member/proof.jpg');
  assert.equal(foreign.data, null);
  assert.match(foreign.error.message, /akses|izin|proof/i);
  assert.equal(calls.filter((call) => call.type === 'signed-url').length, signedCalls);

  const staffClient = createProofClient({ role: 'kasir' });
  const staffResult = await createDataAccess(() => staffClient.client)
    .createPaymentProofUrl('another-member/proof.jpg');
  assert.equal(staffResult.error, null);
  assert.ok(staffClient.calls.some((call) => call.type === 'signed-url'));

  const anonymousClient = createProofClient({ userId: null });
  const anonymous = await createDataAccess(() => anonymousClient.client)
    .createPaymentProofUrl('member-id/proof.jpg');
  assert.equal(anonymous.data, null);
  assert.ok(anonymous.error);
  assert.equal(anonymousClient.calls.some((call) => call.type === 'signed-url'), false);
});

test('payment proof upload and storage deletion errors are returned explicitly', async () => {
  const uploadFailure = new Error('upload unavailable');
  const failedUploadClient = createProofClient({ storageResults: { upload: { data: null, error: uploadFailure } } });
  const failedUpload = await createDataAccess(
    () => failedUploadClient.client,
    undefined,
    undefined,
    () => ({ randomUUID: () => 'generated-uuid' }),
  ).uploadPaymentProof({ type: 'image/jpeg', size: 10 });
  assert.deepEqual(failedUpload, { data: null, error: uploadFailure });

  const deletionFailure = new Error('storage delete unavailable');
  const failedRemovalClient = createProofClient({ storageResults: { remove: { data: null, error: deletionFailure } } });
  const failedRemoval = await createDataAccess(() => failedRemovalClient.client)
    .removePaymentProof('member-id/proof.jpg');
  assert.deepEqual(failedRemoval, { data: null, error: deletionFailure });
});

test('attendance scan RPC derives the action server-side and preserves RPC errors', async () => {
  const calls = [];
  const failure = new Error('Identitas absensi tidak aktif.');
  const client = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      return calls.length === 1
        ? { data: { action: 'check_in', record_id: 'member-id' }, error: null }
        : { data: null, error: failure };
    },
  };
  const data = createDataAccess(() => client);

  const scan = await data.scanAttendance({
    category: 'member',
    recordId: 'member-id',
    attendanceType: 'pt',
    action: 'check_out',
    actorId: 'forged-actor-id',
  });
  assert.deepEqual(scan, { data: { action: 'check_in', record_id: 'member-id' }, error: null });
  assert.deepEqual(calls[0], {
    name: 'scan_attendance',
    args: { p_category: 'member', p_record_id: 'member-id', p_attendance_type: 'pt' },
  });

  const failed = await data.scanAttendance({ category: 'pegawai', recordId: 'employee-id' });
  assert.deepEqual(calls[1], {
    name: 'scan_attendance',
    args: { p_category: 'pegawai', p_record_id: 'employee-id', p_attendance_type: 'gym' },
  });
  assert.deepEqual(failed, { data: null, error: failure });
});
