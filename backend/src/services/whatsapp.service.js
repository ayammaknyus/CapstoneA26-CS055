import { HttpError } from '../utils/http-error.js';
import { answerStoreQuestion, saveAiHistory } from './ai.service.js';

const DEFAULT_FONNTE_URL = 'https://api.fonnte.com/send';

export function normalizeWhatsAppPhone(rawPhone, { required = false } = {}) {
  const raw = String(rawPhone || '').trim();
  if (!raw) {
    if (required) throw new HttpError(400, 'Nomor WhatsApp wajib diisi.');
    return '';
  }
  let digits = raw.replace(/[^0-9]/g, '');
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  }
  if (!/^62\d{7,14}$/.test(digits) && !/^\d{9,16}$/.test(digits)) {
    throw new HttpError(400, 'Format nomor WhatsApp tidak valid (contoh: 081234567890 atau 6281234567890).', {
      customerPhone: 'Format nomor WhatsApp tidak valid (contoh: 081234567890).',
    });
  }
  return digits;
}

export function getWhatsAppConfig() {
  const apiUrl = String(process.env.WHATSAPP_API_URL || DEFAULT_FONNTE_URL).trim();
  const apiKey = String(process.env.WHATSAPP_API_KEY || '').trim();
  const ownerPhone = String(process.env.WHATSAPP_OWNER_PHONE || '').trim();
  return { apiUrl, apiKey, ownerPhone };
}

export async function sendWhatsAppMessage({ phone, message }) {
  const normalizedPhone = normalizeWhatsAppPhone(phone, { required: true });
  const cleanMessage = String(message || '').trim().slice(0, 4000);
  if (!cleanMessage) {
    throw new HttpError(400, 'Isi pesan WhatsApp wajib diisi.');
  }

  const config = getWhatsAppConfig();
  if (process.env.DISABLE_WHATSAPP_OUTBOUND === '1') {
    return { sent: false, status: 'disabled', phone: normalizedPhone, reason: 'DISABLE_WHATSAPP_OUTBOUND=1' };
  }
  if (!config.apiKey) {
    return {
      sent: false,
      status: 'skipped',
      phone: normalizedPhone,
      reason: 'WHATSAPP_API_KEY (token device Fonnte) belum dikonfigurasi.',
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const bodyParams = new URLSearchParams({
      target: normalizedPhone,
      message: cleanMessage,
      countryCode: '62',
    });
    const response = await fetch(config.apiUrl, {
      method: 'POST',
      headers: {
        Authorization: config.apiKey,
      },
      body: bodyParams,
      signal: controller.signal,
    });
    clearTimeout(timer);

    const rawBody = await response.text().catch(() => '');
    let parsedBody = rawBody;
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      // keep raw text
    }

    const fonnteOk = typeof parsedBody === 'object' && parsedBody !== null
      ? parsedBody.status !== false
      : true;
    const sent = response.ok && fonnteOk;

    const result = {
      sent,
      status: response.status,
      phone: normalizedPhone,
      provider: 'fonnte',
      response: parsedBody,
    };
    await saveAiHistory(
      'whatsapp-outbound',
      JSON.stringify({ phone: normalizedPhone, message: cleanMessage }),
      result,
      sent ? 'fonnte' : 'error',
      sent ? 'Terkirim via Fonnte API' : (parsedBody?.reason || `HTTP ${response.status}`)
    );
    return result;
  } catch (error) {
    const failed = {
      sent: false,
      status: 'error',
      phone: normalizedPhone,
      provider: 'fonnte',
      reason: error.message,
    };
    await saveAiHistory(
      'whatsapp-outbound',
      JSON.stringify({ phone: normalizedPhone, message: cleanMessage }),
      failed,
      'error',
      error.message
    );
    return failed;
  }
}

export async function notifyOrderCreated(order) {
  if (!order) return;
  const itemLines = (order.items || [])
    .map((item) => `- ${item.qty}x ${item.name} (Rp${Number(item.subtotal || 0).toLocaleString('id-ID')})`)
    .join('\n');

  if (order.customerPhone) {
    const customerMsg =
      `Halo ${order.customerName}, pesanan Anda di *Warung Nasi Ayam Mak Nyus* berhasil dicatat!\n\n` +
      `Kode Pesanan: *${order.code}*\n` +
      `Status: *${order.status}*\n` +
      `${itemLines}\n` +
      `Total: *Rp${Number(order.totalAmount || 0).toLocaleString('id-ID')}*\n\n` +
      `Gunakan kode ${order.code} pada menu Lacak Pesanan untuk memantau status pesanan Anda.`;
    await sendWhatsAppMessage({ phone: order.customerPhone, message: customerMsg }).catch(() => {});
  }

  const { ownerPhone } = getWhatsAppConfig();
  if (ownerPhone) {
    const ownerMsg =
      `[Pesanan Baru ${order.code}]\nPemesan: ${order.customerName}\n` +
      `${itemLines}\nTotal: Rp${Number(order.totalAmount || 0).toLocaleString('id-ID')}`;
    await sendWhatsAppMessage({ phone: ownerPhone, message: ownerMsg }).catch(() => {});
  }
}

export async function notifyOrderStatusUpdated(order) {
  if (!order?.customerPhone) return;
  const msg =
    `Update Pesanan *${order.code}* (Warung Nasi Ayam Mak Nyus):\n` +
    `Halo ${order.customerName}, status pesanan Anda sekarang: *${order.status}*.`;
  await sendWhatsAppMessage({ phone: order.customerPhone, message: msg }).catch(() => {});
}

export async function handleInboundWhatsAppWebhook({ payload = {}, secretHeader = '' } = {}) {
  const expectedSecret = String(process.env.WHATSAPP_WEBHOOK_SECRET || '').trim();
  if (expectedSecret && secretHeader !== expectedSecret) {
    throw new HttpError(401, 'Webhook secret WhatsApp tidak valid.');
  }

  const rawPhone = payload.sender || payload.pengirim || payload.phone || payload.from || '';
  const rawMessage = String(payload.message || payload.pesan || payload.text || payload.body || '').trim();

  if (!rawPhone || !rawMessage) {
    throw new HttpError(400, 'Payload webhook WhatsApp harus memiliki sender/phone dan message/pesan.');
  }

  const phone = normalizeWhatsAppPhone(rawPhone, { required: true });
  const chatResult = await answerStoreQuestion(rawMessage);
  const delivery = await sendWhatsAppMessage({
    phone,
    message: chatResult.answer,
  });

  return {
    ok: true,
    phone,
    question: rawMessage,
    reply: chatResult.answer,
    classification: chatResult.classification || null,
    delivery,
  };
}
