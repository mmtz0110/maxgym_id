const assert = require('node:assert/strict');
const test = require('node:test');
const app = require('../assets/js/app.js');
const { createDataAccess } = require('../assets/js/data-access.js');

test('default initialization does not seed local demo records', () => {
  const writes = [];
  const storage = {
    setItem(key, value) { writes.push([key, value]); },
  };

  app.initializeStore(storage);

  assert.deepEqual(writes, []);
});

test('admin workspace fails explicitly when Supabase is unavailable', async () => {
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('admin data must not read localStorage'); },
  });

  try {
    const data = createDataAccess(() => null, () => new Error('Supabase unavailable'));
    const result = await data.getAdminWorkspace();
    assert.equal(result.data, null);
    assert.match(result.error.message, /Supabase unavailable/);
  } finally {
    if (storageDescriptor) Object.defineProperty(globalThis, 'localStorage', storageDescriptor);
    else delete globalThis.localStorage;
  }
});

test('attendance and cashier checkout use server-side Supabase operations', async () => {
  const calls = [];
  const client = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: 'operation-id', error: null };
    },
  };
  const data = createDataAccess(() => client);

  const attendance = await data.recordAttendance({
    category: 'member',
    recordId: 'member-id',
    action: 'check_in',
    attendanceType: 'gym',
    timestamp: '2000-01-01T00:00:00Z',
    actorId: 'untrusted-actor-id',
  });
  const checkout = await data.checkoutProductSale({
    items: [{ productId: 'product-id', quantity: 2, price: 1 }],
    memberId: 'member-id',
    paymentMethod: 'tunai',
    totalAmount: 2,
    cashierId: 'untrusted-cashier-id',
  });

  assert.equal(attendance.error, null);
  assert.equal(checkout.error, null);
  assert.deepEqual(calls, [
    {
      name: 'record_attendance',
      args: {
        p_category: 'member',
        p_record_id: 'member-id',
        p_action: 'check_in',
        p_attendance_type: 'gym',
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
