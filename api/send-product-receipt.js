const { createClient } = require('@supabase/supabase-js');
const { createApiHandler } = require('./_shared/http.js');
const { createProductReceiptOperation } = require('./_shared/product-receipts.js');

function createHandler(operation = createProductReceiptOperation({
  createClient,
  env: process.env,
  fetchImpl: globalThis.fetch,
})) {
  const sendProductReceipt = typeof operation === 'function'
    ? operation
    : operation.sendProductReceipt;
  return createApiHandler(sendProductReceipt);
}

const handler = createHandler();
module.exports = handler;
module.exports.createHandler = createHandler;
