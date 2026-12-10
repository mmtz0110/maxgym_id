const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { MaxGymSessionActivity } = require('../assets/js/session-activity.js');

const storageKey = 'maxgym:last-visible-session-activity';

class MemoryStorage {
  constructor(initial = {}) {
    this.values = new Map(Object.entries(initial));
  }

  getItem(key) {
    return this.values.get(key) ?? null;
  }

  setItem(key, value) {
    this.values.set(key, String(value));
  }

  removeItem(key) {
    this.values.delete(key);
  }
}

function createClock(now = 1_000) {
  let time = now;
  let nextId = 0;
  const intervals = new Map();

  return {
    now: () => time,
    setInterval(callback, delay) {
      const id = ++nextId;
      intervals.set(id, { callback, delay, nextAt: time + delay });
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
    async advance(duration) {
      const endAt = time + duration;
      while (true) {
        const due = [...intervals.entries()]
          .filter(([, interval]) => interval.nextAt <= endAt)
          .sort((left, right) => left[1].nextAt - right[1].nextAt)[0];
        if (!due) break;
        const [id, interval] = due;
        time = interval.nextAt;
        interval.nextAt += interval.delay;
        await interval.callback();
        if (!intervals.has(id)) continue;
      }
      time = endAt;
    },
    intervalCount: () => intervals.size,
  };
}

function createDocument({ visibilityState = 'visible', page = 'dashboard' } = {}) {
  const listeners = new Map();
  const appended = [];
  return {
    body: {
      dataset: { page },
      appendChild(element) { appended.push(element); },
      prepend(element) { appended.unshift(element); },
    },
    visibilityState,
    appended,
    addEventListener(name, callback) {
      const callbacks = listeners.get(name) || new Set();
      callbacks.add(callback);
      listeners.set(name, callbacks);
    },
    removeEventListener(name, callback) {
      listeners.get(name)?.delete(callback);
    },
    dispatch(name, event = {}) {
      for (const callback of listeners.get(name) || []) callback(event);
    },
    createElement() {
      return {
        dataset: {},
        setAttribute(name, value) { this[name] = value; },
      };
    },
  };
}

function createFixture({
  userId = 'member-1',
  signedIn = true,
  page = 'dashboard',
  visibilityState = 'visible',
  storage = new MemoryStorage(),
  clock = createClock(),
  signOutError = null,
} = {}) {
  let signOutCalls = 0;
  let currentSession = signedIn ? { user: { id: userId } } : null;
  const authListeners = new Set();
  const document = createDocument({ visibilityState, page });
  const location = {
    pathname: page === 'admin-dashboard' ? '/admin/dashboard.html' : '/dashboard.html',
    replaced: null,
    replace(url) { this.replaced = url; },
  };
  const client = {
    auth: {
      getSession: async () => ({
        data: { session: currentSession },
        error: null,
      }),
      onAuthStateChange(callback) {
        authListeners.add(callback);
        return { data: { subscription: { unsubscribe: () => authListeners.delete(callback) } } };
      },
      async signOut() {
        signOutCalls += 1;
        if (signOutError) return { error: signOutError };
        for (const listener of authListeners) listener('SIGNED_OUT', null);
        return { error: null };
      },
    },
  };
  const stop = MaxGymSessionActivity.start(client, {
    document,
    location,
    storage,
    now: clock.now,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
  });
  return {
    client,
    clock,
    document,
    location,
    stop,
    storage,
    signOutCalls: () => signOutCalls,
    emitAuth(event, session) {
      for (const listener of authListeners) listener(event, session);
    },
    setSession(session) {
      currentSession = session;
    },
  };
}

function readActivity(storage) {
  return JSON.parse(storage.getItem(storageKey));
}

async function settleInitialSession() {
  await new Promise((resolve) => setImmediate(resolve));
}

test('visible tab heartbeat prevents idle logout', async () => {
  const fixture = createFixture();
  await settleInitialSession();

  await fixture.clock.advance(60 * 60 * 1000 + 1);

  assert.equal(fixture.signOutCalls(), 0);
  assert.ok(fixture.clock.now() - readActivity(fixture.storage).lastVisibleAt <= 30_000);
  fixture.stop();
});

test('background tab remains signed in while another app tab is visible', async () => {
  const storage = new MemoryStorage();
  const clock = createClock();
  const background = createFixture({ storage, clock, visibilityState: 'hidden' });
  const foreground = createFixture({ storage, clock });
  await settleInitialSession();

  await clock.advance(60 * 60 * 1000 + 1);

  assert.equal(background.signOutCalls(), 0);
  assert.equal(foreground.signOutCalls(), 0);
  background.stop();
  foreground.stop();
});

test('background tab can return after an hour while another visible tab kept the session alive', async () => {
  const storage = new MemoryStorage();
  const clock = createClock();
  const foreground = createFixture({ storage, clock });
  const background = createFixture({ storage, clock, visibilityState: 'hidden' });
  await settleInitialSession();

  await clock.advance(60 * 60 * 1000 + 1);
  background.document.visibilityState = 'visible';
  background.document.dispatch('visibilitychange');

  assert.equal(background.signOutCalls(), 0);
  assert.ok(clock.now() - readActivity(storage).lastVisibleAt <= 30_000);
  background.stop();
  foreground.stop();
});

test('expires after all app tabs are hidden for one hour', async () => {
  const fixture = createFixture();
  await settleInitialSession();
  await fixture.clock.advance(30_000);
  fixture.document.visibilityState = 'hidden';
  fixture.document.dispatch('visibilitychange');

  await fixture.clock.advance(60 * 60 * 1000 - 1);
  assert.equal(fixture.signOutCalls(), 0);

  await fixture.clock.advance(1);
  assert.equal(fixture.signOutCalls(), 1);
  assert.equal(fixture.location.replaced, '/index.html');
  fixture.stop();
});

test('checks a persisted session when the app reopens', async () => {
  const storage = new MemoryStorage({
    [storageKey]: JSON.stringify({ userId: 'staff-1', lastVisibleAt: 1_000 }),
  });
  const clock = createClock(1_000 + 60 * 60 * 1000);
  const fixture = createFixture({
    userId: 'staff-1',
    page: 'admin-dashboard',
    storage,
    clock,
  });

  await settleInitialSession();

  assert.equal(fixture.signOutCalls(), 1);
  assert.equal(fixture.location.replaced, '/admin/index.html?logout=1');
  fixture.stop();
});

test('resets activity for a newly signed-in user', async () => {
  const storage = new MemoryStorage({
    [storageKey]: JSON.stringify({ userId: 'old-user', lastVisibleAt: 1_000 }),
  });
  const clock = createClock(1_000 + 2 * 60 * 60 * 1000);
  const fixture = createFixture({ signedIn: false, storage, clock });
  await settleInitialSession();

  fixture.emitAuth('SIGNED_IN', { user: { id: 'new-user' } });

  assert.deepEqual(readActivity(storage), {
    userId: 'new-user',
    lastVisibleAt: clock.now(),
  });
  assert.equal(fixture.signOutCalls(), 0);
  fixture.stop();
});

test('does not start without a session', async () => {
  const fixture = createFixture({ signedIn: false });
  await settleInitialSession();

  await fixture.clock.advance(2 * 60 * 60 * 1000);

  assert.equal(fixture.clock.intervalCount(), 0);
  assert.equal(fixture.signOutCalls(), 0);
  fixture.stop();
});

test('reports sign-out errors without claiming logout', async () => {
  const fixture = createFixture({ signOutError: new Error('Auth unavailable') });
  await settleInitialSession();
  fixture.document.visibilityState = 'hidden';
  fixture.document.dispatch('visibilitychange');

  await fixture.clock.advance(60 * 60 * 1000);

  assert.equal(fixture.signOutCalls(), 1);
  assert.equal(fixture.location.replaced, null);
  assert.match(fixture.document.appended[0].textContent, /Auth unavailable/);
  assert.equal(readActivity(fixture.storage).userId, 'member-1');
  fixture.stop();
});

test('back navigation revalidates a restored protected page after logout', async () => {
  const fixture = createFixture();
  await settleInitialSession();
  fixture.setSession(null);
  fixture.document.dispatch('pageshow', { persisted: true });
  await settleInitialSession();

  assert.equal(fixture.location.replaced, '/index.html');
  fixture.stop();
});

test('back navigation after admin logout shows logout status', async () => {
  const fixture = createFixture({ page: 'admin-dashboard' });
  await settleInitialSession();
  fixture.setSession(null);
  fixture.document.dispatch('pageshow', { persisted: true });
  await settleInitialSession();

  assert.equal(fixture.location.replaced, '/admin/index.html?logout=1');
  fixture.stop();
});

test('all application pages load the activity monitor after Supabase', () => {
  const pages = [
    'index.html',
    'dashboard.html',
    'layanan.html',
    'profil.html',
    'riwayat.html',
    'produk.html',
    'admin/index.html',
    'admin/dashboard.html',
  ];

  for (const page of pages) {
    const html = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
    const supabaseIndex = html.indexOf('supabase-client.js');
    const activityIndex = html.indexOf('session-activity.js');
    const appIndex = html.indexOf('assets/js/app.js');
    assert.ok(supabaseIndex >= 0, `${page} loads the Supabase client`);
    assert.ok(activityIndex > supabaseIndex, `${page} loads the monitor after Supabase`);
    assert.ok(appIndex > activityIndex, `${page} loads app code after the monitor`);
  }
});
