const bearer = [{ bearerAuth: [] }];
const jsonBody = (schema) => ({
  required: true,
  content: { 'application/json': { schema } },
});

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'PesanKu API',
    version: '1.0.0',
    description: 'API pemesanan, operasional warung, laporan, dan layanan AI.',
  },
  servers: [{ url: '/api' }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Error: { type: 'object', properties: { message: { type: 'string' } } },
      IntentRequest: { type: 'object', required: ['text'], properties: { text: { type: 'string' } } },
      ChatRequest: { type: 'object', required: ['question'], properties: { question: { type: 'string', maxLength: 1000 } } },
    },
  },
  paths: {
    '/health': { get: { summary: 'Status API', responses: { 200: { description: 'API aktif' } } } },
    '/auth/login': { post: { summary: 'Login pemilik', requestBody: jsonBody({ type: 'object', required: ['email', 'password'], properties: { email: { type: 'string', format: 'email' }, password: { type: 'string' } } }), responses: { 200: { description: 'Sesi berhasil dibuat' }, 401: { description: 'Kredensial tidak valid' } } } },
    '/menus': { get: { summary: 'Daftar menu', responses: { 200: { description: 'Daftar menu' } } }, post: { summary: 'Tambah menu', security: bearer, responses: { 201: { description: 'Menu dibuat' } } } },
    '/orders': { get: { summary: 'Daftar pesanan (pemilik)', security: bearer, responses: { 200: { description: 'Daftar pesanan' } } }, post: { summary: 'Buat pesanan', responses: { 201: { description: 'Pesanan dibuat' } } } },
    '/orders/whatsapp-draft': { post: { summary: 'Susun draft dari teks copas', requestBody: jsonBody({ type: 'object', required: ['text'], properties: { text: { type: 'string' } } }), responses: { 200: { description: 'Draft pesanan' } } } },
    '/orders/chat': { post: { summary: 'Chatbot pelanggan publik tentang menu dan pemesanan', requestBody: jsonBody({ type: 'object', required: ['question'], properties: { question: { type: 'string', maxLength: 1000 } } }), responses: { 200: { description: 'Jawaban berbasis menu dan FAQ' }, 429: { description: 'Batas pertanyaan tercapai' } } } },
    '/reports/ai/history': { get: { summary: 'Riwayat respons AI', security: bearer, parameters: [{ in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 100 } }], responses: { 200: { description: 'Riwayat AI' } } } },
    '/reports/ai/intent': { post: { summary: 'Klasifikasi intent lokal', security: bearer, requestBody: jsonBody({ $ref: '#/components/schemas/IntentRequest' }), responses: { 200: { description: 'Kelas, skor, dan evaluasi' } } } },
    '/reports/ai/chat': { post: { summary: 'Asisten pemilik untuk omzet dan estimasi laba', security: bearer, requestBody: jsonBody({ $ref: '#/components/schemas/ChatRequest' }), responses: { 200: { description: 'Jawaban analitik dengan sumber data' } } } },
    '/reports/forecast': { get: { summary: 'Prakiraan penjualan', security: bearer, responses: { 200: { description: 'Hasil forecast terbaru' } } } },
    '/reports/forecast/run': { post: { summary: 'Hitung prakiraan penjualan', security: bearer, responses: { 200: { description: 'Hasil evaluasi dan prakiraan' } } } },
  },
};
