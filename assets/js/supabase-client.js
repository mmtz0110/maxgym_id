(function (root) {
  function createSupabaseClient(options = {}) {
    const config = options.config || root.MaxGymSupabaseConfig || {};
    const sdk = options.sdk || root.supabase;
    const url = typeof config.url === 'string' ? config.url.trim() : '';
    const publishableKey = typeof config.publishableKey === 'string'
      ? config.publishableKey.trim()
      : '';

    if (!url || !publishableKey) {
      return {
        client: null,
        error: new Error('URL dan publishable key Supabase belum dikonfigurasi.'),
      };
    }
    if (!sdk || typeof sdk.createClient !== 'function') {
      return {
        client: null,
        error: new Error('SDK Supabase tidak dapat dimuat. Periksa koneksi CDN lalu muat ulang halaman.'),
      };
    }

    try {
      return {
        client: sdk.createClient(url, publishableKey, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true,
          },
        }),
        error: null,
      };
    } catch (error) {
      return {
        client: null,
        error: new Error(`Klien Supabase gagal dibuat: ${error.message}`),
      };
    }
  }

  const api = { createSupabaseClient };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  const initialized = createSupabaseClient();
  root.maxGymSupabase = initialized.client;
  root.maxGymSupabaseError = initialized.error;
})(globalThis);
