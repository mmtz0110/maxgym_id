(function (root) {
  const SESSION_ACTIVITY_KEY = 'maxgym:last-visible-session-activity';
  const SESSION_TIMEOUT_MS = 60 * 60 * 1000;
  const HEARTBEAT_INTERVAL_MS = 30 * 1000;

  function isProtectedPage(document) {
    return ['dashboard', 'layanan', 'riwayat', 'profil', 'admin-dashboard']
      .includes(document?.body?.dataset?.page);
  }

  function loginDestination(document) {
    return document?.body?.dataset?.page === 'admin-dashboard'
      ? '/admin/index.html?logout=1'
      : '/index.html';
  }

  function createSessionActivityMonitor(client, options = {}) {
    const document = options.document || root.document;
    const location = options.location || root.location;
    const storage = options.storage || root.localStorage;
    const now = options.now || Date.now;
    const setIntervalFn = options.setInterval
      || (root.setInterval ? root.setInterval.bind(root) : null);
    const clearIntervalFn = options.clearInterval
      || (root.clearInterval ? root.clearInterval.bind(root) : null);

    if (!client?.auth || !document?.addEventListener || !storage
      || !setIntervalFn || !clearIntervalFn) {
      return () => {};
    }

    let activeUserId = null;
    let heartbeatTimer = null;
    let pendingLogout = null;
    let retryAt = 0;
    let stopped = false;
    let authSubscription = null;

    function showError(error) {
      const message = `Logout otomatis gagal: ${error?.message || 'Layanan autentikasi tidak tersedia.'}`;
      let notice = document.querySelector?.('[data-session-activity-error]');
      if (!notice) {
        notice = document.createElement?.('p');
        if (notice) {
          notice.dataset.sessionActivityError = '';
          notice.className = 'form-message alert alert-danger';
          notice.setAttribute('role', 'alert');
          document.body?.prepend?.(notice);
          if (!document.body?.prepend) document.body?.appendChild?.(notice);
        }
      }
      if (notice) notice.textContent = message;
      else root.console?.error(message);
    }

    function readActivity() {
      const value = storage.getItem(SESSION_ACTIVITY_KEY);
      if (!value) return null;
      const activity = JSON.parse(value);
      if (typeof activity?.userId !== 'string' || !Number.isFinite(activity.lastVisibleAt)) return null;
      return activity;
    }

    function writeActivity(userId, timestamp = now()) {
      storage.setItem(SESSION_ACTIVITY_KEY, JSON.stringify({
        userId,
        lastVisibleAt: timestamp,
      }));
    }

    function clearActivityFor(userId) {
      const activity = readActivity();
      if (activity?.userId === userId) storage.removeItem(SESSION_ACTIVITY_KEY);
    }

    function stopHeartbeat() {
      if (heartbeatTimer === null) return;
      clearIntervalFn(heartbeatTimer);
      heartbeatTimer = null;
    }

    function redirectToLogin() {
      if (isProtectedPage(document)) location?.replace?.(loginDestination(document));
    }

    function finishLogout(userId) {
      if (activeUserId !== userId) return;
      stopHeartbeat();
      clearActivityFor(userId);
      activeUserId = null;
      redirectToLogin();
    }

    async function signOutExpiredSession(userId) {
      if (stopped || activeUserId !== userId || pendingLogout || now() < retryAt) return;
      pendingLogout = userId;
      try {
        const result = await client.auth.signOut();
        if (result?.error) {
          retryAt = now() + HEARTBEAT_INTERVAL_MS;
          showError(result.error);
          return;
        }
        finishLogout(userId);
      } catch (error) {
        retryAt = now() + HEARTBEAT_INTERVAL_MS;
        showError(error);
      } finally {
        pendingLogout = null;
      }
    }

    async function checkSessionAge(userId) {
      if (stopped || activeUserId !== userId) return;
      try {
        const activity = readActivity();
        if (!activity || activity.userId !== userId) {
          writeActivity(userId);
          return;
        }
        if (now() - activity.lastVisibleAt >= SESSION_TIMEOUT_MS) {
          await signOutExpiredSession(userId);
          return;
        }
        if (document.visibilityState === 'visible') writeActivity(userId);
      } catch (error) {
        showError(error);
      }
    }

    function startHeartbeat(userId) {
      if (heartbeatTimer !== null) return;
      heartbeatTimer = setIntervalFn(() => checkSessionAge(userId), HEARTBEAT_INTERVAL_MS);
    }

    function activateSession(session, isNewSignIn = false) {
      const userId = session?.user?.id;
      if (!userId || stopped) return;
      activeUserId = userId;

      if (isNewSignIn) {
        try {
          writeActivity(userId);
        } catch (error) {
          showError(error);
        }
      } else {
        void checkSessionAge(userId);
      }
      startHeartbeat(userId);
    }

    function handleAuthChange(event, session) {
      if (event === 'SIGNED_OUT') {
        if (activeUserId) finishLogout(activeUserId);
        return;
      }
      if (event === 'SIGNED_IN' && session?.user?.id) {
        activateSession(session, true);
      } else if (event === 'TOKEN_REFRESHED' && session?.user?.id) {
        activateSession(session);
      }
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible' && activeUserId) {
        void checkSessionAge(activeUserId);
      }
    }

    async function handlePageShow(event) {
      if (!event?.persisted || !isProtectedPage(document)) return;
      try {
        const result = await client.auth.getSession();
        if (result?.error) {
          showError(result.error);
          return;
        }
        const session = result?.data?.session;
        if (!session?.user?.id) {
          stopHeartbeat();
          if (activeUserId) clearActivityFor(activeUserId);
          activeUserId = null;
          redirectToLogin();
          return;
        }
        activateSession(session);
      } catch (error) {
        showError(error);
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('pageshow', handlePageShow);
    if (typeof client.auth.onAuthStateChange === 'function') {
      const subscription = client.auth.onAuthStateChange(handleAuthChange);
      authSubscription = subscription?.data?.subscription || subscription?.subscription || null;
    }

    Promise.resolve()
      .then(() => client.auth.getSession())
      .then((result) => {
        if (result?.error) {
          showError(result.error);
          return;
        }
        activateSession(result?.data?.session);
      })
      .catch(showError);

    return function stop() {
      if (stopped) return;
      stopped = true;
      stopHeartbeat();
      document.removeEventListener?.('visibilitychange', handleVisibilityChange);
      document.removeEventListener?.('pageshow', handlePageShow);
      authSubscription?.unsubscribe?.();
    };
  }

  const api = {
    start(client, options) {
      return createSessionActivityMonitor(client, options);
    },
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { MaxGymSessionActivity: api };
  }
  root.MaxGymSessionActivity = api;

  if (root.document && root.maxGymSupabase) {
    root.MaxGymSessionActivity.start(root.maxGymSupabase);
  }
})(globalThis);
