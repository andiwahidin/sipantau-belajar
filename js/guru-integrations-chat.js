// PantauBelajar — Modul 5: Pengaturan, OAuth Google Drive & Chatbot Asisten AI Guru
// ==================== 11. PENGATURAN BOBOT, KKM & API KEY GEMINI MANDIRI ====================
function populateSettingsForm() {
    const amp = getActiveAmpuan();
    if (!amp) return;
    document.getElementById('set-mapel').value = amp.mapel || '';
    document.getElementById('set-kkm').value = amp.kkm ?? 75;
    document.getElementById('set-wabsen').value = amp.w_absen ?? 10;
    document.getElementById('set-wtugas').value = amp.w_tugas ?? 30;
    document.getElementById('set-wbab').value = amp.w_bab ?? 30;
    document.getElementById('set-wuas').value = amp.w_uas ?? 30;
    document.getElementById('set-phadir').value = amp.p_hadir ?? 100;
    document.getElementById('set-psakit').value = amp.p_sakit ?? 80;
    document.getElementById('set-pizin').value = amp.p_izin ?? 80;
    document.getElementById('set-palpa').value = amp.p_alpa ?? 0;
}

async function saveSettings(e) {
    e.preventDefault();
    const amp = getActiveAmpuan();
    if (!amp) return;
    await db.from('teacher_settings').update({
        mapel: document.getElementById('set-mapel').value.trim(),
        kkm: Number(document.getElementById('set-kkm').value),
        w_absen: Number(document.getElementById('set-wabsen').value),
        w_tugas: Number(document.getElementById('set-wtugas').value),
        w_bab: Number(document.getElementById('set-wbab').value),
        w_uas: Number(document.getElementById('set-wuas').value),
        p_hadir: Number(document.getElementById('set-phadir').value),
        p_sakit: Number(document.getElementById('set-psakit').value),
        p_izin: Number(document.getElementById('set-pizin').value),
        p_alpa: Number(document.getElementById('set-palpa').value)
    }).eq('id', amp.id);
    showToast('✅ Pengaturan berhasil disimpan!');
    await loadTeacherAmpuan();
}

function updateGeminiKeyUI() {
    const badgeEl = document.getElementById('gemini-key-status-badge');
    const inpEl = document.getElementById('gemini-api-key-input');
    const btnWrap = document.getElementById('gemini-key-action-buttons');
    if (!badgeEl || !btnWrap || !currentUser) return;

    const hasKey = Boolean(currentUser.has_gemini_key || (currentUser.gemini_api_key && String(currentUser.gemini_api_key).trim() !== ''));
    if (hasKey) {
        const masked = currentUser.gemini_api_key
            ? (String(currentUser.gemini_api_key).slice(0, 6) + '••••••••••••••••••••')
            : 'tersimpan aman di server';
        if (inpEl) inpEl.placeholder = `Kunci Aktif: ${masked} (tempel kunci baru untuk mengganti)`;
        badgeEl.innerHTML = `<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">✅ AI Mandiri Aktif</span>`;
        btnWrap.innerHTML = `
            <a href="https://aistudio.google.com/apikey" target="_blank" class="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold inline-flex items-center gap-1">🔑 AI Studio ↗</a>
            <button type="button" id="btn-save-gemini-key" onclick="saveAndTestTeacherGeminiKey()" class="px-3.5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold">Perbarui Kunci</button>
            <button type="button" onclick="removeTeacherGeminiKey()" class="px-3 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 border border-rose-200 dark:border-rose-800 font-bold">Hapus</button>
        `;
    } else {
        if (inpEl) inpEl.placeholder = 'Tempel API Key Gemini Anda (contoh: AIzaSy...)';
        badgeEl.innerHTML = `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">⚪ Belum Diatur</span>`;
        btnWrap.innerHTML = `
            <a href="https://aistudio.google.com/apikey" target="_blank" class="px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-800 dark:text-slate-200 font-bold inline-flex items-center gap-1.5">🔑 Dapatkan API Key ↗</a>
            <button type="button" id="btn-save-gemini-key" onclick="saveAndTestTeacherGeminiKey()" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold shadow-sm">Simpan & Uji Koneksi</button>
        `;
    }
    if (typeof refreshGuruChatConnectionState === 'function') refreshGuruChatConnectionState();
}

async function extractSupabaseEdgeErrorMessage(data, error, fallbackMsg = 'Terjadi kesalahan pada layanan AI.') {
    if (data?.error) return String(data.error);
    if (error?.context) {
        try {
            if (typeof error.context.clone === 'function') {
                const cloned = error.context.clone();
                const ct = (cloned.headers?.get?.('content-type') || '').toLowerCase();
                if (ct.includes('application/json')) {
                    const ctxJson = await cloned.json();
                    if (ctxJson?.error) return String(ctxJson.error);
                    if (ctxJson?.message) return String(ctxJson.message);
                } else {
                    const rawTxt = (await cloned.text() || '').trim();
                    if (rawTxt) {
                        try {
                            const parsed = JSON.parse(rawTxt);
                            if (parsed?.error) return String(parsed.error);
                            if (parsed?.message) return String(parsed.message);
                        } catch {
                            if (rawTxt.length < 220 && !/^<!doctype|^<html/i.test(rawTxt)) return rawTxt;
                        }
                    }
                }
            }
        } catch { /* ignore */ }
    }
    const rawMsg = String(error?.message || '').trim();
    if (rawMsg && !/Edge Function returned a non-2xx/i.test(rawMsg)) return rawMsg;
    return fallbackMsg;
}

async function verifyGeminiKeyDirectStaticFallback(rawKey) {
    const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(rawKey)}`
    );
    if (!resp.ok) {
        const errJson = await resp.json().catch(() => ({}));
        const rawErr = String(errJson?.error?.message || `HTTP ${resp.status}`);
        if (resp.status === 400 || /API_KEY_INVALID|API key not valid/i.test(rawErr)) {
            throw new Error('API Key Gemini tidak valid. Pastikan kunci disalin lengkap (diawali AIza...) tanpa spasi.');
        }
        if (resp.status === 403 || /PERMISSION_DENIED/i.test(rawErr)) {
            throw new Error('Akses API Key Gemini ditolak. Periksa izin kunci Anda di Google AI Studio.');
        }
        throw new Error(rawErr);
    }
    const json = await resp.json().catch(() => ({}));
    const models = Array.isArray(json?.models) ? json.models : [];
    const usable = models
        .filter(m => Array.isArray(m?.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
        .map(m => String(m.name || '').replace(/^models\//, ''))
        .filter(n => n.startsWith('gemini-') && !/(1\.0|1\.5|2\.0|embedding|tts|imagen|veo|aqa|vision|image|audio|live)/i.test(n));
    return (
        usable.find(n => /^gemini-2\.5-flash$/i.test(n)) ||
        usable.find(n => /flash/i.test(n) && !/lite|preview|exp/i.test(n)) ||
        usable.find(n => /flash/i.test(n)) ||
        usable[0] ||
        'gemini-2.5-flash'
    );
}

async function saveAndTestTeacherGeminiKey() {
    const inp = document.getElementById('gemini-api-key-input');
    const btn = document.getElementById('btn-save-gemini-key');
    const rawKey = inp?.value.trim() || '';
    if (!rawKey) return showToast('Silakan tempel API Key Gemini terlebih dahulu!', 'error');

    if (btn) { btn.disabled = true; btn.innerText = '⏳ Menguji koneksi...'; }
    try {
        let verifiedModel = null;
        let handled = false;

        // 1. Coba melalui server Express (/api/gemini/save-key) bila tersedia
        if (guruChatIsStaticHost !== true) {
            try {
                const res = await fetch('/api/gemini/save-key', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify({ teacherId: currentUser.id, apiKey: rawKey })
                });
                const ct = (res.headers.get('content-type') || '').toLowerCase();
                const isExplicitStatic = res.status === 404 || res.status === 405 || res.status === 501 || ct.includes('text/html');
                if (!isExplicitStatic) {
                    const json = await res.json().catch(() => ({}));
                    if (!res.ok || !json?.success) {
                        throw new Error(json?.error || `Gagal verifikasi API Key (HTTP ${res.status}).`);
                    }
                    verifiedModel = json.model || 'gemini-2.5-flash';
                    handled = true;
                }
            } catch (serverErr) {
                // Jika server membalas error validasi kunci yang spesifik, langsung tampilkan
                if (/tidak valid|ditolak|kosong|login|database|HTTP 40/i.test(serverErr.message || '')) {
                    throw serverErr;
                }
            }
        }

        // 2. Fallback hosting statis (GitHub Pages): Edge Function ai-advisor -> verifikasi langsung + simpan DB
        if (!handled) {
            const { data, error } = await db.functions.invoke('ai-advisor', {
                body: { action: 'save_and_test_key', teacher_id: currentUser.id, api_key: rawKey }
            });
            if (!error && data?.success) {
                verifiedModel = data.model || 'gemini-2.5-flash';
                handled = true;
            } else {
                const edgeMsg = await extractSupabaseEdgeErrorMessage(data, error, '');
                if (/tidak valid|ditolak|API_KEY_INVALID|PERMISSION_DENIED/i.test(edgeMsg)) {
                    throw new Error(edgeMsg);
                }
                // Jika Edge Function versi lama gagal karena model lawas/kuota, verifikasi langsung via Google API & simpan ke DB
                verifiedModel = await verifyGeminiKeyDirectStaticFallback(rawKey);
                const { error: dbErr } = await db
                    .from('app_users')
                    .update({ gemini_api_key: rawKey })
                    .eq('id', currentUser.id);
                if (dbErr) {
                    throw new Error(edgeMsg || dbErr.message || 'Gagal menyimpan API Key ke database.');
                }
                handled = true;
            }
        }

        currentUser.gemini_api_key = rawKey;
        currentUser.has_gemini_key = true;
        if (typeof saveSafeGuruSession === 'function') saveSafeGuruSession(currentUser);
        inp.value = '';
        updateGeminiKeyUI();
        showToast(`✅ API Key Gemini valid & aktif (Model: ${verifiedModel})!`);
    } catch (err) {
        showToast('❌ Gagal verifikasi API Key: ' + (err?.message || 'Periksa kembali API Key Anda.'), 'error');
    } finally {
        if (btn) { btn.disabled = false; btn.innerText = 'Simpan & Uji Koneksi'; }
    }
}

async function removeTeacherGeminiKey() {
    const ok = await showAppConfirm('Hapus API Key Gemini pribadi dari akun Anda?', {
        title: 'Hapus API Key Gemini',
        confirmText: 'Hapus Kunci',
        tone: 'danger'
    });
    if (!ok) return;

    let removed = false;
    if (guruChatIsStaticHost !== true) {
        try {
            const res = await fetch('/api/gemini/remove-key', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ teacherId: currentUser.id })
            });
            if (res.ok) removed = true;
        } catch { /* fallback below */ }
    }
    if (!removed) {
        const { data, error } = await db.functions.invoke('ai-advisor', {
            body: { action: 'remove_key', teacher_id: currentUser.id }
        });
        if (!error && data?.success) {
            removed = true;
        } else {
            await db.from('app_users').update({ gemini_api_key: null }).eq('id', currentUser.id);
        }
    }

    currentUser.gemini_api_key = null;
    currentUser.has_gemini_key = false;
    if (typeof saveSafeGuruSession === 'function') saveSafeGuruSession(currentUser);
    updateGeminiKeyUI();
    showToast('API Key Gemini pribadi dihapus.');
}

// ==================== 12. INTEGRASI OAUTH GOOGLE DRIVE GURU ====================
function getGoogleRedirectUri() {
    let base = window.location.origin + window.location.pathname;
    if (base.endsWith('/')) base += 'index.html';
    return base;
}

function connectGoogleDrive() {
    if (!currentUser) return showToast('Silakan login terlebih dahulu!', 'error');
    const redirectUri = getGoogleRedirectUri();
    const scope = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email';
    window.location.href = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(GOOGLE_OAUTH_CLIENT_ID)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent(scope)}&access_type=offline&prompt=consent&state=${encodeURIComponent(String(currentUser.id))}`;
}

async function handleGoogleOAuthCallback() {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const stateTeacherId = params.get('state');
    if (!code || !stateTeacherId) return;

    window.history.replaceState({}, document.title, getGoogleRedirectUri());
    showToast('⏳ Menghubungkan akun Google Drive Anda...');

    try {
        const { data, error } = await db.functions.invoke('gdrive-bridge', {
            body: { action: 'exchange_code', code, redirect_uri: getGoogleRedirectUri(), teacher_id: Number(stateTeacherId) }
        });
        if (error || !data?.success) throw new Error(data?.error || error?.message || 'Gagal verifikasi akun Google.');

        if (currentUser && String(currentUser.id) === String(stateTeacherId)) {
            currentUser.gdrive_email = data.email;
            if (typeof saveSafeGuruSession === 'function') saveSafeGuruSession(currentUser);
        }
        updateGDriveConnectionUI();
        switchGuruTab('bobot');
        showToast(`✅ Google Drive (${data.email}) berhasil terhubung!`);
    } catch (err) {
        showToast('❌ Gagal menghubungkan Google Drive: ' + err.message, 'error');
    }
}

async function disconnectGoogleDrive() {
    if (!currentUser) return;
    const ok = await showAppConfirm('Putuskan koneksi Google Drive dari akun guru Anda? Pengunggahan file siswa tidak akan masuk ke Drive sampai dihubungkan kembali.', {
        title: 'Putuskan Google Drive',
        confirmText: 'Putuskan Koneksi',
        tone: 'danger'
    });
    if (!ok) return;
    const { data, error } = await db.functions.invoke('gdrive-bridge', { body: { action: 'disconnect', teacher_id: currentUser.id } });
    if (error || !data?.success) return showToast('Gagal memutuskan koneksi: ' + (data?.error || error?.message), 'error');
    currentUser.gdrive_email = null;
    if (typeof saveSafeGuruSession === 'function') saveSafeGuruSession(currentUser);
    updateGDriveConnectionUI();
    showToast('Koneksi Google Drive telah diputuskan.');
}

function updateGDriveConnectionUI() {
    const badgeEl = document.getElementById('gdrive-status-badge');
    const btnContainer = document.getElementById('gdrive-action-buttons');
    if (!badgeEl || !btnContainer || !currentUser) return;

    if (currentUser.gdrive_email) {
        badgeEl.innerHTML = `<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">✅ Terhubung: ${currentUser.gdrive_email}</span>`;
        btnContainer.innerHTML = `<button type="button" onclick="connectGoogleDrive()" class="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-bold transition">🔄 Ganti Akun</button><button type="button" onclick="disconnectGoogleDrive()" class="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 text-rose-600 border border-rose-200 dark:border-rose-800 text-xs font-bold transition">Putuskan</button>`;
    } else {
        badgeEl.innerHTML = `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">⚪ Belum Terhubung</span>`;
        btnContainer.innerHTML = `<button type="button" onclick="connectGoogleDrive()" class="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-sm transition flex items-center gap-2"><i class="fa-brands fa-google"></i> Hubungkan Google Drive</button>`;
    }
}

function showToast(msg, type = 'success') {
    const t = document.getElementById('toast');
    if (!t) return;
    t.innerText = msg;
    t.className = `fixed bottom-20 lg:bottom-5 right-4 lg:right-5 z-50 px-4 py-2.5 rounded-xl text-xs font-bold shadow-lg text-white transition-all duration-300 ${type === 'error' ? 'bg-rose-600' : 'bg-slate-900 dark:bg-blue-600'}`;
    t.classList.remove('hidden');
    setTimeout(() => t.classList.add('hidden'), 3500);
}

// ==================== 13. CHATBOT ASISTEN AI GEMINI (DASHBOARD GURU — KOMPREHENSIF) ====================
let guruChatHistory = [];
let guruChatAbortController = null;
let guruChatIsStreaming = false;
let guruChatInitialized = false;
let guruChatReplyStore = {};
let guruChatReplySeq = 0;
let guruChatIsStaticHost = null; // null = belum diuji, true = static host (404 /api), false = server Express aktif
let guruAiExtraDataCache = { key: null, ts: 0, otherClasses: [], waliBinaan: [] };

function hasTeacherPersonalGeminiKey() {
    return Boolean(
        currentUser?.id &&
        (currentUser?.has_gemini_key || (currentUser?.gemini_api_key && String(currentUser.gemini_api_key).trim() !== ''))
    );
}

function openTeacherGeminiSettingsFromChat() {
    toggleGuruAiChat(false);
    if (typeof switchGuruTab === 'function') switchGuruTab('bobot');
    setTimeout(() => {
        const badge = document.getElementById('gemini-key-status-badge');
        const card = badge?.closest('.bg-white') || badge;
        if (card && typeof card.scrollIntoView === 'function') {
            card.scrollIntoView({ behavior: 'smooth', block: 'center' });
            card.classList.add('ring-2', 'ring-indigo-500', 'ring-offset-2', 'dark:ring-offset-slate-950');
            setTimeout(() => card.classList.remove('ring-2', 'ring-indigo-500', 'ring-offset-2', 'dark:ring-offset-slate-950'), 2400);
        }
        document.getElementById('gemini-api-key-input')?.focus();
    }, 140);
}

function updateGuruChatContextBadge() {
    const el = document.getElementById('guru-chat-context-label');
    if (!el) return;
    if (!hasTeacherPersonalGeminiKey()) {
        el.innerText = '⚠️ Belum terhubung ke Gemini pribadi';
        return;
    }
    const cls = classesCache.find(c => Number(c.id) === Number(activeClassId));
    const amp = getActiveAmpuan();
    if (!cls || !amp) {
        const totalAmp = Array.isArray(ampuanCache) ? ampuanCache.length : 0;
        el.innerText = totalAmp > 0
            ? `✨ Gemini Pribadi • ${totalAmp} Kelas/Mapel siap dianalisis`
            : '✨ Gemini Pribadi • Pilih kelas & mapel';
        return;
    }
    el.innerText = `✨ Gemini Pribadi • ${cls.nama_kelas} • ${amp.mapel} • ${studentsCache.length} Siswa`;
}

function refreshGuruChatConnectionState() {
    updateGuruChatContextBadge();
    const connected = hasTeacherPersonalGeminiKey();
    const input = document.getElementById('guru-chat-input');
    const sendBtn = document.getElementById('btn-guru-chat-send');
    const quickWrap = document.getElementById('guru-chat-quick-prompts');

    if (input) {
        input.disabled = guruChatIsStreaming || !connected;
        input.placeholder = connected
            ? 'Tanya nama siswa, tunggakan tugas, kehadiran, kuis, atau perbandingan kelas...'
            : 'Hubungkan Gemini pribadi di menu Pengaturan terlebih dahulu...';
    }
    if (sendBtn) {
        sendBtn.disabled = !connected;
        sendBtn.classList.toggle('opacity-50', !connected);
        sendBtn.classList.toggle('cursor-not-allowed', !connected);
    }
    if (quickWrap) {
        quickWrap.classList.toggle('opacity-60', !connected);
    }
    if (guruChatInitialized && guruChatHistory.length === 0) {
        renderGuruChatWelcome();
    }
}

function stripHtmlToShortText(html, maxLen = 180) {
    const plain = String(html || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return plain.length > maxLen ? plain.slice(0, maxLen) + '…' : plain;
}

function normalizeSearchName(str) {
    return String(str || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function scoreHasSubmission(sc) {
    if (!sc) return false;
    return sc.status_kumpul === true || sc.status_pengajuan === 'approved' || hasFilledScore(sc);
}

async function fetchGuruAiExtraCrossData() {
    if (!currentUser?.id) return { otherClasses: [], waliBinaan: [] };
    const periodKey = activePeriodName || currentDatePeriodName || '';
    const cacheKey = `${currentUser.id}|${activeClassId || 0}|${activeAmpuanId || 0}|${periodKey}`;
    if (guruAiExtraDataCache.key === cacheKey && (Date.now() - guruAiExtraDataCache.ts) < 45000) {
        return {
            otherClasses: guruAiExtraDataCache.otherClasses,
            waliBinaan: guruAiExtraDataCache.waliBinaan
        };
    }

    const otherAmpuanList = (ampuanCache || []).filter(a => Number(a.id) !== Number(activeAmpuanId));
    const otherClassIds = [...new Set(otherAmpuanList.map(a => Number(a.class_id)).filter(Boolean))];

    const [otherStuRes, otherAssRes, otherAttRes, binRes] = await Promise.all([
        otherClassIds.length
            ? db.from('students').select('id, class_id, nisn, nama').in('class_id', otherClassIds).order('nama')
            : Promise.resolve({ data: [] }),
        otherClassIds.length
            ? db.from('assessments').select('*').in('class_id', otherClassIds)
            : Promise.resolve({ data: [] }),
        otherClassIds.length
            ? db.from('attendance_logs').select('class_id, student_id, mapel, periode, tanggal, status').in('class_id', otherClassIds)
            : Promise.resolve({ data: [] }),
        db.from('wali_binaan').select('student_id').eq('teacher_id', currentUser.id)
    ]);

    const otherStudents = otherStuRes.data || [];
    const otherAssessments = (otherAssRes.data || []).filter(a => matchesActivePeriod(a.periode));
    const otherAttLogs = (otherAttRes.data || []).filter(l => matchesActivePeriod(l.periode));
    const binaanIds = [...new Set((binRes.data || []).map(x => Number(x.student_id)).filter(Boolean))];

    // Query scores untuk kelas lain + data lengkap siswa binaan Guru Wali secara paralel
    const otherAssIds = otherAssessments.map(a => a.id);
    const [otherScoresRes, waliStuRes, waliSetRes, waliUsrRes, waliAssRes, waliScRes, waliLogRes, waliRecRes] = await Promise.all([
        otherAssIds.length
            ? db.from('scores').select('assessment_id, student_id, nilai, status_kumpul, status_pengajuan').in('assessment_id', otherAssIds)
            : Promise.resolve({ data: [] }),
        binaanIds.length
            ? db.from('students').select('id, class_id, nisn, nama, classes(nama_kelas)').in('id', binaanIds).order('nama')
            : Promise.resolve({ data: [] }),
        binaanIds.length
            ? db.from('teacher_settings').select('id, teacher_id, class_id, mapel, kkm, w_absen, w_tugas, w_bab, w_uas, p_hadir, p_sakit, p_izin, p_alpa')
            : Promise.resolve({ data: [] }),
        binaanIds.length
            ? db.from('app_users').select('id, nama_lengkap')
            : Promise.resolve({ data: [] }),
        binaanIds.length
            ? db.from('assessments').select('*')
            : Promise.resolve({ data: [] }),
        binaanIds.length
            ? db.from('scores').select('assessment_id, student_id, nilai, status_kumpul, status_pengajuan').in('student_id', binaanIds)
            : Promise.resolve({ data: [] }),
        binaanIds.length
            ? db.from('attendance_logs').select('student_id, mapel, periode, tanggal, status').in('student_id', binaanIds)
            : Promise.resolve({ data: [] }),
        binaanIds.length
            ? db.from('attendance').select('student_id, mapel, periode, hadir, sakit, izin, alpa').in('student_id', binaanIds)
            : Promise.resolve({ data: [] })
    ]);

    const otherScores = otherScoresRes.data || [];

    // Susun ringkasan kelas & mapel lain yang diampu guru
    const otherClasses = otherAmpuanList.map(amp => {
        const cid = Number(amp.class_id);
        const clsObj = classesCache.find(c => Number(c.id) === cid);
        const clsStudents = otherStudents.filter(s => Number(s.class_id) === cid);
        const clsAssessments = otherAssessments.filter(a => Number(a.class_id) === cid && String(a.mapel || '').toLowerCase() === String(amp.mapel || '').toLowerCase());
        const clsAtt = otherAttLogs.filter(l => Number(l.class_id) === cid && (!l.mapel || String(l.mapel).toLowerCase() === String(amp.mapel || '').toLowerCase()));

        let h = 0, s = 0, i = 0, a = 0;
        clsAtt.forEach(lg => {
            if (lg.status === 'H') h++;
            else if (lg.status === 'S') s++;
            else if (lg.status === 'I') i++;
            else if (lg.status === 'A') a++;
        });
        const totAtt = h + s + i + a;
        const attPct = totAtt > 0 ? Number(((h / totAtt) * 100).toFixed(1)) : 100;

        let totalDonePairs = 0;
        const totalExpectedPairs = clsStudents.length * clsAssessments.length;
        let scoreSum = 0, scoreCount = 0;

        const ringkasanSiswa = clsStudents.map(stu => {
            const belum = [];
            let stuSum = 0, stuGraded = 0;
            clsAssessments.forEach(ass => {
                const sc = otherScores.find(x => Number(x.assessment_id) === Number(ass.id) && Number(x.student_id) === Number(stu.id));
                if (scoreHasSubmission(sc)) {
                    totalDonePairs++;
                } else {
                    belum.push(ass.judul);
                }
                if (hasFilledScore(sc)) {
                    const val = Number(sc.nilai);
                    stuSum += val;
                    stuGraded++;
                    scoreSum += val;
                    scoreCount++;
                } else if (typeof isAssessmentFinal === 'function' && isAssessmentFinal(ass)) {
                    stuGraded++;
                    scoreCount++;
                }
            });
            return {
                nama: stu.nama,
                nisn: stu.nisn,
                rataNilai: stuGraded > 0 ? Number((stuSum / stuGraded).toFixed(1)) : null,
                tugasSelesai: clsAssessments.length - belum.length,
                totalTugas: clsAssessments.length,
                tugasBelumSelesai: belum
            };
        });

        return {
            kelas: clsObj?.nama_kelas || `Kelas #${cid}`,
            mapel: amp.mapel,
            kkm: Number(amp.kkm || 75),
            totalSiswa: clsStudents.length,
            totalPenilaian: clsAssessments.length,
            ketuntasanTugasPct: totalExpectedPairs > 0 ? Number(((totalDonePairs / totalExpectedPairs) * 100).toFixed(1)) : 0,
            rataRataNilaiTugas: scoreCount > 0 ? Number((scoreSum / scoreCount).toFixed(1)) : null,
            kehadiranPct: attPct,
            rekapKehadiran: { hadir: h, sakit: s, izin: i, alpa: a },
            daftarPenilaian: clsAssessments.map(as => as.judul),
            ringkasanSiswa
        };
    });

    // Susun data komprehensif siswa binaan Guru Wali lintas kelas & lintas mapel
    const waliStudents = waliStuRes.data || [];
    const waliSettings = waliSetRes.data || [];
    const waliUsers = waliUsrRes.data || [];
    const waliAssessments = (waliAssRes.data || []).filter(a => matchesActivePeriod(a.periode));
    const waliScores = waliScRes.data || [];
    const waliLogs = (waliLogRes.data || []).filter(l => matchesActivePeriod(l.periode));
    const waliRecaps = (waliRecRes.data || []).filter(r => matchesActivePeriod(r.periode));

    const waliBinaan = waliStudents.map(stu => {
        const sid = Number(stu.id);
        const cid = Number(stu.class_id);
        const clsSettings = waliSettings.filter(st => Number(st.class_id) === cid);
        const stuScores = waliScores.filter(sc => Number(sc.student_id) === sid);
        const stuLogs = waliLogs.filter(lg => Number(lg.student_id) === sid);
        const stuRecaps = waliRecaps.filter(rc => Number(rc.student_id) === sid);

        let h = 0, s = 0, i = 0, a = 0;
        const riwayatKetidakhadiran = [];
        if (stuLogs.length > 0) {
            stuLogs.forEach(lg => {
                if (lg.status === 'H') h++;
                else if (lg.status === 'S') { s++; riwayatKetidakhadiran.push({ tanggal: lg.tanggal, status: 'Sakit', mapel: lg.mapel || '-' }); }
                else if (lg.status === 'I') { i++; riwayatKetidakhadiran.push({ tanggal: lg.tanggal, status: 'Izin', mapel: lg.mapel || '-' }); }
                else if (lg.status === 'A') { a++; riwayatKetidakhadiran.push({ tanggal: lg.tanggal, status: 'Alpa', mapel: lg.mapel || '-' }); }
            });
        } else if (stuRecaps.length > 0) {
            stuRecaps.forEach(rc => {
                h += Number(rc.hadir || 0);
                s += Number(rc.sakit || 0);
                i += Number(rc.izin || 0);
                a += Number(rc.alpa || 0);
            });
        }
        const totalPert = h + s + i + a;
        const attRate = totalPert > 0 ? Number(((h / totalPert) * 100).toFixed(1)) : 100;

        let sumFinal = 0, gradedSubjects = 0, totalAssAll = 0, totalDoneAll = 0;
        const daftarMapel = clsSettings.map(st => {
            const teacherObj = waliUsers.find(u => Number(u.id) === Number(st.teacher_id));
            const mapelAss = waliAssessments.filter(as => Number(as.class_id) === cid && String(as.mapel || '').toLowerCase() === String(st.mapel || '').toLowerCase());
            const belum = [];
            let doneCount = 0;
            let sumTgs = 0, cTgs = 0, sumBab = 0, cBab = 0, sumSmt = 0, cSmt = 0;

            mapelAss.forEach(as => {
                const sc = stuScores.find(x => Number(x.assessment_id) === Number(as.id));
                if (scoreHasSubmission(sc)) doneCount++;
                else belum.push(as.judul);

                if (hasFilledScore(sc)) {
                    const cat = normalizeKategori(as.kategori);
                    const val = Number(sc.nilai);
                    if (cat === 'ujian_bab') { sumBab += val; cBab++; }
                    else if (cat === 'ujian_semester') { sumSmt += val; cSmt++; }
                    else { sumTgs += val; cTgs++; }
                } else if (typeof isAssessmentFinal === 'function' && isAssessmentFinal(as)) {
                    const cat = normalizeKategori(as.kategori);
                    if (cat === 'ujian_bab') { cBab++; }
                    else if (cat === 'ujian_semester') { cSmt++; }
                    else { cTgs++; }
                }
            });

            totalAssAll += mapelAss.length;
            totalDoneAll += doneCount;

            let activeW = 0, weightedSum = 0;
            if (cTgs > 0 && Number(st.w_tugas) > 0) { weightedSum += (sumTgs / cTgs) * Number(st.w_tugas); activeW += Number(st.w_tugas); }
            if (cBab > 0 && Number(st.w_bab) > 0) { weightedSum += (sumBab / cBab) * Number(st.w_bab); activeW += Number(st.w_bab); }
            if (cSmt > 0 && Number(st.w_uas) > 0) { weightedSum += (sumSmt / cSmt) * Number(st.w_uas); activeW += Number(st.w_uas); }
            if (totalPert > 0 && Number(st.w_absen) > 0) { weightedSum += attRate * Number(st.w_absen); activeW += Number(st.w_absen); }

            const finalVal = activeW > 0 ? Number((weightedSum / activeW).toFixed(1)) : null;
            if (finalVal !== null) { sumFinal += finalVal; gradedSubjects++; }
            const kkmVal = Number(st.kkm || 75);

            return {
                mapel: st.mapel,
                guru: teacherObj?.nama_lengkap || '-',
                kkm: kkmVal,
                nilaiAkhir: finalVal,
                status: finalVal === null ? 'BELUM_ADA_NILAI' : (finalVal >= kkmVal ? 'TUNTAS' : 'BELUM_TUNTAS_KKM'),
                tugasSelesai: doneCount,
                totalTugas: mapelAss.length,
                tugasBelumSelesai: belum
            };
        });

        return {
            nama: stu.nama,
            nisn: stu.nisn,
            kelas: stu.classes?.nama_kelas || classesCache.find(c => Number(c.id) === cid)?.nama_kelas || '-',
            kehadiranPct: attRate,
            hadir: h,
            sakit: s,
            izin: i,
            alpa: a,
            rataRataLintasMapel: gradedSubjects > 0 ? Number((sumFinal / gradedSubjects).toFixed(1)) : null,
            tugasSelesaiSemuaMapel: totalDoneAll,
            totalTugasSemuaMapel: totalAssAll,
            daftarMapel,
            riwayatKetidakhadiran: riwayatKetidakhadiran.slice(-25)
        };
    });

    guruAiExtraDataCache = { key: cacheKey, ts: Date.now(), otherClasses, waliBinaan };
    return { otherClasses, waliBinaan };
}

function extractMentionedStudents(userPrompt, activeStudents, otherClasses, waliBinaan) {
    const qNorm = normalizeSearchName(userPrompt);
    if (!qNorm || qNorm.length < 3) return [];

    const qTokens = qNorm.split(' ').filter(t => t.length >= 3);
    const matches = [];
    const seenKeys = new Set();

    const isNameMatch = (nama, nisn) => {
        const nNorm = normalizeSearchName(nama);
        if (!nNorm) return false;
        if (nisn && qNorm.includes(String(nisn).toLowerCase())) return true;
        if (qNorm.includes(nNorm)) return true;

        const nameParts = nNorm.split(' ').filter(p => p.length >= 3);
        if (nameParts.length >= 2) {
            const firstTwo = `${nameParts[0]} ${nameParts[1]}`;
            if (qNorm.includes(firstTwo)) return true;
        }
        // Cocokkan jika minimal 2 kata nama muncul di prompt, atau 1 kata unik (>=5 huruf) muncul persis sebagai token
        const matchedParts = nameParts.filter(p => qTokens.includes(p));
        if (matchedParts.length >= 2) return true;
        if (matchedParts.length === 1 && matchedParts[0].length >= 5) return true;
        return false;
    };

    (activeStudents || []).forEach(stu => {
        if (isNameMatch(stu.nama, stu.nisn)) {
            const k = `active_${stu.nisn || stu.nama}`;
            if (!seenKeys.has(k)) {
                seenKeys.add(k);
                matches.push({ sumber: 'kelas_aktif', ...stu });
            }
        }
    });

    (otherClasses || []).forEach(oc => {
        (oc.ringkasanSiswa || []).forEach(stu => {
            if (isNameMatch(stu.nama, stu.nisn)) {
                const k = `other_${oc.kelas}_${oc.mapel}_${stu.nisn || stu.nama}`;
                if (!seenKeys.has(k)) {
                    seenKeys.add(k);
                    matches.push({ sumber: `kelas_lain (${oc.kelas} - ${oc.mapel})`, ...stu });
                }
            }
        });
    });

    (waliBinaan || []).forEach(wb => {
        if (isNameMatch(wb.nama, wb.nisn)) {
            const k = `wali_${wb.nisn || wb.nama}`;
            if (!seenKeys.has(k)) {
                seenKeys.add(k);
                matches.push({ sumber: 'siswa_binaan_guru_wali', ...wb });
            }
        }
    });

    return matches.slice(0, 8);
}

async function buildComprehensiveGuruAiContext(userPrompt = '') {
    const cls = classesCache.find(c => Number(c.id) === Number(activeClassId));
    const amp = getActiveAmpuan();
    const kkm = Number(amp?.kkm || 75);

    let extraData = { otherClasses: [], waliBinaan: [] };
    try {
        extraData = await Promise.race([
            fetchGuruAiExtraCrossData(),
            new Promise((resolve) => setTimeout(() => resolve({ otherClasses: [], waliBinaan: [] }), 7000))
        ]);
    } catch {
        extraData = { otherClasses: [], waliBinaan: [] };
    }

    if (!activeClassId || !cls || !amp) {
        const fokus = extractMentionedStudents(userPrompt, [], extraData.otherClasses, extraData.waliBinaan);
        return {
            status: 'belum_ada_kelas_aktif',
            guru: currentUser?.nama_lengkap || 'Guru',
            periode: activePeriodName || currentDatePeriodName || '-',
            ...(fokus.length ? { fokusSiswaDisebut: fokus } : {}),
            ringkasanKelasLainDiampu: extraData.otherClasses,
            siswaBinaanGuruWali: extraData.waliBinaan
        };
    }

    // Index cepat scores & attendance_logs & material_reads
    const scoreByAssStu = new Map();
    scoresCache.forEach(sc => {
        scoreByAssStu.set(`${Number(sc.assessment_id)}_${Number(sc.student_id)}`, sc);
    });

    const publishedMaterials = materialsCache.filter(m => m.tampil_publik !== false);
    const readSetByMaterial = new Map();
    materialReadsCache.forEach(mr => {
        const mid = Number(mr.material_id);
        if (!readSetByMaterial.has(mid)) readSetByMaterial.set(mid, new Set());
        readSetByMaterial.get(mid).add(Number(mr.student_id));
    });

    // 1. Daftar Penilaian Lengkap (SEMUA penilaian, tidak dipotong)
    let totalUngradedEssaysClass = 0;
    const daftarPenilaianLengkap = assessmentsCache.map(a => {
        const quizData = typeof parseQuizDataSafe === 'function' ? parseQuizDataSafe(a.quiz_data) : null;
        const isQuiz = Boolean(quizData && Array.isArray(quizData.questions) && quizData.questions.length > 0);
        const isFinalAss = typeof isAssessmentFinal === 'function' && isAssessmentFinal(a);
        const siswaBelumKumpul = [];
        const siswaPending = [];
        const siswaPerluRevisi = [];
        const siswaEsaiBelumDinilai = [];
        const gradedVals = [];
        let emptyScoreCount = 0;
        let submittedCount = 0;

        studentsCache.forEach(s => {
            const sc = scoreByAssStu.get(`${Number(a.id)}_${Number(s.id)}`);
            const isDone = scoreHasSubmission(sc);
            const isPending = sc?.status_pengajuan === 'pending' && !isDone;
            const isRejected = sc?.status_pengajuan === 'rejected';

            if (isDone) {
                submittedCount++;
            } else {
                siswaBelumKumpul.push(s.nama);
            }
            if (isPending) siswaPending.push(s.nama);
            if (isRejected) siswaPerluRevisi.push(s.nama);

            if (hasFilledScore(sc)) {
                gradedVals.push(Number(sc.nilai));
            } else {
                emptyScoreCount++;
            }
            if (isQuiz && sc?.quiz_answers && typeof parseQuizDataSafe === 'function' && typeof getQuizPendingEssayCount === 'function') {
                const attempt = parseQuizDataSafe(sc.quiz_answers);
                const pendingEssay = getQuizPendingEssayCount(attempt);
                if (pendingEssay > 0) {
                    siswaEsaiBelumDinilai.push(`${s.nama} (${pendingEssay} esai)`);
                    totalUngradedEssaysClass += pendingEssay;
                }
            }
        });

        const sumVals = gradedVals.reduce((acc, v) => acc + v, 0);
        const avgScore = isFinalAss
            ? (studentsCache.length ? Number((sumVals / studentsCache.length).toFixed(1)) : null)
            : (gradedVals.length ? Number((sumVals / gradedVals.length).toFixed(1)) : null);
        const minScore = isFinalAss
            ? (studentsCache.length ? (emptyScoreCount > 0 ? 0 : (gradedVals.length ? Math.min(...gradedVals) : null)) : null)
            : (gradedVals.length ? Math.min(...gradedVals) : null);

        return {
            judul: a.judul,
            statusPenilaian: isFinalAss ? 'Final' : 'Draft',
            kategori: getKategoriLabel(a.kategori),
            tipeKerja: a.tipe_kerja === 'kelompok' ? 'kelompok' : 'individu',
            jenis: isQuiz ? 'kuis_online' : 'tugas_biasa',
            ...(isQuiz ? { jumlahSoalKuis: quizData.questions.length, durasiMenit: Number(quizData.duration_minutes || 0) } : {}),
            tenggat: a.deadline || null,
            terkumpul: submittedCount,
            belumKumpul: siswaBelumKumpul.length,
            menungguReview: siswaPending.length,
            perluRevisi: siswaPerluRevisi.length,
            esaiBelumDinilai: siswaEsaiBelumDinilai.length,
            rataRataNilai: avgScore,
            nilaiTertinggi: gradedVals.length ? Math.max(...gradedVals) : (isFinalAss && studentsCache.length ? 0 : null),
            nilaiTerendah: minScore,
            siswaBelumKumpul,
            ...(siswaPending.length ? { siswaPending } : {}),
            ...(siswaPerluRevisi.length ? { siswaPerluRevisi } : {}),
            ...(siswaEsaiBelumDinilai.length ? { siswaEsaiBelumDinilai } : {})
        };
    });

    // 2. Profil Lengkap SEMUA Siswa Kelas Aktif (tidak dipotong)
    let sumAttRate = 0, sumFinal = 0, sumDoneTasks = 0, sumTotalTasks = 0;
    let totalH = 0, totalS = 0, totalI = 0, totalA = 0;
    let tuntasCount = 0, perluPerhatianCount = 0;

    const dataSiswaLengkap = studentsCache.map(s => {
        const sid = Number(s.id);
        const m = computeStudentMetrics(sid);
        sumAttRate += m.attRate;
        sumFinal += m.finalScore;
        sumDoneTasks += m.doneTasks;
        sumTotalTasks += m.totalTasks;
        totalH += m.h;
        totalS += m.s;
        totalI += m.i;
        totalA += m.a;

        const isTuntas = m.finalScore >= m.kkm;
        if (isTuntas) tuntasCount++;

        const tugasBelumSelesai = [];
        const tugasPending = [];
        const tugasRevisi = [];
        const esaiBelumDinilai = [];
        const rincianNilaiTugas = [];

        assessmentsCache.forEach(a => {
            const sc = scoreByAssStu.get(`${Number(a.id)}_${sid}`);
            const isDone = scoreHasSubmission(sc);
            const isPending = sc?.status_pengajuan === 'pending' && !isDone;
            const isRejected = sc?.status_pengajuan === 'rejected';

            if (!isDone) {
                tugasBelumSelesai.push(a.judul);
            }
            if (isPending) {
                tugasPending.push(a.judul);
            }
            if (isRejected) {
                tugasRevisi.push({
                    judul: a.judul,
                    catatanGuru: sc?.catatan_guru || 'Perlu revisi'
                });
            }
            if (hasFilledScore(sc) || isDone) {
                const valTxt = hasFilledScore(sc) ? Number(sc.nilai) : 'belum_dinilai';
                const grpTxt = sc?.nama_kelompok ? ` [${sc.nama_kelompok}]` : '';
                rincianNilaiTugas.push(`${a.judul}: ${valTxt}${grpTxt}`);
            }
            if (sc?.quiz_answers && typeof parseQuizDataSafe === 'function' && typeof getQuizPendingEssayCount === 'function') {
                const attempt = parseQuizDataSafe(sc.quiz_answers);
                if (getQuizPendingEssayCount(attempt) > 0) {
                    esaiBelumDinilai.push(a.judul);
                }
            }
        });

        const riwayatKetidakhadiran = attLogsCache
            .filter(lg => Number(lg.student_id) === sid && lg.status && lg.status !== 'H')
            .sort((x, y) => String(y.tanggal || '').localeCompare(String(x.tanggal || '')))
            .map(lg => `${lg.tanggal}(${lg.status})`);

        const materiBelumDibaca = materialReadsTableAvailable
            ? publishedMaterials
                .filter(mat => !(readSetByMaterial.get(Number(mat.id))?.has(sid)))
                .map(mat => mat.judul)
            : [];

        const needsAttention = !isTuntas || m.attRate < 85 || tugasBelumSelesai.length > 0;
        if (needsAttention) perluPerhatianCount++;

        return {
            nama: s.nama,
            nisn: s.nisn,
            nilaiAkhir: Number(m.finalScore.toFixed(1)),
            status: isTuntas ? 'TUNTAS' : 'BELUM_TUNTAS_KKM',
            kehadiranPct: Number(m.attRate.toFixed(1)),
            absensi: `H:${m.h},S:${m.s},I:${m.i},A:${m.a}`,
            tugas: `${m.doneTasks}/${m.totalTasks}`,
            tunggakanTugas: tugasBelumSelesai.length,
            rataTugas: Number(m.avgTugas.toFixed(1)),
            rataUjianBab: Number(m.avgBab.toFixed(1)),
            rataUjianSemester: Number(m.avgSmt.toFixed(1)),
            tugasBelumSelesai,
            ...(tugasPending.length ? { tugasPending } : {}),
            ...(tugasRevisi.length ? { tugasRevisi } : {}),
            ...(esaiBelumDinilai.length ? { esaiBelumDinilai } : {}),
            rincianNilaiTugas,
            ...(riwayatKetidakhadiran.length ? { riwayatKetidakhadiran } : {}),
            ...(materiBelumDibaca.length ? { materiBelumDibaca } : {})
        };
    });

    const nStu = dataSiswaLengkap.length;
    const avgAttRate = nStu ? Number((sumAttRate / nStu).toFixed(1)) : 100;
    const avgFinal = nStu ? Number((sumFinal / nStu).toFixed(1)) : 0;
    const taskCompletionPct = sumTotalTasks ? Number(((sumDoneTasks / sumTotalTasks) * 100).toFixed(1)) : 0;

    const assIdsSet = new Set(assessmentsCache.map(a => Number(a.id)));
    const pendingReviewCount = scoresCache.filter(sc =>
        assIdsSet.has(Number(sc.assessment_id)) &&
        (sc.status_pengajuan === 'pending' || ((sc.status_kumpul === true || sc.status_pengajuan === 'approved') && !hasFilledScore(sc)))
    ).length;

    // 3. Rekap Kehadiran Harian per Tanggal
    const studentNameById = new Map(studentsCache.map(s => [Number(s.id), s.nama]));
    const attByDateMap = new Map();
    attLogsCache.forEach(lg => {
        const dt = String(lg.tanggal || '');
        if (!dt) return;
        if (!attByDateMap.has(dt)) {
            attByDateMap.set(dt, { tanggal: dt, hadir: 0, sakit: 0, izin: 0, alpa: 0, siswaSakit: [], siswaIzin: [], siswaAlpa: [] });
        }
        const bucket = attByDateMap.get(dt);
        const sName = studentNameById.get(Number(lg.student_id)) || `Siswa #${lg.student_id}`;
        if (lg.status === 'H') bucket.hadir++;
        else if (lg.status === 'S') { bucket.sakit++; bucket.siswaSakit.push(sName); }
        else if (lg.status === 'I') { bucket.izin++; bucket.siswaIzin.push(sName); }
        else if (lg.status === 'A') { bucket.alpa++; bucket.siswaAlpa.push(sName); }
    });
    const rekapKehadiranHarian = [...attByDateMap.values()]
        .sort((a, b) => b.tanggal.localeCompare(a.tanggal))
        .slice(0, 45);

    // 4. Materi & Progres Baca
    const materiDanProgresBaca = materialsCache.map(mat => {
        const readSet = readSetByMaterial.get(Number(mat.id)) || new Set();
        const belumBaca = materialReadsTableAvailable
            ? studentsCache.filter(s => !readSet.has(Number(s.id))).map(s => s.nama)
            : [];
        return {
            judul: mat.judul,
            publik: mat.tampil_publik !== false,
            jumlahPembaca: readSet.size,
            totalSiswa: nStu,
            ...(materialReadsTableAvailable ? { siswaBelumBaca: belumBaca } : {})
        };
    });

    // 5. Pengumuman & Diskusi
    const pengumumanDanDiskusi = announcementsCache.slice(0, 15).map(an => {
        const coms = announcementCommentsCache.filter(c => Number(c.announcement_id) === Number(an.id));
        return {
            judul: an.judul,
            ringkasan: stripHtmlToShortText(an.isi, 140),
            tanggal: an.created_at ? String(an.created_at).slice(0, 10) : null,
            jumlahKomentar: coms.length,
            komentarTerbaru: coms.slice(-3).map(c => `${c.author_name} (${c.author_role}): ${stripHtmlToShortText(c.komentar, 100)}`)
        };
    });

    // 6. Smart Entity Extractor: fokus siswa yang disebut guru pada pertanyaan
    const fokusSiswaDisebut = extractMentionedStudents(
        userPrompt,
        dataSiswaLengkap,
        extraData.otherClasses,
        extraData.waliBinaan
    );

    const publishedFinalGradesCount = finalGradesCache.filter(f => f.is_published === true).length;

    const asksOtherClasses = /kelas lain|semua kelas|bandingkan|mapel lain|kelas\s+[a-z0-9]/i.test(String(userPrompt || ''));
    const compactOtherClasses = extraData.otherClasses.map(oc => ({
        kelas: oc.kelas,
        mapel: oc.mapel,
        kkm: oc.kkm,
        totalSiswa: oc.totalSiswa,
        totalPenilaian: oc.totalPenilaian,
        ketuntasanTugasPct: oc.ketuntasanTugasPct,
        rataRataNilaiTugas: oc.rataRataNilaiTugas,
        kehadiranPct: oc.kehadiranPct,
        rekapKehadiran: oc.rekapKehadiran,
        ...(asksOtherClasses ? { daftarPenilaian: oc.daftarPenilaian, ringkasanSiswa: oc.ringkasanSiswa } : {})
    }));

    return {
        ...(fokusSiswaDisebut.length ? { fokusSiswaDisebut } : {}),
        metaKelasAktif: {
            guru: currentUser?.nama_lengkap || 'Guru',
            kelas: cls.nama_kelas,
            mapel: amp.mapel,
            periode: activePeriodName || currentDatePeriodName || '-',
            kkm,
            bobot: {
                absen: Number(amp.w_absen ?? 10),
                tugas: Number(amp.w_tugas ?? 30),
                ujianBab: Number(amp.w_bab ?? 30),
                ujianSemester: Number(amp.w_uas ?? 30)
            },
            poinKehadiran: {
                hadir: Number(amp.p_hadir ?? 100),
                sakit: Number(amp.p_sakit ?? 80),
                izin: Number(amp.p_izin ?? 80),
                alpa: Number(amp.p_alpa ?? 0)
            },
            raporNilaiAkhirDipublikasikan: publishedFinalGradesCount
        },
        ringkasanKelasAktif: {
            totalSiswa: nStu,
            rataRataKehadiranPct: avgAttRate,
            totalHadir: totalH,
            totalSakit: totalS,
            totalIzin: totalI,
            totalAlpa: totalA,
            totalPertemuanTercatat: rekapKehadiranHarian.length,
            totalPenilaian: assessmentsCache.length,
            ketuntasanTugasPct: taskCompletionPct,
            rataRataNilaiAkhir: avgFinal,
            jumlahTuntasKkm: tuntasCount,
            jumlahBelumTuntasKkm: Math.max(0, nStu - tuntasCount),
            jumlahPerluPerhatian: perluPerhatianCount,
            kirimanMenungguReview: pendingReviewCount,
            esaiKuisBelumDinilai: totalUngradedEssaysClass,
            totalMateri: materialsCache.length,
            totalPengumuman: announcementsCache.length
        },
        daftarPenilaianLengkap,
        dataSiswaLengkap,
        rekapKehadiranHarian: rekapKehadiranHarian.slice(0, 30),
        materiDanProgresBaca,
        pengumumanDanDiskusi: pengumumanDanDiskusi.slice(0, 8),
        ...(compactOtherClasses.length ? { ringkasanKelasLainDiampu: compactOtherClasses } : {}),
        ...(extraData.waliBinaan.length ? { siswaBinaanGuruWali: extraData.waliBinaan } : {})
    };
}

function renderChatMarkdownSafe(rawText) {
    const escaped = escapeHtmlSafe(rawText || '');
    const lines = escaped.split(/\r?\n/);
    const htmlParts = [];
    let listType = null;

    const formatInline = (txt) => txt
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');

    const closeList = () => {
        if (listType) {
            htmlParts.push(`</${listType}>`);
            listType = null;
        }
    };

    const isTableRow = (l) => /^\|.*\|$/.test(l);
    const isTableSeparator = (l) => /^\|[\s:-]+(\|[\s:-]+)+\|$/.test(l);
    const parseTableCells = (l) => l.slice(1, -1).split('|').map(c => c.trim());

    for (let idx = 0; idx < lines.length; idx++) {
        const line = lines[idx].trim();
        if (!line) {
            closeList();
            continue;
        }

        // Markdown Table support
        if (isTableRow(line) && idx + 1 < lines.length && isTableSeparator(lines[idx + 1].trim())) {
            closeList();
            const headers = parseTableCells(line);
            idx += 2;
            const bodyRows = [];
            while (idx < lines.length && isTableRow(lines[idx].trim())) {
                bodyRows.push(parseTableCells(lines[idx].trim()));
                idx++;
            }
            idx--; // kompensasi for-loop increment
            const thHtml = headers.map(h => `<th class="px-2 py-1.5 text-left font-extrabold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 whitespace-nowrap">${formatInline(h)}</th>`).join('');
            const tbHtml = bodyRows.map(r => `<tr>${r.map(c => `<td class="px-2 py-1 border border-slate-200 dark:border-slate-700 align-top">${formatInline(c)}</td>`).join('')}</tr>`).join('');
            htmlParts.push(`<div class="overflow-x-auto my-2 rounded-lg"><table class="w-full text-[11px] border-collapse"><thead><tr>${thHtml}</tr></thead><tbody>${tbHtml}</tbody></table></div>`);
            continue;
        }

        const ulMatch = line.match(/^[-*•]\s+(.+)$/);
        const olMatch = line.match(/^\d+\.\s+(.+)$/);
        const hMatch = line.match(/^#{1,4}\s+(.+)$/);

        if (hMatch) {
            closeList();
            htmlParts.push(`<p class="font-extrabold text-slate-900 dark:text-white mt-2 mb-1">${formatInline(hMatch[1])}</p>`);
        } else if (ulMatch) {
            if (listType !== 'ul') {
                closeList();
                htmlParts.push('<ul>');
                listType = 'ul';
            }
            htmlParts.push(`<li>${formatInline(ulMatch[1])}</li>`);
        } else if (olMatch) {
            if (listType !== 'ol') {
                closeList();
                htmlParts.push('<ol>');
                listType = 'ol';
            }
            htmlParts.push(`<li>${formatInline(olMatch[1])}</li>`);
        } else {
            closeList();
            htmlParts.push(`<p>${formatInline(line)}</p>`);
        }
    }
    closeList();
    return htmlParts.join('');
}

function renderGuruChatWelcome() {
    const container = document.getElementById('guru-chat-messages');
    if (!container) return;

    if (!hasTeacherPersonalGeminiKey()) {
        container.innerHTML = `
            <div class="flex items-start gap-2.5">
                <div class="w-7 h-7 rounded-xl bg-amber-100 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                    <i class="fa-solid fa-key text-xs"></i>
                </div>
                <div class="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/70 rounded-2xl rounded-tl-sm px-3.5 py-3 text-xs text-slate-700 dark:text-slate-200 shadow-sm space-y-2.5 max-w-[90%]">
                    <p class="font-extrabold text-slate-900 dark:text-white">Hubungkan Google Gemini Pribadi Anda</p>
                    <p class="leading-relaxed">Agar kuota token tetap terjaga dan tidak habis dipakai bersama, setiap guru menghubungkan <strong>API Key Gemini pribadi</strong> masing-masing.</p>
                    <ol class="list-decimal pl-4 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                        <li>Buka kartu <strong>Asisten Analisis AI (Google Gemini Mandiri)</strong> di menu <strong>Pengaturan</strong>.</li>
                        <li>Ambil API Key gratis dari Google AI Studio lalu klik <strong>Simpan &amp; Uji Koneksi</strong>.</li>
                    </ol>
                    <button type="button" onclick="openTeacherGeminiSettingsFromChat()" class="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition">
                        <i class="fa-solid fa-sliders"></i> Hubungkan Gemini di Pengaturan →
                    </button>
                </div>
            </div>
        `;
        return;
    }

    const cls = classesCache.find(c => Number(c.id) === Number(activeClassId));
    const amp = getActiveAmpuan();
    const ctxText = cls && amp
        ? `Terhubung penuh ke data aktual <strong>${escapeHtmlSafe(cls.nama_kelas)} — ${escapeHtmlSafe(amp.mapel)}</strong> (${studentsCache.length} siswa, ${assessmentsCache.length} penilaian, presensi, materi), seluruh kelas lain yang Anda ampu, serta data siswa binaan <strong>Guru Wali</strong>.`
        : 'Terhubung dengan <strong>Gemini pribadi Anda</strong>. Pilih kelas dan mata pelajaran di ruang kerja atau langsung tanyakan tentang kelas yang Anda ampu / siswa binaan Guru Wali.';

    container.innerHTML = `
        <div class="flex items-start gap-2.5">
            <div class="w-7 h-7 rounded-xl bg-indigo-100 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
                <i class="fa-solid fa-wand-magic-sparkles text-xs"></i>
            </div>
            <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl rounded-tl-sm px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-200 shadow-sm space-y-1.5 max-w-[88%]">
                <p class="font-extrabold text-slate-900 dark:text-white">Halo! Saya Asisten AI Analitik Guru.</p>
                <p class="leading-relaxed">${ctxText}</p>
                <p class="text-[11px] text-slate-500 dark:text-slate-400">Contoh: <em>"Tugas apa saja yang belum diselesaikan Ahmad Sofyan?"</em>, <em>"Siapa yang paling sering Alpa?"</em>, atau <em>"Bandingkan ketuntasan semua kelas saya."</em></p>
            </div>
        </div>
    `;
}

function toggleGuruAiChat(forceState) {
    const panel = document.getElementById('guru-ai-chat-panel');
    const fab = document.getElementById('guru-ai-chat-fab');
    if (!panel) return;
    const shouldOpen = typeof forceState === 'boolean' ? forceState : panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !shouldOpen);
    if (fab) fab.classList.toggle('hidden', shouldOpen);
    if (shouldOpen) {
        if (!guruChatInitialized) {
            guruChatInitialized = true;
            renderGuruChatWelcome();
        }
        refreshGuruChatConnectionState();
        if (hasTeacherPersonalGeminiKey()) {
            setTimeout(() => document.getElementById('guru-chat-input')?.focus(), 100);
        }
    } else {
        updateGuruChatContextBadge();
    }
}

function resetGuruAiChat() {
    if (guruChatAbortController) {
        guruChatAbortController.abort();
        guruChatAbortController = null;
    }
    guruChatIsStreaming = false;
    guruChatHistory = [];
    guruChatReplyStore = {};
    guruAiExtraDataCache = { key: null, ts: 0, otherClasses: [], waliBinaan: [] };
    setGuruChatBusyUI(false);
    renderGuruChatWelcome();
    refreshGuruChatConnectionState();
    showToast('🔄 Percakapan Asisten AI dimulai ulang & cache data disegarkan.');
}

function askGuruAiQuickPrompt(promptText) {
    toggleGuruAiChat(true);
    if (!hasTeacherPersonalGeminiKey()) {
        if (guruChatHistory.length === 0) renderGuruChatWelcome();
        showToast('Hubungkan Gemini pribadi Anda di menu Pengaturan terlebih dahulu.', 'error');
        return;
    }
    if (guruChatIsStreaming) return;
    sendGuruAiChatMessage(null, promptText);
}

function handleGuruChatKeydown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendGuruAiChatMessage(e);
    }
}

function stopGuruAiChatStream() {
    if (guruChatAbortController) {
        guruChatAbortController.abort();
        guruChatAbortController = null;
    }
}

function setGuruChatBusyUI(busy) {
    guruChatIsStreaming = busy;
    const connected = hasTeacherPersonalGeminiKey();
    const sendBtn = document.getElementById('btn-guru-chat-send');
    const stopBtn = document.getElementById('btn-guru-chat-stop');
    const input = document.getElementById('guru-chat-input');
    if (sendBtn) {
        sendBtn.classList.toggle('hidden', busy);
        sendBtn.disabled = !connected;
    }
    if (stopBtn) stopBtn.classList.toggle('hidden', !busy);
    if (input) input.disabled = busy || !connected;
}

function copyGuruChatReply(replyKey) {
    const text = guruChatReplyStore[replyKey];
    if (!text) return;
    navigator.clipboard.writeText(text)
        .then(() => showToast('📋 Jawaban AI disalin ke clipboard'))
        .catch(() => showToast('Gagal menyalin teks.', 'error'));
}

async function copyAiAdvisorEdgeFunctionCode() {
    try {
        const res = await fetch('./supabase-ai-advisor-edge-function.ts', { cache: 'no-cache' });
        if (!res.ok) throw new Error('File kode Edge Function tidak ditemukan.');
        const code = await res.text();
        await navigator.clipboard.writeText(code);
        showToast('📋 Kode Edge Function ai-advisor disalin! Tempel ke Supabase -> Edge Functions -> ai-advisor lalu Deploy.');
    } catch (err) {
        showToast('❌ Gagal menyalin kode Edge Function: ' + (err.message || 'coba lagi'), 'error');
    }
}

function detectOutdatedEdgeFunctionReply(replyText, edgeMode, userPrompt) {
    if (edgeMode === 'teacher_chat') return false;
    const trimmed = String(replyText || '').trim();
    if (!trimmed) return true;
    // Deteksi ciri khas respons Edge Function versi lama (Wali 360° hardcoded atau terpotong pendek di tengah kata)
    const looksLikeHardcodedWali = /1\.\s*\*\*Tren Capaian Lintas Semester/i.test(trimmed) &&
        !/semester|lintas|tren/i.test(String(userPrompt || ''));
    const looksTruncated = trimmed.length < 180 && !/[.!?:)\]]$/.test(trimmed);
    return looksLikeHardcodedWali || looksTruncated;
}

async function sendGuruAiChatMessage(e, overridePrompt = null) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (guruChatIsStreaming) return;

    const inputEl = document.getElementById('guru-chat-input');
    const messagesEl = document.getElementById('guru-chat-messages');
    if (!messagesEl) return;

    if (!hasTeacherPersonalGeminiKey()) {
        if (guruChatHistory.length === 0) {
            renderGuruChatWelcome();
        } else {
            const warnWrap = document.createElement('div');
            warnWrap.className = 'flex items-start gap-2.5';
            warnWrap.innerHTML = `
                <div class="w-7 h-7 rounded-xl bg-amber-100 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                    <i class="fa-solid fa-key text-xs"></i>
                </div>
                <div class="bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-2xl rounded-tl-sm px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 shadow-sm space-y-2 max-w-[88%]">
                    <p class="font-bold">Gemini pribadi Anda belum terhubung.</p>
                    <button type="button" onclick="openTeacherGeminiSettingsFromChat()" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold transition">
                        <i class="fa-solid fa-sliders"></i> Buka Pengaturan Gemini
                    </button>
                </div>
            `;
            messagesEl.appendChild(warnWrap);
            messagesEl.scrollTop = messagesEl.scrollHeight;
        }
        refreshGuruChatConnectionState();
        showToast('Hubungkan Gemini pribadi Anda di menu Pengaturan terlebih dahulu.', 'error');
        return;
    }

    const prompt = (overridePrompt !== null ? overridePrompt : (inputEl?.value || '')).trim();
    if (!prompt) return;
    if (inputEl && overridePrompt === null) inputEl.value = '';

    // Bubble pesan guru
    const userWrap = document.createElement('div');
    userWrap.className = 'flex justify-end';
    userWrap.innerHTML = `
        <div class="bg-indigo-600 text-white rounded-2xl rounded-tr-sm px-3.5 py-2.5 text-xs leading-relaxed shadow-sm max-w-[85%] whitespace-pre-wrap">${escapeHtmlSafe(prompt)}</div>
    `;
    messagesEl.appendChild(userWrap);

    // Bubble balasan AI (streaming)
    const replyKey = `r_${++guruChatReplySeq}`;
    const aiWrap = document.createElement('div');
    aiWrap.className = 'flex items-start gap-2.5';
    aiWrap.innerHTML = `
        <div class="w-7 h-7 rounded-xl bg-indigo-100 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
            <i class="fa-solid fa-wand-magic-sparkles text-xs"></i>
        </div>
        <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl rounded-tl-sm px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-200 shadow-sm max-w-[88%] space-y-2 min-w-0">
            <div class="guru-chat-md leading-relaxed break-words" data-ai-content>
                <span class="inline-flex items-center gap-1.5 text-slate-400"><i class="fa-solid fa-spinner fa-spin"></i> Mengumpulkan data lengkap kelas, tugas, kehadiran &amp; binaan...</span>
            </div>
            <div class="hidden pt-1 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end" data-ai-actions>
                <button type="button" onclick="copyGuruChatReply('${replyKey}')" class="inline-flex items-center gap-1 text-[10px] font-bold text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition">
                    <i class="fa-regular fa-copy"></i> Salin
                </button>
            </div>
        </div>
    `;
    messagesEl.appendChild(aiWrap);
    messagesEl.scrollTop = messagesEl.scrollHeight;

    const contentBox = aiWrap.querySelector('[data-ai-content]');
    const actionsBox = aiWrap.querySelector('[data-ai-actions]');

    setGuruChatBusyUI(true);
    const localAbortController = new AbortController();
    guruChatAbortController = localAbortController;
    let timedOut = false;
    let hardTimeoutId = setTimeout(() => {
        timedOut = true;
        try { localAbortController.abort(); } catch { /* ignore */ }
    }, 55000);

    const clearHardTimeout = () => {
        if (hardTimeoutId) {
            clearTimeout(hardTimeoutId);
            hardTimeoutId = null;
        }
    };

    let fullReply = '';
    const recentHistory = guruChatHistory.slice(-10);

    const appendReplyChunk = (piece) => {
        if (!piece) return;
        clearHardTimeout();
        fullReply += piece;
        contentBox.innerHTML = renderChatMarkdownSafe(fullReply);
        messagesEl.scrollTop = messagesEl.scrollHeight;
    };

    try {
        const chatContext = await buildComprehensiveGuruAiContext(prompt);
        if (localAbortController.signal.aborted) {
            const abortErr = new Error(timedOut ? 'Permintaan melebihi batas waktu.' : 'Permintaan dibatalkan.');
            abortErr.name = timedOut ? 'TimeoutError' : 'AbortError';
            throw abortErr;
        }
        contentBox.innerHTML = `<span class="inline-flex items-center gap-1.5 text-slate-400"><i class="fa-solid fa-spinner fa-spin"></i> Menganalisis data bersama Gemini...</span>`;

        let handledByExpress = false;

        if (guruChatIsStaticHost !== true) {
            try {
                const res = await fetch('/api/gemini/teacher-chat', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'text/event-stream, application/json'
                    },
                    signal: localAbortController.signal,
                    body: JSON.stringify({
                        teacherId: currentUser.id,
                        message: prompt,
                        history: recentHistory,
                        context: chatContext
                    })
                });

                const contentType = (res.headers.get('content-type') || '').toLowerCase();
                const finalUrl = res.url || '';
                const isCookieRedirect = res.redirected && /__cookie_check|accounts\.google/i.test(finalUrl);
                const isExplicitStaticHost = res.status === 404 || res.status === 405 || res.status === 501;

                if (isExplicitStaticHost) {
                    guruChatIsStaticHost = true;
                } else if (isCookieRedirect || contentType.includes('text/html')) {
                    // Fallback sementara ke Edge Function
                } else if (!res.ok) {
                    guruChatIsStaticHost = false;
                    handledByExpress = true;
                    let errMsg = `Gagal terhubung ke Asisten AI (HTTP ${res.status}).`;
                    let errCode = null;
                    const rawErrText = await res.text().catch(() => '');
                    if (rawErrText) {
                        try {
                            const errJson = JSON.parse(rawErrText);
                            if (errJson?.error) errMsg = errJson.error;
                            if (errJson?.code) errCode = errJson.code;
                        } catch { /* ignore */ }
                    }
                    const customErr = new Error(errMsg);
                    customErr.code = errCode;
                    throw customErr;
                } else if (contentType.includes('text/event-stream') && res.body) {
                    guruChatIsStaticHost = false;
                    handledByExpress = true;
                    const reader = res.body.getReader();
                    const decoder = new TextDecoder('utf-8');
                    let buffer = '';

                    while (true) {
                        const { value, done } = await reader.read();
                        if (done) break;
                        buffer += decoder.decode(value, { stream: true });

                        const events = buffer.split('\n\n');
                        buffer = events.pop() || '';

                        for (const evt of events) {
                            const line = evt.trim();
                            if (!line.startsWith('data:')) continue;
                            const jsonStr = line.slice(5).trim();
                            if (!jsonStr) continue;
                            let payload;
                            try {
                                payload = JSON.parse(jsonStr);
                            } catch {
                                continue;
                            }
                            if (payload.error) {
                                const sseErr = new Error(payload.error);
                                sseErr.code = payload.code || null;
                                throw sseErr;
                            }
                            if (payload.text) appendReplyChunk(payload.text);
                        }
                    }
                    if (buffer.trim().startsWith('data:')) {
                        try {
                            const tailPayload = JSON.parse(buffer.trim().slice(5).trim());
                            if (tailPayload?.error) {
                                const tailErr = new Error(tailPayload.error);
                                tailErr.code = tailPayload.code || null;
                                throw tailErr;
                            }
                            if (tailPayload?.text) appendReplyChunk(tailPayload.text);
                        } catch (tailParseErr) {
                            if (tailParseErr?.code || /API Key|Kuota|Server Gemini/i.test(tailParseErr?.message || '')) {
                                throw tailParseErr;
                            }
                        }
                    }
                } else {
                    const rawText = await res.text();
                    if (!/^\s*<!doctype|^\s*<html/i.test(rawText)) {
                        guruChatIsStaticHost = false;
                        handledByExpress = true;
                        let data;
                        try {
                            data = JSON.parse(rawText);
                        } catch {
                            throw new Error('Respons server AI tidak berformat JSON yang valid.');
                        }
                        if (data?.error) {
                            const jsonErr = new Error(data.error);
                            jsonErr.code = data.code || null;
                            throw jsonErr;
                        }
                        appendReplyChunk(data?.text || '');
                    }
                }
            } catch (expressErr) {
                if (localAbortController.signal.aborted) {
                    const abortErr = new Error(timedOut ? 'Permintaan melebihi batas waktu.' : 'Permintaan dibatalkan.');
                    abortErr.name = timedOut ? 'TimeoutError' : 'AbortError';
                    throw abortErr;
                }
                if (expressErr.name === 'AbortError' || handledByExpress) {
                    throw expressErr;
                }
                // Fallback sementara ke Supabase Edge Function tanpa mengunci permanen
            }
        }

        let outdatedEdgeWarning = false;
        if (!handledByExpress) {
            if (localAbortController.signal.aborted) {
                const abortErr = new Error(timedOut ? 'Permintaan melebihi batas waktu.' : 'Permintaan dibatalkan.');
                abortErr.name = timedOut ? 'TimeoutError' : 'AbortError';
                throw abortErr;
            }
            const edgeResult = await invokeGuruChatViaSupabaseEdge({
                prompt,
                history: recentHistory,
                context: chatContext,
                signal: localAbortController.signal
            });
            appendReplyChunk(edgeResult.text);
            outdatedEdgeWarning = detectOutdatedEdgeFunctionReply(edgeResult.text, edgeResult.mode, prompt);
        }

        if (!fullReply.trim()) {
            throw new Error('Tidak ada respons yang diterima dari Gemini. Silakan coba kirim ulang.');
        }

        if (outdatedEdgeWarning) {
            contentBox.innerHTML += `
                <div class="mt-2.5 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 space-y-2">
                    <p class="font-bold"><i class="fa-solid fa-triangle-exclamation mr-1"></i> Edge Function <code class="font-mono">ai-advisor</code> di Supabase Anda masih memakai versi lama (template Guru Wali dengan batas token pendek).</p>
                    <p class="leading-relaxed">Untuk hosting statis (GitHub Pages), perbarui kode Edge Function <strong>ai-advisor</strong> di Supabase Dashboard agar Asisten AI menjawab pertanyaan secara penuh &amp; akurat.</p>
                    <button type="button" onclick="copyAiAdvisorEdgeFunctionCode()" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold transition">
                        <i class="fa-regular fa-copy"></i> Salin Kode Upgrade Edge Function ai-advisor
                    </button>
                </div>
            `;
        }

        guruChatReplyStore[replyKey] = fullReply;
        guruChatHistory.push({ role: 'user', text: prompt });
        guruChatHistory.push({ role: 'model', text: fullReply });
        if (guruChatHistory.length > 24) guruChatHistory = guruChatHistory.slice(-24);
        if (actionsBox) actionsBox.classList.remove('hidden');
    } catch (err) {
        const isUserAbort = !timedOut && (err.name === 'AbortError' || localAbortController.signal.aborted);
        if (isUserAbort) {
            if (fullReply.trim()) {
                guruChatReplyStore[replyKey] = fullReply;
                contentBox.innerHTML = renderChatMarkdownSafe(fullReply) + '<p class="text-[10px] text-slate-400 italic mt-1">(Dihentikan oleh guru)</p>';
                if (actionsBox) actionsBox.classList.remove('hidden');
            } else {
                contentBox.innerHTML = '<span class="text-slate-400 italic">Permintaan dibatalkan.</span>';
            }
        } else {
            const displayMsg = timedOut
                ? 'Koneksi ke Google Gemini membutuhkan waktu terlalu lama (>55 detik). Silakan kirim ulang pertanyaan atau periksa kuota/koneksi internet Anda.'
                : (err.message || 'Terjadi kesalahan saat menghubungi layanan AI.');
            const needsKeySettings = err.code === 'MISSING_TEACHER_KEY' || err.code === 'INVALID_TEACHER_KEY';
            const needsReload = err.code === 'SESSION_RELOAD_REQUIRED';
            contentBox.innerHTML = `
                <div class="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-[11px] font-semibold space-y-2">
                    <div><i class="fa-solid fa-circle-exclamation mr-1"></i> ${escapeHtmlSafe(displayMsg)}</div>
                    ${needsKeySettings ? `<button type="button" onclick="openTeacherGeminiSettingsFromChat()" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold transition"><i class="fa-solid fa-sliders"></i> Buka Pengaturan Gemini</button>` : ''}
                    ${needsReload ? `<button type="button" onclick="window.location.reload()" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold transition"><i class="fa-solid fa-rotate-right"></i> Muat Ulang Halaman</button>` : ''}
                </div>
            `;
        }
    } finally {
        clearHardTimeout();
        if (guruChatAbortController === localAbortController) {
            guruChatAbortController = null;
        }
        setGuruChatBusyUI(false);
        messagesEl.scrollTop = messagesEl.scrollHeight;
        if (hasTeacherPersonalGeminiKey()) {
            document.getElementById('guru-chat-input')?.focus();
        }
    }
}

async function invokeGuruChatViaSupabaseEdge({ prompt, history, context, signal }) {
    if (signal?.aborted) {
        const abortErr = new Error('Permintaan dibatalkan.');
        abortErr.name = 'AbortError';
        throw abortErr;
    }

    const payload = {
        mode_permintaan: 'CHATBOT_ASISTEN_DASHBOARD_GURU',
        instruksi_khusus: 'Jawab langsung pertanyaan guru secara interaktif dalam Bahasa Indonesia yang lengkap, terstruktur, dan akurat HANYA berdasarkan data kelas aktual di bawah ini. Jangan mengarang nama siswa atau angka.',
        pertanyaan_guru: prompt,
        riwayat_percakapan_terakhir: (history || []).slice(-8).map(h => ({
            peran: h.role === 'model' ? 'Asisten' : 'Guru',
            isi: String(h.text || '').slice(0, 800)
        })),
        data_kelas_aktual: context
    };

    const invokePromise = db.functions.invoke('ai-advisor', {
        body: {
            action: 'teacher_chat',
            teacher_id: currentUser.id,
            message: prompt,
            history: (history || []).slice(-10),
            context,
            student_summary: payload
        }
    });

    const abortPromise = new Promise((_, reject) => {
        if (!signal) return;
        const onAbort = () => {
            const abortErr = new Error('Permintaan dibatalkan.');
            abortErr.name = 'AbortError';
            reject(abortErr);
        };
        if (signal.aborted) return onAbort();
        signal.addEventListener('abort', onAbort, { once: true });
    });

    const { data, error } = await Promise.race([invokePromise, abortPromise]);

    if (signal?.aborted) {
        const abortErr = new Error('Permintaan dibatalkan.');
        abortErr.name = 'AbortError';
        throw abortErr;
    }

    if (error || !data?.success) {
        const errMsg = await extractSupabaseEdgeErrorMessage(data, error, 'Gagal terhubung ke server AI.');
        const edgeErr = new Error(errMsg);
        if (/api key|pengaturan|tidak valid|ditolak|belum diatur/i.test(errMsg)) {
            edgeErr.code = 'INVALID_TEACHER_KEY';
        }
        throw edgeErr;
    }

    return {
        text: data.text || data.analysis || '',
        mode: data.mode || null
    };
}




