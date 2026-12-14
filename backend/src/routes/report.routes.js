import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../utils/http-error.js';
import { getFinanceReport, saveFinanceSettings } from '../services/finance.service.js';
import { answerOwnerQuestion, callFlaskAiService, classifyIntent, evaluateIntentClassifier, getMenuRecommendations, getNoteReminders, listAiHistory } from '../services/ai.service.js';
import {
  getAiInsights,
  getDashboardAnalytics,
  getDashboardSummary,
  getDataScienceAnalytics,
  getSalesForecast,
  runSalesForecast,
} from '../services/report.service.js';

const router = Router();
router.use(requireAuth);

router.get('/summary', asyncHandler(async (_req, res) => {
  res.json(await getDashboardSummary());
}));

router.get('/analytics', asyncHandler(async (_req, res) => {
  res.json(await getDashboardAnalytics());
}));

router.get('/data-science', asyncHandler(async (_req, res) => {
  res.json(await getDataScienceAnalytics());
}));

router.get('/forecast', asyncHandler(async (_req, res) => {
  res.json(await getSalesForecast());
}));

router.post('/forecast/run', asyncHandler(async (_req, res) => {
  res.json(await runSalesForecast());
}));

router.get('/ai/insights', asyncHandler(async (_req, res) => {
  res.json(await getAiInsights());
}));

router.get('/finance', asyncHandler(async (_req, res) => {
  res.json(await getFinanceReport());
}));

router.put('/finance', asyncHandler(async (req, res) => {
  res.json(await saveFinanceSettings(req.body));
}));

router.get('/menu-recommendations', asyncHandler(async (_req, res) => {
  res.json(await getMenuRecommendations());
}));

router.get('/note-reminders', asyncHandler(async (_req, res) => {
  res.json(await getNoteReminders());
}));

router.get('/ai/history', asyncHandler(async (req, res) => {
  res.json(await listAiHistory(req.query.limit));
}));

router.post('/ai/intent', asyncHandler(async (req, res) => {
  const text = String(req.body?.text || '').trim();
  if (!text) {
    return res.status(400).json({ message: 'Teks untuk klasifikasi intent wajib diisi.' });
  }
  const flaskResult = await callFlaskAiService('/api/ai/intent', { body: { text } });
  if (flaskResult && flaskResult.classification) {
    return res.json(flaskResult);
  }
  res.json({ text, classification: classifyIntent(text), evaluation: evaluateIntentClassifier(), model: 'naive-bayes-local' });
}));

router.get('/ai/intent/evaluate', asyncHandler(async (_req, res) => {
  const flaskEval = await callFlaskAiService('/api/ai/intent/evaluate', { method: 'GET' });
  if (flaskEval && flaskEval.outOfContextReport) {
    return res.json(flaskEval);
  }
  res.json(evaluateIntentClassifier());
}));

router.post('/ai/chat', asyncHandler(async (req, res) => {
  res.json(await answerOwnerQuestion(req.body?.question));
}));

export default router;
