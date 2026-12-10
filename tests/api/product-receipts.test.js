const assert = require('node:assert/strict');
const test = require('node:test');
const { createProductReceiptOperation } = require('../../api/_shared/product-receipts.js');

const actorId = '00000000-0000-0000-0000-000000000001';
const saleId = '00000000-0000-0000-0000-000000000010';
const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'public-test-key',
  SUPABASE_SECRET_KEY: 'server-only-test-key',
  RESEND_API_KEY: 'server-only-resend-key',
  RECEIPT_EMAIL_FROM: 'Gym Receipts <receipts@example.test>',
};

function createFixture({
  role = 'kasir',
  accountStatus = 'aktif',
  token = 'valid-token',
  sale = {},
  items = [{ product_name: 'Protein Shake', unit_price: 45000, quantity: 2, subtotal: 90000 }],
  providerResponse = { ok: true, status: 200 },
  providerError = null,
  configuration = env,
  saleReadError = null,
  itemReadError = null,
  updateError = null,
  fetchImpl,
} = {}) {
  const calls = { keys: [], fetches: [], updates: [], reads: [] };
  const storedSale = {
    id: saleId,
    code: 'SALE-20261207-AB12CD34',
    member_id: null,
    guest_name: 'Guest Name',
    guest_email: 'guest@example.test',
    payment_method: 'qris',
    total_amount: 90000,
    status: 'Selesai',
    receipt_email_status: 'not_sent',
    ...sale,
  };
  const authClient = {
    auth: {
      getUser: async (value) => (value === token
        ? { data: { user: { id: actorId } }, error: null }
        : { data: { user: null }, error: new Error('Invalid JWT') }),
    },
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: async () => ({
                  data: { id: actorId, role, account_status: accountStatus },
                  error: null,
                }),
              };
            },
          };
        },
      };
    },
  };
  const adminClient = {
    from(table) {
      const query = {
        select(columns) {
          calls.reads.push({ table, columns });
          return this;
        },
        update(values) {
          calls.updates.push({ table, values });
          return this;
        },
        eq() { return this; },
        order() { return this; },
        maybeSingle: async () => ({ data: storedSale, error: saleReadError }),
        then(resolve, reject) {
          const result = table === 'sale_items'
            ? { data: items, error: itemReadError }
            : { data: null, error: updateError };
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const createClient = (_url, key, options) => {
    calls.keys.push({ key, options });
    return key === configuration.SUPABASE_PUBLISHABLE_KEY ? authClient : adminClient;
  };
  const fakeFetchImpl = fetchImpl || (async () => {
    if (providerError) throw providerError;
    return providerResponse;
  });
  const trackedFetchImpl = async (...args) => {
    calls.fetches.push(args);
    return fakeFetchImpl(...args);
  };
  const operation = createProductReceiptOperation({ createClient, env: configuration, fetchImpl: trackedFetchImpl });
  return { calls, operation, storedSale };
}

function request(body, token = 'valid-token') {
  return {
    method: 'POST',
    headers: new Headers(token ? { authorization: `Bearer ${token}` } : {}),
    json: async () => body,
  };
}

test('requires a valid active cashier or Super Admin bearer session', async () => {
  for (const [req, options] of [
    [request({ saleId }, null), {}],
    [request({ saleId }, 'invalid-token'), {}],
    [request({ saleId }), { role: 'member' }],
    [request({ saleId }), { accountStatus: 'nonaktif' }],
  ]) {
    const fixture = createFixture(options);
    const result = await fixture.operation(req);
    assert.ok([401, 403].includes(result.status));
    assert.equal(fixture.calls.fetches.length, 0);
    assert.equal(fixture.calls.keys.some(({ key }) => key === env.SUPABASE_SECRET_KEY), false);
  }
});

test('rejects missing Resend configuration without calling the provider', async () => {
  for (const configuration of [
    { ...env, RESEND_API_KEY: '' },
    { ...env, RECEIPT_EMAIL_FROM: '' },
  ]) {
    const fixture = createFixture({ configuration });
    const result = await fixture.operation(request({ saleId }));

    assert.equal(result.status, 500);
    assert.match(result.body.error, /Resend/i);
    assert.equal(fixture.calls.fetches.length, 0);
  }
});

test('accepts a sale ID only and validates its UUID format', async () => {
  const fixture = createFixture();
  const malformed = await fixture.operation(request({ saleId: 'not-a-uuid' }));
  const extraRecipient = await fixture.operation(request({ saleId, email: 'attacker@example.test' }));

  assert.equal(malformed.status, 400);
  assert.equal(extraRecipient.status, 400);
  assert.equal(fixture.calls.fetches.length, 0);
});

test('rejects non-guest, unapproved, or incomplete sales without sending', async () => {
  for (const sale of [
    { member_id: actorId },
    { status: 'menunggu' },
    { guest_email: null },
  ]) {
    const fixture = createFixture({ sale });
    const result = await fixture.operation(request({ saleId }));

    assert.notEqual(result.status, 200);
    assert.equal(fixture.calls.fetches.length, 0);
  }
});

test('sends a receipt using only stored guest and item details, then records sent state', async () => {
  const fixture = createFixture();
  const result = await fixture.operation(request({ saleId }));

  assert.deepEqual(result, { status: 200, body: { data: { status: 'sent' } } });
  assert.equal(fixture.calls.fetches.length, 1);
  const [url, options] = fixture.calls.fetches[0];
  assert.equal(url, 'https://api.resend.com/emails');
  assert.equal(options.headers.Authorization, `Bearer ${env.RESEND_API_KEY}`);
  assert.equal(options.headers['Idempotency-Key'], `guest-product-receipt-${saleId}`);
  const email = JSON.parse(options.body);
  assert.equal(email.from, env.RECEIPT_EMAIL_FROM);
  assert.deepEqual(email.to, ['guest@example.test']);
  assert.match(email.subject, /SALE-20261207-AB12CD34/);
  assert.match(email.html, /Guest Name/);
  assert.match(email.html, /Protein Shake/);
  assert.equal(fixture.calls.updates.at(-1).values.receipt_email_status, 'sent');
  assert.deepEqual(fixture.calls.updates.at(-1).values, { receipt_email_status: 'sent' });
  assert.equal(fixture.storedSale.status, 'Selesai');
  assert.equal(fixture.calls.keys.some(({ key }) => key === env.SUPABASE_SECRET_KEY), true);
});

test('escapes guest and product names before rendering HTML', async () => {
  const fixture = createFixture({
    sale: { guest_name: '<img src=x onerror=alert(1)>' },
    items: [{ product_name: '<script>alert(1)</script>', unit_price: 1000, quantity: 1, subtotal: 1000 }],
  });
  const result = await fixture.operation(request({ saleId }));
  const email = JSON.parse(fixture.calls.fetches[0][1].body);

  assert.equal(result.status, 200);
  assert.doesNotMatch(email.html, /<img|<script>/);
  assert.match(email.html, /&lt;img/);
  assert.match(email.html, /&lt;script&gt;/);
});

test('provider rejection and timeout persist failed state without changing the sale', async () => {
  for (const options of [
    { providerResponse: { ok: false, status: 503 } },
    { providerError: Object.assign(new Error('The request timed out.'), { name: 'TimeoutError' }) },
  ]) {
    const fixture = createFixture(options);
    const result = await fixture.operation(request({ saleId }));

    assert.equal(result.status, 502);
    assert.match(result.body.error, /email|kirim/i);
    assert.equal(fixture.calls.updates.at(-1).values.receipt_email_status, 'failed');
    assert.deepEqual(fixture.calls.updates.at(-1).values, { receipt_email_status: 'failed' });
    assert.equal(fixture.storedSale.status, 'Selesai');
  }
});

test('retry after provider failure uses the same idempotency key', async () => {
  const keys = [];
  let shouldFail = true;
  const fixture = createFixture({
    fetchImpl: async (_url, options) => {
      keys.push(options.headers['Idempotency-Key']);
      if (shouldFail) {
        shouldFail = false;
        return { ok: false, status: 503 };
      }
      return { ok: true, status: 200 };
    },
  });
  const first = await fixture.operation(request({ saleId }));
  fixture.storedSale.receipt_email_status = 'failed';
  const second = await fixture.operation(request({ saleId }));

  assert.equal(first.status, 502);
  assert.deepEqual(second, { status: 200, body: { data: { status: 'sent' } } });
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
});

test('does not send again after the receipt is marked sent', async () => {
  const fixture = createFixture({ sale: { receipt_email_status: 'sent' } });
  const result = await fixture.operation(request({ saleId }));

  assert.deepEqual(result, { status: 200, body: { data: { status: 'sent' } } });
  assert.equal(fixture.calls.fetches.length, 0);
});
