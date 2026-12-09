const { createClient } = require('@supabase/supabase-js');
const { createApiHandler } = require('./_shared/http.js');
const { createAccountOperations } = require('./_shared/account-operations.js');

function createHandler(operations = createAccountOperations({ createClient, env: process.env })) {
  return createApiHandler(operations.importMembers);
}

const handler = createHandler();
module.exports = handler;
module.exports.createHandler = createHandler;
