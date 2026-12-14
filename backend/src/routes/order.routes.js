import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../utils/http-error.js';
import { createOrder, getOrderByCode, listOrders, updateOrderStatus } from '../services/order.service.js';
import { validateTrackCode } from '../utils/validation.js';
import { draftAutomaticOrder } from '../services/ai.service.js';

const router = Router();

// Endpoint ini publik agar pelanggan dapat memeriksa status pesanannya.
router.get('/code/:code', asyncHandler(async (req, res) => {
  const code = validateTrackCode(req.params.code);
  res.json(await getOrderByCode(code));
}));

router.get('/', requireAuth, asyncHandler(async (_req, res) => {
  res.json(await listOrders());
}));

router.post('/ai-draft', asyncHandler(async (req, res) => {
  res.json(await draftAutomaticOrder(req.body.text));
}));

router.post('/whatsapp-draft', asyncHandler(async (req, res) => {
  res.json(await draftAutomaticOrder(req.body.text));
}));

// Pembeli dapat mengirim pesanan tanpa login.
router.post('/', asyncHandler(async (req, res) => {
  res.status(201).json(await createOrder(req.body));
}));

router.patch('/:id/status', requireAuth, asyncHandler(async (req, res) => {
  res.json(await updateOrderStatus(req.params.id, req.body.status));
}));

export default router;
