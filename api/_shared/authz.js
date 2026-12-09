function jsonResult(status, body) {
  return { status, body };
}

function getHeader(request, name) {
  if (typeof request.headers?.get === 'function') return request.headers.get(name) || '';
  const headers = request.headers || {};
  return headers[name] || headers[name.toLowerCase()] || '';
}

async function authorizeAdmin(request, dependencies, allowedRoles) {
  const authorization = getHeader(request, 'authorization');
  const tokenMatch = authorization.match(/^Bearer\s+(\S+)$/i);
  if (!tokenMatch) {
    return { error: jsonResult(401, { error: 'Sesi login diperlukan.' }) };
  }

  const { createClient, env } = dependencies;
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY || !env.SUPABASE_SECRET_KEY) {
    return { error: jsonResult(500, { error: 'Konfigurasi Supabase server belum lengkap.' }) };
  }

  const authOptions = {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${tokenMatch[1]}` } },
  };
  let userClient;
  let authResult;
  try {
    userClient = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, authOptions);
    authResult = await userClient.auth.getUser(tokenMatch[1]);
  } catch {
    return { error: jsonResult(502, { error: 'Layanan autentikasi tidak dapat dihubungi.' }) };
  }
  if (authResult.error || !authResult.data?.user?.id) {
    return { error: jsonResult(401, { error: 'Token login tidak valid atau sudah kedaluwarsa.' }) };
  }

  let profileResult;
  try {
    profileResult = await userClient
      .from('user_profiles')
      .select('id, role, account_status')
      .eq('id', authResult.data.user.id)
      .maybeSingle();
  } catch {
    return { error: jsonResult(502, { error: 'Layanan verifikasi profil tidak dapat dihubungi.' }) };
  }
  const { data: profile, error } = profileResult;
  if (error) {
    return { error: jsonResult(500, { error: 'Profil akses tidak dapat diverifikasi.' }) };
  }
  if (!profile || profile.account_status !== 'aktif') {
    return { error: jsonResult(403, { error: 'Akun tidak aktif atau tidak memiliki profil aplikasi.' }) };
  }
  if (!allowedRoles.includes(profile.role)) {
    return { error: jsonResult(403, { error: 'Peran akun tidak diizinkan untuk tindakan ini.' }) };
  }

  let adminClient;
  try {
    adminClient = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  } catch {
    return { error: jsonResult(502, { error: 'Klien administratif Supabase tidak dapat dibuat.' }) };
  }
  return { user: authResult.data.user, profile, adminClient };
}

function isValidEmail(email) {
  return typeof email === 'string'
    && email.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isUuid(value) {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function authErrorResult(error) {
  const message = String(error?.message || '');
  if (error?.code === 'email_exists' || /already registered|already exists/i.test(message)) {
    return jsonResult(409, { error: 'Email sudah terdaftar.' });
  }
  return jsonResult(400, { error: message || 'Permintaan akun tidak dapat diproses.' });
}

async function parseJsonBody(request) {
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return { error: jsonResult(400, { error: 'Isi request harus berupa objek JSON.' }) };
    }
    return { body };
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError) {
      return { error: jsonResult(400, { error: 'Format JSON tidak valid.' }) };
    }
    throw error;
  }
}

module.exports = {
  authErrorResult,
  authorizeAdmin,
  isUuid,
  isValidEmail,
  jsonResult,
  parseJsonBody,
};
