const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const test = require('node:test');

const routes = [
  {
    name: 'create-member',
    path: '../../api/create-member.js',
    operationName: 'createMember',
  },
  {
    name: 'manage-member',
    path: '../../api/manage-member.js',
    operationName: 'manageMember',
  },
  {
    name: 'import-members',
    path: '../../api/import-members.js',
    operationName: 'importMembers',
  },
  {
    name: 'manage-staff',
    path: '../../api/manage-staff.js',
    operationName: 'manageStaff',
  },
  {
    name: 'send-product-receipt',
    path: '../../api/send-product-receipt.js',
    operationName: 'sendProductReceipt',
  },
];

function createResponse() {
  return {
    headers: {},
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(value) { this.body = value; },
  };
}

for (const route of routes) {
  test(`${route.name} dispatches parsed POST bodies to its account operation`, async () => {
    const module = require(route.path);
    const calls = [];
    const operation = async (request) => {
      calls.push({
        method: request.method,
        authorization: request.headers.get('authorization'),
        body: await request.json(),
      });
      return { status: 201, body: { data: { created: route.name } } };
    };
    const handler = module.createHandler({ [route.operationName]: operation });
    const response = createResponse();
    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer test-token' },
      body: { email: `${route.name}@example.test` },
    }, response);

    assert.equal(response.statusCode, 201);
    assert.equal(response.headers['content-type'], 'application/json; charset=utf-8');
    assert.deepEqual(JSON.parse(response.body), { data: { created: route.name } });
    assert.deepEqual(calls, [{
      method: 'POST',
      authorization: 'Bearer test-token',
      body: { email: `${route.name}@example.test` },
    }]);
  });
}

test('unsupported methods return 405 without calling the operation', async () => {
  const module = require('../../api/create-member.js');
  let called = false;
  const handler = module.createHandler({
    createMember: async () => {
      called = true;
      return { status: 201, body: {} };
    },
  });
  const response = createResponse();
  await handler({ method: 'GET', headers: {}, body: {} }, response);

  assert.equal(response.statusCode, 405);
  assert.equal(called, false);
  assert.deepEqual(JSON.parse(response.body), { error: 'Metode request tidak didukung.' });
});

test('malformed raw JSON returns 400 and does not call the operation', async () => {
  const module = require('../../api/manage-member.js');
  let called = false;
  const handler = module.createHandler({
    manageMember: async () => {
      called = true;
      return { status: 200, body: {} };
    },
  });
  const response = createResponse();
  const request = Object.assign(Readable.from(['{"member_id":']), {
    method: 'POST',
    headers: {},
  });
  await handler(request, response);

  assert.equal(response.statusCode, 400);
  assert.equal(called, false);
  assert.deepEqual(JSON.parse(response.body), { error: 'Format JSON tidak valid.' });
});

test('API operation errors preserve their status and message', async () => {
  const module = require('../../api/manage-staff.js');
  const handler = module.createHandler({
    manageStaff: async () => ({ status: 409, body: { error: 'Email sudah terdaftar.' } }),
  });
  const response = createResponse();
  await handler({ method: 'POST', headers: {}, body: {} }, response);

  assert.equal(response.statusCode, 409);
  assert.deepEqual(JSON.parse(response.body), { error: 'Email sudah terdaftar.' });
});
