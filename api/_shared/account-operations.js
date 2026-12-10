const {
  authErrorResult,
  authorizeAdmin,
  isUuid,
  isValidEmail,
  jsonResult,
  parseJsonBody,
} = require('./authz.js');

const staffRoles = ['kasir', 'super_admin'];
const accountStatuses = ['Aktif', 'Nonaktif'];

function normalizeText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function isValidCalendarDate(value) {
  const parsedDate = new Date(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(parsedDate.getTime())
    && parsedDate.toISOString().slice(0, 10) === value;
}

function isValidBirthDate(birthDate) {
  const parsedBirthDate = new Date(`${birthDate}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(birthDate)
    && !Number.isNaN(parsedBirthDate.getTime())
    && parsedBirthDate.toISOString().slice(0, 10) === birthDate
    && birthDate <= new Date().toISOString().slice(0, 10);
}

function membershipDurationMonths(startDate, expirationDate) {
  const start = new Date(`${startDate}T00:00:00Z`);
  const expiration = new Date(`${expirationDate}T00:00:00Z`);
  return Math.max(1,
    (expiration.getUTCFullYear() - start.getUTCFullYear()) * 12
    + expiration.getUTCMonth() - start.getUTCMonth());
}

function jakartaDateToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
}

function requestMethodError(request) {
  return request.method && request.method !== 'POST'
    ? jsonResult(405, { error: 'Metode request tidak didukung.' })
    : null;
}

async function getAuthorizedBody(request, dependencies, allowedRoles) {
  const methodError = requestMethodError(request);
  if (methodError) return { error: methodError };

  const authorization = await authorizeAdmin(request, dependencies, allowedRoles);
  if (authorization.error) return { error: authorization.error };

  const parsed = await parseJsonBody(request);
  if (parsed.error) return { error: parsed.error };
  return { adminClient: authorization.adminClient, body: parsed.body };
}

async function createMemberAccount(input, adminClient) {
  const {
    fullName, email, password, phone, birthDate, birthPlace, gender, address,
  } = input;
  let createResult;
  try {
    createResult = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
  } catch {
    return jsonResult(502, { error: 'Layanan pembuatan akun tidak dapat dihubungi.' });
  }
  const { data: created, error: createError } = createResult;
  if (createError) return authErrorResult(createError);
  const userId = created?.user?.id;
  if (!userId) return jsonResult(502, { error: 'Auth tidak mengembalikan ID akun member.' });

  const profile = {
    id: userId,
    full_name: fullName,
    birth_place: birthPlace,
    birth_date: birthDate,
    gender,
    phone,
    email,
    address,
    role: 'member',
    account_status: 'aktif',
  };
  let profileInsertResult;
  try {
    profileInsertResult = await adminClient.from('user_profiles').insert(profile);
  } catch {
    profileInsertResult = { error: new Error('Layanan penyimpanan profil tidak dapat dihubungi.') };
  }
  if (profileInsertResult.error) {
    let rollbackResult;
    try {
      rollbackResult = await adminClient.auth.admin.deleteUser(userId);
    } catch {
      rollbackResult = { error: new Error('Layanan pembatalan akun tidak dapat dihubungi.') };
    }
    if (rollbackResult.error) {
      console.error('Failed to roll back Auth user after member profile insert failure', {
        userId,
        error: rollbackResult.error.message,
      });
      return jsonResult(500, {
        error: 'Profil gagal disimpan dan akun Auth tidak dapat dibatalkan; perlu pemulihan oleh Super Admin.',
        user_id: userId,
      });
    }
    return jsonResult(500, { error: 'Profil member gagal disimpan. Akun Auth telah dibatalkan.' });
  }

  return jsonResult(201, {
    data: { id: userId, full_name: fullName, email, role: 'member', account_status: 'aktif' },
  });
}

async function createMember(request, dependencies) {
  const context = await getAuthorizedBody(request, dependencies, ['kasir', 'super_admin']);
  if (context.error) return context.error;

  const { adminClient, body: input } = context;
  const fullName = normalizeText(input.nama_lengkap || input.full_name);
  const email = normalizeText(input.email).toLowerCase();
  const password = input.password;
  const phone = normalizeText(input.no_telepon || input.phone);
  const birthDate = normalizeText(input.tanggal_lahir || input.birth_date);

  if (!fullName || !email || !phone || !birthDate || typeof password !== 'string') {
    return jsonResult(400, { error: 'Nama, email, tanggal lahir, nomor telepon, dan password wajib diisi.' });
  }
  if (!isValidEmail(email)) return jsonResult(400, { error: 'Format email tidak valid.' });
  if (password.length < 6) return jsonResult(400, { error: 'Password minimal 6 karakter.' });
  if (!isValidBirthDate(birthDate)) {
    return jsonResult(400, { error: 'Tanggal lahir tidak valid.' });
  }

  return createMemberAccount({
    fullName,
    email,
    password,
    phone,
    birthDate,
    birthPlace: normalizeText(input.tempat_lahir || input.birth_place),
    gender: normalizeText(input.jenis_kelamin || input.gender),
    address: normalizeText(input.alamat || input.address),
  }, adminClient);
}

function rowFailure(rowNumber, error) {
  return { rowNumber, status: 'failed', memberId: null, accountType: null, error };
}

function memberRowInput(row) {
  const fullName = normalizeText(row?.nama_lengkap || row?.full_name);
  const phone = normalizeText(row?.no_telepon || row?.phone);
  const birthDate = normalizeText(row?.tanggal_lahir || row?.birth_date);
  const email = normalizeText(row?.email).toLowerCase();
  const password = typeof row?.password === 'string' ? row.password : '';

  if (!fullName || !phone || !birthDate) {
    return { error: 'Nama, tanggal lahir, dan nomor telepon wajib diisi.' };
  }
  if (!isValidBirthDate(birthDate)) return { error: 'Tanggal lahir tidak valid.' };
  const hasEmail = email.length > 0;
  const hasPassword = password.length > 0;
  if (hasEmail !== hasPassword) return { error: 'Email dan password harus diisi bersama.' };
  if (hasEmail && !isValidEmail(email)) return { error: 'Format email tidak valid.' };
  if (hasPassword && password.length < 6) return { error: 'Password minimal 6 karakter.' };

  return {
    value: {
      fullName,
      phone,
      birthDate,
      email: hasEmail ? email : null,
      password: hasPassword ? password : null,
      birthPlace: normalizeText(row.tempat_lahir || row.birth_place),
      gender: normalizeText(row.jenis_kelamin || row.gender),
      address: normalizeText(row.alamat || row.address),
    },
  };
}

async function createOperationalMember(input, adminClient) {
  let result;
  try {
    result = await adminClient.from('members').insert({
      full_name: input.fullName,
      birth_place: input.birthPlace,
      birth_date: input.birthDate,
      gender: input.gender,
      phone: input.phone,
      email: null,
      address: input.address,
      status: 'aktif',
      source: 'import',
    }).select('id').single();
  } catch {
    return { error: 'Member tidak dapat disimpan ke sistem.' };
  }
  if (result.error || !result.data?.id) return { error: 'Member tidak dapat disimpan ke sistem.' };
  return { memberId: result.data.id };
}

async function importMembers(request, dependencies) {
  const context = await getAuthorizedBody(request, dependencies, ['kasir', 'super_admin']);
  if (context.error) return context.error;
  const { adminClient, body } = context;
  if (!Array.isArray(body.rows) || body.rows.length === 0) {
    return jsonResult(400, { error: 'Daftar member untuk impor harus berisi minimal satu baris.' });
  }

  const results = [];
  const seenEmails = new Set();
  for (const [index, row] of body.rows.entries()) {
    const rowNumber = Number.isSafeInteger(row?.rowNumber) && row.rowNumber > 0
      ? row.rowNumber
      : index + 2;
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      results.push(rowFailure(rowNumber, 'Data baris member tidak valid.'));
      continue;
    }

    const parsed = memberRowInput(row);
    if (parsed.error) {
      results.push(rowFailure(rowNumber, parsed.error));
      continue;
    }
    const input = parsed.value;
    if (input.email && seenEmails.has(input.email)) {
      results.push(rowFailure(rowNumber, 'Email duplikat di dalam file impor.'));
      continue;
    }
    if (input.email) seenEmails.add(input.email);

    if (!input.email) {
      const created = await createOperationalMember(input, adminClient);
      results.push(created.error
        ? rowFailure(rowNumber, created.error)
        : { rowNumber, status: 'success', memberId: created.memberId, accountType: 'operational' });
      continue;
    }

    const created = await createMemberAccount(input, adminClient);
    if (created.status !== 201 || !created.body.data?.id) {
      results.push(rowFailure(rowNumber, created.body.error || 'Member tidak dapat disimpan ke sistem.'));
      continue;
    }
    results.push({
      rowNumber,
      status: 'success',
      memberId: created.body.data.id,
      accountType: 'account',
    });
  }

  return jsonResult(200, { results });
}

async function manageMember(request, dependencies) {
  const context = await getAuthorizedBody(request, dependencies, ['kasir', 'super_admin']);
  if (context.error) return context.error;
  const { adminClient, body } = context;
  if (body.action === 'set_profile_image') {
    const memberId = body.member_id;
    const expectedPath = `${memberId}/profile.webp`;
    if (!isUuid(memberId) || body.profile_image_path !== expectedPath) {
      return jsonResult(400, { error: 'Path foto profil member tidak valid.' });
    }

    let updated;
    try {
      updated = await adminClient
        .from('members')
        .update({ profile_image_path: expectedPath })
        .eq('id', memberId)
        .select('id')
        .maybeSingle();
    } catch {
      return jsonResult(502, { error: 'Layanan penyimpanan foto profil tidak dapat dihubungi.' });
    }
    if (updated.error) return jsonResult(500, { error: 'Path foto profil member gagal disimpan.' });
    if (!updated.data) return jsonResult(404, { error: 'Member tidak ditemukan.' });
    return jsonResult(200, { data: { id: memberId, profile_image_path: expectedPath } });
  }

  if (body.action === 'delete') {
    const memberId = body.member_id;
    if (!isUuid(memberId)) return jsonResult(400, { error: 'ID member tidak valid.' });
    let registry;
    try {
      registry = await adminClient.from('members').select('id, profile_id').eq('id', memberId).maybeSingle();
    } catch {
      return jsonResult(502, { error: 'Layanan data member tidak dapat dihubungi.' });
    }
    if (registry.error) return jsonResult(500, { error: 'Data member gagal dibaca.' });
    if (!registry.data) return jsonResult(404, { error: 'Member tidak ditemukan.' });
    if (registry.data.profile_id) {
      let deleted;
      try {
        deleted = await adminClient.auth.admin.deleteUser(registry.data.profile_id);
      } catch {
        return jsonResult(502, { error: 'Layanan akun member tidak dapat dihubungi.' });
      }
      if (deleted.error) return jsonResult(409, { error: 'Member masih terhubung ke transaksi dan tidak dapat dihapus.' });
    } else {
      let deleted;
      try {
        deleted = await adminClient.from('members').delete().eq('id', memberId).select('id').maybeSingle();
      } catch {
        return jsonResult(502, { error: 'Layanan penghapusan member tidak dapat dihubungi.' });
      }
      if (deleted.error) return jsonResult(409, { error: 'Member masih terhubung ke transaksi dan tidak dapat dihapus.' });
      if (!deleted.data) return jsonResult(404, { error: 'Member tidak ditemukan.' });
    }
    return jsonResult(200, { data: { id: memberId } });
  }

  if (body.action === 'create') {
    const fullName = normalizeText(body.full_name);
    const email = normalizeText(body.email).toLowerCase();
    const phone = normalizeText(body.phone);
    const birthDate = normalizeText(body.birth_date);
    const birthPlace = normalizeText(body.birth_place);
    const gender = normalizeText(body.gender);
    const address = normalizeText(body.address);
    const joinDate = normalizeText(body.join_date);
    const expirationDate = normalizeText(body.expiration_date);
    if (!fullName || !email || !phone || !birthDate || !joinDate || !expirationDate) {
      return jsonResult(400, { error: 'Nama, email, telepon, tanggal lahir, tanggal join, dan tanggal expired wajib diisi.' });
    }
    if (!isValidEmail(email)) return jsonResult(400, { error: 'Format email tidak valid.' });
    if (!isValidBirthDate(birthDate)) return jsonResult(400, { error: 'Tanggal lahir tidak valid.' });
    if (!isValidCalendarDate(joinDate) || !isValidCalendarDate(expirationDate) || expirationDate < joinDate) {
      return jsonResult(400, { error: 'Tanggal join dan expired tidak valid.' });
    }
    if (!['', 'L', 'P'].includes(gender)) return jsonResult(400, { error: 'Jenis kelamin tidak valid.' });

    let created;
    try {
      created = await adminClient.from('members').insert({
        full_name: fullName,
        email,
        phone,
        birth_date: birthDate,
        birth_place: birthPlace,
        gender,
        address,
        status: 'aktif',
        source: 'manual',
      }).select('id, member_number').single();
    } catch {
      return jsonResult(502, { error: 'Layanan pendaftaran member tidak dapat dihubungi.' });
    }
    if (created.error || !created.data?.id) {
      return jsonResult(500, { error: 'Data member gagal disimpan.' });
    }
    const durationMonths = membershipDurationMonths(joinDate, expirationDate);
    let membership;
    try {
      membership = await adminClient.from('gym_memberships').insert({
        member_id: created.data.id,
        start_date: joinDate,
        expiration_date: expirationDate,
        duration_months: durationMonths,
        bonus_months: 0,
        membership_kind: 'baru',
        status: expirationDate >= jakartaDateToday() ? 'aktif' : 'expired',
      }).select('id').single();
    } catch {
      membership = { error: new Error('Membership tidak dapat disimpan.') };
    }
    if (membership.error || !membership.data?.id) {
      try {
        await adminClient.from('members').delete().eq('id', created.data.id);
      } catch {}
      return jsonResult(500, { error: 'Tanggal membership gagal disimpan; data member dibatalkan.' });
    }
    return jsonResult(201, { data: created.data });
  }

  if (body.action === 'update') {
    const memberId = body.member_id;
    const fullName = normalizeText(body.full_name);
    const email = normalizeText(body.email).toLowerCase();
    const phone = normalizeText(body.phone);
    const birthDate = normalizeText(body.birth_date);
    const birthPlace = normalizeText(body.birth_place);
    const gender = normalizeText(body.gender);
    const address = normalizeText(body.address);
    const joinDate = normalizeText(body.join_date);
    const expirationDate = normalizeText(body.expiration_date);
    if (!isUuid(memberId) || !fullName || !email || !phone || !birthDate || !joinDate || !expirationDate) {
      return jsonResult(400, { error: 'Data member tidak lengkap.' });
    }
    if (!isValidEmail(email) || !isValidBirthDate(birthDate)
      || !isValidCalendarDate(joinDate) || !isValidCalendarDate(expirationDate)
      || expirationDate < joinDate || !['', 'L', 'P'].includes(gender)) {
      return jsonResult(400, { error: 'Data member atau tanggal membership tidak valid.' });
    }

    let registry;
    try {
      registry = await adminClient.from('members').select('id, profile_id').eq('id', memberId).maybeSingle();
    } catch {
      return jsonResult(502, { error: 'Layanan data member tidak dapat dihubungi.' });
    }
    if (registry.error) return jsonResult(500, { error: 'Data member gagal dibaca.' });
    if (!registry.data) return jsonResult(404, { error: 'Member tidak ditemukan.' });

    const profileValues = {
      full_name: fullName,
      email,
      phone,
      birth_date: birthDate,
      birth_place: birthPlace,
      gender,
      address,
    };
    const profileTable = registry.data.profile_id ? 'user_profiles' : 'members';
    let savedProfile;
    try {
      savedProfile = await adminClient.from(profileTable).update(profileValues)
        .eq('id', memberId).select('id').maybeSingle();
    } catch {
      return jsonResult(502, { error: 'Layanan perubahan data member tidak dapat dihubungi.' });
    }
    if (savedProfile.error) return jsonResult(500, { error: 'Data member gagal disimpan.' });
    if (!savedProfile.data) return jsonResult(404, { error: 'Member tidak ditemukan.' });

    const membershipValues = {
      start_date: joinDate,
      expiration_date: expirationDate,
      duration_months: membershipDurationMonths(joinDate, expirationDate),
      status: expirationDate >= jakartaDateToday() ? 'aktif' : 'expired',
    };
    let savedMembership;
    try {
      savedMembership = await adminClient.from('gym_memberships').update(membershipValues)
        .eq('member_id', memberId).select('id').maybeSingle();
      if (!savedMembership.error && !savedMembership.data) {
        savedMembership = await adminClient.from('gym_memberships').insert({
          ...membershipValues,
          member_id: memberId,
          bonus_months: 0,
          membership_kind: 'baru',
        }).select('id').single();
      }
    } catch {
      return jsonResult(502, { error: 'Layanan perubahan membership tidak dapat dihubungi.' });
    }
    if (savedMembership.error || !savedMembership.data?.id) {
      return jsonResult(500, { error: 'Tanggal membership gagal disimpan.' });
    }
    return jsonResult(200, { data: { id: memberId } });
  }

  const memberId = body.member_id;
  const accountStatus = body.account_status;
  if (!isUuid(memberId) || !['aktif', 'nonaktif'].includes(accountStatus)) {
    return jsonResult(400, { error: 'Status member tidak valid.' });
  }

  let result;
  try {
    result = await adminClient
      .from('user_profiles')
      .update({ account_status: accountStatus })
      .eq('id', memberId)
      .eq('role', 'member')
      .select('id, account_status')
      .maybeSingle();
  } catch {
    return jsonResult(502, { error: 'Layanan perubahan status member tidak dapat dihubungi.' });
  }
  if (result.error) return jsonResult(500, { error: 'Status member gagal disimpan.' });
  if (result.data) return jsonResult(200, { data: result.data });

  try {
    result = await adminClient
      .from('members')
      .update({ status: accountStatus })
      .eq('id', memberId)
      .is('profile_id', null)
      .select('id, status')
      .maybeSingle();
  } catch {
    return jsonResult(502, { error: 'Layanan perubahan status member tidak dapat dihubungi.' });
  }
  if (result.error) return jsonResult(500, { error: 'Status member gagal disimpan.' });
  if (!result.data) return jsonResult(404, { error: 'Member tidak ditemukan.' });
  return jsonResult(200, {
    data: { id: result.data.id, account_status: result.data.status },
  });
}

async function rollbackInvitedUser(adminClient, userId) {
  let result;
  try {
    result = await adminClient.auth.admin.deleteUser(userId);
  } catch (error) {
    result = { error };
  }
  if (!result.error) return null;
  console.error('Failed to roll back invited Auth user after staff profile failure', {
    userId,
    error: result.error.message,
  });
  return result.error;
}

async function saveNewStaff(
  adminClient,
  profileId,
  fullName,
  email,
  role,
  status,
  employeeId,
  rollbackDescription,
  failureNoun,
) {
  let saveResult;
  try {
    saveResult = await adminClient.rpc('save_staff_account', {
      p_profile_id: profileId,
      p_full_name: fullName,
      p_email: email,
      p_role: role,
      p_status: status,
      p_employee_id: employeeId,
    });
  } catch (error) {
    saveResult = { error };
  }
  if (!saveResult.error) return null;

  const rollbackError = await rollbackInvitedUser(adminClient, profileId);
  if (rollbackError) {
    return jsonResult(500, {
      error: `Profil petugas gagal disimpan dan ${rollbackDescription} Auth tidak dapat dibatalkan.`,
      user_id: profileId,
    });
  }
  return jsonResult(500, { error: `Profil petugas gagal disimpan. ${failureNoun} Auth telah dibatalkan.` });
}

async function createStaff(input, adminClient) {
  const fullName = normalizeText(input.full_name || input.nama_lengkap);
  const email = normalizeText(input.email).toLowerCase();
  const role = staffRoles.includes(input.role) ? input.role : null;
  const status = input.status || 'Aktif';
  const employeeId = input.employee_id ? normalizeText(input.employee_id) : null;
  if (!fullName || !isValidEmail(email) || !role || !accountStatuses.includes(status)) {
    return jsonResult(400, { error: 'Nama, email, peran, dan status petugas yang valid wajib diisi.' });
  }
  if (typeof input.password !== 'string' || input.password.length < 6) {
    return jsonResult(400, { error: 'Password awal minimal 6 karakter.' });
  }
  if (employeeId && !isUuid(employeeId)) return jsonResult(400, { error: 'ID pegawai tidak valid.' });

  let createResult;
  try {
    createResult = await adminClient.auth.admin.createUser({
      email,
      password: input.password,
      email_confirm: true,
    });
  } catch {
    return jsonResult(502, { error: 'Layanan pembuatan akun tidak dapat dihubungi.' });
  }
  const { data: created, error: createError } = createResult;
  if (createError) return authErrorResult(createError);
  const profileId = created?.user?.id;
  if (!profileId) return jsonResult(502, { error: 'Auth tidak mengembalikan ID akun petugas.' });

  const failure = await saveNewStaff(
    adminClient,
    profileId,
    fullName,
    email,
    role,
    status,
    employeeId,
    'akun',
    'Akun',
  );
  if (failure) return failure;
  return jsonResult(201, { data: { id: profileId, full_name: fullName, email, role, status } });
}

async function inviteStaff(input, adminClient) {
  const fullName = normalizeText(input.full_name || input.nama_lengkap);
  const email = normalizeText(input.email).toLowerCase();
  const role = staffRoles.includes(input.role) ? input.role : null;
  const employeeId = input.employee_id ? normalizeText(input.employee_id) : null;
  if (!fullName || !isValidEmail(email) || !role) {
    return jsonResult(400, { error: 'Nama, email, dan peran petugas yang valid wajib diisi.' });
  }
  if (employeeId && !isUuid(employeeId)) return jsonResult(400, { error: 'ID pegawai tidak valid.' });

  let inviteResult;
  try {
    inviteResult = await adminClient.auth.admin.inviteUserByEmail(
      email,
      { data: { full_name: fullName } },
    );
  } catch {
    return jsonResult(502, { error: 'Layanan undangan akun tidak dapat dihubungi.' });
  }
  const { data: invited, error: inviteError } = inviteResult;
  if (inviteError) return authErrorResult(inviteError);
  const profileId = invited?.user?.id;
  if (!profileId) return jsonResult(502, { error: 'Auth tidak mengembalikan ID akun petugas.' });

  const failure = await saveNewStaff(
    adminClient,
    profileId,
    fullName,
    email,
    role,
    'Aktif',
    employeeId,
    'undangan',
    'Undangan',
  );
  if (failure) return failure;
  return jsonResult(201, { data: { id: profileId, full_name: fullName, email, role, status: 'Aktif' } });
}

async function manageExistingStaff(input, adminClient) {
  const action = input.action;
  const profileId = normalizeText(input.profile_id || input.id);
  if (!isUuid(profileId)) return jsonResult(400, { error: 'ID akun petugas tidak valid.' });

  let profileReadResult;
  try {
    profileReadResult = await adminClient
      .from('user_profiles')
      .select('id, full_name, email, role, account_status')
      .eq('id', profileId)
      .maybeSingle();
  } catch {
    return jsonResult(502, { error: 'Layanan pembacaan profil tidak dapat dihubungi.' });
  }
  const { data: profile, error: profileReadError } = profileReadResult;
  if (profileReadError) return jsonResult(500, { error: 'Profil petugas gagal dibaca.' });
  if (!profile || !staffRoles.includes(profile.role)) return jsonResult(404, { error: 'Akun petugas tidak ditemukan.' });

  let staffReadResult;
  try {
    staffReadResult = await adminClient
      .from('staff_accounts')
      .select('employee_id, status')
      .eq('profile_id', profileId)
      .maybeSingle();
  } catch {
    return jsonResult(502, { error: 'Layanan pembacaan data petugas tidak dapat dihubungi.' });
  }
  const { data: staff, error: staffReadError } = staffReadResult;
  if (staffReadError || !staff) return jsonResult(500, { error: 'Data petugas tidak lengkap atau gagal dibaca.' });

  const fullName = normalizeText(input.full_name || input.nama_lengkap || profile.full_name);
  const email = normalizeText(input.email || profile.email).toLowerCase();
  const role = action === 'deactivate'
    ? profile.role
    : (staffRoles.includes(input.role || profile.role) ? (input.role || profile.role) : null);
  const status = action === 'deactivate'
    ? 'Nonaktif'
    : (input.status || (profile.account_status === 'aktif' ? 'Aktif' : 'Nonaktif'));
  const employeeId = Object.prototype.hasOwnProperty.call(input, 'employee_id')
    ? (normalizeText(input.employee_id) || null)
    : staff.employee_id;
  if (!fullName || !isValidEmail(email) || !role || !accountStatuses.includes(status)) {
    return jsonResult(400, { error: 'Nama, email, peran, atau status petugas tidak valid.' });
  }
  if (employeeId && !isUuid(employeeId)) return jsonResult(400, { error: 'ID pegawai tidak valid.' });

  const emailChanged = email !== String(profile.email).toLowerCase();
  if (emailChanged) {
    let authUpdateResult;
    try {
      authUpdateResult = await adminClient.auth.admin.updateUserById(
        profileId,
        { email, email_confirm: true },
      );
    } catch {
      return jsonResult(502, { error: 'Layanan perubahan email tidak dapat dihubungi.' });
    }
    if (authUpdateResult.error) return authErrorResult(authUpdateResult.error);
  }

  let saveResult;
  try {
    saveResult = await adminClient.rpc('save_staff_account', {
      p_profile_id: profileId,
      p_full_name: fullName,
      p_email: email,
      p_role: role,
      p_status: status,
      p_employee_id: employeeId,
    });
  } catch (error) {
    saveResult = { error };
  }
  if (saveResult.error) {
    if (emailChanged) {
      let rollbackResult;
      try {
        rollbackResult = await adminClient.auth.admin.updateUserById(
          profileId,
          { email: profile.email, email_confirm: true },
        );
      } catch (error) {
        rollbackResult = { error };
      }
      if (rollbackResult.error) {
        console.error('Failed to restore Auth email after staff profile update failure', {
          profileId,
          error: rollbackResult.error.message,
        });
        return jsonResult(500, { error: 'Profil petugas gagal disimpan dan email Auth perlu dipulihkan.' });
      }
    }
    return jsonResult(400, { error: saveResult.error.message || 'Perubahan petugas tidak dapat disimpan.' });
  }
  return jsonResult(200, { data: { id: profileId, full_name: fullName, email, role, status } });
}

async function manageStaff(request, dependencies) {
  const context = await getAuthorizedBody(request, dependencies, ['super_admin']);
  if (context.error) return context.error;
  const { body, adminClient } = context;
  if (body.action === 'create') return createStaff(body, adminClient);
  if (body.action === 'invite') return inviteStaff(body, adminClient);
  if (body.action === 'delete') {
    if (body.profile_id && isUuid(body.profile_id)) {
      let result;
      try {
        result = await adminClient.auth.admin.deleteUser(body.profile_id);
      } catch {
        return jsonResult(502, { error: 'Layanan penghapusan petugas tidak dapat dihubungi.' });
      }
      if (result.error) return jsonResult(409, { error: 'Akun petugas tidak dapat dihapus.' });
      return jsonResult(200, { data: { id: body.profile_id } });
    }
    if (body.staff_account_id && isUuid(body.staff_account_id)) {
      let result;
      try {
        result = await adminClient.from('staff_accounts').delete()
          .eq('id', body.staff_account_id).select('id').maybeSingle();
      } catch {
        return jsonResult(502, { error: 'Layanan penghapusan petugas tidak dapat dihubungi.' });
      }
      if (result.error) return jsonResult(409, { error: 'Data petugas masih memiliki catatan yang terhubung.' });
      if (!result.data) return jsonResult(404, { error: 'Petugas tidak ditemukan.' });
      return jsonResult(200, { data: result.data });
    }
    return jsonResult(400, { error: 'ID petugas tidak valid.' });
  }
  if (body.action !== 'update' && body.action !== 'deactivate') {
    return jsonResult(400, { error: 'Tindakan pengelolaan petugas tidak dikenal.' });
  }
  return manageExistingStaff(body, adminClient);
}

function createAccountOperations(dependencies) {
  return {
    createMember: (request) => createMember(request, dependencies),
    importMembers: (request) => importMembers(request, dependencies),
    manageMember: (request) => manageMember(request, dependencies),
    manageStaff: (request) => manageStaff(request, dependencies),
  };
}

module.exports = { createAccountOperations };
