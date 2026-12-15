import { HttpError } from './http-error.js';

export const MENU_CATEGORIES = ['Makanan', 'Paket', 'Minuman', 'Tambahan'];
export const ORDER_STATUSES = ['Menunggu', 'Diproses', 'Selesai', 'Dibatalkan'];
export const CHICKEN_PART_COLUMNS = {
  dada: { column: 'stok_dada', label: 'dada' },
  pahaBawah: { column: 'stok_paha_bawah', label: 'paha bawah' },
  sayap: { column: 'stok_sayap', label: 'sayap' },
  pahaAtas: { column: 'stok_paha_atas', label: 'paha atas' },
};

const STOCK_FIELD_MAP = {
  stokUmum: 'stok_umum',
  stokDada: 'stok_dada',
  stokPahaBawah: 'stok_paha_bawah',
  stokSayap: 'stok_sayap',
  stokPahaAtas: 'stok_paha_atas',
};

function fail(message, errors = undefined) {
  throw new HttpError(400, message, errors);
}

export function validateLoginPayload(body = {}) {
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const errors = {};
  if (!email) errors.email = 'Email pemilik wajib diisi.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Format email tidak valid.';
  if (!password.trim()) errors.password = 'Kata sandi wajib diisi.';
  else if (password.trim().length < 6) errors.password = 'Kata sandi minimal 6 karakter.';
  if (Object.keys(errors).length) fail(Object.values(errors)[0], errors);
  return { email, password };
}

export function validateMenuPayload(body = {}, { partial = false } = {}) {
  const data = {};
  const errors = {};
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key);

  if (!partial || has('name')) {
    const name = String(body.name ?? '').trim();
    if (!name) errors.name = 'Nama menu wajib diisi.';
    else if (name.length < 3 || name.length > 80) errors.name = 'Nama menu harus antara 3 hingga 80 karakter.';
    else data.name = name;
  }

  if (!partial || has('category')) {
    const category = String(body.category || 'Makanan');
    if (!MENU_CATEGORIES.includes(category)) errors.category = 'Kategori menu tidak valid.';
    else data.category = category;
  }

  if (!partial || has('price')) {
    const raw = body.price;
    const price = Number(raw);
    if (raw === '' || raw === null || !Number.isFinite(price) || price <= 0) {
      errors.price = 'Harga menu harus lebih dari Rp0.';
    } else if (price < 500 || price > 1000000) {
      errors.price = 'Harga menu harus antara Rp500 hingga Rp1.000.000.';
    } else if (!Number.isInteger(price)) {
      errors.price = 'Harga menu harus berupa angka bulat.';
    } else data.price = price;
  }

  if (!partial || has('description')) {
    const description = String(body.description || '').trim();
    if (description.length > 240) errors.description = 'Deskripsi menu maksimal 240 karakter.';
    else data.description = description;
  }

  if (!partial || has('available')) {
    if (body.available === undefined && !partial) data.available = true;
    else if (typeof body.available === 'boolean') data.available = body.available;
    else if (body.available === 0 || body.available === 1) data.available = Boolean(body.available);
    else errors.available = 'Status ketersediaan menu tidak valid.';
  }

  const inventoryContextProvided =
    !partial || has('name') || has('category') || Object.keys(STOCK_FIELD_MAP).some(has);
  if (inventoryContextProvided) {
    const name = String(data.name ?? body.name ?? '').trim();
    const category = String(data.category ?? body.category ?? 'Makanan');
    const chickenStock = category === 'Paket' || (
      category === 'Makanan' &&
      /(?:ayam|chicken)/i.test(name) &&
      !/chicken\s+katsu/i.test(name)
    );
    const generalStock = category === 'Makanan' && !chickenStock;

    for (const [apiField, dbColumn] of Object.entries(STOCK_FIELD_MAP)) {
      const isGeneralField = apiField === 'stokUmum';
      const applies = isGeneralField ? generalStock : chickenStock;
      if (!applies) {
        if (!partial || has('name') || has('category')) data[dbColumn] = 0;
        continue;
      }
      if (!partial || has(apiField)) {
        const raw = body[apiField] ?? (partial ? undefined : 0);
        if (raw === undefined) continue;
        const value = Number(raw);
        if (raw === '' || raw === null || !Number.isInteger(value) || value < 0 || value > 1000000) {
          const label = isGeneralField
            ? 'menu'
            : `ayam ${apiField.replace('stok', '').replace(/([A-Z])/g, ' $1').trim().toLowerCase()}`;
          errors[apiField] = `Stok ${label} harus berupa bilangan bulat antara 0 hingga 1.000.000.`;
        } else data[dbColumn] = value;
      }
    }
  }

  if (Object.keys(errors).length) fail(Object.values(errors)[0], errors);
  return data;
}

export function validateOrderPayload(body = {}) {
  const customerName = String(body.customerName || '').trim();
  const rawPhone = String(body.customerPhone || '').trim();
  const notes = String(body.notes || '').trim();
  const errors = {};
  if (!customerName) errors.customerName = 'Nama pemesan wajib diisi.';
  else if (customerName.length < 2 || customerName.length > 60) errors.customerName = 'Nama pemesan harus antara 2 hingga 60 karakter.';
  else if (!/[a-zA-Z0-9]/.test(customerName)) errors.customerName = 'Nama pemesan harus mengandung huruf atau angka.';

  let customerPhone = '';
  if (rawPhone) {
    let digits = rawPhone.replace(/[^0-9]/g, '');
    if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
    if (!/^62\d{7,14}$/.test(digits) && !/^\d{9,16}$/.test(digits)) {
      errors.customerPhone = 'Format nomor WhatsApp tidak valid (contoh: 081234567890).';
    } else {
      customerPhone = digits;
    }
  }

  if (notes.length > 200) errors.notes = 'Catatan pesanan maksimal 200 karakter.';

  const items = body.items;
  if (!Array.isArray(items) || items.length === 0) {
    errors.items = 'Pilih minimal satu menu sebelum mengirim pesanan.';
  } else if (items.length > 50) {
    errors.items = 'Pesanan maksimal berisi 50 baris menu.';
  } else {
    for (const [index, item] of items.entries()) {
      if (!item || item.menuId === undefined || item.menuId === null || String(item.menuId).trim() === '') {
        errors.items = `Menu pada baris ${index + 1} tidak valid.`;
        break;
      }
      if (!Number.isInteger(Number(item.qty)) || Number(item.qty) <= 0) {
        errors.items = 'Jumlah pesanan setiap menu harus lebih dari 0.';
        break;
      }
      if (Number(item.qty) > 99) {
        errors.items = 'Jumlah pesanan per menu maksimal 99 porsi.';
        break;
      }
      if (item.options !== undefined && item.options !== null && (typeof item.options !== 'object' || Array.isArray(item.options))) {
        errors.items = `Opsi menu pada baris ${index + 1} tidak valid.`;
        break;
      }
    }
  }
  if (Object.keys(errors).length) fail(Object.values(errors)[0], errors);
  return { customerName, customerPhone, notes, items };
}

export function validateTrackCode(code = '') {
  const normalized = String(code || '').trim().toUpperCase();
  if (!/^PK-\d{3,6}$/.test(normalized)) {
    fail('Format kode pesanan tidak valid. Gunakan format PK-XXXX (contoh: PK-1005).', {
      trackCode: 'Format kode pesanan tidak valid. Gunakan format PK-XXXX (contoh: PK-1005).',
    });
  }
  return normalized;
}

export function validateOrderStatus(status) {
  if (!ORDER_STATUSES.includes(status)) {
    fail('Status pesanan tidak valid.', { status: 'Pilih status pesanan yang tersedia.' });
  }
  return status;
}
