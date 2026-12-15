const bearer = [{ bearerAuth: [] }];
const jsonBody = (schema) => ({
  required: true,
  content: { 'application/json': { schema } },
});

const errorResponses = {
  400: { description: 'Permintaan atau validasi input gagal', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
  401: { description: 'Token JWT tidak ada atau tidak valid', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
};

export const openApiDocument = {
  openapi: '3.0.3',
  info: {
    title: 'PesanKu API',
    version: '1.1.0',
    description:
      'REST API lengkap PesanKu (Warung Nasi Ayam Mak Nyus) untuk pemesanan, manajemen menu/stok, laporan keuangan, prakiraan penjualan, dan layanan AI/RAG yang terhubung dengan Flask AI Serving API.',
  },
  servers: [{ url: '/api', description: 'Server API PesanKu' }],
  tags: [
    { name: 'System', description: 'Healthcheck & dokumentasi' },
    { name: 'Auth', description: 'Autentikasi pemilik warung (JWT)' },
    { name: 'Menus', description: 'Katalog menu dan stok harian' },
    { name: 'Orders', description: 'Pemesanan, pelacakan, draft salin-tempel, dan chatbot pembeli' },
    { name: 'Reports & AI', description: 'Analitik, keuangan, prakiraan, intent classifier, dan asisten pemilik' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          message: { type: 'string' },
          errors: { type: 'object', additionalProperties: { type: 'string' } },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email', example: 'pemilik@maknyus.id' },
          password: { type: 'string', example: 'maknyus2026' },
        },
      },
      MenuPayload: {
        type: 'object',
        required: ['name', 'category', 'price'],
        properties: {
          name: { type: 'string', example: 'Nasi Ayam Goreng Kremes' },
          category: { type: 'string', enum: ['Makanan', 'Minuman', 'Paket', 'Tambahan'], example: 'Makanan' },
          price: { type: 'integer', minimum: 0, example: 15000 },
          description: { type: 'string', example: 'Ayam goreng + kremesan' },
          available: { type: 'boolean', example: true },
          stokUmum: { type: 'integer', minimum: 0, example: 0 },
          stokDada: { type: 'integer', minimum: 0, example: 20 },
          stokPahaBawah: { type: 'integer', minimum: 0, example: 20 },
          stokSayap: { type: 'integer', minimum: 0, example: 20 },
          stokPahaAtas: { type: 'integer', minimum: 0, example: 20 },
        },
      },
      OrderRequest: {
        type: 'object',
        required: ['customerName', 'items'],
        properties: {
          customerName: { type: 'string', example: 'Budi' },
          customerPhone: { type: 'string', example: '081234567890', description: 'Opsional: untuk menerima notifikasi WhatsApp otomatis via Fonnte' },
          notes: { type: 'string', example: 'Sambal pisah, bungkus' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              required: ['menuId', 'qty'],
              properties: {
                menuId: { type: 'string', example: 'm1' },
                qty: { type: 'integer', minimum: 1, example: 2 },
                options: {
                  type: 'object',
                  properties: {
                    chickenPart: { type: 'string', enum: ['dada', 'pahaAtas', 'pahaBawah', 'sayap'] },
                    jenisNasi: { type: 'string', enum: ['putih', 'daun-jeruk'] },
                    nasiDicetak: { type: 'string', enum: ['ya', 'tidak'] },
                    timun: { type: 'string', enum: ['ya', 'tidak'] },
                  },
                },
              },
            },
          },
        },
      },
      OrderStatusRequest: {
        type: 'object',
        required: ['status'],
        properties: {
          status: { type: 'string', enum: ['Menunggu', 'Diproses', 'Selesai', 'Dibatalkan'] },
        },
      },
      DraftTextRequest: {
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string', example: '1. ayam bawang putih 1 paha atas\nnasi daun jeruk' },
        },
      },
      IntentRequest: {
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string', example: 'Berapa harga Nasi Ayam Goreng Kremes?' },
        },
      },
      ChatRequest: {
        type: 'object',
        required: ['question'],
        properties: {
          question: { type: 'string', maxLength: 1000, example: 'Menu apa yang tersedia hari ini?' },
        },
      },
      FinanceSettingsRequest: {
        type: 'object',
        required: ['initialCapital', 'monthlyOperatingCost'],
        properties: {
          initialCapital: { type: 'integer', minimum: 0, example: 5000000 },
          monthlyOperatingCost: { type: 'integer', minimum: 0, example: 1500000 },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: {
        tags: ['System'],
        summary: 'Status API PesanKu',
        responses: { 200: { description: 'API aktif' } },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Login pemilik warung untuk mendapatkan JWT',
        requestBody: jsonBody({ $ref: '#/components/schemas/LoginRequest' }),
        responses: {
          200: { description: 'Login berhasil, token JWT dikembalikan' },
          400: errorResponses[400],
          401: { description: 'Email atau kata sandi salah' },
        },
      },
    },
    '/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Memeriksa sesi admin aktif',
        security: bearer,
        responses: { 200: { description: 'Data user terautentikasi' }, 401: errorResponses[401] },
      },
    },
    '/menus': {
      get: {
        tags: ['Menus'],
        summary: 'Daftar seluruh menu (publik)',
        responses: { 200: { description: 'Array menu' } },
      },
      post: {
        tags: ['Menus'],
        summary: 'Menambah menu baru (pemilik)',
        security: bearer,
        requestBody: jsonBody({ $ref: '#/components/schemas/MenuPayload' }),
        responses: { 201: { description: 'Menu berhasil dibuat' }, 400: errorResponses[400], 401: errorResponses[401] },
      },
    },
    '/menus/{id}': {
      put: {
        tags: ['Menus'],
        summary: 'Memperbarui menu atau stok (pemilik)',
        security: bearer,
        parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
        requestBody: jsonBody({ $ref: '#/components/schemas/MenuPayload' }),
        responses: { 200: { description: 'Menu diperbarui' }, 404: { description: 'Menu tidak ditemukan' } },
      },
      delete: {
        tags: ['Menus'],
        summary: 'Menghapus menu (pemilik)',
        security: bearer,
        parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Menu dihapus' }, 404: { description: 'Menu tidak ditemukan' } },
      },
    },
    '/orders': {
      get: {
        tags: ['Orders'],
        summary: 'Daftar seluruh pesanan (pemilik)',
        security: bearer,
        responses: { 200: { description: 'Array pesanan' }, 401: errorResponses[401] },
      },
      post: {
        tags: ['Orders'],
        summary: 'Membuat pesanan baru dengan pengurangan stok transaksional (publik)',
        requestBody: jsonBody({ $ref: '#/components/schemas/OrderRequest' }),
        responses: {
          201: { description: 'Pesanan berhasil dibuat beserta kode PK-XXXX' },
          400: errorResponses[400],
          409: { description: 'Stok tidak mencukupi atau menu tidak tersedia' },
        },
      },
    },
    '/orders/code/{code}': {
      get: {
        tags: ['Orders'],
        summary: 'Melacak pesanan berdasarkan kode PK-XXXX (publik)',
        parameters: [{ in: 'path', name: 'code', required: true, schema: { type: 'string', example: 'PK-1001' } }],
        responses: { 200: { description: 'Detail pesanan' }, 404: { description: 'Kode tidak ditemukan' } },
      },
    },
    '/orders/{id}/status': {
      patch: {
        tags: ['Orders'],
        summary: 'Mengubah status pesanan (pemilik)',
        security: bearer,
        parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
        requestBody: jsonBody({ $ref: '#/components/schemas/OrderStatusRequest' }),
        responses: { 200: { description: 'Status diperbarui' }, 400: errorResponses[400], 401: errorResponses[401] },
      },
    },
    '/orders/ai-draft': {
      post: {
        tags: ['Orders'],
        summary: 'Mengubah teks salin-tempel menjadi draft keranjang (manual non-otomatis WA)',
        requestBody: jsonBody({ $ref: '#/components/schemas/DraftTextRequest' }),
        responses: { 200: { description: 'Draft pesanan terstruktur' }, 422: { description: 'Menu tidak terdeteksi' } },
      },
    },
    '/orders/ai-create': {
      post: {
        tags: ['Orders'],
        summary: 'Mengenali teks pesanan lalu langsung menyimpan transaksi tervalidasi',
        requestBody: jsonBody({
          type: 'object',
          required: ['text'],
          properties: {
            text: { type: 'string', maxLength: 5000 },
            customerName: { type: 'string', description: 'Jika kosong, nama pelanggan hasil AI atau “Pelanggan” digunakan.' },
            customerPhone: { type: 'string' },
            notes: { type: 'string' },
          },
        }),
        responses: { 201: { description: 'Pesanan tersimpan dan kode pelacakan dibuat' }, 409: { description: 'Menu tidak tersedia atau stok tidak cukup' }, 422: { description: 'Menu tidak dikenali dari teks' } },
      },
    },
    '/orders/whatsapp-draft': {
      post: {
        tags: ['Orders'],
        summary: 'Alias draft pesanan dari teks copas (manual)',
        requestBody: jsonBody({ $ref: '#/components/schemas/DraftTextRequest' }),
        responses: { 200: { description: 'Draft pesanan terstruktur' } },
      },
    },
    '/orders/whatsapp-send': {
      post: {
        tags: ['Orders'],
        summary: 'Mengirim pesan WhatsApp keluar melalui Fonnte Gateway (pemilik)',
        security: bearer,
        requestBody: jsonBody({
          type: 'object',
          required: ['phone', 'message'],
          properties: {
            phone: { type: 'string', example: '081234567890' },
            message: { type: 'string', example: 'Pesanan PK-1001 sedang diproses.' },
          },
        }),
        responses: { 200: { description: 'Status pengiriman Fonnte' }, 400: errorResponses[400], 401: errorResponses[401] },
      },
    },
    '/orders/whatsapp-webhook': {
      post: {
        tags: ['Orders'],
        summary: 'Webhook penerima pesan WhatsApp masuk (Fonnte) -> balas otomatis via chatbot',
        requestBody: jsonBody({
          type: 'object',
          required: ['sender', 'message'],
          properties: {
            sender: { type: 'string', example: '6281234567890' },
            message: { type: 'string', example: 'Menu apa yang tersedia hari ini?' },
          },
        }),
        responses: { 200: { description: 'Balasan chatbot & status pengiriman Fonnte' }, 400: errorResponses[400] },
      },
    },
    '/orders/chat': {
      post: {
        tags: ['Orders'],
        summary: 'Chatbot pembeli publik (Vector RAG + routing intent 4 kelas + guardrail kepedasan & isolasi)',
        requestBody: jsonBody({ $ref: '#/components/schemas/ChatRequest' }),
        responses: {
          200: { description: 'Jawaban tergrounding data menu + metadata klasifikasi & vector retrieval' },
          429: { description: 'Batas pertanyaan per menit tercapai' },
        },
      },
    },
    '/reports/summary': {
      get: {
        tags: ['Reports & AI'],
        summary: 'Ringkasan dashboard operasional (pemilik)',
        security: bearer,
        responses: { 200: { description: 'Total omzet, transaksi, pesanan aktif, menu terlaris' } },
      },
    },
    '/reports/analytics': {
      get: {
        tags: ['Reports & AI'],
        summary: 'Analitik transaksi live 7 hari terakhir (pemilik)',
        security: bearer,
        responses: { 200: { description: 'Metrik 7 hari, pendapatan harian, jam tersibuk, insight' } },
      },
    },
    '/reports/data-science': {
      get: {
        tags: ['Reports & AI'],
        summary: 'Analitik lengkap data historis dan live (pemilik)',
        security: bearer,
        responses: { 200: { description: 'KPI, tren harian/jam, status, performa menu, preferensi opsi' } },
      },
    },
    '/reports/forecast': {
      get: {
        tags: ['Reports & AI'],
        summary: 'Membaca hasil prakiraan penjualan 7 hari terakhir (pemilik)',
        security: bearer,
        responses: { 200: { description: 'Metrik Naive Lag-7 vs Ridge Regression dan prakiraan' } },
      },
    },
    '/reports/forecast/run': {
      post: {
        tags: ['Reports & AI'],
        summary: 'Menjalankan model prakiraan penjualan melalui Flask AI Serving API / script Python (pemilik)',
        security: bearer,
        responses: { 200: { description: 'Hasil evaluasi dan prakiraan terbaru' } },
      },
    },
    '/reports/finance': {
      get: {
        tags: ['Reports & AI'],
        summary: 'Membaca pengaturan modal, biaya operasional, dan estimasi balik modal (pemilik)',
        security: bearer,
        responses: { 200: { description: 'Laporan keuangan' } },
      },
      put: {
        tags: ['Reports & AI'],
        summary: 'Menyimpan modal awal dan biaya operasional bulanan (pemilik)',
        security: bearer,
        requestBody: jsonBody({ $ref: '#/components/schemas/FinanceSettingsRequest' }),
        responses: { 200: { description: 'Pengaturan tersimpan' }, 400: errorResponses[400] },
      },
    },
    '/reports/ai/insights': {
      get: {
        tags: ['Reports & AI'],
        summary: 'Insight penjualan GenAI berbasis fakta statistik dengan fallback aturan (pemilik)',
        security: bearer,
        responses: { 200: { description: 'Ringkasan dan rekomendasi penjualan' } },
      },
    },
    '/reports/menu-recommendations': {
      get: {
        tags: ['Reports & AI'],
        summary: 'Rekomendasi menu berbasis data penjualan dan Gemini (pemilik)',
        security: bearer,
        responses: { 200: { description: 'Daftar rekomendasi menu' } },
      },
    },
    '/reports/note-reminders': {
      get: {
        tags: ['Reports & AI'],
        summary: 'Pengingat catatan pelanggan kemarin dan minggu lalu (pemilik)',
        security: bearer,
        responses: { 200: { description: 'Ringkasan pengingat harian' } },
      },
    },
    '/reports/ai/history': {
      get: {
        tags: ['Reports & AI'],
        summary: 'Riwayat respons AI tersimpan (pemilik)',
        security: bearer,
        parameters: [{ in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 100 } }],
        responses: { 200: { description: 'Riwayat AI' } },
      },
    },
    '/reports/ai/intent': {
      post: {
        tags: ['Reports & AI'],
        summary: 'Klasifikasi intent 4 kelas beserta target routing alur dan evaluasi (pemilik)',
        security: bearer,
        requestBody: jsonBody({ $ref: '#/components/schemas/IntentRequest' }),
        responses: { 200: { description: 'Kelas, confidence, routedFlow, dan evaluasi termasuk outOfContextReport' } },
      },
    },
    '/reports/ai/intent/evaluate': {
      get: {
        tags: ['Reports & AI'],
        summary: 'Laporan evaluasi classifier 4 kelas termasuk uji >= 10 pertanyaan di luar konteks (pemilik)',
        security: bearer,
        responses: { 200: { description: 'Metrik evaluasi lengkap & outOfContextReport' } },
      },
    },
    '/reports/ai/chat': {
      post: {
        tags: ['Reports & AI'],
        summary: 'Asisten operasional pemilik (omzet hari ini, estimasi laba sebelum HPP, stok menipis <= batas)',
        security: bearer,
        requestBody: jsonBody({ $ref: '#/components/schemas/ChatRequest' }),
        responses: { 200: { description: 'Jawaban analitik pemilik dengan sumber Vector DB' } },
      },
    },
  },
};
