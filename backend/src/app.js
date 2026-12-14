import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import authRoutes from './routes/auth.routes.js';
import menuRoutes from './routes/menu.routes.js';
import orderRoutes from './routes/order.routes.js';
import reportRoutes from './routes/report.routes.js';
import { HttpError } from './utils/http-error.js';
import { openApiDocument } from './openapi.js';

const app = express();
const allowedOrigins = String(process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.disable('x-powered-by');
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('Origin tidak diizinkan oleh konfigurasi CORS.'));
    }
  },
}));
app.use(express.json({ limit: '1mb' }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'PesanKu API' });
});
app.get('/api/openapi.json', (_req, res) => res.json(openApiDocument));
app.use('/api/auth', authRoutes);
app.use('/api/menus', menuRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/reports', reportRoutes);

app.use((_req, _res, next) => next(new HttpError(404, 'Endpoint tidak ditemukan.')));

app.use((error, _req, res, _next) => {
  if (error.message === 'Origin tidak diizinkan oleh konfigurasi CORS.') {
    return res.status(403).json({ message: error.message });
  }
  const status = Number(error.status) || 500;
  if (status >= 500) console.error(error);
  return res.status(status).json({
    message: status >= 500 ? 'Terjadi kesalahan pada server.' : error.message,
    ...(error.errors ? { errors: error.errors } : {}),
  });
});

export default app;
