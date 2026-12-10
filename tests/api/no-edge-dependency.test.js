const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '../..');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

test('browser data access has no Supabase Edge Function transport', () => {
  assert.doesNotMatch(read('assets/js/data-access.js'), /\bfunctions\.invoke\b|invokeFunction\s*\(/);
});

test('setup documentation uses Vercel API instructions instead of Edge deployment', () => {
  const docs = ['README.md', 'instruction.md', 'orchestrator.md'].map(read).join('\n');
  assert.match(docs, /npx vercel dev/);
  assert.doesNotMatch(docs, /supabase functions deploy|deploy Edge Functions|Edge Functions or RPC/i);
});

test('local Edge runtime and its environment sample are removed while migrations remain', () => {
  assert.equal(fs.existsSync(path.join(root, 'supabase/functions')), false);
  assert.equal(fs.existsSync(path.join(root, 'supabase/.env.example')), false);
  assert.equal(fs.existsSync(path.join(root, 'supabase/migrations')), true);
});

test('Vercel account routes exist for all privileged workflows', () => {
  for (const route of ['create-member.js', 'manage-member.js', 'manage-staff.js']) {
    assert.equal(fs.existsSync(path.join(root, 'api', route)), true, `${route} should exist`);
  }
});
