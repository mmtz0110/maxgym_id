const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '../..');

function readEnvFile(relativePath) {
  const contents = fs.readFileSync(path.join(root, relativePath), 'utf8');
  return Object.fromEntries(contents
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const separator = line.indexOf('=');
      return [line.slice(0, separator), line.slice(separator + 1)];
    }));
}

function isPlaceholder(value) {
  return /^replace_with_[a-z_]+$/.test(value);
}

test('root server environment example contains only documented placeholder values', () => {
  const examplePath = path.join(root, '.env.example');
  assert.ok(fs.existsSync(examplePath), 'root .env.example should exist');

  const values = readEnvFile('.env.example');
  assert.deepEqual(Object.keys(values).sort(), [
    'RECEIPT_EMAIL_FROM',
    'RESEND_API_KEY',
    'SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_SECRET_KEY',
    'SUPABASE_URL',
  ]);
  assert.ok(isPlaceholder(values.RECEIPT_EMAIL_FROM), 'receipt sender example should be a placeholder');
  assert.ok(isPlaceholder(values.RESEND_API_KEY), 'Resend API key example should be a placeholder');
  assert.ok(isPlaceholder(values.SUPABASE_PUBLISHABLE_KEY), 'publishable key example should be a placeholder');
  assert.ok(isPlaceholder(values.SUPABASE_SECRET_KEY), 'server secret example should be a placeholder');
});

test('legacy Supabase CLI environment example is removed', () => {
  assert.equal(fs.existsSync(path.join(root, 'supabase/.env.example')), false);
});

test('root local environment file is ignored by Git', () => {
  const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  assert.match(gitignore, /^\/?\.env\.local\/?$/m);
});

test('server uses the Supabase JS package directly', () => {
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(packageJson.dependencies?.['@supabase/supabase-js'], 'Supabase JS should be a direct dependency');
});

test('browser Supabase config contains no server secret', () => {
  const config = fs.readFileSync(path.join(root, 'assets/js/supabase-config.js'), 'utf8');
  assert.equal(
    /SUPABASE_SECRET_KEY|SERVICE_ROLE_KEY|service_role|sb_secret_|RESEND_API_KEY|RECEIPT_EMAIL_FROM/i.test(config),
    false,
  );
});
