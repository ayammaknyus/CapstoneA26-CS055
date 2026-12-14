import pool from '../config/database.js';
import { HttpError } from '../utils/http-error.js';

const MAX_AMOUNT = 1000000000000;
const DAYS_PER_MONTH = 30;
const MIN_FORECAST_DAYS = 90;

function amount(value, label) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_AMOUNT) {
    throw new HttpError(400, `${label} harus berupa bilangan bulat antara Rp0 dan Rp1.000.000.000.000.`);
  }
  return parsed;
}

function daySpan(startDate, endDate) {
  if (!startDate || !endDate) return 0;
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  return Math.floor((end - start) / 86400000) + 1;
}

export async function getFinanceReport() {
  const [[settings]] = await pool.query(
    'SELECT initial_capital, monthly_operating_cost FROM finance_settings WHERE id = 1'
  );
  const [menuRows] = await pool.query(
    `SELECT m.id, m.name, m.price, mc.unit_cost
     FROM menus m
     LEFT JOIN menu_costs mc ON mc.menu_id = m.id
     ORDER BY m.name ASC`
  );
  const [revenueRows] = await pool.query(
    `SELECT DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d') AS date,
            SUM(total_amount) AS revenue
     FROM orders
     WHERE status <> 'Dibatalkan'
     GROUP BY DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d')
     ORDER BY date ASC`
  );
  const [costRows] = await pool.query(
    `SELECT DATE_FORMAT(DATE_ADD(o.created_at, INTERVAL 7 HOUR), '%Y-%m-%d') AS date,
            SUM(CASE WHEN mc.unit_cost IS NULL THEN oi.qty ELSE 0 END) AS uncostedItems,
            SUM(CASE WHEN mc.unit_cost IS NULL THEN 0 ELSE mc.unit_cost * oi.qty END) AS costOfGoods
     FROM order_items oi
     INNER JOIN orders o ON o.id = oi.order_id
     LEFT JOIN menu_costs mc ON mc.menu_id = oi.menu_id
     WHERE o.status <> 'Dibatalkan'
     GROUP BY DATE_FORMAT(DATE_ADD(o.created_at, INTERVAL 7 HOUR), '%Y-%m-%d')
     ORDER BY date ASC`
  );

  const costsByDate = new Map(costRows.map((row) => [row.date, row]));
  const dailyRows = revenueRows.map((row) => {
    const costs = costsByDate.get(row.date);
    return {
      date: row.date,
      revenue: Number(row.revenue || 0),
      costOfGoods: Number(costs?.costOfGoods || 0),
      uncostedItems: Number(costs?.uncostedItems || 0),
    };
  });
  const totalRevenue = dailyRows.reduce((total, row) => total + row.revenue, 0);
  const totalCostOfGoods = dailyRows.reduce((total, row) => total + row.costOfGoods, 0);
  const uncostedItems = dailyRows.reduce((total, row) => total + row.uncostedItems, 0);
  const periodStart = dailyRows[0]?.date || '';
  const periodEnd = dailyRows.at(-1)?.date || '';
  const observedDays = daySpan(periodStart, periodEnd);
  const initialCapital = Number(settings?.initial_capital || 0);
  const monthlyOperatingCost = Number(settings?.monthly_operating_cost || 0);
  const estimatedMonthlyRevenue = observedDays
    ? Math.round((totalRevenue / observedDays) * DAYS_PER_MONTH)
    : 0;
  const estimatedMonthlyCostOfGoods = observedDays && uncostedItems === 0
    ? Math.round((totalCostOfGoods / observedDays) * DAYS_PER_MONTH)
    : null;
  const estimatedMonthlyProfit = estimatedMonthlyCostOfGoods === null
    ? null
    : estimatedMonthlyRevenue - estimatedMonthlyCostOfGoods - monthlyOperatingCost;

  let forecastStatus = 'needs-capital';
  if (initialCapital > 0 && observedDays < MIN_FORECAST_DAYS) forecastStatus = 'insufficient-history';
  else if (initialCapital > 0 && uncostedItems > 0) forecastStatus = 'needs-menu-costs';
  else if (initialCapital > 0 && estimatedMonthlyProfit !== null && estimatedMonthlyProfit <= 0) {
    forecastStatus = 'not-profitable';
  } else if (initialCapital > 0 && estimatedMonthlyProfit > 0) forecastStatus = 'estimated';

  return {
    settings: { initialCapital, monthlyOperatingCost },
    menus: menuRows.map((row) => ({
      id: String(row.id),
      name: row.name,
      price: Number(row.price),
      unitCost: row.unit_cost === null ? null : Number(row.unit_cost),
    })),
    period: { startDate: periodStart, endDate: periodEnd, observedDays },
    metrics: {
      revenue: totalRevenue,
      costOfGoods: uncostedItems === 0 ? totalCostOfGoods : null,
      uncostedItems,
      estimatedMonthlyRevenue,
      estimatedMonthlyCostOfGoods,
      estimatedMonthlyProfit,
      estimatedMonthsToBreakEven: forecastStatus === 'estimated'
        ? Number((initialCapital / estimatedMonthlyProfit).toFixed(1))
        : null,
    },
    forecastStatus,
  };
}

export async function saveFinanceSettings(body = {}) {
  const initialCapital = amount(body.initialCapital, 'Modal awal');
  const monthlyOperatingCost = amount(body.monthlyOperatingCost, 'Biaya operasional bulanan');
  if (!Array.isArray(body.menuCosts)) {
    throw new HttpError(400, 'Daftar HPP menu tidak valid.');
  }

  const seenMenuIds = new Set();
  const menuCosts = body.menuCosts.map((item) => {
    const menuId = String(item?.menuId || '').trim();
    if (!menuId || seenMenuIds.has(menuId)) throw new HttpError(400, 'Menu HPP tidak valid atau duplikat.');
    seenMenuIds.add(menuId);
    return {
      menuId,
      unitCost: item.unitCost === null || item.unitCost === ''
        ? null
        : amount(item.unitCost, 'HPP menu'),
    };
  });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [menuRows] = await connection.query('SELECT id FROM menus');
    const knownMenuIds = new Set(menuRows.map((row) => String(row.id)));
    if (menuCosts.some((item) => !knownMenuIds.has(item.menuId))) {
      throw new HttpError(400, 'Ada menu HPP yang sudah tidak tersedia. Muat ulang halaman.');
    }

    await connection.execute(
      `INSERT INTO finance_settings (id, initial_capital, monthly_operating_cost)
       VALUES (1, ?, ?)
       ON DUPLICATE KEY UPDATE initial_capital = VALUES(initial_capital),
                               monthly_operating_cost = VALUES(monthly_operating_cost)`,
      [initialCapital, monthlyOperatingCost]
    );
    for (const item of menuCosts) {
      if (item.unitCost === null) {
        await connection.execute('DELETE FROM menu_costs WHERE menu_id = ?', [item.menuId]);
      } else {
        await connection.execute(
          `INSERT INTO menu_costs (menu_id, unit_cost) VALUES (?, ?)
           ON DUPLICATE KEY UPDATE unit_cost = VALUES(unit_cost)`,
          [item.menuId, item.unitCost]
        );
      }
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  return getFinanceReport();
}