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

async function discoverFlashModel(apiKey: string): Promise<string | null> {
  try {
    const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
    if (!resp.ok) return null;
    const data = await resp.json();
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
      null
    );
  } catch {
    return null;
  }
}

async function callGeminiGenerate(
  apiKey: string,
  payload: Record<string, unknown>,
): Promise<{ text: string; model: string }> {
  const tried = new Set<string>();
  const candidates = [...PREFERRED_MODELS];

  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    if (tried.has(model)) continue;
    tried.add(model);

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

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

    if (resp.status === 404 || /NOT_FOUND|not found/i.test(errMsg)) {
      if (i === candidates.length - 1) {
        const discovered = await discoverFlashModel(apiKey);
        if (discovered && !tried.has(discovered)) {
          candidates.push(discovered);
          continue;
        }
      }
      continue;
    }

    if (resp.status === 400 && /API_KEY_INVALID|API key not valid/i.test(errMsg)) {
      throw new Error('API Key Gemini pribadi Anda tidak valid. Silakan perbarui di menu Pengaturan.');
    }
    if (resp.status === 403) {
      throw new Error('Akses API Key Gemini ditolak. Periksa izin kunci API Anda di Google AI Studio.');
    }
    if (resp.status === 429) {
      throw new Error('Kuota Gemini pribadi Anda sedang mencapai batas sementara. Coba lagi beberapa saat lagi.');
    }
    throw new Error(errMsg);
  }

  throw new Error('Model Gemini tidak tersedia untuk API Key Anda.');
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

    // 1. Simpan & Uji API Key Guru
    if (action === 'save_and_test_key') {
      const cleanKey = String(api_key || '').trim();
      if (!teacher_id || !cleanKey) {
        return jsonResponse({ success: false, error: 'ID guru atau API Key tidak boleh kosong.' }, 400);
      }
      const testRes = await callGeminiGenerate(cleanKey, {
        contents: [{ role: 'user', parts: [{ text: 'Balas singkat: OK' }] }],
      });
      const { error: updErr } = await supabase
        .from('app_users')
        .update({ gemini_api_key: cleanKey })
        .eq('id', Number(teacher_id));
      if (updErr) throw new Error(updErr.message);
      return jsonResponse({ success: true, model: testRes.model });
    }

    // 2. Hapus API Key Guru
    if (action === 'remove_key') {
      if (!teacher_id) return jsonResponse({ success: false, error: 'ID guru tidak valid.' }, 400);
      const { error: rmErr } = await supabase
        .from('app_users')
        .update({ gemini_api_key: null })
        .eq('id', Number(teacher_id));
      if (rmErr) throw new Error(rmErr.message);
      return jsonResponse({ success: true });
    }

    // Ambil API Key guru dari database
    if (!teacher_id) {
      return jsonResponse({ success: false, error: 'ID guru tidak valid.' }, 401);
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
      }, 400);
    }
    const teacherKey = String(userRow.gemini_api_key).trim();

    // 3. Mode Asisten AI Kelas (Interaktif & Komprehensif)
    const isTeacherChatMode =
      action === 'teacher_chat' ||
      student_summary?.mode_permintaan === 'CHATBOT_ASISTEN_DASHBOARD_GURU';

    if (isTeacherChatMode) {
      const userQuestion = String(message || student_summary?.pertanyaan_guru || '').trim();
      if (!userQuestion) {
        return jsonResponse({ success: false, error: 'Pertanyaan tidak boleh kosong.' }, 400);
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
        // Tidak membatasi maxOutputTokens secara sempit agar thinking + jawaban utuh tidak terpotong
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
    }, 500);
  }
});
