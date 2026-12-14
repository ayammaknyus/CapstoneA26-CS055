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
  const [revenueRows] = await pool.query(
    `SELECT DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d') AS date,
            SUM(total_amount) AS revenue
     FROM orders
     WHERE status <> 'Dibatalkan'
     GROUP BY DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d')
     ORDER BY date ASC`
  );

  const dailyRows = revenueRows.map((row) => ({
    date: row.date,
    revenue: Number(row.revenue || 0),
  }));
  const totalRevenue = dailyRows.reduce((total, row) => total + row.revenue, 0);
  const periodStart = dailyRows[0]?.date || '';
  const periodEnd = dailyRows.at(-1)?.date || '';
  const observedDays = daySpan(periodStart, periodEnd);
  const initialCapital = Number(settings?.initial_capital || 0);
  const monthlyOperatingCost = Number(settings?.monthly_operating_cost || 0);
  const estimatedMonthlyRevenue = observedDays
    ? Math.round((totalRevenue / observedDays) * DAYS_PER_MONTH)
    : 0;
  const estimatedMonthlyProfit = estimatedMonthlyRevenue - monthlyOperatingCost;

  let forecastStatus = 'needs-capital';
  if (initialCapital > 0 && observedDays < MIN_FORECAST_DAYS) forecastStatus = 'insufficient-history';
  else if (initialCapital > 0 && estimatedMonthlyProfit <= 0) forecastStatus = 'not-profitable';
  else if (initialCapital > 0 && estimatedMonthlyProfit > 0) forecastStatus = 'estimated';

  return {
    settings: { initialCapital, monthlyOperatingCost },
    period: { startDate: periodStart, endDate: periodEnd, observedDays },
    metrics: {
      revenue: totalRevenue,
      estimatedMonthlyRevenue,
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
  const monthlyOperatingCost = amount(body.monthlyOperatingCost, 'Biaya operasional / kontrak tempat per bulan');

  await pool.execute(
    `INSERT INTO finance_settings (id, initial_capital, monthly_operating_cost)
     VALUES (1, ?, ?)
     ON DUPLICATE KEY UPDATE initial_capital = VALUES(initial_capital),
                             monthly_operating_cost = VALUES(monthly_operating_cost)`,
    [initialCapital, monthlyOperatingCost]
  );

  return getFinanceReport();
}