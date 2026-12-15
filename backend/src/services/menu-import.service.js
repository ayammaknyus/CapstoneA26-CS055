import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pool from '../config/database.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_MENU_CSV_PATH = path.resolve(
  currentDir,
  '../../../data-science/data/Dataset A26-CS055.csv'
);

const REQUIRED_COLUMNS = [
  'id',
  'name',
  'category',
  'price',
  'description',
  'available',
  'stok_dada',
  'stok_paha_bawah',
  'stok_sayap',
  'stok_paha_atas',
];

const CHICKEN_STOCK_COLUMNS = [
  'stok_dada',
  'stok_paha_bawah',
  'stok_sayap',
  'stok_paha_atas',
];

export function resolveMenuCsvPath(cliPath) {
  const configuredPath = cliPath || process.env.MENU_CSV_PATH;
  return configuredPath
    ? path.resolve(process.cwd(), configuredPath)
    : DEFAULT_MENU_CSV_PATH;
}

function parseCsvRow(line) {
  const fields = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"' && quoted && line[index + 1] === '"') {
      field += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === ',' && !quoted) {
      fields.push(field);
      field = '';
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error('CSV memiliki tanda kutip yang tidak berpasangan.');
  fields.push(field);
  return fields;
}

function parsePrice(value, rowNumber) {
  const normalized = String(value).trim().replace(/^Rp\s*/i, '').replace(/\./g, '');
  if (!/^\d+$/.test(normalized)) {
    throw new Error(`Harga pada baris ${rowNumber} tidak valid.`);
  }
  const price = Number(normalized);
  if (!Number.isSafeInteger(price) || price < 500 || price > 1000000) {
    throw new Error(`Harga pada baris ${rowNumber} harus antara Rp500 hingga Rp1.000.000.`);
  }
  return price;
}

function parseNonNegativeInteger(value, column, rowNumber) {
  const normalized = String(value).trim();
  if (!/^\d+$/.test(normalized)) {
    throw new Error(`${column} pada baris ${rowNumber} harus bilangan bulat nonnegatif.`);
  }
  const number = Number(normalized);
  if (!Number.isSafeInteger(number) || number > 1000000) {
    throw new Error(`${column} pada baris ${rowNumber} di luar batas yang diizinkan.`);
  }
  return number;
}

export function parseMenuCsv(csv) {
  const lines = String(csv).replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) throw new Error('CSV master menu kosong.');

  const headers = parseCsvRow(lines[0]).map((header) => header.trim());
  const missing = REQUIRED_COLUMNS.filter((column) => !headers.includes(column));
  if (missing.length) {
    throw new Error(`Kolom wajib tidak ditemukan: ${missing.join(', ')}.`);
  }

  const ids = new Set();
  return lines.slice(1).map((line, index) => {
    const rowNumber = index + 2;
    const values = parseCsvRow(line);
    if (values.length !== headers.length) {
      throw new Error(`Jumlah kolom pada baris ${rowNumber} tidak sesuai header CSV.`);
    }
    const row = Object.fromEntries(headers.map((header, column) => [header, values[column].trim()]));
    const id = row.id;
    const name = row.name;
    const category = row.category;
    if (!id || id.length > 36) throw new Error(`ID menu pada baris ${rowNumber} tidak valid.`);
    if (ids.has(id)) throw new Error(`ID menu ${id} muncul lebih dari sekali di CSV.`);
    ids.add(id);
    if (!name || name.length < 3 || name.length > 80) {
      throw new Error(`Nama menu pada baris ${rowNumber} tidak valid.`);
    }
    if (!['Makanan', 'Paket', 'Minuman', 'Tambahan'].includes(category)) {
      throw new Error(`Kategori menu pada baris ${rowNumber} tidak valid.`);
    }
    if (row.description.length > 240) {
      throw new Error(`Deskripsi menu pada baris ${rowNumber} melebihi 240 karakter.`);
    }
    if (!['0', '1'].includes(row.available)) {
      throw new Error(`Status ketersediaan pada baris ${rowNumber} tidak valid.`);
    }

    const price = parsePrice(row.price, rowNumber);
    const isChicken = category === 'Paket' || (
      category === 'Makanan' &&
      /(?:ayam|chicken)/i.test(name) &&
      !/chicken\s+katsu/i.test(name)
    );
    const isGeneralStock = category === 'Makanan' && !isChicken;
    const stocks = Object.fromEntries(CHICKEN_STOCK_COLUMNS.map((column) => [
      column,
      isChicken ? parseNonNegativeInteger(row[column], column, rowNumber) : 0,
    ]));
    const isDori = /dori/i.test(name) || /bukan ayam/i.test(row.description);

    return {
      id,
      name,
      category,
      price,
      description: row.description,
      available: row.available === '1' && !isDori,
      stok_umum: isGeneralStock && row.total_stok_potongan
        ? parseNonNegativeInteger(row.total_stok_potongan, 'total_stok_potongan', rowNumber)
        : 0,
      ...stocks,
    };
  });
}

export async function importMenus(menus, database = pool) {
  if (!Array.isArray(menus) || menus.length === 0) {
    throw new Error('Tidak ada menu yang dapat diimpor.');
  }

  const connection = await database.getConnection();
  try {
    await connection.beginTransaction();
    const ids = menus.map((menu) => menu.id);
    const [existingRows] = await connection.query(
      'SELECT id, name, category FROM menus WHERE id IN (?) FOR UPDATE',
      [ids]
    );
    const existingById = new Map(existingRows.map((row) => [String(row.id), row]));

    for (const menu of menus) {
      const existing = existingById.get(menu.id);
      if (existing && existing.name === menu.name && existing.category === menu.category) {
        await connection.execute(
          `UPDATE menus
           SET price = ?, description = ?, available = ?
           WHERE id = ?`,
          [menu.price, menu.description, menu.available ? 1 : 0, menu.id]
        );
        continue;
      }

      await connection.execute(
        `INSERT INTO menus
          (id, name, category, price, description, available, stok_umum,
           stok_dada, stok_paha_bawah, stok_sayap, stok_paha_atas)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           name = VALUES(name),
           category = VALUES(category),
           price = VALUES(price),
           description = VALUES(description),
           available = VALUES(available),
           stok_umum = VALUES(stok_umum),
           stok_dada = VALUES(stok_dada),
           stok_paha_bawah = VALUES(stok_paha_bawah),
           stok_sayap = VALUES(stok_sayap),
           stok_paha_atas = VALUES(stok_paha_atas)`,
        [
          menu.id,
          menu.name,
          menu.category,
          menu.price,
          menu.description,
          menu.available ? 1 : 0,
          menu.stok_umum,
          menu.stok_dada,
          menu.stok_paha_bawah,
          menu.stok_sayap,
          menu.stok_paha_atas,
        ]
      );
    }

    await connection.commit();
    return { imported: menus.length };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
