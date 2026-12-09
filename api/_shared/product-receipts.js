const {
  authorizeAdmin,
  isUuid,
  isValidEmail,
  jsonResult,
  parseJsonBody,
} = require('./authz.js');

const staffRoles = ['kasir', 'super_admin'];
const resendEndpoint = 'https://api.resend.com/emails';
const requestTimeoutMs = 15_000;

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function receiptHtml(sale, items) {
  const rows = items.map((item) => `
    <tr>
      <td>${escapeHtml(item.product_name)}</td>
      <td>${escapeHtml(item.quantity)}</td>
      <td>${escapeHtml(formatCurrency(item.unit_price))}</td>
      <td>${escapeHtml(formatCurrency(item.subtotal))}</td>
    </tr>`).join('');

  return `<!doctype html>
<html lang="id">
  <body>
    <h1>Struk Pembelian Produk</h1>
    <p>Halo ${escapeHtml(sale.guest_name)}, pembayaran pesanan Anda telah disetujui.</p>
    <p>Nomor pesanan: ${escapeHtml(sale.code)}</p>
    <table>
      <thead><tr><th>Produk</th><th>Jumlah</th><th>Harga</th><th>Subtotal</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><th colspan="3">Total</th><td>${escapeHtml(formatCurrency(sale.total_amount))}</td></tr></tfoot>
    </table>
  </body>
</html>`;
}

function formatCurrency(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return 'Rp0';
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

function validGuestSale(sale) {
  return sale
    && sale.member_id === null
    && sale.status === 'Selesai'
    && ['tunai', 'qris'].includes(sale.payment_method)
    && typeof sale.guest_name === 'string'
    && sale.guest_name.trim().length > 0
    && isValidEmail(sale.guest_email);
}

async function setReceiptEmailStatus(adminClient, saleId, status) {
  try {
    const result = await adminClient
      .from('sales')
      .update({ receipt_email_status: status })
      .eq('id', saleId);
    return result?.error || null;
  } catch (error) {
    return error;
  }
}

function createProductReceiptOperation({ createClient, env, fetchImpl = globalThis.fetch }) {
  if (typeof createClient !== 'function') throw new TypeError('A Supabase client factory is required.');
  if (!env || typeof env !== 'object') throw new TypeError('Server environment configuration is required.');
  if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required.');

  return async function sendProductReceipt(request) {
    if (request.method && request.method !== 'POST') {
      return jsonResult(405, { error: 'Metode request tidak didukung.' });
    }

    const authorization = await authorizeAdmin(request, { createClient, env }, staffRoles);
    if (authorization.error) return authorization.error;

    const parsed = await parseJsonBody(request);
    if (parsed.error) return parsed.error;
    const keys = Object.keys(parsed.body);
    if (keys.length !== 1 || keys[0] !== 'saleId' || !isUuid(parsed.body.saleId)) {
      return jsonResult(400, { error: 'ID pesanan tidak valid.' });
    }
    if (!env.RESEND_API_KEY || !env.RECEIPT_EMAIL_FROM) {
      return jsonResult(500, { error: 'Konfigurasi Resend server belum lengkap.' });
    }

    const { adminClient } = authorization;
    let saleResult;
    try {
      saleResult = await adminClient
        .from('sales')
        .select('id, code, member_id, guest_name, guest_email, payment_method, total_amount, status, receipt_email_status')
        .eq('id', parsed.body.saleId)
        .maybeSingle();
    } catch {
      return jsonResult(502, { error: 'Data pesanan tidak dapat diakses.' });
    }
    if (saleResult.error) return jsonResult(500, { error: 'Data pesanan tidak dapat dibaca.' });
    const sale = saleResult.data;
    if (!sale) return jsonResult(404, { error: 'Pesanan tidak ditemukan.' });
    if (!validGuestSale(sale)) {
      return jsonResult(409, { error: 'Struk email hanya tersedia untuk pesanan tamu yang telah disetujui.' });
    }
    if (sale.receipt_email_status === 'sent') {
      return jsonResult(200, { data: { status: 'sent' } });
    }
    if (!['not_sent', 'failed'].includes(sale.receipt_email_status)) {
      return jsonResult(409, { error: 'Status pengiriman struk tidak valid.' });
    }

    let itemResult;
    try {
      itemResult = await adminClient
        .from('sale_items')
        .select('product_name, unit_price, quantity, subtotal')
        .eq('sale_id', sale.id);
    } catch {
      return jsonResult(502, { error: 'Rincian produk pesanan tidak dapat diakses.' });
    }
    if (itemResult.error) return jsonResult(500, { error: 'Rincian produk pesanan tidak dapat dibaca.' });
    if (!Array.isArray(itemResult.data) || itemResult.data.length === 0) {
      return jsonResult(409, { error: 'Rincian produk pesanan tidak tersedia.' });
    }

    let providerResponse;
    try {
      providerResponse = await fetchImpl(resendEndpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `guest-product-receipt-${sale.id}`,
        },
        body: JSON.stringify({
          from: env.RECEIPT_EMAIL_FROM,
          to: [sale.guest_email],
          subject: `Struk pembelian ${sale.code}`,
          html: receiptHtml(sale, itemResult.data),
        }),
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch {
      const updateError = await setReceiptEmailStatus(adminClient, sale.id, 'failed');
      return jsonResult(502, {
        error: updateError
          ? 'Pengiriman email gagal dan status kegagalan tidak dapat disimpan.'
          : 'Email struk gagal dikirim.',
      });
    }

    if (!providerResponse?.ok) {
      const updateError = await setReceiptEmailStatus(adminClient, sale.id, 'failed');
      return jsonResult(502, {
        error: updateError
          ? 'Pengiriman email gagal dan status kegagalan tidak dapat disimpan.'
          : 'Email struk gagal dikirim.',
      });
    }

    const updateError = await setReceiptEmailStatus(adminClient, sale.id, 'sent');
    if (updateError) {
      return jsonResult(500, { error: 'Email terkirim, tetapi status pengiriman struk gagal disimpan.' });
    }
    return jsonResult(200, { data: { status: 'sent' } });
  };
}

module.exports = { createProductReceiptOperation };
