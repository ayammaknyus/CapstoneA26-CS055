import pool from '../config/database.js';
import { HttpError } from '../utils/http-error.js';
import { notifyOrderCreated, notifyOrderStatusUpdated } from './whatsapp.service.js';
import {
  CHICKEN_PART_COLUMNS,
  validateOrderPayload,
  validateOrderStatus,
} from '../utils/validation.js';

function isChickenMenu(menu) {
  return menu.category === 'Paket' || (
    menu.category === 'Makanan' &&
    /(?:ayam|chicken)/i.test(menu.name) &&
    !/chicken\s+katsu/i.test(menu.name)
  );
}

function toIso(value) {
  if (value instanceof Date) return value.toISOString();
  if (!value) return new Date().toISOString();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

function parseOptions(value) {
  if (!value) return undefined;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

async function fetchOrders({ id = null, code = null } = {}) {
  let sql = 'SELECT * FROM orders';
  const values = [];
  if (id !== null) {
    sql += ' WHERE id = ?';
    values.push(id);
  } else if (code !== null) {
    sql += ' WHERE code = ?';
    values.push(code);
  }
  sql += ' ORDER BY created_at DESC, id DESC';
  const [rows] = await pool.execute(sql, values);
  if (!rows.length) return id !== null || code !== null ? null : [];

  const ids = rows.map((row) => String(row.id));
  const [itemRows] = await pool.query(
    `SELECT id, order_id, menu_id, menu_name, price, qty, subtotal, options
     FROM order_items WHERE order_id IN (?) ORDER BY id ASC`,
    [ids]
  );
  const itemsByOrder = new Map(ids.map((orderId) => [orderId, []]));
  for (const item of itemRows) {
    const orderId = String(item.order_id);
    const normalized = {
      menuId: item.menu_id === null ? null : String(item.menu_id),
      name: item.menu_name,
      price: Number(item.price),
      qty: Number(item.qty),
      subtotal: Number(item.subtotal),
    };
    const options = parseOptions(item.options);
    if (options) normalized.options = options;
    itemsByOrder.get(orderId)?.push(normalized);
  }

  const orders = rows.map((row) => ({
    id: String(row.id),
    code: row.code,
    customerName: row.customer_name,
    ...(row.customer_phone ? { customerPhone: row.customer_phone } : {}),
    notes: row.notes || '',
    status: row.status,
    createdAt: toIso(row.created_at),
    items: itemsByOrder.get(String(row.id)) || [],
    totalItems: Number(row.total_items),
    totalAmount: Number(row.total_amount),
  }));
  return id !== null || code !== null ? orders[0] : orders;
}

export async function listOrders() {
  return fetchOrders();
}

export async function getOrderById(id) {
  const order = await fetchOrders({ id });
  if (!order) throw new HttpError(404, 'Pesanan tidak ditemukan.');
  return order;
}

export async function getOrderByCode(code) {
  const order = await fetchOrders({ code });
  if (!order) throw new HttpError(404, `Pesanan dengan kode ${code} tidak ditemukan.`);
  return order;
}

export async function createOrder(body) {
  const { customerName, customerPhone, notes, items } = validateOrderPayload(body);
  const connection = await pool.getConnection();
  let newOrderId;

  try {
    await connection.beginTransaction();

    const menuIds = [...new Set(items.map((item) => String(item.menuId)))].sort();
    const [menuRows] = await connection.query(
      'SELECT * FROM menus WHERE id IN (?) ORDER BY id ASC FOR UPDATE',
      [menuIds]
    );
    const menusById = new Map(menuRows.map((menu) => [String(menu.id), menu]));
    const stockRequirements = new Map();
    const normalizedItems = [];

    for (const item of items) {
      const menuId = String(item.menuId);
      const menu = menusById.get(menuId);
      if (!menu) {
        throw new HttpError(404, `Menu ${item.name || menuId} tidak ditemukan. Muat ulang halaman dan coba lagi.`);
      }
      if (!menu.available) throw new HttpError(409, `Menu ${menu.name} sedang tidak tersedia.`);

      const qty = Number(item.qty);
      const price = Number(menu.price);
      const subtotal = price * qty;
      let options;
      if (item.options && typeof item.options === 'object' && !Array.isArray(item.options)) {
        const serialized = JSON.stringify(item.options);
        if (serialized.length > 2000) throw new HttpError(400, 'Opsi kustomisasi menu terlalu panjang.');
        options = item.options;
      }

      if (isChickenMenu(menu)) {
        const partValue = options?.chickenPart;
        const part = CHICKEN_PART_COLUMNS[partValue];
        if (!part) throw new HttpError(400, `Pilih bagian ayam untuk menu ${menu.name}.`);
        const key = `${menuId}:${part.column}`;
        const current = stockRequirements.get(key) || {
          menuId,
          column: part.column,
          label: part.label,
          stockLabel: `Stok ayam ${part.label.toLowerCase()}`,
          menuName: menu.name,
          qty: 0,
        };
        current.qty += qty;
        stockRequirements.set(key, current);
      } else if (menu.category === 'Makanan') {
        const key = `${menuId}:stok_umum`;
        const current = stockRequirements.get(key) || {
          menuId,
          column: 'stok_umum',
          stockLabel: 'Stok menu',
          menuName: menu.name,
          qty: 0,
        };
        current.qty += qty;
        stockRequirements.set(key, current);
      }

      normalizedItems.push({
        menuId,
        name: menu.name,
        price,
        qty,
        subtotal,
        options,
      });
    }

    for (const requirement of stockRequirements.values()) {
      const menu = menusById.get(requirement.menuId);
      const available = Number(menu[requirement.column] || 0);
      if (requirement.qty > available) {
        throw new HttpError(
          409,
          `${requirement.stockLabel} untuk ${requirement.menuName} tidak mencukupi. ` +
            `Stok tersedia ${available}, sedangkan pesanan membutuhkan ${requirement.qty}.`
        );
      }
    }

    for (const requirement of stockRequirements.values()) {
      await connection.execute(
        `UPDATE menus SET \`${requirement.column}\` = \`${requirement.column}\` - ? WHERE id = ?`,
        [requirement.qty, requirement.menuId]
      );
    }

    const totalItems = normalizedItems.reduce((sum, item) => sum + item.qty, 0);
    const totalAmount = normalizedItems.reduce((sum, item) => sum + item.subtotal, 0);
    const [insertOrder] = await connection.execute(
      `INSERT INTO orders (code, customer_name, customer_phone, notes, status, total_items, total_amount, created_at)
       VALUES (NULL, ?, ?, ?, 'Menunggu', ?, ?, ?)`,
      [customerName, customerPhone || null, notes, totalItems, totalAmount, new Date()]
    );
    newOrderId = String(insertOrder.insertId);
    const code = `PK-${String(1000 + Number(insertOrder.insertId)).padStart(4, '0')}`;
    await connection.execute('UPDATE orders SET code = ? WHERE id = ?', [code, newOrderId]);

    for (const item of normalizedItems) {
      await connection.execute(
        `INSERT INTO order_items (order_id, menu_id, menu_name, price, qty, subtotal, options)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          newOrderId,
          item.menuId,
          item.name,
          item.price,
          item.qty,
          item.subtotal,
          item.options ? JSON.stringify(item.options) : null,
        ]
      );
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  const created = await getOrderById(newOrderId);
  void notifyOrderCreated(created);
  return created;
}

export async function updateOrderStatus(id, status) {
  const validStatus = validateOrderStatus(status);
  const [result] = await pool.execute('UPDATE orders SET status = ? WHERE id = ?', [validStatus, id]);
  if (result.affectedRows === 0) {
    const [rows] = await pool.execute('SELECT id FROM orders WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) throw new HttpError(404, 'Pesanan tidak ditemukan.');
  }
  const updated = await getOrderById(id);
  void notifyOrderStatusUpdated(updated);
  return updated;
}
