import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../utils/http-error.js';
import { createOrder, getOrderByCode, listOrders, updateOrderStatus } from '../services/order.service.js';
import { validateTrackCode } from '../utils/validation.js';
import { answerStoreQuestion, draftAutomaticOrder } from '../services/ai.service.js';
import { handleInboundWhatsAppWebhook, sendWhatsAppMessage } from '../services/whatsapp.service.js';

const router = Router();
const customerChatLimit = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Batas pertanyaan tercapai. Coba lagi sebentar.' },
});
const customerAiOrderLimit = rateLimit({
  windowMs: 60_000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Batas pemesanan otomatis tercapai. Coba lagi sebentar.' },
});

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

router.post('/ai-create', customerAiOrderLimit, asyncHandler(async (req, res) => {
  const draft = await draftAutomaticOrder(req.body?.text);
  const created = await createOrder({
    customerName: String(req.body?.customerName || draft.customerName || 'Pelanggan').trim(),
    customerPhone: req.body?.customerPhone || '',
    notes: String(req.body?.notes || draft.notes || '').trim(),
    items: draft.items,
  });
  res.status(201).json({ ...created, aiSource: draft.source });
}));

router.post('/whatsapp-draft', asyncHandler(async (req, res) => {
  res.json(await draftAutomaticOrder(req.body.text));
}));

router.post('/whatsapp-send', requireAuth, asyncHandler(async (req, res) => {
  res.json(await sendWhatsAppMessage({
    phone: req.body?.phone || req.body?.target,
    message: req.body?.message,
  }));
}));

router.post('/whatsapp-webhook', asyncHandler(async (req, res) => {
  res.json(await handleInboundWhatsAppWebhook({
    payload: req.body,
    secretHeader: String(req.headers['x-webhook-secret'] || ''),
  }));
}));

router.post('/chat', customerChatLimit, asyncHandler(async (req, res) => {
  res.json(await answerStoreQuestion(req.body?.question));
}));

// Pembeli dapat mengirim pesanan tanpa login.
router.post('/', asyncHandler(async (req, res) => {
  res.status(201).json(await createOrder(req.body));
}));

router.patch('/:id/status', requireAuth, asyncHandler(async (req, res) => {
  res.json(await updateOrderStatus(req.params.id, req.body.status));
}));

export default router;
