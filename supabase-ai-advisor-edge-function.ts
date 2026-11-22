// Supabase Edge Function: ai-advisor (PantauBelajar v2 — Asisten AI Kelas + Guru Wali 360°)
// Deploy ke Supabase Dashboard -> Edge Functions -> ai-advisor (index.ts)
// Mendukung:
//  1. action: 'save_and_test_key'  -> Verifikasi & simpan API Key Gemini pribadi guru
//  2. action: 'remove_key'         -> Hapus API Key Gemini pribadi guru
//  3. action: 'teacher_chat'       -> Asisten AI Kelas interaktif (multi-turn, data komprehensif, tanpa pemotongan)
//  4. default (student_summary)    -> Analisis Guru Wali 360° (tanpa pemotongan token)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const PREFERRED_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function serializeContextSafe(context: unknown, maxChars = 140000): string {
  const safeCtx = context && typeof context === 'object' ? { ...(context as Record<string, unknown>) } : {};
  let compact = JSON.stringify(safeCtx);
  if (compact.length <= maxChars) return compact;

  const trimOrder = [
    'pengumumanDanDiskusi',
    'materiDanProgresBaca',
    'rekapKehadiranHarian',
    'ringkasanKelasLainDiampu',
    'siswaBinaanGuruWali',
  ];
  for (const key of trimOrder) {
    if (compact.length <= maxChars) break;
    if (Array.isArray(safeCtx[key]) && (safeCtx[key] as unknown[]).length > 10) {
      safeCtx[key] = (safeCtx[key] as unknown[]).slice(0, 10);
      compact = JSON.stringify(safeCtx);
    }
  }
  return compact;
}

function buildTeacherChatSystemInstruction(context: unknown): string {
  const ctxJson = serializeContextSafe(context, 140000);
  return [
    'Anda adalah Asisten AI Analitik Akademik & Pembimbingan Komprehensif pada Dashboard Guru LMS PantauBelajar.',
    'Anda memiliki akses penuh ke data real-time pada JSON di bawah ini: kelas & mapel aktif, fokus siswa yang disebut guru, seluruh tugas/kuis/ujian beserta siswa yang belum mengumpulkan, profil rinci seluruh siswa (nilai per tugas, tunggakan, pending, revisi, esai belum dinilai, riwayat ketidakhadiran bertanggal, materi belum dibaca), rekap kehadiran harian, materi, pengumuman, kelas lain yang diampu guru, serta siswa binaan Guru Wali.',
    '',
    'ATURAN WAJIB:',
    '1. JAWAB LANGSUNG DAN SPESIFIK sesuai pertanyaan guru. JANGAN menggunakan template tetap seperti "Tren Capaian Lintas Semester" yang mengabaikan pertanyaan guru.',
    '2. Gunakan HANYA data faktual dari JSON di bawah ini. Jangan mengarang nama siswa, judul tugas, nilai, atau tanggal.',
    '3. Jika guru bertanya tentang siswa tertentu, periksa `fokusSiswaDisebut` terlebih dahulu lalu `dataSiswaLengkap` dan `siswaBinaanGuruWali`, dan sebutkan secara eksplisit & lengkap seluruh judul tugas yang belum dikumpulkan, status pending/revisi, nilai, dan kehadirannya.',
    '4. Tampilkan daftar secara utuh dan lengkap tanpa memotong bila guru meminta rincian.',
    '5. Gunakan Bahasa Indonesia yang rapi, terstruktur (poin/penomoran/tabel Markdown), objektif, dan langsung dapat ditindaklanjuti.',
    '',
    'DATA AKTUAL LMS PANTAU BELAJAR (JSON REAL-TIME):',
    ctxJson,
  ].join('\n');
}

async function discoverUsableModels(apiKey: string): Promise<string[]> {
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      { signal: AbortSignal.timeout(10000) },
    );
    if (!resp.ok) return [];
    const data = await resp.json();
    const models = Array.isArray(data?.models) ? data.models : [];
    const usable = models
      .filter((m: Record<string, unknown>) => {
        const methods = Array.isArray(m?.supportedGenerationMethods) ? (m.supportedGenerationMethods as string[]) : [];
        const name = String(m?.name || '').replace(/^models\//, '');
        return methods.includes('generateContent') &&
          name.startsWith('gemini-') &&
          !/(1\.0|1\.5|embedding|tts|imagen|veo|aqa|vision|image|audio|live|robotics|computer-use)/i.test(name);
      })
      .map((m: Record<string, unknown>) => String(m.name).replace(/^models\//, ''));
    const score = (n: string) => {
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
    return [...new Set(usable)].sort((a, b) => score(b) - score(a));
  } catch {
    return [];
  }
}

async function callGeminiGenerate(
  apiKey: string,
  payload: Record<string, unknown>,
): Promise<{ text: string; model: string }> {
  const tried = new Set<string>();
  const candidates = [...PREFERRED_MODELS];
  let discoveredLoaded = false;
  let lastStatus = 0;
  let lastErrMsg = '';

  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    if (tried.has(model)) continue;
    tried.add(model);

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    let resp: Response;
    try {
      resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(35000),
      });
    } catch {
      lastStatus = 504;
      lastErrMsg = 'Permintaan ke Google Gemini melebihi batas waktu. Silakan coba lagi.';
      if (i < candidates.length - 1) continue;
      throw new Error(lastErrMsg);
    }

    if (resp.ok) {
      const json = await resp.json();
      const parts = json?.candidates?.[0]?.content?.parts || [];
      const text = parts
        .filter((p: Record<string, unknown>) => !p.thought && typeof p.text === 'string')
        .map((p: Record<string, unknown>) => p.text)
        .join('')
        .trim();
      if (!text) throw new Error('Gemini tidak mengembalikan teks jawaban.');
      return { text, model };
    }

    const errJson = await resp.json().catch(() => ({}));
    const errMsg = String(errJson?.error?.message || `HTTP ${resp.status}`);
    lastStatus = resp.status;
    lastErrMsg = errMsg;

    if (resp.status === 400 && /API_KEY_INVALID|API key not valid/i.test(errMsg)) {
      throw new Error('API Key Gemini pribadi Anda tidak valid. Silakan perbarui di menu Pengaturan.');
    }
    if (resp.status === 403) {
      throw new Error('Akses API Key Gemini ditolak. Periksa izin kunci API Anda di Google AI Studio.');
    }

    if (resp.status === 404 || resp.status === 429 || resp.status === 503 || /NOT_FOUND|not found|overloaded|high demand|quota/i.test(errMsg)) {
      if (!discoveredLoaded && i === candidates.length - 1) {
        discoveredLoaded = true;
        const discoveredList = await discoverUsableModels(apiKey);
        for (const m of discoveredList.filter((x) => !tried.has(x)).slice(0, 4)) {
          candidates.push(m);
        }
      }
      if (i < candidates.length - 1) continue;
    }

    if (resp.status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(errMsg)) {
      throw new Error('Kuota akun Gemini pribadi Anda sedang mencapai batas sementara (429). Coba lagi dalam 1 menit atau gunakan API Key dari proyek Google AI Studio lain.');
    }
    if (resp.status === 503 || /UNAVAILABLE|high demand|overloaded/i.test(errMsg)) {
      throw new Error('Server Google Gemini sedang padat sementara (503). Silakan coba kirim ulang beberapa detik lagi.');
    }
    throw new Error(errMsg);
  }

  if (lastStatus === 429 || /RESOURCE_EXHAUSTED|quota/i.test(lastErrMsg)) {
    throw new Error('Kuota akun Gemini pribadi Anda sedang mencapai batas sementara (429). Coba lagi dalam 1 menit.');
  }
  throw new Error(lastErrMsg || 'Model Gemini tidak tersedia untuk API Key Anda.');
}

async function verifyGeminiKeyZeroQuota(apiKey: string): Promise<string> {
  const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
  if (!resp.ok) {
    const errJson = await resp.json().catch(() => ({}));
    const msg = String(errJson?.error?.message || `HTTP ${resp.status}`);
    if (resp.status === 400 || /API_KEY_INVALID|API key not valid/i.test(msg)) {
      throw new Error('API Key Gemini tidak valid. Pastikan Anda menyalin seluruh kunci (diawali AIza...) tanpa spasi.');
    }
    if (resp.status === 403 || /PERMISSION_DENIED/i.test(msg)) {
      throw new Error('Akses API Key Gemini ditolak. Periksa izin kunci API Anda di Google AI Studio.');
    }
    throw new Error(msg);
  }
  const data = await resp.json().catch(() => ({}));
  const models = Array.isArray(data?.models) ? data.models : [];
  const usable = models
    .filter((m: Record<string, unknown>) => {
      const methods = Array.isArray(m?.supportedGenerationMethods) ? (m.supportedGenerationMethods as string[]) : [];
      const name = String(m?.name || '').replace(/^models\//, '');
      return methods.includes('generateContent') &&
        name.startsWith('gemini-') &&
        !/(1\.0|1\.5|2\.0|embedding|tts|imagen|veo|aqa|vision|image|audio|live)/i.test(name);
    })
    .map((m: Record<string, unknown>) => String(m.name).replace(/^models\//, ''));
  return (
    usable.find((n: string) => /^gemini-2\.5-flash$/i.test(n)) ||
    usable.find((n: string) => /flash/i.test(n) && !/lite|preview|exp/i.test(n)) ||
    usable.find((n: string) => /flash/i.test(n)) ||
    usable[0] ||
    'gemini-2.5-flash'
  );
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const { action, teacher_id, api_key, message, history, context, student_summary } = body || {};

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY') || '';
    const supabase = createClient(supabaseUrl, supabaseKey);

    // 1. Simpan & Uji API Key Guru (verifikasi 0-token via /models agar tidak gagal karena limit harian)
    if (action === 'save_and_test_key') {
      const cleanKey = String(api_key || '').trim();
      if (!teacher_id || !cleanKey) {
        return jsonResponse({ success: false, error: 'ID guru atau API Key tidak boleh kosong.' }, 200);
      }
      const verifiedModel = await verifyGeminiKeyZeroQuota(cleanKey);
      const { error: updErr } = await supabase
        .from('app_users')
        .update({ gemini_api_key: cleanKey })
        .eq('id', Number(teacher_id));
      if (updErr) throw new Error(updErr.message);
      return jsonResponse({ success: true, model: verifiedModel }, 200);
    }

    // 2. Hapus API Key Guru
    if (action === 'remove_key') {
      if (!teacher_id) return jsonResponse({ success: false, error: 'ID guru tidak valid.' }, 200);
      const { error: rmErr } = await supabase
        .from('app_users')
        .update({ gemini_api_key: null })
        .eq('id', Number(teacher_id));
      if (rmErr) throw new Error(rmErr.message);
      return jsonResponse({ success: true }, 200);
    }

    // Ambil API Key guru dari database
    if (!teacher_id) {
      return jsonResponse({ success: false, error: 'ID guru tidak valid.' }, 200);
    }
    const { data: userRow, error: userErr } = await supabase
      .from('app_users')
      .select('id, gemini_api_key')
      .eq('id', Number(teacher_id))
      .single();

    if (userErr || !userRow?.gemini_api_key) {
      return jsonResponse({
        success: false,
        error: 'API Key Gemini pribadi Anda belum diatur. Silakan hubungkan di menu Pengaturan.',
      }, 200);
    }
    const teacherKey = String(userRow.gemini_api_key).trim();

    // 3. Mode Asisten AI Kelas (Interaktif & Komprehensif)
    const isTeacherChatMode =
      action === 'teacher_chat' ||
      student_summary?.mode_permintaan === 'CHATBOT_ASISTEN_DASHBOARD_GURU';

    if (isTeacherChatMode) {
      const userQuestion = String(message || student_summary?.pertanyaan_guru || '').trim();
      if (!userQuestion) {
        return jsonResponse({ success: false, error: 'Pertanyaan tidak boleh kosong.' }, 200);
      }
      const chatContext = context || student_summary?.data_kelas_aktual || {};
      const chatHistory = Array.isArray(history)
        ? history
        : (Array.isArray(student_summary?.riwayat_percakapan_terakhir)
            ? student_summary.riwayat_percakapan_terakhir.map((h: Record<string, string>) => ({
                role: h.peran === 'Asisten' ? 'model' : 'user',
                text: h.isi || '',
              }))
            : []);

      const contents: Array<{ role: string; parts: Array<{ text: string }> }> = [];
      for (const turn of chatHistory.slice(-12)) {
        if (!turn || typeof turn.text !== 'string' || !turn.text.trim()) continue;
        contents.push({
          role: turn.role === 'model' ? 'model' : 'user',
          parts: [{ text: turn.text.trim().slice(0, 6000) }],
        });
      }
      contents.push({ role: 'user', parts: [{ text: userQuestion.slice(0, 4000) }] });

      const result = await callGeminiGenerate(teacherKey, {
        systemInstruction: {
          parts: [{ text: buildTeacherChatSystemInstruction(chatContext) }],
        },
        contents,
      });

      return jsonResponse({
        success: true,
        mode: 'teacher_chat',
        model: result.model,
        text: result.text,
        analysis: result.text,
      });
    }

    // 4. Mode Default: Analisis Pembimbingan Guru Wali 360°
    const waliSystem = [
      'Anda adalah Asisten AI Guru Wali (Pembimbing Akademik 360°) pada LMS PantauBelajar.',
      'Susun analisis akademik siswa binaan dalam Bahasa Indonesia yang jelas, objektif, empatik, dan tuntas berdasarkan data JSON berikut.',
      'Sertakan: (1) Ringkasan Capaian & Tren Lintas Semester, (2) Analisis Perbandingan Mata Pelajaran & Tunggakan Tugas, (3) Analisis Kehadiran & Kedisiplinan, dan (4) Rekomendasi Tindak Lanjut Pembimbingan Konkret bagi Guru Wali.',
      'Gunakan hanya data faktual dari JSON; jangan mengarang angka atau nama mata pelajaran.',
    ].join('\n');

    const waliResult = await callGeminiGenerate(teacherKey, {
      systemInstruction: { parts: [{ text: waliSystem }] },
      contents: [
        {
          role: 'user',
          parts: [{ text: `Data 360° Siswa Binaan:\n${JSON.stringify(student_summary || {})}` }],
        },
      ],
    });

    return jsonResponse({
      success: true,
      mode: 'wali_360',
      key_source: 'personal',
      model: waliResult.model,
      analysis: waliResult.text,
      text: waliResult.text,
    });
  } catch (err) {
    return jsonResponse({
      success: false,
      error: err instanceof Error ? err.message : 'Terjadi kesalahan internal pada layanan AI.',
    }, 200);
  }
});
