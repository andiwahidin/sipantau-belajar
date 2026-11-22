const express = require('express');
const path = require('path');
const { GoogleGenAI } = require('@google/genai');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const GEMINI_CHAT_MODEL = 'gemini-4-hydrogen';
const GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://hypajvsnlalytainfjjn.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh5cGFqdnNubGFseXRhaW5mampuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI3MjkyMzcsImV4cCI6MjEwODMwNTIzN30.iwGl4NxMeo_O5QCoeik7NlI__FBpFdPrLBaaQPmrY6Q';

app.use(express.json({ limit: '6mb' }));

function createGeminiClientForKey(apiKey) {
  if (!apiKey || !String(apiKey).trim()) return null;
  return new GoogleGenAI({
    apiKey: String(apiKey).trim(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });
}

async function fetchTeacherPersonalGeminiKey(teacherId) {
  const idNum = Number(teacherId);
  if (!Number.isInteger(idNum) || idNum <= 0) return null;

  const url = `${SUPABASE_URL}/rest/v1/app_users?id=eq.${idNum}&select=id,gemini_api_key&limit=1`;
  const resp = await fetch(url, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`
    },
    signal: AbortSignal.timeout(10000)
  });
  if (!resp.ok) {
    throw new Error(`Gagal memverifikasi akun guru (HTTP ${resp.status}).`);
  }
  const rows = await resp.json();
  const key = rows?.[0]?.gemini_api_key;
  return typeof key === 'string' && key.trim() ? key.trim() : null;
}

function serializeContextForPrompt(context, maxChars = 160000) {
  const safeCtx = context && typeof context === 'object' ? { ...context } : {};
  let compact = JSON.stringify(safeCtx);
  if (compact.length <= maxChars) return compact;

  // Trim lower-priority sections cleanly while keeping JSON 100% valid
  const trimOrder = [
    'pengumumanDanDiskusi',
    'materiDanProgresBaca',
    'rekapKehadiranHarian',
    'ringkasanKelasLainDiampu',
    'siswaBinaanGuruWali'
  ];
  for (const key of trimOrder) {
    if (compact.length <= maxChars) break;
    if (Array.isArray(safeCtx[key]) && safeCtx[key].length > 10) {
      safeCtx[key] = safeCtx[key].slice(0, 10);
      compact = JSON.stringify(safeCtx);
    }
  }
  if (compact.length <= maxChars) return compact;

  if (Array.isArray(safeCtx.dataSiswaLengkap)) {
    safeCtx.dataSiswaLengkap = safeCtx.dataSiswaLengkap.map((s) => ({
      nama: s.nama,
      nisn: s.nisn,
      nilaiAkhir: s.nilaiAkhir,
      status: s.status,
      kehadiranPct: s.kehadiranPct,
      hadir: s.hadir,
      sakit: s.sakit,
      izin: s.izin,
      alpa: s.alpa,
      tugasSelesai: s.tugasSelesai,
      totalTugas: s.totalTugas,
      tugasBelumSelesai: s.tugasBelumSelesai,
      tugasPending: s.tugasPending,
      tugasRevisi: s.tugasRevisi
    }));
    compact = JSON.stringify(safeCtx);
  }
  return compact;
}

function buildTeacherSystemInstruction(context) {
  const ctxJson = serializeContextForPrompt(context, 160000);
  return [
    'Anda adalah Asisten AI Analitik Akademik & Pembimbingan Komprehensif pada Dashboard Guru LMS PantauBelajar.',
    'Anda memiliki akses langsung ke data real-time lengkap pada JSON di bawah ini: profil kelas & mapel aktif, fokus siswa yang disebut guru, daftar seluruh penilaian/tugas/kuis/ujian beserta siapa yang belum mengumpulkan, profil rinci seluruh siswa (nilai per tugas, tunggakan, pending, revisi, esai belum dinilai, riwayat ketidakhadiran bertanggal, materi belum dibaca), rekap kehadiran harian, materi & progres baca, pengumuman/diskusi, ringkasan kelas/mapel lain yang diampu guru, serta data siswa binaan Guru Wali lintas kelas & lintas mapel.',
    '',
    'ATURAN KETAT WAJIB:',
    '1. JAWAB LANGSUNG DAN SPESIFIK sesuai pertanyaan guru. DILARANG KERAS memakai template tetap (seperti "1. Tren Capaian Lintas Semester / 2. Perbandingan Capaian Mata Pelajaran") yang mengabaikan pertanyaan aktual guru.',
    '2. GUNAKAN HANYA DATA FAKTUAL dari JSON di bawah ini. Jangan pernah mengarang nama siswa, judul tugas, nilai, atau tanggal yang tidak tercatat di JSON.',
    '3. Jika guru menanyakan siswa tertentu (mis. "Tugas apa saja yang belum diselesaikan Ahmad Sofyan?"), periksa field `fokusSiswaDisebut` terlebih dahulu, lalu `dataSiswaLengkap` dan `siswaBinaanGuruWali`. Sebutkan secara EKSPLISIT dan LENGKAP setiap judul tugas yang belum dikumpulkan, status pending/revisi, nilai akhir, serta ringkasan kehadirannya.',
    '4. Jika guru meminta daftar lengkap (seluruh tunggakan tugas, daftar siswa belum kumpul, tanggal ketidakhadiran, rekap kelas lain, atau binaan Guru Wali), tampilkan SELURUH daftar secara utuh dan jelas tanpa memotong.',
    '5. Jika semua tugas siswa sudah selesai atau suatu kategori memang 0/kosong, nyatakan dengan tegas dan akurat berdasarkan data.',
    '6. Gunakan Bahasa Indonesia yang jelas, objektif, terstruktur dengan Markdown rapi (poin, penomoran, teks tebal, atau tabel ringkas bila membandingkan banyak item).',
    '7. Di akhir analisis (jika relevan), berikan 1-2 langkah tindak lanjut singkat yang praktis bagi guru.',
    '',
    'DATA AKTUAL LMS PANTAU BELAJAR (JSON REAL-TIME):',
    ctxJson
  ].join('\n');
}

function mapGeminiError(err) {
  const rawMsg = String(err?.message || err || 'Terjadi kesalahan pada layanan Gemini.');
  const status = Number(err?.status || err?.statusCode || 0);

  if (status === 400 && /API_KEY_INVALID|API key not valid/i.test(rawMsg)) {
    return { status: 400, code: 'INVALID_TEACHER_KEY', message: 'API Key Gemini pribadi Anda tidak valid. Silakan perbarui di menu Pengaturan.' };
  }
  if (status === 403 || /PERMISSION_DENIED/i.test(rawMsg)) {
    return { status: 403, code: 'INVALID_TEACHER_KEY', message: 'Akses API Key Gemini pribadi Anda ditolak. Silakan periksa atau buat ulang kunci di menu Pengaturan.' };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(rawMsg)) {
    return { status: 429, message: 'Kuota akun Gemini pribadi Anda sedang mencapai batas sementara. Coba lagi beberapa saat lagi.' };
  }
  if (status === 503 || /UNAVAILABLE|high demand|overloaded/i.test(rawMsg)) {
    return { status: 503, message: 'Server Gemini sedang mengalami lonjakan trafik sementara. Silakan kirim ulang dalam beberapa detik.' };
  }
  if (status === 404 || /NOT_FOUND/i.test(rawMsg)) {
    return { status: 404, message: 'Model Gemini belum tersedia untuk kunci API pribadi Anda.' };
  }

  let cleanMsg = rawMsg;
  try {
    const parsed = JSON.parse(rawMsg);
    const inner = parsed?.error?.message || parsed?.message;
    if (typeof inner === 'string') {
      try {
        const innerParsed = JSON.parse(inner);
        cleanMsg = innerParsed?.error?.message || inner;
      } catch {
        cleanMsg = inner;
      }
    }
  } catch { /* keep rawMsg */ }

  return { status: status >= 400 && status < 600 ? status : 500, message: cleanMsg };
}

async function generateStreamWithRetry(ai, params, maxAttempts = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await ai.models.generateContentStream(params);
    } catch (err) {
      lastErr = err;
      const status = Number(err?.status || err?.statusCode || 0);
      const isRetryable = status === 429 || status === 503 || status >= 500 || status === 0;
      if (!isRetryable || attempt === maxAttempts) break;
      await new Promise((r) => setTimeout(r, 700 * attempt));
    }
  }
  throw lastErr;
}

async function generateContentWithRetry(ai, params, maxAttempts = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await ai.models.generateContent(params);
    } catch (err) {
      lastErr = err;
      const status = Number(err?.status || err?.statusCode || 0);
      const isRetryable = status === 429 || status === 503 || status >= 500 || status === 0;
      if (!isRetryable || attempt === maxAttempts) break;
      await new Promise((r) => setTimeout(r, 700 * attempt));
    }
  }
  throw lastErr;
}

async function discoverAvailableGeminiModels(ai) {
  try {
    const pager = await ai.models.list();
    const usable = [];
    for await (const m of pager) {
      const actions = Array.isArray(m?.supportedActions)
        ? m.supportedActions
        : (Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : []);
      if (actions.length && !actions.includes('generateContent')) continue;
      const name = String(m?.name || '').replace(/^models\//, '');
      if (name.startsWith('gemini-') && !/(1\.0|1\.5|embedding|tts|imagen|veo|aqa|vision|image|audio|live|robotics|computer-use)/i.test(name)) {
        usable.push(name);
      }
    }
    if (!usable.length) return [];
    const scoreModel = (n) => {
      if (/^gemini-2\.5-flash$/i.test(n)) return 100;
      if (/^gemini-2\.5-flash-lite$/i.test(n)) return 95;
      if (/^gemini-3.*flash/i.test(n)) return 90;
      if (/flash/i.test(n) && !/lite|preview|exp|2\.0/i.test(n)) return 85;
      if (/flash-lite/i.test(n) && !/2\.0/i.test(n)) return 80;
      if (/flash/i.test(n) && !/2\.0/i.test(n)) return 75;
      if (/2\.5-pro/i.test(n)) return 70;
      if (/flash/i.test(n)) return 60;
      return 40;
    };
    return [...new Set(usable)].sort((a, b) => scoreModel(b) - scoreModel(a));
  } catch {
    return [];
  }
}

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

async function updateTeacherPersonalGeminiKey(teacherId, apiKeyOrNull) {
  const idNum = Number(teacherId);
  if (!Number.isInteger(idNum) || idNum <= 0) {
    throw new Error('Sesi guru tidak valid.');
  }
  const url = `${SUPABASE_URL}/rest/v1/app_users?id=eq.${idNum}`;
  const resp = await fetch(url, {
    method: 'PATCH',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal'
    },
    body: JSON.stringify({ gemini_api_key: apiKeyOrNull }),
    signal: AbortSignal.timeout(10000)
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Gagal menyimpan API Key ke database (HTTP ${resp.status})${errText ? ': ' + errText.slice(0, 120) : ''}`);
  }
}

async function verifyGeminiApiKeyWithModels(apiKey) {
  const cleanKey = String(apiKey || '').trim();
  const listResp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}`,
    { signal: AbortSignal.timeout(12000) }
  );

  if (!listResp.ok) {
    const errBody = await listResp.json().catch(() => ({}));
    const rawMsg = String(errBody?.error?.message || `HTTP ${listResp.status}`);
    if (listResp.status === 400 || /API_KEY_INVALID|API key not valid/i.test(rawMsg)) {
      const e = new Error('API Key Gemini tidak valid. Pastikan Anda menyalin seluruh kunci (diawali AIza...) tanpa spasi tambahan.');
      e.status = 400;
      throw e;
    }
    if (listResp.status === 403 || /PERMISSION_DENIED/i.test(rawMsg)) {
      const e = new Error('Akses API Key Gemini ditolak. Pastikan Generative Language API aktif pada proyek kunci Anda di Google AI Studio.');
      e.status = 403;
      throw e;
    }
    const e = new Error(`Gagal memverifikasi API Key ke Google Gemini: ${rawMsg}`);
    e.status = listResp.status >= 400 && listResp.status < 600 ? listResp.status : 502;
    throw e;
  }

  const listJson = await listResp.json().catch(() => ({}));
  const models = Array.isArray(listJson?.models) ? listJson.models : [];
  const usable = models
    .filter((m) => {
      const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
      const name = String(m?.name || '').replace(/^models\//, '');
      return methods.includes('generateContent') &&
        name.startsWith('gemini-') &&
        !/(1\.0|1\.5|2\.0|embedding|tts|imagen|veo|aqa|vision|image|audio|live)/i.test(name);
    })
    .map((m) => String(m.name).replace(/^models\//, ''));

  const preferredModel =
    usable.find((n) => /^gemini-2\.5-flash$/i.test(n)) ||
    usable.find((n) => /flash/i.test(n) && !/lite|preview|exp/i.test(n)) ||
    usable.find((n) => /flash-lite/i.test(n) && !/preview|exp/i.test(n)) ||
    usable.find((n) => /flash/i.test(n)) ||
    usable[0] ||
    'gemini-2.5-flash';

  return preferredModel;
}

app.post('/api/gemini/save-key', async (req, res) => {
  const { teacherId, apiKey } = req.body || {};
  const idNum = Number(teacherId);
  const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';

  if (!Number.isInteger(idNum) || idNum <= 0) {
    return res.status(401).json({ success: false, error: 'Sesi guru tidak valid. Silakan login kembali.' });
  }
  if (!cleanKey) {
    return res.status(400).json({ success: false, error: 'API Key Gemini tidak boleh kosong.' });
  }

  try {
    const model = await verifyGeminiApiKeyWithModels(cleanKey);
    await updateTeacherPersonalGeminiKey(idNum, cleanKey);
    return res.json({ success: true, model });
  } catch (err) {
    const status = Number(err?.status || 500);
    return res.status(status >= 400 && status < 600 ? status : 500).json({
      success: false,
      error: err?.message || 'Gagal memverifikasi API Key Gemini.'
    });
  }
});

app.post('/api/gemini/remove-key', async (req, res) => {
  const { teacherId } = req.body || {};
  const idNum = Number(teacherId);
  if (!Number.isInteger(idNum) || idNum <= 0) {
    return res.status(401).json({ success: false, error: 'Sesi guru tidak valid.' });
  }
  try {
    await updateTeacherPersonalGeminiKey(idNum, null);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, error: err?.message || 'Gagal menghapus API Key.' });
  }
});

const teacherModelCache = new Map(); // teacherId -> { model, ts }

function withTimeout(promise, ms, timeoutMessage = 'Permintaan ke Gemini melebihi batas waktu. Silakan coba lagi.') {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(timeoutMessage);
      err.status = 504;
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

app.post('/api/gemini/wali-analysis', async (req, res) => {
  const { teacherId, studentSummary } = req.body || {};
  const idNum = Number(teacherId);
  if (!Number.isInteger(idNum) || idNum <= 0) {
    return res.status(401).json({ success: false, error: 'Sesi guru tidak valid. Silakan login kembali.' });
  }

  let teacherApiKey = null;
  try {
    teacherApiKey = await fetchTeacherPersonalGeminiKey(idNum);
  } catch (lookupErr) {
    return res.status(502).json({ success: false, error: lookupErr.message || 'Gagal memeriksa koneksi Gemini pribadi Anda.' });
  }
  if (!teacherApiKey) {
    return res.status(400).json({
      success: false,
      code: 'MISSING_TEACHER_KEY',
      error: 'API Key Gemini pribadi Anda belum diatur. Silakan hubungkan di menu Pengaturan.'
    });
  }

  const ai = createGeminiClientForKey(teacherApiKey);
  const waliSystem = [
    'Anda adalah Asisten AI Guru Wali (Pembimbing Akademik 360°) pada LMS PantauBelajar.',
    'Susun analisis akademik siswa binaan dalam Bahasa Indonesia yang jelas, objektif, empatik, dan tuntas berdasarkan data JSON berikut.',
    'Sertakan: (1) Ringkasan Capaian & Tren Lintas Semester, (2) Analisis Perbandingan Mata Pelajaran & Tunggakan Tugas, (3) Analisis Kehadiran & Kedisiplinan, dan (4) Rekomendasi Tindak Lanjut Pembimbingan Konkret bagi Guru Wali.',
    'Gunakan hanya data faktual dari JSON; jangan mengarang angka atau nama mata pelajaran.'
  ].join('\n');
  const contents = [{ role: 'user', parts: [{ text: `Data 360° Siswa Binaan:\n${serializeContextForPrompt(studentSummary || {}, 60000)}` }] }];

  const cachedEntry = teacherModelCache.get(idNum);
  const cachedModel = cachedEntry && (Date.now() - cachedEntry.ts < 30 * 60 * 1000) ? cachedEntry.model : null;
  const baseCandidates = [GEMINI_CHAT_MODEL, GEMINI_FALLBACK_MODEL, 'gemini-2.5-flash', 'gemini-2.5-flash-lite'];
  const candidateModels = cachedModel
    ? [cachedModel, ...baseCandidates.filter((m) => m !== cachedModel)]
    : baseCandidates;

  const isFallbackableError = (err) => {
    const status = Number(err?.status || err?.statusCode || 0);
    const raw = String(err?.message || '');
    return status === 404 || status === 429 || status === 503 || status === 504 ||
      /NOT_FOUND|not found|RESOURCE_EXHAUSTED|UNAVAILABLE|overloaded|high demand|batas waktu/i.test(raw);
  };

  try {
    let response = null;
    let usedModel = null;
    let lastErr = null;
    const tried = new Set();

    for (const modelName of candidateModels) {
      tried.add(modelName);
      try {
        response = await withTimeout(
          generateContentWithRetry(ai, { model: modelName, contents, config: { systemInstruction: waliSystem } }, 1),
          35000
        );
        usedModel = modelName;
        break;
      } catch (err) {
        lastErr = err;
        if (!isFallbackableError(err)) throw err;
      }
    }

    if (!response) {
      const discoveredList = await withTimeout(discoverAvailableGeminiModels(ai), 8000).catch(() => []);
      for (const modelName of discoveredList.filter((m) => !tried.has(m)).slice(0, 4)) {
        tried.add(modelName);
        try {
          response = await withTimeout(
            generateContentWithRetry(ai, { model: modelName, contents, config: { systemInstruction: waliSystem } }, 1),
            35000
          );
          usedModel = modelName;
          break;
        } catch (err) {
          lastErr = err;
          if (!isFallbackableError(err)) throw err;
        }
      }
    }

    if (!response) {
      throw lastErr || new Error('Model Gemini belum tersedia untuk kunci API pribadi Anda.');
    }

    if (usedModel) teacherModelCache.set(idNum, { model: usedModel, ts: Date.now() });
    return res.json({
      success: true,
      key_source: 'personal',
      model: usedModel,
      analysis: response?.text || ''
    });
  } catch (err) {
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({ success: false, error: mapped.message, code: mapped.code });
  }
});

app.post('/api/gemini/teacher-chat', async (req, res) => {
  const { teacherId, message, history = [], context = {} } = req.body || {};

  const idNum = Number(teacherId);
  if (!Number.isInteger(idNum) || idNum <= 0) {
    return res.status(401).json({
      code: 'AUTH_REQUIRED',
      error: 'Sesi guru tidak valid. Silakan login kembali.'
    });
  }

  let teacherApiKey = null;
  try {
    teacherApiKey = await fetchTeacherPersonalGeminiKey(idNum);
  } catch (lookupErr) {
    return res.status(502).json({ error: lookupErr.message || 'Gagal memeriksa koneksi Gemini pribadi Anda.' });
  }

  if (!teacherApiKey) {
    return res.status(400).json({
      code: 'MISSING_TEACHER_KEY',
      error: 'Akun Gemini pribadi Anda belum terhubung. Silakan hubungkan terlebih dahulu di menu Pengaturan agar kuota token tetap terpisah untuk masing-masing guru.'
    });
  }

  const ai = createGeminiClientForKey(teacherApiKey);

  const trimmedMsg = typeof message === 'string' ? message.trim() : '';
  if (!trimmedMsg) {
    return res.status(400).json({ error: 'Pesan pertanyaan tidak boleh kosong.' });
  }

  const contents = [];
  if (Array.isArray(history)) {
    const recent = history.slice(-10);
    for (const turn of recent) {
      if (!turn || typeof turn.text !== 'string' || !turn.text.trim()) continue;
      const role = turn.role === 'model' ? 'model' : 'user';
      contents.push({ role, parts: [{ text: turn.text.trim().slice(0, 4500) }] });
    }
  }
  contents.push({ role: 'user', parts: [{ text: trimmedMsg.slice(0, 4000) }] });

  const systemInstruction = buildTeacherSystemInstruction(context);
  const wantsStream = String(req.headers.accept || 'text/event-stream').toLowerCase().includes('text/event-stream');

  // Susun urutan model dengan cache model terakhir yang berhasil untuk guru ini agar 0 roundtrip 404 berulang
  const cachedEntry = teacherModelCache.get(idNum);
  const cachedModel = cachedEntry && (Date.now() - cachedEntry.ts < 30 * 60 * 1000) ? cachedEntry.model : null;
  const baseCandidates = [GEMINI_CHAT_MODEL, GEMINI_FALLBACK_MODEL, 'gemini-2.5-flash', 'gemini-2.5-flash-lite'];
  const candidateModels = cachedModel
    ? [cachedModel, ...baseCandidates.filter((m) => m !== cachedModel)]
    : baseCandidates;

  const isFallbackableError = (err) => {
    const status = Number(err?.status || err?.statusCode || 0);
    const raw = String(err?.message || '');
    return status === 404 || status === 429 || status === 503 || status === 504 ||
      /NOT_FOUND|not found|RESOURCE_EXHAUSTED|UNAVAILABLE|overloaded|high demand|batas waktu/i.test(raw);
  };

  if (!wantsStream) {
    try {
      let response = null;
      let usedModel = null;
      let lastErr = null;
      const tried = new Set();

      for (const modelName of candidateModels) {
        tried.add(modelName);
        try {
          response = await withTimeout(
            generateContentWithRetry(ai, {
              model: modelName,
              contents,
              config: { systemInstruction }
            }, 1),
            35000
          );
          usedModel = modelName;
          break;
        } catch (err) {
          lastErr = err;
          if (!isFallbackableError(err)) throw err;
        }
      }

      if (!response) {
        const discoveredList = await withTimeout(discoverAvailableGeminiModels(ai), 8000).catch(() => []);
        for (const modelName of discoveredList.filter((m) => !tried.has(m)).slice(0, 4)) {
          tried.add(modelName);
          try {
            response = await withTimeout(
              generateContentWithRetry(ai, {
                model: modelName,
                contents,
                config: { systemInstruction }
              }, 1),
              35000
            );
            usedModel = modelName;
            break;
          } catch (err) {
            lastErr = err;
            if (!isFallbackableError(err)) throw err;
          }
        }
      }

      if (!response) {
        throw lastErr || new Error('Model Gemini belum tersedia untuk kunci API pribadi Anda.');
      }

      if (usedModel) teacherModelCache.set(idNum, { model: usedModel, ts: Date.now() });
      return res.json({ success: true, model: usedModel, text: response?.text || '' });
    } catch (err) {
      const mapped = mapGeminiError(err);
      return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  }

  // Mode SSE: kirim header & ping keepalive segera agar proxy/browser tidak pernah menganggap koneksi hang
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
  res.write(': connected\n\n');

  let clientClosed = false;
  req.on('close', () => { clientClosed = true; });
  const keepaliveTimer = setInterval(() => {
    if (!clientClosed && !res.writableEnded) {
      res.write(': keepalive\n\n');
    }
  }, 6000);

  try {
    let stream = null;
    let usedModel = null;
    let lastErr = null;
    const tried = new Set();

    for (const modelName of candidateModels) {
      if (clientClosed) break;
      tried.add(modelName);
      try {
        stream = await withTimeout(
          generateStreamWithRetry(ai, {
            model: modelName,
            contents,
            config: { systemInstruction }
          }, 1),
          28000
        );
        usedModel = modelName;
        break;
      } catch (err) {
        lastErr = err;
        if (!isFallbackableError(err)) {
          throw err;
        }
      }
    }

    if (!stream && !clientClosed) {
      const discoveredList = await withTimeout(discoverAvailableGeminiModels(ai), 8000).catch(() => []);
      for (const modelName of discoveredList.filter((m) => !tried.has(m)).slice(0, 4)) {
        if (clientClosed) break;
        tried.add(modelName);
        try {
          stream = await withTimeout(
            generateStreamWithRetry(ai, {
              model: modelName,
              contents,
              config: { systemInstruction }
            }, 1),
            28000
          );
          usedModel = modelName;
          break;
        } catch (err) {
          lastErr = err;
          if (!isFallbackableError(err)) throw err;
        }
      }
    }

    if (!stream && !clientClosed) {
      throw lastErr || new Error('Model Gemini belum tersedia untuk kunci API pribadi Anda.');
    }

    if (stream && !clientClosed) {
      let emittedAnyText = false;
      for await (const chunk of stream) {
        if (clientClosed) break;
        const piece = chunk.text;
        if (piece) {
          emittedAnyText = true;
          res.write(`data: ${JSON.stringify({ text: piece })}\n\n`);
        }
      }
      if (emittedAnyText && usedModel) {
        teacherModelCache.set(idNum, { model: usedModel, ts: Date.now() });
      }
    }

    if (!clientClosed && !res.writableEnded) {
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    }
  } catch (err) {
    const mapped = mapGeminiError(err);
    if (!clientClosed && !res.writableEnded) {
      res.write(`data: ${JSON.stringify({ error: mapped.message, code: mapped.code })}\n\n`);
      res.end();
    }
  } finally {
    clearInterval(keepaliveTimer);
  }
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
});

app.use((err, req, res, next) => {
  if (req.path && req.path.startsWith('/api/')) {
    const status = Number(err?.status || err?.statusCode || 500);
    return res.status(status >= 400 && status < 600 ? status : 500).json({
      error: status === 413
        ? 'Data konteks kelas terlalu besar untuk diproses.'
        : (err?.message || 'Terjadi kesalahan pada server API.')
    });
  }
  return next(err);
});

app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders(res, filePath) {
    if (filePath.endsWith('sw.js')) {
      res.setHeader('Service-Worker-Allowed', '/');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    } else if (filePath.endsWith('.json')) {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

app.use(express.static(path.join(__dirname), {
  extensions: ['html']
}));

app.listen(PORT, HOST, () => {
  console.log(`PantauBelajar server listening at http://${HOST}:${PORT}`);
});
