(function (root) {
  function createDataAccess(
    clientProvider = () => root.maxGymSupabase,
    errorProvider = () => root.maxGymSupabaseError,
    fetchProvider = () => root.fetch,
    cryptoProvider = () => root.crypto,
  ) {
    const profileColumns = 'id, full_name, birth_place, birth_date, gender, phone, email, address, role, account_status';
    const paymentProofBucket = 'payment-proofs';
    const memberProfileImageBucket = 'profile_images';
    const paymentProofTypes = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'application/pdf': 'pdf',
    };
    const adminTables = new Set([
      'user_profiles',
      'employees',
      'staff_accounts',
      'employee_attendance',
      'member_attendance',
      'guard_attendance',
      'products',
      'service_offerings',
      'sales',
      'service_sales',
      'sale_items',
      'service_transactions',
      'expenses',
      'payroll',
      'gym_settings',
      'qr_codes',
      'payout_report_rows',
    ]);
    const adminWorkspaceColumns = {
      user_profiles: 'id, full_name, birth_place, birth_date, gender, phone, email, address, role, account_status, created_at',
      members: 'id, profile_id, member_number, full_name, birth_place, birth_date, gender, phone, email, address, status, source, profile_image_path, created_at',
      gym_memberships: 'id, member_id, start_date, expiration_date, duration_months, membership_kind, status',
      employees: 'id, nip, full_name, gender, job_title, phone, status, created_at',
      staff_accounts: 'id, profile_id, full_name, email, staff_type, status, employee_id',
      employee_attendance: 'id, employee_id, attendance_date, check_in, check_out, status, record_source',
      member_attendance: 'id, member_id, attendance_date, check_in, check_out, status, attendance_type, record_source',
      guard_attendance: 'id, staff_account_id, attendance_date, check_in, check_out, status',
      products: 'id, name, category, unit_price, stock, status, product_type, service_kind, description, member_effect, duration_value, duration_unit, gym_bonus_months, source_service_offering_id',
      service_offerings: 'id, name, kind, description, member_effect, price, duration_value, duration_unit, gym_bonus_months, is_active, created_at, updated_at',
      service_sales: 'id, code, member_id, cashier_id, payment_method, total_amount, status, created_at',
      service_sale_items: 'service_sale_id, offering_id, product_id, service_transaction_id, offering_name, kind, description, member_effect, unit_price, quantity, duration_value, duration_unit, gym_bonus_months, subtotal',
      sales: 'id, code, member_id, guest_name, guest_email, cashier_id, created_at, reviewed_at, reviewed_by, payment_method, total_amount, status, receipt_path, receipt_email_status',
      sale_items: 'sale_id, product_id, product_name, unit_price, quantity, subtotal',
      service_transactions: 'id, code, member_id, kind, pt_package, duration_months, duration_value, duration_unit, total_amount, payment_method, receipt_name, receipt_path, status, created_at, reviewed_at',
      expenses: 'id, expense_date, category, description, amount, payment_method',
      payroll: 'id, employee_id, period, base_amount, bonus_amount, status, paid_at',
      gym_settings: 'id, gym_name, address, phone, email, opening_hours',
      qr_codes: 'id, category, employee_id, member_id, staff_account_id, payload, created_at, updated_at',
      payout_report_rows: 'id, payout_date, description, amount, payment_method',
    };

    function mapServiceOfferingInput(input = {}) {
      return {
        name: input.name,
        kind: input.kind,
        description: input.description || '',
        member_effect: input.memberEffect ?? input.member_effect ?? '',
        price: input.price,
        duration_value: input.durationValue ?? input.duration_value,
        duration_unit: input.durationUnit ?? input.duration_unit,
        gym_bonus_months: input.gymBonusMonths ?? input.gym_bonus_months ?? 0,
        is_active: input.isActive ?? input.is_active ?? true,
      };
    }

    function mapServiceProductInput(input = {}) {
      const active = input.isActive ?? input.is_active ?? input.status === 'Aktif';
      return {
        name: input.name,
        category: 'Layanan Gym',
        unit_price: input.price,
        stock: 0,
        status: active === false || active === 'false' ? 'Nonaktif' : 'Aktif',
        product_type: 'service',
        service_kind: input.kind ?? input.serviceKind ?? input.service_kind,
        description: input.description || '',
        member_effect: input.memberEffect ?? input.member_effect ?? '',
        duration_value: input.durationValue ?? input.duration_value,
        duration_unit: input.durationUnit ?? input.duration_unit,
        gym_bonus_months: input.gymBonusMonths ?? input.gym_bonus_months ?? 0,
      };
    }

    function mapProfile(profile) {
      if (!profile) return null;
      return {
        id_user: profile.id,
        nama_lengkap: profile.full_name,
        tempat_lahir: profile.birth_place,
        tanggal_lahir: profile.birth_date,
        jenis_kelamin: profile.gender,
        no_telepon: profile.phone,
        email: profile.email,
        alamat: profile.address,
        role: profile.role,
        account_status: profile.account_status,
      };
    }

    function mapMembership(membership) {
      if (!membership) return null;
      return {
        id_membership: membership.id,
        id_user: membership.member_id,
        tgl_mulai: membership.start_date,
        tgl_expired: membership.expiration_date,
        durasi_bulan: membership.duration_months,
        bonus_bulan: membership.bonus_months,
        jenis_membership: membership.membership_kind,
        status: membership.status,
      };
    }

    function mapPtMembership(membership) {
      return {
        id_paket_pt: membership.id,
        id_user: membership.member_id,
        id_transaksi: membership.service_transaction_id,
        jenis_paket: membership.package_type,
        durasi_bulan: membership.duration_months,
        tgl_mulai: membership.start_date,
        tgl_selesai: membership.end_date,
        harga_normal: membership.regular_price,
        diskon: membership.discount,
        bonus_gym_bulan: membership.gym_bonus_months,
        status: membership.status,
      };
    }

    function mapTransaction(transaction) {
      return {
        id_transaksi: transaction.id,
        kode_transaksi: transaction.code,
        id_user: transaction.member_id,
        jenis_transaksi: transaction.kind,
        jenis_paket_pt: transaction.pt_package,
        durasi_bulan: transaction.duration_months,
        biaya_layanan: transaction.service_amount,
        biaya_admin: transaction.registration_fee,
        biaya_registrasi_extend: transaction.extension_fee,
        biaya_daftar_ulang: transaction.re_registration_fee,
        diskon: transaction.discount,
        bonus_gym_bulan: transaction.gym_bonus_months,
        total_bayar: transaction.total_amount,
        metode_bayar: transaction.payment_method,
        bukti_bayar: transaction.receipt_name,
        receiptPath: transaction.receipt_path,
        status: transaction.status,
        tgl_transaksi: transaction.created_at,
        reviewedAt: transaction.reviewed_at,
      };
    }

    async function execute(operation) {
      const client = clientProvider();
      if (!client) {
        return {
          data: null,
          error: errorProvider() || new Error('Klien Supabase tidak tersedia.'),
        };
      }

      try {
        const result = await operation(client);
        if (result?.error) return { data: null, error: result.error };
        return { data: result?.data ?? null, error: null };
      } catch (error) {
        return { data: null, error };
      }
    }

    async function getPaymentProofProfile(client) {
      const auth = await client.auth.getUser();
      if (auth.error) return { data: null, error: auth.error };
      const userId = auth.data?.user?.id;
      if (!userId) return { data: null, error: new Error('Sesi login tidak ditemukan.') };

      const profile = await client
        .from('user_profiles')
        .select('id, role, account_status')
        .eq('id', userId)
        .maybeSingle();
      if (profile.error) return { data: null, error: profile.error };
      if (!profile.data || profile.data.account_status !== 'aktif'
        || !['member', 'kasir', 'super_admin'].includes(profile.data.role)) {
        return { data: null, error: new Error('Akun tidak memiliki akses ke bukti pembayaran.') };
      }
      return { data: profile.data, error: null };
    }

    function isValidPaymentProofPath(path) {
      return typeof path === 'string'
        && /^[^/]+\/[^/]+$/.test(path)
        && !path.includes('..')
        && !path.includes('\\');
    }

    function isValidMemberProfileImagePath(path) {
      return typeof path === 'string'
        && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/profile\.webp$/i.test(path);
    }

    async function invokeApi(client, path, body, resultKey = 'data') {
      const sessionResult = await client.auth.getSession();
      if (sessionResult.error) return { data: null, error: sessionResult.error };
      const accessToken = sessionResult.data?.session?.access_token;
      if (!accessToken) {
        return { data: null, error: new Error('Sesi login tidak ditemukan. Silakan login kembali.') };
      }

      const fetcher = fetchProvider();
      if (typeof fetcher !== 'function') {
        return { data: null, error: new Error('Fitur request API tidak tersedia di browser ini.') };
      }

      const response = await fetcher(path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
      });
      let responseBody;
      try {
        responseBody = await response.json();
      } catch {
        return { data: null, error: new Error('Respons API tidak valid.') };
      }

      if (!response.ok) {
        const error = new Error(
          typeof responseBody?.error === 'string'
            ? responseBody.error
            : `Permintaan API gagal (HTTP ${response.status}).`,
        );
        error.status = response.status;
        return { data: null, error };
      }
      return { data: responseBody?.[resultKey] ?? null, error: null };
    }

    return {
      signIn(email, password) {
        return execute((client) => client.auth.signInWithPassword({ email, password }));
      },
      signOut() {
        return execute((client) => client.auth.signOut());
      },
      getCurrentProfile() {
        return execute(async (client) => {
          let auth;
          try {
            auth = await client.auth.getUser();
          } catch (error) {
            if (error?.name === 'AuthSessionMissingError') return { data: null, error: null };
            throw error;
          }
          if (auth.error?.name === 'AuthSessionMissingError') return { data: null, error: null };
          if (auth.error) return { data: null, error: auth.error };
          const userId = auth.data?.user?.id;
          if (!userId) return { data: null, error: null };
          return client
            .from('user_profiles')
            .select(profileColumns)
            .eq('id', userId)
            .maybeSingle();
        });
      },
      getMemberDashboard() {
        return execute(async (client) => {
          const auth = await client.auth.getUser();
          if (auth.error) return { data: null, error: auth.error };
          const userId = auth.data?.user?.id;
          if (!userId) return { data: null, error: new Error('Sesi member tidak ditemukan.') };

          const profileResult = await client
            .from('user_profiles')
            .select(profileColumns)
            .eq('id', userId)
            .maybeSingle();
          if (profileResult.error) return profileResult;
          if (!profileResult.data || profileResult.data.role !== 'member' || profileResult.data.account_status !== 'aktif') {
            return { data: null, error: new Error('Profil member aktif tidak ditemukan.') };
          }

          const [membershipResult, ptResult, transactionResult, promotionResult, salesResult, saleItemsResult] = await Promise.all([
            client.from('gym_memberships').select('*').eq('member_id', userId).maybeSingle(),
            client.from('pt_memberships').select('*').eq('member_id', userId).order('end_date', { ascending: false }),
            client.from('service_transactions').select('*').eq('member_id', userId).order('created_at', { ascending: false }),
            client.from('promotions').select('*').eq('is_active', true).order('start_date', { ascending: false }),
            client.from('sales').select('*').eq('member_id', userId).order('created_at', { ascending: false }),
            client.from('sale_items').select('*'),
          ]);
          const failed = [membershipResult, ptResult, transactionResult, promotionResult, salesResult, saleItemsResult]
            .find((result) => result.error);
          if (failed) return { data: null, error: failed.error };
          const saleItems = saleItemsResult.data || [];
          const productTransactions = (salesResult.data || []).map((sale) => ({
            id_transaksi: sale.id,
            kode_transaksi: sale.code,
            id_user: sale.member_id,
            jenis_transaksi: 'produk',
            durasi_bulan: null,
            total_bayar: sale.total_amount,
            metode_bayar: sale.payment_method,
            bukti_bayar: '',
            receiptPath: sale.receipt_path,
            status: sale.status,
            tgl_transaksi: sale.created_at,
            reviewedAt: sale.reviewed_at,
            items: saleItems.filter((item) => item.sale_id === sale.id).map((item) => ({
              name: item.product_name,
              quantity: item.quantity,
              price: item.unit_price,
              subtotal: item.subtotal,
            })),
          }));
          const transactions = [
            ...(transactionResult.data || []).map(mapTransaction),
            ...productTransactions,
          ].sort((left, right) => String(right.tgl_transaksi).localeCompare(String(left.tgl_transaksi)));

          return {
            data: {
              profile: mapProfile(profileResult.data),
              membership: mapMembership(membershipResult.data),
              ptMemberships: (ptResult.data || []).map(mapPtMembership),
              transactions,
              promotions: (promotionResult.data || []).map((promotion) => ({
                id_promo: promotion.id,
                judul: promotion.title,
                deskripsi: promotion.description,
                tgl_mulai: promotion.start_date,
                tgl_selesai: promotion.end_date,
                status_aktif: promotion.is_active,
              })),
            },
            error: null,
          };
        });
      },
      getGymSettings() {
        return execute(async (client) => {
          const result = await client
            .from('gym_settings')
            .select('gym_name, address, phone, email, opening_hours')
            .eq('id', 1)
            .maybeSingle();
          if (result.error || !result.data) return result;
          return {
            data: {
              gymName: result.data.gym_name,
              address: result.data.address,
              phone: result.data.phone,
              email: result.data.email,
              openingHours: result.data.opening_hours,
            },
            error: null,
          };
        });
      },
      updateCurrentProfile(changes = {}) {
        return execute(async (client) => {
          const auth = await client.auth.getUser();
          if (auth.error) return { data: null, error: auth.error };
          const userId = auth.data?.user?.id;
          if (!userId) return { data: null, error: new Error('Sesi member tidak ditemukan.') };

          const fields = {
            nama_lengkap: 'full_name',
            tempat_lahir: 'birth_place',
            tanggal_lahir: 'birth_date',
            jenis_kelamin: 'gender',
            no_telepon: 'phone',
            alamat: 'address',
          };
          const values = {};
          Object.entries(fields).forEach(([input, column]) => {
            if (changes[input] !== undefined) values[column] = String(changes[input]).trim();
          });
          if (!Object.keys(values).length) {
            return { data: null, error: new Error('Tidak ada perubahan profil yang valid.') };
          }

          const result = await client
            .from('user_profiles')
            .update(values)
            .eq('id', userId)
            .select(profileColumns)
            .maybeSingle();
          if (result.error) return result;
          return { data: mapProfile(result.data), error: null };
        });
      },
      changeCurrentPassword(currentPassword, newPassword) {
        return execute(async (client) => {
          if (String(newPassword || '').length < 6) {
            return { data: null, error: new Error('Password baru minimal 6 karakter.') };
          }
          const auth = await client.auth.getUser();
          if (auth.error) return { data: null, error: auth.error };
          const user = auth.data?.user;
          if (!user?.email) return { data: null, error: new Error('Email akun tidak tersedia untuk verifikasi.') };
          const verified = await client.auth.signInWithPassword({
            email: user.email,
            password: currentPassword,
          });
          if (verified.error) return { data: null, error: verified.error };
          return client.auth.updateUser({ password: newPassword });
        });
      },
      list(table, columns = '*') {
        return execute((client) => client.from(table).select(columns));
      },
      getAdminWorkspace() {
        return execute(async (client) => {
          const tables = Object.keys(adminWorkspaceColumns);
          const results = await Promise.all(tables.map((table) =>
            client.from(table).select(adminWorkspaceColumns[table])));
          const failed = results.find((result) => result.error);
          if (failed) return { data: null, error: failed.error };
          return {
            data: Object.fromEntries(tables.map((table, index) => [table, results[index].data || []])),
            error: null,
          };
        });
      },
      insertAdminRecord(table, values) {
        if (!adminTables.has(table)) {
          return Promise.resolve({ data: null, error: new Error('Tabel admin tidak dikenal.') });
        }
        return execute((client) => client.from(table).insert(values).select('*').single());
      },
      updateAdminRecord(table, id, values, idColumn = 'id') {
        if (!adminTables.has(table)) {
          return Promise.resolve({ data: null, error: new Error('Tabel admin tidak dikenal.') });
        }
        return execute((client) => client.from(table).update(values).eq(idColumn, id).select('*').maybeSingle());
      },
      deleteAdminRecord(table, id, idColumn = 'id') {
        if (!adminTables.has(table)) {
          return Promise.resolve({ data: null, error: new Error('Tabel admin tidak dikenal.') });
        }
        return execute((client) => client.from(table).delete().eq(idColumn, id));
      },
      deleteAdminTransaction(table, id) {
        if (!['service_transactions', 'service_sales', 'sales'].includes(table)) {
          return Promise.resolve({ data: null, error: new Error('Jenis transaksi tidak dikenal.') });
        }
        return execute((client) => client.rpc('delete_admin_transaction', {
          p_table: table,
          p_id: id,
        }));
      },
      createServiceProduct(input = {}) {
        const values = mapServiceProductInput(input);
        return execute((client) => client
          .from('products')
          .insert(values)
          .select('*')
          .single());
      },
      updateServiceProduct(id, input = {}) {
        const values = mapServiceProductInput(input);
        return execute((client) => client
          .from('products')
          .update(values)
          .eq('id', id)
          .select('*')
          .maybeSingle());
      },
      createServiceOffering(input = {}) {
        const values = mapServiceOfferingInput(input);
        return execute((client) => client
          .from('service_offerings')
          .insert(values)
          .select('*')
          .single());
      },
      updateServiceOffering(id, input = {}) {
        const values = mapServiceOfferingInput(input);
        return execute((client) => client
          .from('service_offerings')
          .update(values)
          .eq('id', id)
          .select('*')
          .maybeSingle());
      },
      deleteServiceOffering(id) {
        return execute((client) => client
          .from('service_offerings')
          .delete()
          .eq('id', id));
      },
      createServiceTransaction(input = {}) {
        return execute((client) => client.rpc('create_service_transaction', {
          p_kind: input.kind,
          p_duration_months: input.durationMonths,
          p_pt_package: input.ptPackage || null,
          p_payment_method: input.paymentMethod,
          p_receipt_name: input.receiptName || '',
          p_member_id: input.memberId || null,
          p_receipt_path: input.receiptPath || null,
        }));
      },
      uploadPaymentProof(file) {
        return execute(async (client) => {
          if (!file || !Object.hasOwn(paymentProofTypes, file.type)) {
            return { data: null, error: new Error('Format bukti harus JPG, PNG, WebP, atau PDF.') };
          }
          if (!Number.isFinite(file.size) || file.size <= 0 || file.size > 5 * 1024 * 1024) {
            return { data: null, error: new Error('Ukuran bukti harus lebih dari 0 dan maksimal 5 MB.') };
          }

          const profile = await getPaymentProofProfile(client);
          if (profile.error) return profile;
          if (profile.data.role !== 'member') {
            return { data: null, error: new Error('Unggah bukti pembayaran hanya tersedia untuk member.') };
          }

          const crypto = cryptoProvider();
          if (typeof crypto?.randomUUID !== 'function') {
            return { data: null, error: new Error('Generator path aman tidak tersedia di browser ini.') };
          }
          const path = `${profile.data.id}/${crypto.randomUUID()}.${paymentProofTypes[file.type]}`;
          const result = await client.storage
            .from(paymentProofBucket)
            .upload(path, file, { contentType: file.type, upsert: false });
          if (result.error) return { data: null, error: result.error };
          return { data: { path }, error: null };
        });
      },
      createPaymentProofUrl(path) {
        return execute(async (client) => {
          if (!isValidPaymentProofPath(path)) {
            return { data: null, error: new Error('Path bukti pembayaran tidak valid.') };
          }
          const profile = await getPaymentProofProfile(client);
          if (profile.error) return profile;
          const isStaff = ['kasir', 'super_admin'].includes(profile.data.role);
          const isOwner = profile.data.role === 'member' && path.split('/')[0] === profile.data.id;
          if (!isStaff && !isOwner) {
            return { data: null, error: new Error('Tidak memiliki izin untuk melihat bukti pembayaran ini.') };
          }

          const result = await client.storage
            .from(paymentProofBucket)
            .createSignedUrl(path, 300);
          if (result.error) return { data: null, error: result.error };
          if (!result.data?.signedUrl) {
            return { data: null, error: new Error('URL bukti pembayaran tidak berhasil dibuat.') };
          }
          return { data: { url: result.data.signedUrl }, error: null };
        });
      },
      removePaymentProof(path) {
        return execute(async (client) => {
          if (!isValidPaymentProofPath(path)) {
            return { data: null, error: new Error('Path bukti pembayaran tidak valid.') };
          }
          const profile = await getPaymentProofProfile(client);
          if (profile.error) return profile;
          const isStaff = ['kasir', 'super_admin'].includes(profile.data.role);
          const isOwner = profile.data.role === 'member' && path.split('/')[0] === profile.data.id;
          if (!isStaff && !isOwner) {
            return { data: null, error: new Error('Tidak memiliki izin untuk menghapus bukti pembayaran ini.') };
          }

          return client.storage.from(paymentProofBucket).remove([path]);
        });
      },
      createCashierMember(input = {}) {
        const fields = [
          'nama_lengkap', 'email', 'password', 'tempat_lahir', 'tanggal_lahir',
          'jenis_kelamin', 'no_telepon', 'alamat',
        ];
        const body = Object.fromEntries(fields
          .filter((field) => input[field] !== undefined)
          .map((field) => [field, input[field]]));
        return execute((client) => invokeApi(client, '/api/create-member', body));
      },
      createAdminMember(input = {}) {
        const fields = ['full_name', 'email', 'phone', 'birth_date', 'birth_place', 'gender', 'address', 'join_date', 'expiration_date'];
        const body = {
          action: 'create',
          ...Object.fromEntries(fields
            .filter((field) => input[field] !== undefined)
            .map((field) => [field, input[field]])),
        };
        return execute((client) => invokeApi(client, '/api/manage-member', body));
      },
      updateAdminMember(input = {}) {
        const fields = ['full_name', 'email', 'phone', 'birth_date', 'birth_place', 'gender', 'address', 'join_date', 'expiration_date'];
        const body = {
          action: 'update',
          member_id: input.memberId,
          ...Object.fromEntries(fields
            .filter((field) => input[field] !== undefined)
            .map((field) => [field, input[field]])),
        };
        return execute((client) => invokeApi(client, '/api/manage-member', body));
      },
      updateAdminMemberProfileImage(memberId, path) {
        if (!isValidMemberProfileImagePath(path) || path !== `${memberId}/profile.webp`) {
          return Promise.resolve({ data: null, error: new Error('Path foto profil member tidak valid.') });
        }
        return execute(async (client) => {
          let persisted;
          try {
            persisted = await invokeApi(client, '/api/manage-member', {
              action: 'set_profile_image',
              member_id: memberId,
              profile_image_path: path,
            });
          } catch (error) {
            persisted = { data: null, error };
          }
          if (!persisted.error) return persisted;

          const persistenceMessage = persisted.error?.message
            || String(persisted.error || 'Penyimpanan path foto profil gagal.');
          let cleanup;
          try {
            cleanup = await client.storage.from(memberProfileImageBucket).remove([path]);
          } catch (error) {
            return {
              data: null,
              error: new Error(`${persistenceMessage} Objek foto sementara gagal dihapus: ${error?.message || String(error || 'Penghapusan objek gagal.')}`),
            };
          }
          if (cleanup.error) {
            return {
              data: null,
              error: new Error(`${persistenceMessage} Objek foto sementara gagal dihapus: ${cleanup.error?.message || String(cleanup.error || 'Penghapusan objek gagal.')}`),
            };
          }
          return persisted;
        });
      },
      uploadMemberProfileImage(memberId, webpBlob) {
        if (!isValidMemberProfileImagePath(`${memberId}/profile.webp`)) {
          return Promise.resolve({ data: null, error: new Error('ID member tidak valid.') });
        }
        if (webpBlob?.type !== 'image/webp') {
          return Promise.resolve({ data: null, error: new Error('Foto profil harus berformat WebP.') });
        }
        const path = `${memberId}/profile.webp`;
        return execute(async (client) => {
          const result = await client.storage
            .from(memberProfileImageBucket)
            .upload(path, webpBlob, { contentType: 'image/webp', upsert: true });
          if (result.error) return { data: null, error: result.error };
          return { data: { path }, error: null };
        });
      },
      createMemberProfileImageUrl(path) {
        if (!isValidMemberProfileImagePath(path)) {
          return Promise.resolve({ data: null, error: new Error('Path foto profil member tidak valid.') });
        }
        return execute(async (client) => {
          const result = await client.storage
            .from(memberProfileImageBucket)
            .createSignedUrl(path, 300);
          if (result.error) return { data: null, error: result.error };
          if (!result.data?.signedUrl) {
            return { data: null, error: new Error('URL foto profil member tidak berhasil dibuat.') };
          }
          return { data: { url: result.data.signedUrl }, error: null };
        });
      },
      removeMemberProfileImage(path) {
        if (!isValidMemberProfileImagePath(path)) {
          return Promise.resolve({ data: null, error: new Error('Path foto profil member tidak valid.') });
        }
        return execute((client) => client.storage.from(memberProfileImageBucket).remove([path]));
      },
      deleteAdminMember(input = {}) {
        return execute((client) => invokeApi(client, '/api/manage-member', {
          action: 'delete',
          member_id: input.memberId,
        }));
      },
      importMembers(rows = []) {
        if (!Array.isArray(rows) || rows.length === 0) {
          return Promise.resolve({ data: null, error: new Error('Daftar member untuk impor harus berisi minimal satu baris.') });
        }
        return execute((client) => invokeApi(client, '/api/import-members', { rows }, 'results'));
      },
      saveStaffAccount(input = {}) {
        const body = {
          action: input.id ? 'update' : 'create',
          ...(input.id ? { profile_id: input.id } : {}),
          ...Object.fromEntries(['full_name', 'email', 'role', 'status', 'employee_id', 'password']
            .filter((field) => input[field] !== undefined)
            .map((field) => [field, input[field]])),
        };
        return execute((client) => invokeApi(client, '/api/manage-staff', body));
      },
      deleteAdminStaff(input = {}) {
        return execute((client) => invokeApi(client, '/api/manage-staff', {
          action: 'delete',
          ...(input.profileId ? { profile_id: input.profileId } : {}),
          ...(input.staffAccountId ? { staff_account_id: input.staffAccountId } : {}),
        }));
      },
      setMemberStatus(input = {}) {
        const body = {
          member_id: input.memberId,
          account_status: input.accountStatus,
        };
        return execute((client) => invokeApi(client, '/api/manage-member', body));
      },
      reviewServiceTransaction(transactionId, decision) {
        const functions = {
          approve: 'approve_service_transaction',
          reject: 'reject_service_transaction',
        };
        const rpc = functions[decision];
        if (!rpc) return Promise.resolve({ data: null, error: new Error('Keputusan transaksi tidak valid.') });
        return execute((client) => client.rpc(rpc, { p_transaction_id: transactionId }));
      },
      recordAttendance(input = {}) {
        return execute((client) => client.rpc('record_attendance', {
          p_category: input.category,
          p_record_id: input.recordId,
          p_action: input.action,
          p_attendance_type: input.attendanceType || 'gym',
        }));
      },
      scanAttendance(input = {}) {
        return execute((client) => client.rpc('scan_attendance', {
          p_category: input.category,
          p_record_id: input.recordId,
          p_attendance_type: input.attendanceType || 'gym',
        }));
      },
      recordManualAttendance(input = {}) {
        return execute((client) => client.rpc('record_manual_attendance', {
          p_category: input.category,
          p_record_id: input.recordId,
          p_status: input.status,
          p_attendance_type: input.attendanceType || 'gym',
        }));
      },
      updateManualAttendance(input = {}) {
        return execute((client) => client.rpc('update_manual_attendance', {
          p_attendance_id: input.attendanceId,
          p_category: input.category,
          p_status: input.status,
        }));
      },
      deleteAttendanceRecord(input = {}) {
        return execute((client) => client.rpc('delete_attendance_record', {
          p_attendance_id: input.attendanceId,
          p_category: input.category,
        }));
      },
      checkoutProductSale(input = {}) {
        return execute((client) => client.rpc('checkout_product_sale', {
          p_items: (input.items || []).map((item) => ({
            product_id: item.productId,
            quantity: item.quantity,
          })),
          p_member_id: input.memberId || null,
          p_payment_method: input.paymentMethod,
        }));
      },
      checkoutServiceOfferings(input = {}) {
        const items = Array.isArray(input.items) ? input.items : [];
        return execute((client) => client.rpc('checkout_service_offerings', {
          p_member_id: input.memberId || null,
          p_items: items.map((item) => ({
            product_id: item.productId ?? item.product_id,
            quantity: item.quantity,
          })),
          p_payment_method: input.paymentMethod,
        }));
      },
      checkoutMixedCashierSale(input = {}) {
        const mapItems = (items) => (Array.isArray(items) ? items : []).map((item) => ({
          product_id: item.productId ?? item.product_id,
          quantity: item.quantity,
        }));
        return execute((client) => client.rpc('checkout_mixed_cashier_sale', {
          p_product_items: mapItems(input.productItems),
          p_service_items: mapItems(input.serviceItems),
          p_member_id: input.memberId || null,
          p_payment_method: input.paymentMethod,
        }));
      },
      getMemberProducts() {
        return execute((client) => client
          .from('products')
          .select('id, name, category, unit_price, stock')
          .eq('status', 'Aktif'));
      },
      createMemberProductOrder(input = {}) {
        const items = Array.isArray(input.items) ? input.items : [];
        return execute((client) => client.rpc('create_member_product_order', {
          p_items: items.map((item) => ({
            product_id: item.productId ?? item.product_id,
            quantity: item.quantity,
          })),
          p_payment_method: input.paymentMethod,
          p_receipt_path: input.receiptPath || null,
        }));
      },
      createGuestProductOrder(input = {}) {
        const items = Array.isArray(input.items) ? input.items : [];
        return execute((client) => client.rpc('create_guest_product_order', {
          p_guest_name: input.guestName,
          p_guest_email: input.guestEmail,
          p_items: items.map((item) => ({
            product_id: item.productId ?? item.product_id,
            quantity: item.quantity,
          })),
          p_payment_method: input.paymentMethod,
        }));
      },
      reviewProductOrder(orderId, decision) {
        return execute((client) => client.rpc('review_member_product_order', {
          p_sale_id: orderId,
          p_decision: decision,
        }));
      },
      sendProductReceipt(saleId) {
        return execute((client) => invokeApi(client, '/api/send-product-receipt', { saleId }));
      },
      clearRejectedOrderProof(orderId) {
        return execute((client) => client.rpc('clear_rejected_order_proof', {
          p_sale_id: orderId,
        }));
      },
      saveGymSettings(input = {}) {
        const values = {
          id: 1,
          gym_name: String(input.gymName || '').trim(),
          address: String(input.address || '').trim(),
          phone: String(input.phone || '').trim(),
          email: String(input.email || '').trim().toLowerCase(),
          opening_hours: String(input.openingHours || '').trim(),
        };
        return execute((client) => client
          .from('gym_settings')
          .upsert(values, { onConflict: 'id' })
          .select('gym_name, address, phone, email, opening_hours')
          .maybeSingle());
      },
    };
  }

  const api = createDataAccess();
  api.createDataAccess = createDataAccess;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MaxGymData = api;
})(globalThis);
