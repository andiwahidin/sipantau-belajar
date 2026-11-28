// ============================================================================
// PANTAU BELAJAR — MODUL KEAMANAN SESI, AUTENTIKASI RPC, DIALOG KUSTOM & SKELETON UI
// 100% Kompatibel Hosting Statis (GitHub Pages) + Supabase
// ============================================================================

window.lmsAuthRpcAvailable = null; // null = belum dicek, true = aktif, false = belum dipasang

const LMS_UPGRADE_SQL = `-- PANTAU BELAJAR: Keamanan Password (bcrypt RPC), Kuis Online & Status Penilaian Draft/Final
CREATE EXTENSION IF NOT EXISTS pgcrypto;
ALTER TABLE public.assessments ADD COLUMN IF NOT EXISTS quiz_data JSONB;
ALTER TABLE public.assessments ADD COLUMN IF NOT EXISTS grading_status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE public.scores ADD COLUMN IF NOT EXISTS quiz_answers JSONB;

CREATE OR REPLACE FUNCTION public.verify_user_login(p_username TEXT, p_password TEXT)
RETURNS TABLE (id BIGINT, nama_lengkap TEXT, username TEXT, role TEXT, gdrive_email TEXT, has_gemini_key BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_user RECORD; v_matched BOOLEAN := FALSE;
BEGIN
    SELECT u.* INTO v_user FROM public.app_users u WHERE u.username = trim(p_username) LIMIT 1;
    IF NOT FOUND THEN RETURN; END IF;
    IF v_user.password IS NOT NULL AND v_user.password LIKE '$2%' THEN
        v_matched := (v_user.password = crypt(p_password, v_user.password));
    ELSIF COALESCE(v_user.password, '') = p_password THEN
        v_matched := TRUE;
        UPDATE public.app_users SET password = crypt(p_password, gen_salt('bf', 10)) WHERE public.app_users.id = v_user.id;
    END IF;
    IF NOT v_matched THEN RETURN; END IF;
    RETURN QUERY SELECT v_user.id::BIGINT, v_user.nama_lengkap::TEXT, v_user.username::TEXT, v_user.role::TEXT, v_user.gdrive_email::TEXT, (COALESCE(trim(v_user.gemini_api_key), '') <> '')::BOOLEAN;
END; $$;

CREATE OR REPLACE FUNCTION public.verify_student_login(p_nisn TEXT, p_password TEXT)
RETURNS TABLE (id BIGINT, class_id BIGINT, nisn TEXT, nama TEXT, nama_kelas TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_stu RECORD; v_class_name TEXT; v_matched BOOLEAN := FALSE; v_plain TEXT;
BEGIN
    SELECT s.* INTO v_stu FROM public.students s WHERE s.nisn = trim(p_nisn) LIMIT 1;
    IF NOT FOUND THEN RETURN; END IF;
    IF v_stu.password IS NOT NULL AND v_stu.password LIKE '$2%' THEN
        v_matched := (v_stu.password = crypt(p_password, v_stu.password));
    ELSE
        v_plain := CASE WHEN v_stu.password IS NOT NULL AND trim(v_stu.password) <> '' THEN v_stu.password ELSE v_stu.nisn END;
        IF v_plain = p_password THEN
            v_matched := TRUE;
            UPDATE public.students SET password = crypt(p_password, gen_salt('bf', 10)) WHERE public.students.id = v_stu.id;
        END IF;
    END IF;
    IF NOT v_matched THEN RETURN; END IF;
    SELECT c.nama_kelas INTO v_class_name FROM public.classes c WHERE c.id = v_stu.class_id LIMIT 1;
    RETURN QUERY SELECT v_stu.id::BIGINT, v_stu.class_id::BIGINT, v_stu.nisn::TEXT, v_stu.nama::TEXT, COALESCE(v_class_name, 'Kelas')::TEXT;
END; $$;

CREATE OR REPLACE FUNCTION public.change_user_password(p_user_id BIGINT, p_old_password TEXT, p_new_password TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_user RECORD; v_matched BOOLEAN := FALSE;
BEGIN
    IF length(COALESCE(p_new_password, '')) < 4 THEN RETURN jsonb_build_object('ok', FALSE, 'error', 'Password baru minimal 4 karakter.'); END IF;
    SELECT * INTO v_user FROM public.app_users WHERE id = p_user_id LIMIT 1;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', FALSE, 'error', 'Akun tidak ditemukan.'); END IF;
    IF v_user.password IS NOT NULL AND v_user.password LIKE '$2%' THEN v_matched := (v_user.password = crypt(p_old_password, v_user.password));
    ELSE v_matched := (COALESCE(v_user.password, '') = p_old_password); END IF;
    IF NOT v_matched THEN RETURN jsonb_build_object('ok', FALSE, 'error', 'Password lama tidak sesuai!'); END IF;
    UPDATE public.app_users SET password = crypt(p_new_password, gen_salt('bf', 10)) WHERE id = p_user_id;
    RETURN jsonb_build_object('ok', TRUE);
END; $$;

CREATE OR REPLACE FUNCTION public.change_student_password(p_student_id BIGINT, p_old_password TEXT, p_new_password TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_stu RECORD; v_matched BOOLEAN := FALSE; v_plain TEXT;
BEGIN
    IF length(COALESCE(p_new_password, '')) < 4 THEN RETURN jsonb_build_object('ok', FALSE, 'error', 'Password baru minimal 4 karakter.'); END IF;
    SELECT * INTO v_stu FROM public.students WHERE id = p_student_id LIMIT 1;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', FALSE, 'error', 'Siswa tidak ditemukan.'); END IF;
    IF v_stu.password IS NOT NULL AND v_stu.password LIKE '$2%' THEN v_matched := (v_stu.password = crypt(p_old_password, v_stu.password));
    ELSE
        v_plain := CASE WHEN v_stu.password IS NOT NULL AND trim(v_stu.password) <> '' THEN v_stu.password ELSE v_stu.nisn END;
        v_matched := (v_plain = p_old_password);
    END IF;
    IF NOT v_matched THEN RETURN jsonb_build_object('ok', FALSE, 'error', 'Password lama tidak sesuai!'); END IF;
    UPDATE public.students SET password = crypt(p_new_password, gen_salt('bf', 10)) WHERE id = p_student_id;
    RETURN jsonb_build_object('ok', TRUE);
END; $$;

GRANT EXECUTE ON FUNCTION public.verify_user_login(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.verify_student_login(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.change_user_password(BIGINT, TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.change_student_password(BIGINT, TEXT, TEXT) TO anon, authenticated, service_role;`;

window.LMS_UPGRADE_SQL = LMS_UPGRADE_SQL;

// ==================== 1. SANITASI SESI LOCALSTORAGE (ZERO CREDENTIALS IN STORAGE) ====================
function sanitizeUserForStorage(user) {
    if (!user || typeof user !== 'object') return null;
    return {
        id: user.id,
        nama_lengkap: user.nama_lengkap || '',
        username: user.username || '',
        role: user.role || 'guru',
        gdrive_email: user.gdrive_email || null,
        has_gemini_key: Boolean(user.has_gemini_key || (user.gemini_api_key && String(user.gemini_api_key).trim() !== '')),
        session_v: 2
    };
}

function saveSafeGuruSession(user) {
    const safe = sanitizeUserForStorage(user);
    if (!safe) return;
    try {
        localStorage.setItem('sipantau_user', JSON.stringify(safe));
    } catch {}
}

function getSafeGuruSession() {
    try {
        const raw = localStorage.getItem('sipantau_user');
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.id) return null;
        // Bersihkan otomatis sesi lama yang masih menyimpan password / gemini_api_key
        if ('password' in parsed || 'gemini_api_key' in parsed || 'gdrive_refresh_token' in parsed) {
            const clean = sanitizeUserForStorage(parsed);
            localStorage.setItem('sipantau_user', JSON.stringify(clean));
            return clean;
        }
        return parsed;
    } catch {
        localStorage.removeItem('sipantau_user');
        return null;
    }
}

function sanitizeStudentForStorage(stu) {
    if (!stu || typeof stu !== 'object') return null;
    return {
        id: stu.id,
        class_id: stu.class_id,
        nisn: stu.nisn || '',
        nama: stu.nama || '',
        classes: stu.classes ? { nama_kelas: stu.classes.nama_kelas || 'Kelas' } : (stu.nama_kelas ? { nama_kelas: stu.nama_kelas } : null),
        session_v: 2
    };
}

function saveSafeStudentSession(stu) {
    const safe = sanitizeStudentForStorage(stu);
    if (!safe) return;
    try {
        localStorage.setItem('sipantau_student', JSON.stringify(safe));
    } catch {}
}

function getSafeStudentSession() {
    try {
        const raw = localStorage.getItem('sipantau_student');
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.id) return null;
        if ('password' in parsed) {
            const clean = sanitizeStudentForStorage(parsed);
            localStorage.setItem('sipantau_student', JSON.stringify(clean));
            return clean;
        }
        return parsed;
    } catch {
        localStorage.removeItem('sipantau_student');
        return null;
    }
}

// Jalankan pembersihan sesi lama segera saat file dimuat
(function scrubLegacySessionsOnBoot() {
    getSafeGuruSession();
    getSafeStudentSession();
})();

// ==================== 2. AUTENTIKASI AMAN VIA SUPABASE RPC (DENGAN FALLBACK KOMPATIBEL) ====================
function isMissingRpcError(err) {
    if (!err) return false;
    const code = String(err.code || '');
    const msg = String(err.message || err.details || '');
    return code === '42883' || code === 'PGRST202' || /could not find the function|does not exist|schema cache/i.test(msg);
}

async function fetchGuruMemoryProfile(userId) {
    // Ambil kolom operasional (termasuk gemini_api_key hanya di memori RAM, tidak disimpan ke localStorage)
    const { data, error } = await db.from('app_users')
        .select('id, nama_lengkap, username, role, gdrive_email, gemini_api_key')
        .eq('id', userId)
        .single();
    if (error || !data) return null;
    return {
        ...data,
        has_gemini_key: Boolean(data.gemini_api_key && String(data.gemini_api_key).trim() !== '')
    };
}

async function fetchStudentSafeProfile(studentId) {
    const { data, error } = await db.from('students')
        .select('id, class_id, nisn, nama, classes(nama_kelas)')
        .eq('id', studentId)
        .single();
    if (error || !data) return null;
    return data;
}

async function verifyGuruLoginSecure(username, password) {
    const cleanUser = String(username || '').trim();
    if (!cleanUser || !password) return { ok: false, error: 'Username dan password wajib diisi.' };

    // 1. Coba verifikasi server-side bcrypt via Supabase RPC
    try {
        const { data: rpcRows, error: rpcErr } = await db.rpc('verify_user_login', {
            p_username: cleanUser,
            p_password: password
        });

        if (!rpcErr) {
            window.lmsAuthRpcAvailable = true;
            const row = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
            if (!row || !row.id) {
                return { ok: false, error: 'Username atau password salah!' };
            }
            const fullMemUser = (await fetchGuruMemoryProfile(row.id)) || row;
            return { ok: true, user: fullMemUser, mode: 'rpc' };
        }

        if (!isMissingRpcError(rpcErr)) {
            return { ok: false, error: 'Gagal memverifikasi akun: ' + rpcErr.message };
        }
        window.lmsAuthRpcAvailable = false;
    } catch {
        window.lmsAuthRpcAvailable = false;
    }

    // 2. Fallback sementara jika admin belum menjalankan skrip SQL upgrade di Supabase
    const { data, error } = await db.from('app_users')
        .select('id, nama_lengkap, username, role, gdrive_email, gemini_api_key')
        .eq('username', cleanUser)
        .eq('password', password)
        .maybeSingle();

    if (error || !data) {
        return { ok: false, error: 'Username atau password salah!' };
    }
    return {
        ok: true,
        user: {
            ...data,
            has_gemini_key: Boolean(data.gemini_api_key && String(data.gemini_api_key).trim() !== '')
        },
        mode: 'legacy'
    };
}

async function verifyStudentLoginSecure(nisn, password) {
    const cleanNisn = String(nisn || '').trim();
    if (!cleanNisn || !password) return { ok: false, error: 'NISN dan password wajib diisi.' };

    // 1. Coba verifikasi server-side bcrypt via Supabase RPC
    try {
        const { data: rpcRows, error: rpcErr } = await db.rpc('verify_student_login', {
            p_nisn: cleanNisn,
            p_password: password
        });

        if (!rpcErr) {
            window.lmsAuthRpcAvailable = true;
            const row = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
            if (!row || !row.id) {
                return { ok: false, error: 'NISN atau password salah! Gunakan NISN jika password belum pernah diganti.' };
            }
            return {
                ok: true,
                student: {
                    id: row.id,
                    class_id: row.class_id,
                    nisn: row.nisn,
                    nama: row.nama,
                    classes: { nama_kelas: row.nama_kelas || 'Kelas' }
                },
                mode: 'rpc'
            };
        }

        if (!isMissingRpcError(rpcErr)) {
            return { ok: false, error: 'Gagal memeriksa akun: ' + rpcErr.message };
        }
        window.lmsAuthRpcAvailable = false;
    } catch {
        window.lmsAuthRpcAvailable = false;
    }

    // 2. Fallback sementara jika RPC belum dipasang
    const { data: stu, error } = await db.from('students')
        .select('id, class_id, nisn, nama, password, classes(nama_kelas)')
        .eq('nisn', cleanNisn)
        .maybeSingle();

    if (error || !stu) return { ok: false, error: 'NISN tidak terdaftar di sistem!' };

    const validPassword = (stu.password && String(stu.password).trim() !== '') ? stu.password : stu.nisn;
    if (password !== validPassword) {
        return { ok: false, error: 'Password salah! Gunakan NISN jika belum pernah diganti.' };
    }

    const safeStu = sanitizeStudentForStorage(stu);
    return { ok: true, student: safeStu, mode: 'legacy' };
}

async function changeGuruPasswordSecure(userId, oldPassword, newPassword) {
    if (!newPassword || newPassword.length < 4) {
        return { ok: false, error: 'Password baru minimal 4 karakter.' };
    }

    try {
        const { data, error } = await db.rpc('change_user_password', {
            p_user_id: Number(userId),
            p_old_password: oldPassword,
            p_new_password: newPassword
        });
        if (!error) {
            window.lmsAuthRpcAvailable = true;
            if (data && data.ok) return { ok: true };
            return { ok: false, error: data?.error || 'Password lama tidak sesuai!' };
        }
        if (!isMissingRpcError(error)) {
            return { ok: false, error: error.message };
        }
        window.lmsAuthRpcAvailable = false;
    } catch {
        window.lmsAuthRpcAvailable = false;
    }

    // Fallback legacy
    const { data: existing, error: fetchErr } = await db.from('app_users')
        .select('id, password')
        .eq('id', userId)
        .maybeSingle();
    if (fetchErr || !existing) return { ok: false, error: 'Akun tidak ditemukan.' };
    if (existing.password !== oldPassword) return { ok: false, error: 'Password lama tidak sesuai!' };

    const { error: updErr } = await db.from('app_users').update({ password: newPassword }).eq('id', userId);
    if (updErr) return { ok: false, error: 'Gagal mengubah password: ' + updErr.message };
    return { ok: true };
}

async function changeStudentPasswordSecure(studentId, oldPassword, newPassword) {
    if (!newPassword || newPassword.length < 4) {
        return { ok: false, error: 'Password baru minimal 4 karakter.' };
    }

    try {
        const { data, error } = await db.rpc('change_student_password', {
            p_student_id: Number(studentId),
            p_old_password: oldPassword,
            p_new_password: newPassword
        });
        if (!error) {
            window.lmsAuthRpcAvailable = true;
            if (data && data.ok) return { ok: true };
            return { ok: false, error: data?.error || 'Password lama tidak sesuai!' };
        }
        if (!isMissingRpcError(error)) {
            return { ok: false, error: error.message };
        }
        window.lmsAuthRpcAvailable = false;
    } catch {
        window.lmsAuthRpcAvailable = false;
    }

    // Fallback legacy
    const { data: stu, error: fetchErr } = await db.from('students')
        .select('id, nisn, password')
        .eq('id', studentId)
        .maybeSingle();
    if (fetchErr || !stu) return { ok: false, error: 'Data siswa tidak ditemukan.' };

    const validOld = (stu.password && String(stu.password).trim() !== '') ? stu.password : stu.nisn;
    if (oldPassword !== validOld) return { ok: false, error: 'Password lama tidak sesuai!' };

    const { error: updErr } = await db.from('students').update({ password: newPassword }).eq('id', studentId);
    if (updErr) return { ok: false, error: 'Gagal mengubah password: ' + updErr.message };
    return { ok: true };
}

async function checkLmsAuthRpcStatus() {
    if (window.lmsAuthRpcAvailable !== null) return window.lmsAuthRpcAvailable;
    try {
        // Panggil dengan input kosong — jika RPC ada, ia mengembalikan [] tanpa error 42883/PGRST202
        const { error } = await db.rpc('verify_user_login', { p_username: '__probe__', p_password: '' });
        window.lmsAuthRpcAvailable = !isMissingRpcError(error);
    } catch {
        window.lmsAuthRpcAvailable = false;
    }
    return window.lmsAuthRpcAvailable;
}

function copyLmsUpgradeSql() {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(LMS_UPGRADE_SQL).then(() => {
            if (typeof showToast === 'function') {
                showToast('📋 Skrip SQL Keamanan & Kuis disalin! Tempel dan klik Run di Supabase SQL Editor.');
            }
        }).catch(() => {});
    }
}

async function updateLmsSecurityCardUI(showFeedback = false) {
    const badgeEl = document.getElementById('lms-security-rpc-badge');
    const descEl = document.getElementById('lms-security-rpc-desc');
    const actionsEl = document.getElementById('lms-security-rpc-actions');
    if (!badgeEl) return;

    const active = await checkLmsAuthRpcStatus();
    if (active) {
        badgeEl.innerHTML = `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold"><i class="fa-solid fa-shield-halved"></i> Enkripsi Aktif</span>`;
        if (descEl) {
            descEl.innerText = 'Verifikasi login terenkripsi (bcrypt) dan kolom Kuis Online (PG, Isian Singkat & Esai) sudah aktif di database Supabase Anda.';
        }
        if (actionsEl) actionsEl.classList.add('hidden');
        document.getElementById('qb-sql-banner')?.classList.add('hidden');
        if (showFeedback && typeof showToast === 'function') {
            showToast('✅ Keamanan login & kolom Kuis Online sudah aktif!');
        }
    } else {
        badgeEl.innerHTML = `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[11px] font-bold"><i class="fa-solid fa-triangle-exclamation"></i> Perlu Aktivasi SQL</span>`;
        if (descEl) {
            descEl.innerText = 'Klik "Salin Skrip SQL Upgrade" lalu jalankan sekali di Supabase SQL Editor untuk mengaktifkan enkripsi password otomatis dan fitur penuh Kuis Online.';
        }
        if (actionsEl) actionsEl.classList.remove('hidden');
        if (showFeedback && typeof showToast === 'function') {
            showToast('⚠️ Skrip SQL belum terdeteksi aktif di Supabase. Pastikan sudah klik Run di SQL Editor.', 'info');
        }
    }
}

// ==================== 3. MODAL INPUT KUSTOM (PENGGANTI NATIVE WINDOW.PROMPT) ====================
function showAppPrompt(options = {}) {
    const {
        title = 'Masukkan Informasi',
        message = '',
        placeholder = 'Ketik di sini...',
        defaultValue = '',
        confirmText = 'Simpan',
        cancelText = 'Batal'
    } = options;

    return new Promise((resolve) => {
        let modal = document.getElementById('modal-app-prompt');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'modal-app-prompt';
            modal.className = 'hidden fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[118] p-4';
            modal.innerHTML = `
                <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-sm w-full border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <form id="app-prompt-form" class="p-5 space-y-3.5">
                        <div class="space-y-1">
                            <h3 id="app-prompt-title" class="font-extrabold text-sm text-slate-900 dark:text-white"></h3>
                            <p id="app-prompt-message" class="text-xs text-slate-500 dark:text-slate-400 leading-relaxed"></p>
                        </div>
                        <input type="text" id="app-prompt-input" class="w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-blue-500">
                        <div class="flex justify-end gap-2 pt-1">
                            <button type="button" id="btn-app-prompt-cancel" class="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold"></button>
                            <button type="submit" id="btn-app-prompt-ok" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-sm"></button>
                        </div>
                    </form>
                </div>
            `;
            document.body.appendChild(modal);
        }

        const form = modal.querySelector('#app-prompt-form');
        const titleEl = modal.querySelector('#app-prompt-title');
        const msgEl = modal.querySelector('#app-prompt-message');
        const inputEl = modal.querySelector('#app-prompt-input');
        const cancelBtn = modal.querySelector('#btn-app-prompt-cancel');
        const okBtn = modal.querySelector('#btn-app-prompt-ok');

        titleEl.textContent = title;
        msgEl.textContent = message;
        msgEl.classList.toggle('hidden', !message);
        inputEl.placeholder = placeholder;
        inputEl.value = defaultValue;
        cancelBtn.textContent = cancelText;
        okBtn.textContent = confirmText;

        const finish = (val) => {
            modal.classList.add('hidden');
            form.onsubmit = null;
            cancelBtn.onclick = null;
            modal.onclick = null;
            document.removeEventListener('keydown', onKey);
            resolve(val);
        };

        const onKey = (ev) => {
            if (ev.key === 'Escape') finish(null);
        };

        form.onsubmit = (ev) => {
            ev.preventDefault();
            const v = inputEl.value.trim();
            finish(v || null);
        };
        cancelBtn.onclick = () => finish(null);
        modal.onclick = (ev) => { if (ev.target === modal) finish(null); };
        document.addEventListener('keydown', onKey);

        modal.classList.remove('hidden');
        setTimeout(() => {
            inputEl.focus();
            inputEl.select();
        }, 40);
    });
}

// ==================== 4. SKELETON LOADER UTILITAS ====================
function renderSkeletonRows(cols = 5, rows = 4) {
    return Array.from({ length: rows }).map(() => `
        <tr class="animate-pulse">
            ${Array.from({ length: cols }).map((_, idx) => `
                <td class="p-3">
                    <div class="h-3.5 rounded-md bg-slate-200/80 dark:bg-slate-800 ${idx === 0 ? 'w-6 mx-auto' : idx === 1 ? 'w-3/4' : 'w-14 mx-auto'}"></div>
                </td>
            `).join('')}
        </tr>
    `).join('');
}

function renderSkeletonCards(count = 3) {
    return Array.from({ length: count }).map(() => `
        <div class="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5 animate-pulse">
            <div class="flex items-center justify-between gap-2">
                <div class="h-4 w-40 rounded bg-slate-200 dark:bg-slate-800"></div>
                <div class="h-5 w-16 rounded-md bg-slate-200 dark:bg-slate-800"></div>
            </div>
            <div class="h-3 w-full rounded bg-slate-100 dark:bg-slate-800/80"></div>
            <div class="h-3 w-2/3 rounded bg-slate-100 dark:bg-slate-800/80"></div>
        </div>
    `).join('');
}

window.sanitizeUserForStorage = sanitizeUserForStorage;
window.saveSafeGuruSession = saveSafeGuruSession;
window.getSafeGuruSession = getSafeGuruSession;
window.sanitizeStudentForStorage = sanitizeStudentForStorage;
window.saveSafeStudentSession = saveSafeStudentSession;
window.getSafeStudentSession = getSafeStudentSession;
window.fetchGuruMemoryProfile = fetchGuruMemoryProfile;
window.fetchStudentSafeProfile = fetchStudentSafeProfile;
window.verifyGuruLoginSecure = verifyGuruLoginSecure;
window.verifyStudentLoginSecure = verifyStudentLoginSecure;
window.changeGuruPasswordSecure = changeGuruPasswordSecure;
window.changeStudentPasswordSecure = changeStudentPasswordSecure;
window.checkLmsAuthRpcStatus = checkLmsAuthRpcStatus;
window.copyLmsUpgradeSql = copyLmsUpgradeSql;
window.updateLmsSecurityCardUI = updateLmsSecurityCardUI;
window.showAppPrompt = showAppPrompt;
window.renderSkeletonRows = renderSkeletonRows;
window.renderSkeletonCards = renderSkeletonCards;
