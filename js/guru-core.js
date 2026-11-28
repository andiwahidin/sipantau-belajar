// ============================================================================
// PANTAU BELAJAR — APP-GURU.JS (v9.0 — PERIODE OTOMATIS, 360° CHARTS & AI GEMINI)
// ============================================================================
const GOOGLE_OAUTH_CLIENT_ID = '565864753824-3ahjeunj19r6am2fgg2n1fv721kqfp77.apps.googleusercontent.com';

let currentUser = null;
let adminMode = 'teachers';
let classesCache = [];
let ampuanCache = [];
let activeClassId = null;
let activeAmpuanId = null;
let isSharedClassLocked = false;

// Manajemen Periode Akademik Otomatis
let periodsCache = [];
let currentDatePeriodName = '';
let activePeriodName = '';

let studentsCache = [];
let allStudentsGlobal = [];
let assessmentsCache = [];
let scoresCache = [];
let attLogsCache = [];
let attRecapCache = [];
let finalGradesCache = [];
let materialsCache = [];
let materialReadsCache = [];
let materialReadsTableAvailable = true;
let openMaterialReadersIds = new Set();
let announcementsCache = [];
let announcementCommentsCache = [];
let selectedStudentIds = new Set();
let deleteTargetIds = [];
let groupPresetsCache = [];
let modalGroupMap = {};
let binaanIdsCache = new Set();
let activeWaliStudentId = null;
let globalSearchQuery = '';
let chartInstances = {};
let activeGuruTab = 'dashboard';
let guruRealtimeChannel = null;
let guruRealtimeRefreshTimer = null;
let attendanceSessionsCache = [];
let attendanceSessionsTableAvailable = true;
let guruQrCountdownTimer = null;
let quizBuilderAssId = null;
let quizBuilderDraft = { duration_minutes: 20, shuffle: false, show_review: true, questions: [] };

// Cache & State Pusat Notifikasi Pengumpulan Lintas Kelas
let teacherInboxCache = {
    assessments: [],
    scores: [],
    studentsById: new Map(),
    items: [],
    byAssessment: new Map(),
    loadedAt: null,
    isLoading: false
};
let teacherNotifFilter = 'all';
let teacherNotifClassFilter = 'all';
let dashGradingQueueScope = 'all';
let teacherInboxPollTimer = null;
let teacherInboxRefreshTimer = null;
window._lastTeacherScoreSaveAt = 0;

function escapeHtmlSafe(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// ==================== LAZY LOADER LIBRARY BERAT & MODAL KONFIRMASI ====================
const _externalScriptPromises = {};
function ensureExternalScript(url) {
    if (_externalScriptPromises[url]) return _externalScriptPromises[url];
    const existing = document.querySelector(`script[src="${url}"]`);
    if (existing && existing.dataset.loaded === 'true') {
        return Promise.resolve();
    }
    _externalScriptPromises[url] = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = url;
        s.async = true;
        s.onload = () => {
            s.dataset.loaded = 'true';
            resolve();
        };
        s.onerror = () => {
            delete _externalScriptPromises[url];
            reject(new Error(`Gagal memuat modul eksternal: ${url}`));
        };
        document.head.appendChild(s);
    });
    return _externalScriptPromises[url];
}

async function ensureXlsxLoaded() {
    if (typeof window.XLSX !== 'undefined') return true;
    showToast('⏳ Memuat modul Excel...', 'info');
    try {
        await ensureExternalScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
        return typeof window.XLSX !== 'undefined';
    } catch (err) {
        console.error(err);
        showToast('Gagal memuat modul Excel. Periksa koneksi internet Anda.', 'error');
        return false;
    }
}

async function ensureJsPdfLoaded() {
    if (window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API && typeof window.jspdf.jsPDF.API.autoTable === 'function') {
        return true;
    }
    showToast('⏳ Memuat modul cetak PDF...', 'info');
    try {
        if (!window.jspdf || !window.jspdf.jsPDF) {
            await ensureExternalScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
        }
        if (!(window.jspdf?.jsPDF?.API && typeof window.jspdf.jsPDF.API.autoTable === 'function')) {
            await ensureExternalScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.31/jspdf.plugin.autotable.min.js');
        }
        return Boolean(window.jspdf && window.jspdf.jsPDF);
    } catch (err) {
        console.error(err);
        showToast('Gagal memuat modul PDF. Periksa koneksi internet Anda.', 'error');
        return false;
    }
}

async function ensureQrCodeLoaded() {
    if (typeof window.QRCode !== 'undefined') return true;
    try {
        await ensureExternalScript('https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js');
        return typeof window.QRCode !== 'undefined';
    } catch (err) {
        console.error(err);
        return false;
    }
}

function showAppConfirm(message, options = {}) {
    const modal = document.getElementById('modal-app-confirm');
    const titleEl = document.getElementById('app-confirm-title');
    const msgEl = document.getElementById('app-confirm-message');
    const iconEl = document.getElementById('app-confirm-icon');
    const btnOk = document.getElementById('btn-app-confirm-ok');
    const btnCancel = document.getElementById('btn-app-confirm-cancel');

    if (!modal || !btnOk || !btnCancel) {
        return Promise.resolve(false);
    }

    const tone = options.tone || 'danger';
    if (titleEl) titleEl.innerText = options.title || 'Konfirmasi Tindakan';
    if (msgEl) msgEl.innerText = message || 'Apakah Anda yakin ingin melanjutkan?';
    btnOk.innerText = options.confirmText || 'Ya, Lanjutkan';
    btnCancel.innerText = options.cancelText || 'Batal';

    if (iconEl) {
        if (tone === 'primary') {
            iconEl.className = 'w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 text-base';
            iconEl.innerHTML = '<i class="fa-solid fa-circle-question"></i>';
        } else {
            iconEl.className = 'w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 text-base';
            iconEl.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i>';
        }
    }

    btnOk.className = tone === 'primary'
        ? 'px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-sm transition'
        : 'px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-sm transition';

    modal.classList.remove('hidden');

    return new Promise((resolve) => {
        const cleanup = (result) => {
            modal.classList.add('hidden');
            btnOk.removeEventListener('click', onOk);
            btnCancel.removeEventListener('click', onCancel);
            modal.removeEventListener('click', onBackdrop);
            document.removeEventListener('keydown', onKeydown);
            resolve(result);
        };
        const onOk = () => cleanup(true);
        const onCancel = () => cleanup(false);
        const onBackdrop = (ev) => {
            if (ev.target === modal) cleanup(false);
        };
        const onKeydown = (ev) => {
            if (ev.key === 'Escape') cleanup(false);
        };

        btnOk.addEventListener('click', onOk);
        btnCancel.addEventListener('click', onCancel);
        modal.addEventListener('click', onBackdrop);
        document.addEventListener('keydown', onKeydown);
    });
}

function toggleMobileWorkspacePanel(forceClose = false) {
    const panel = document.getElementById('guru-workspace-controls');
    const chevron = document.getElementById('mobile-ws-chevron');
    if (!panel) return;
    if (forceClose) {
        panel.classList.add('hidden');
        if (chevron) chevron.classList.remove('rotate-180');
        return;
    }
    const isNowHidden = panel.classList.toggle('hidden');
    if (chevron) chevron.classList.toggle('rotate-180', !isNowHidden);
}

// Cache Global & State Modal 360° Guru Wali
let waliMetricsCache = {};
let waliGlobalSettings = [];
let waliGlobalUsers = [];
let waliGlobalAssessments = [];
let waliGlobalScores = [];
let waliGlobalAttLogs = [];
let waliGlobalAttRecap = [];
let waliActiveHistoricalGrades = [];
let waliCurrentAIAnalysisText = '';
let waliCurrentTimelineData = null;
let waliCurrentSWData = null;
let waliActiveLogsCache = [];

// ==================== 1. INISIALISASI, TEMA & AUTENTIKASI ====================
window.addEventListener('DOMContentLoaded', async () => {
    // Dengarkan perubahan tema perangkat secara otomatis jika user belum memilih manual
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
        if (!localStorage.getItem('sipantau_theme')) {
            document.documentElement.classList.toggle('dark', e.matches);
            refreshVisibleChartsTheme();
        }
    });

    const saved = typeof getSafeGuruSession === 'function' ? getSafeGuruSession() : null;
    if (saved) {
        try {
            currentUser = saved;
            const freshUser = typeof fetchGuruMemoryProfile === 'function'
                ? await fetchGuruMemoryProfile(currentUser.id)
                : null;
            if (freshUser) {
                currentUser = freshUser;
                if (typeof saveSafeGuruSession === 'function') saveSafeGuruSession(currentUser);
            }
            await routeByRole();
        } catch (e) {
            localStorage.removeItem('sipantau_user');
            showSection('view-login');
        }
    } else {
        showSection('view-login');
    }

    setTimeout(() => {
        updateGDriveConnectionUI();
        updateGeminiKeyUI();
        if (typeof updateLmsSecurityCardUI === 'function') updateLmsSecurityCardUI();
        handleGoogleOAuthCallback();
        if (typeof initGuruRichEditors === 'function') initGuruRichEditors();
    }, 300);
});

function toggleAppTheme() {
    const isDark = document.documentElement.classList.toggle('dark');
    localStorage.setItem('sipantau_theme', isDark ? 'dark' : 'light');
    refreshVisibleChartsTheme();
}

function getChartThemeColors() {
    const isDark = document.documentElement.classList.contains('dark');
    return {
        isDark,
        text: isDark ? '#cbd5e1' : '#475569',
        heading: isDark ? '#f8fafc' : '#0f172a',
        grid: isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(148, 163, 184, 0.22)',
        tooltipBg: isDark ? '#1e293b' : '#0f172a'
    };
}

function refreshVisibleChartsTheme() {
    if (!document.getElementById('gcontent-dashboard')?.classList.contains('hidden')) renderDashboard();
    if (!document.getElementById('gcontent-rekap')?.classList.contains('hidden')) renderRekapTab();
    if (!document.getElementById('modal-wali-360')?.classList.contains('hidden') && activeWaliStudentId) {
        renderWali360Visuals(activeWaliStudentId);
    }
}

function showSection(id) {
    ['view-login', 'view-admin', 'view-guru'].forEach(sec => {
        const el = document.getElementById(sec);
        if (el) el.classList.toggle('hidden', sec !== id);
    });
}

async function handleLogin(e) {
    e.preventDefault();
    const u = document.getElementById('login-user').value.trim();
    const p = document.getElementById('login-pass').value;
    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    try {
        const res = typeof verifyGuruLoginSecure === 'function'
            ? await verifyGuruLoginSecure(u, p)
            : { ok: false, error: 'Modul autentikasi belum dimuat.' };

        if (!res.ok || !res.user) {
            return showToast(res.error || 'Username atau password salah!', 'error');
        }

        currentUser = res.user;
        if (typeof saveSafeGuruSession === 'function') saveSafeGuruSession(currentUser);
        showToast(`Selamat datang, ${currentUser.nama_lengkap}!`);
        await routeByRole();
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
}

async function routeByRole() {
    if (!currentUser) return showSection('view-login');

    if (currentUser.role === 'admin') {
        showSection('view-admin');
        document.getElementById('admin-nav-switcher')?.classList.remove('hidden');
        document.getElementById('admin-nav-switcher')?.classList.add('flex');
        await loadAdminUsers();
    } else {
        showSection('view-guru');
        setupTopbarUser();
        await initGuruWorkspace();
    }
}

function setupTopbarUser() {
    const badge = document.getElementById('user-badge');
    if (badge) {
        badge.classList.remove('hidden');
        badge.classList.add('flex');
    }
    const fullName = currentUser.nama_lengkap || currentUser.username || 'Guru';
    const roleLabel = currentUser.role === 'admin' ? 'Administrator' : 'Guru & Pembimbing';
    const initials = fullName.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
    const av = document.getElementById('topbar-avatar');
    const nm = document.getElementById('user-display-name');
    const rl = document.getElementById('user-role-subtitle');
    const pmNm = document.getElementById('profile-menu-name');
    const pmRl = document.getElementById('profile-menu-role');
    if (av) av.innerText = initials;
    if (nm) nm.innerText = fullName;
    if (rl) rl.innerText = roleLabel;
    if (pmNm) pmNm.innerText = fullName;
    if (pmRl) pmRl.innerText = roleLabel;
    closeTopbarProfileMenu();
    updateGDriveConnectionUI();
    updateGeminiKeyUI();
}

function toggleTopbarProfileMenu(ev) {
    if (ev) ev.stopPropagation();
    closeTeacherNotifPanel();
    const menu = document.getElementById('topbar-profile-menu');
    const btn = document.getElementById('btn-topbar-profile');
    if (!menu) return;
    const isHidden = menu.classList.contains('hidden');
    menu.classList.toggle('hidden', !isHidden);
    if (btn) btn.setAttribute('aria-expanded', String(isHidden));
}

function closeTopbarProfileMenu() {
    const menu = document.getElementById('topbar-profile-menu');
    const btn = document.getElementById('btn-topbar-profile');
    if (menu) menu.classList.add('hidden');
    if (btn) btn.setAttribute('aria-expanded', 'false');
}

document.addEventListener('click', (ev) => {
    const badge = document.getElementById('user-badge');
    const menu = document.getElementById('topbar-profile-menu');
    if (menu && !menu.classList.contains('hidden') && badge && !badge.contains(ev.target)) {
        closeTopbarProfileMenu();
    }
    const notifWrap = document.getElementById('topbar-notif-wrap');
    const notifPanel = document.getElementById('teacher-notif-panel');
    if (notifPanel && !notifPanel.classList.contains('hidden') && notifWrap && !notifWrap.contains(ev.target)) {
        closeTeacherNotifPanel();
    }
});

document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
        closeTopbarProfileMenu();
        closeTeacherNotifPanel();
    }
});

function logout() {
    closeTopbarProfileMenu();
    closeTeacherNotifPanel();
    if (guruRealtimeChannel && typeof db.removeChannel === 'function') {
        db.removeChannel(guruRealtimeChannel);
        guruRealtimeChannel = null;
    }
    if (teacherInboxPollTimer) {
        clearInterval(teacherInboxPollTimer);
        teacherInboxPollTimer = null;
    }
    if (teacherInboxRefreshTimer) {
        clearTimeout(teacherInboxRefreshTimer);
        teacherInboxRefreshTimer = null;
    }
    teacherInboxCache = {
        assessments: [],
        scores: [],
        studentsById: new Map(),
        items: [],
        byAssessment: new Map(),
        loadedAt: null,
        isLoading: false
    };
    if (guruQrCountdownTimer) {
        clearInterval(guruQrCountdownTimer);
        guruQrCountdownTimer = null;
    }
    if (guruChatAbortController) {
        guruChatAbortController.abort();
        guruChatAbortController = null;
    }
    guruChatHistory = [];
    guruChatReplyStore = {};
    guruChatInitialized = false;
    toggleGuruAiChat(false);
    if (window.TaskChatHub) window.TaskChatHub.destroy();
    localStorage.removeItem('sipantau_user');
    currentUser = null;
    showSection('view-login');
}

function openPasswordModal() { closeTopbarProfileMenu(); document.getElementById('modal-password').classList.remove('hidden'); }
function closePasswordModal() { document.getElementById('modal-password').classList.add('hidden'); }

async function handleChangePassword(e) {
    e.preventDefault();
    const oldP = document.getElementById('cp-old').value;
    const newP = document.getElementById('cp-new').value;
    const confP = document.getElementById('cp-confirm').value;

    if (newP !== confP) return showToast('Konfirmasi password baru tidak cocok!', 'error');

    const res = typeof changeGuruPasswordSecure === 'function'
        ? await changeGuruPasswordSecure(currentUser.id, oldP, newP)
        : { ok: false, error: 'Modul autentikasi belum dimuat.' };

    if (!res.ok) return showToast(res.error || 'Gagal mengubah password!', 'error');

    closePasswordModal();
    e.target.reset();
    showToast('✅ Password berhasil diperbarui dengan aman!');
}

// ==================== 1B. ENGINE PERIODE AKADEMIK OTOMATIS ====================
function detectPeriodFromDate(dateObj = new Date()) {
    const year = dateObj.getFullYear();
    const month = dateObj.getMonth() + 1; // 1 - 12
    const semester = month <= 6 ? 'Genap' : 'Ganjil';
    return {
        nama_periode: `Semester ${semester} ${year}`,
        semester,
        tahun: year,
        tanggal_mulai: month <= 6 ? `${year}-01-01` : `${year}-07-01`,
        tanggal_selesai: month <= 6 ? `${year}-06-30` : `${year}-12-31`
    };
}

async function initAcademicPeriods() {
    const todayInfo = detectPeriodFromDate(new Date());
    currentDatePeriodName = todayInfo.nama_periode;

    // Pastikan periode hari ini otomatis terdaftar di database
    await db.from('academic_periods').upsert([todayInfo], { onConflict: 'nama_periode' });

    const { data } = await db.from('academic_periods')
        .select('*')
        .order('tahun', { ascending: false })
        .order('semester', { ascending: true });

    periodsCache = data || [todayInfo];
    if (!activePeriodName) activePeriodName = currentDatePeriodName;

    const sel = document.getElementById('guru-active-period');
    if (sel) {
        sel.innerHTML = periodsCache.map(p => {
            const isNow = p.nama_periode === currentDatePeriodName;
            const shortLabel = String(p.nama_periode || '').replace(/^Semester\s+/i, '');
            return `<option value="${p.nama_periode}">${shortLabel}${isNow ? '' : ' (Arsip)'}</option>`;
        }).join('');
        sel.value = activePeriodName;
    }

    updateArchivePeriodBanner();
}

function updateArchivePeriodBanner() {
    const banner = document.getElementById('archive-period-banner');
    const lbl = document.getElementById('archive-period-label');
    if (!banner) return;
    const isArchive = activePeriodName && activePeriodName !== currentDatePeriodName;
    banner.classList.toggle('hidden', !isArchive);
    if (lbl) lbl.innerText = activePeriodName;
}

async function onGuruPeriodChange() {
    const sel = document.getElementById('guru-active-period');
    activePeriodName = sel?.value || currentDatePeriodName;
    updateArchivePeriodBanner();
    await loadWorkspaceData();
    loadTeacherSubmissionInbox({ silent: true });
    if (!document.getElementById('gcontent-wali')?.classList.contains('hidden')) {
        await loadGuruWaliTab();
    }
}

async function resetToCurrentDatePeriod() {
    activePeriodName = currentDatePeriodName;
    const sel = document.getElementById('guru-active-period');
    if (sel) sel.value = activePeriodName;
    updateArchivePeriodBanner();
    await loadWorkspaceData();
    loadTeacherSubmissionInbox({ silent: true });
    if (!document.getElementById('gcontent-wali')?.classList.contains('hidden')) {
        await loadGuruWaliTab();
    }
}

// ==================== 2. PANEL ADMINISTRATOR ====================
async function switchAdminMode(mode) {
    adminMode = mode;
    if (mode === 'teachers') {
        showSection('view-admin');
        document.getElementById('adm-tab-teachers').className = 'px-2.5 py-1 rounded-lg text-[11px] font-extrabold bg-blue-600 text-white';
        document.getElementById('adm-tab-students').className = 'px-2.5 py-1 rounded-lg text-[11px] font-extrabold text-slate-600 dark:text-slate-300';
        await loadAdminUsers();
    } else {
        showSection('view-guru');
        setupTopbarUser();
        await initAcademicPeriods();
        document.getElementById('admin-student-mode-banner').classList.remove('hidden');
        isSharedClassLocked = false;
        updateStudentLockUI();
        await loadAllClasses();
        const clsSel = document.getElementById('guru-active-class');
        clsSel.innerHTML = classesCache.map(c => `<option value="${c.id}">${c.nama_kelas}</option>`).join('');
        if (classesCache.length) {
            activeClassId = classesCache[0].id;
            clsSel.value = activeClassId;
            await loadWorkspaceData();
        }
        switchGuruTab('kelas');
    }
}

async function loadAdminUsers() {
    const { data } = await db.from('app_users').select('*').order('id');
    const tbody = document.getElementById('adm-user-list');
    if (!tbody) return;
    tbody.innerHTML = (data || []).map(u => `
        <tr>
            <td class="p-3 font-bold text-slate-900 dark:text-white">${u.nama_lengkap || '-'}</td>
            <td class="p-3 font-mono text-xs">${u.username}</td>
            <td class="p-3 text-xs space-x-1">
                ${u.gdrive_email ? `<span class="text-emerald-600 font-bold">☁️ Drive</span>` : ''}
                ${u.gemini_api_key ? `<span class="text-indigo-600 font-bold">✨ AI Mandiri</span>` : ''}
                ${!u.gdrive_email && !u.gemini_api_key ? '<span class="text-slate-400">Standar</span>' : ''}
            </td>
            <td class="p-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${u.role === 'admin' ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'}">${u.role}</span></td>
            <td class="p-3 text-right space-x-1">
                <button onclick="openEditTeacherModal(${u.id}, '${(u.nama_lengkap || '').replace(/'/g, "\\'")}', '${u.username}')" class="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-bold">Edit</button>
                <button onclick="resetTeacherPassword(${u.id})" class="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-xs font-bold">Reset PW</button>
                ${u.role !== 'admin' ? `<button onclick="deleteTeacher(${u.id})" class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-600 text-xs font-bold">Hapus</button>` : ''}
            </td>
        </tr>
    `).join('');
}

async function addTeacher(e) {
    e.preventDefault();
    const nama_lengkap = document.getElementById('adm-nama').value.trim();
    const username = document.getElementById('adm-user').value.trim().toLowerCase();
    const { error } = await db.from('app_users').insert([{ nama_lengkap, username, password: '123', role: 'guru' }]);
    if (error) return showToast('Gagal menambah guru: ' + error.message, 'error');
    e.target.reset();
    showToast('✅ Akun guru dibuat (Password default: 123)');
    await loadAdminUsers();
}

function openEditTeacherModal(id, nama, username) {
    document.getElementById('edit-tch-id').value = id;
    document.getElementById('edit-tch-nama').value = nama;
    document.getElementById('edit-tch-user').value = username;
    document.getElementById('modal-edit-teacher').classList.remove('hidden');
}
function closeEditTeacherModal() { document.getElementById('modal-edit-teacher').classList.add('hidden'); }

async function handleUpdateTeacher(e) {
    e.preventDefault();
    const id = document.getElementById('edit-tch-id').value;
    const nama_lengkap = document.getElementById('edit-tch-nama').value.trim();
    const username = document.getElementById('edit-tch-user').value.trim();
    const { error } = await db.from('app_users').update({ nama_lengkap, username }).eq('id', id);
    if (error) return showToast('Gagal update: ' + error.message, 'error');
    closeEditTeacherModal();
    showToast('✅ Data guru diperbarui');
    await loadAdminUsers();
}

async function resetTeacherPassword(id) {
    const ok = await showAppConfirm('Password guru akan direset kembali menjadi "123". Lanjutkan?', {
        title: 'Reset Password Guru',
        confirmText: 'Ya, Reset',
        tone: 'primary'
    });
    if (!ok) return;
    await db.from('app_users').update({ password: '123' }).eq('id', id);
    showToast('✅ Password direset ke: 123');
}

async function deleteTeacher(id) {
    const ok = await showAppConfirm('Hapus akun guru ini secara permanen? Data yang terhubung mungkin terpengaruh.', {
        title: 'Hapus Akun Guru',
        confirmText: 'Hapus Permanen',
        tone: 'danger'
    });
    if (!ok) return;
    await db.from('app_users').delete().eq('id', id);
    showToast('Akun guru dihapus.');
    await loadAdminUsers();
}

async function resetStudentPasswordToNISN(studentId, nisn, nama) {
    const ok = await showAppConfirm(`Reset password LMS siswa "${nama}" kembali ke NISN (${nisn})?`, {
        title: 'Reset Password Siswa',
        confirmText: 'Ya, Reset ke NISN',
        tone: 'primary'
    });
    if (!ok) return;
    const { error } = await db.from('students').update({ password: String(nisn) }).eq('id', studentId);
    if (error) return showToast('Gagal mereset password siswa: ' + error.message, 'error');
    showToast(`✅ Password "${nama}" berhasil direset ke NISN: ${nisn}`);
}

// ==================== 3. WORKSPACE GURU ====================
async function initGuruWorkspace() {
    document.getElementById('admin-student-mode-banner').classList.add('hidden');
    await initAcademicPeriods();
    await loadAllClasses();
    await loadTeacherAmpuan();
    const today = new Date().toISOString().split('T')[0];
    const datePicker = document.getElementById('abs-date-picker');
    if (datePicker && !datePicker.value) datePicker.value = today;
    switchGuruTab('dashboard');
}

async function loadAllClasses() {
    const { data } = await db.from('classes').select('*').order('nama_kelas');
    classesCache = data || [];
}

async function loadTeacherAmpuan() {
    const { data } = await db.from('teacher_settings')
        .select('*, classes(nama_kelas)')
        .eq('teacher_id', currentUser.id)
        .order('id');
    ampuanCache = data || [];

    const clsSel = document.getElementById('guru-active-class');
    const uniqueClassIds = [...new Set(ampuanCache.map(a => Number(a.class_id)))];
    const availableClasses = classesCache.filter(c => uniqueClassIds.includes(Number(c.id)));

    clsSel.innerHTML = availableClasses.length
        ? availableClasses.map(c => `<option value="${c.id}">${c.nama_kelas}</option>`).join('')
        : `<option value="">-- Belum Ada Kelas --</option>`;

    if (availableClasses.length > 0) {
        if (!activeClassId || !uniqueClassIds.includes(Number(activeClassId))) {
            activeClassId = availableClasses[0].id;
        }
        clsSel.value = activeClassId;
    } else {
        activeClassId = null;
    }

    renderTeacherAmpuanCards();
    await onGuruClassDropdownChange();
    loadTeacherSubmissionInbox({ silent: true });
    startTeacherInboxPolling();
}

function renderTeacherAmpuanCards() {
    const container = document.getElementById('teacher-ampuan-cards');
    if (!container) return;
    container.innerHTML = ampuanCache.map(a => {
        const isActive = Number(a.id) === Number(activeAmpuanId);
        return `
            <button type="button" onclick="selectAmpuanShortcut(${a.class_id}, ${a.id})"
                class="px-3 py-1.5 rounded-xl text-[11px] font-extrabold border shrink-0 transition ${isActive ? 'bg-blue-600 text-white border-blue-600 shadow-sm' : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-blue-50'}">
                ${a.classes?.nama_kelas || 'Kelas'} • ${a.mapel}
            </button>
        `;
    }).join('');
}

async function selectAmpuanShortcut(classId, ampuanId) {
    activeClassId = Number(classId);
    activeAmpuanId = Number(ampuanId);
    document.getElementById('guru-active-class').value = activeClassId;
    toggleMobileWorkspacePanel(true);
    await onGuruClassDropdownChange(true);
}

async function onGuruClassDropdownChange(keepAmpuan = false) {
    const clsVal = document.getElementById('guru-active-class').value;
    activeClassId = clsVal ? Number(clsVal) : null;

    if (adminMode === 'students' && currentUser.role === 'admin') {
        await checkSharedClassLock();
        await loadWorkspaceData();
        return;
    }

    const mapelSel = document.getElementById('guru-active-mapel');
    const classAmpuans = ampuanCache.filter(a => Number(a.class_id) === Number(activeClassId));

    mapelSel.innerHTML = classAmpuans.length
        ? classAmpuans.map(a => `<option value="${a.id}">${a.mapel}</option>`).join('')
        : `<option value="">-- Belum Ada Mapel --</option>`;

    if (classAmpuans.length > 0) {
        if (!keepAmpuan || !classAmpuans.some(a => Number(a.id) === Number(activeAmpuanId))) {
            activeAmpuanId = classAmpuans[0].id;
        }
        mapelSel.value = activeAmpuanId;
    } else {
        activeAmpuanId = null;
    }

    await checkSharedClassLock();
    await onGuruMapelDropdownChange();
}

async function checkSharedClassLock() {
    isSharedClassLocked = false;
    const banner = document.getElementById('shared-class-lock-banner');
    const infoSpan = document.getElementById('shared-class-teachers-info');

    if (!activeClassId || currentUser?.role === 'admin') {
        if (banner) banner.classList.add('hidden');
        updateStudentLockUI();
        return;
    }

    const { data: allSettingsInClass } = await db
        .from('teacher_settings')
        .select('teacher_id, mapel, app_users(nama_lengkap)')
        .eq('class_id', activeClassId);

    const uniqueTeacherIds = [...new Set((allSettingsInClass || []).map(r => Number(r.teacher_id)))];
    if (uniqueTeacherIds.length > 1) {
        isSharedClassLocked = true;
        const listGuru = (allSettingsInClass || [])
            .map(r => `${r.app_users?.nama_lengkap || 'Guru'} (${r.mapel})`)
            .join(', ');
        if (infoSpan) {
            infoSpan.innerText = `Kelas ini diampu bersama oleh ${uniqueTeacherIds.length} guru (${listGuru}). Penambahan, pengeditan, maupun penghapusan data siswa dikunci otomatis. Hubungi Administrator jika terdapat perubahan siswa.`;
        }
        if (banner) banner.classList.remove('hidden');
    } else {
        if (banner) banner.classList.add('hidden');
    }

    updateStudentLockUI();
}

function updateStudentLockUI() {
    const boxManual = document.getElementById('box-add-student-manual');
    const boxImport = document.getElementById('box-import-student-excel');
    const bulkBar = document.getElementById('stu-bulk-actions-bar');
    const thCheck = document.getElementById('th-stu-check');

    if (boxManual) boxManual.classList.toggle('hidden', isSharedClassLocked);
    if (boxImport) boxImport.classList.toggle('hidden', isSharedClassLocked);
    if (bulkBar) bulkBar.classList.toggle('hidden', isSharedClassLocked);
    if (thCheck) thCheck.classList.toggle('hidden', isSharedClassLocked);
}

async function onGuruMapelDropdownChange() {
    const ampVal = document.getElementById('guru-active-mapel').value;
    activeAmpuanId = ampVal ? Number(ampVal) : null;
    renderTeacherAmpuanCards();

    const activeAmp = getActiveAmpuan();
    const clsObj = classesCache.find(c => Number(c.id) === Number(activeClassId));
    const wsText = activeAmp
        ? `${clsObj?.nama_kelas || ''} — ${activeAmp.mapel}`
        : (clsObj?.nama_kelas || 'Belum Dipilih');
    const kkmText = `KKM: ${activeAmp?.kkm || 75}`;

    const wsLabel = document.getElementById('workspace-label');
    if (wsLabel) wsLabel.innerText = wsText;
    const wsKkm = document.getElementById('workspace-kkm-label');
    if (wsKkm) wsKkm.innerText = kkmText;
    const wsLabelMob = document.getElementById('workspace-label-mobile');
    if (wsLabelMob) wsLabelMob.innerText = wsText;
    const wsKkmMob = document.getElementById('workspace-kkm-mobile');
    if (wsKkmMob) wsKkmMob.innerText = kkmText;

    populateSettingsForm();
    await loadWorkspaceData();
}

function getActiveAmpuan() {
    return ampuanCache.find(a => Number(a.id) === Number(activeAmpuanId)) || null;
}

function openAddAmpuanModal() {
    const sel = document.getElementById('amp-kelas');
    sel.innerHTML = classesCache.map(c => `<option value="${c.id}">${c.nama_kelas}</option>`).join('');
    document.getElementById('modal-add-ampuan').classList.remove('hidden');
}
function closeAddAmpuanModal() { document.getElementById('modal-add-ampuan').classList.add('hidden'); }

async function handleAddAmpuan(e) {
    e.preventDefault();
    const class_id = Number(document.getElementById('amp-kelas').value);
    const mapel = document.getElementById('amp-mapel').value.trim();
    const kkm = Number(document.getElementById('amp-kkm').value) || 75;

    const { data, error } = await db.from('teacher_settings').insert([{
        teacher_id: currentUser.id,
        class_id,
        mapel,
        kkm,
        w_absen: 10,
        w_tugas: 30,
        w_bab: 30,
        w_uas: 30,
        p_hadir: 100,
        p_sakit: 80,
        p_izin: 80,
        p_alpa: 0,
        kelompok_template: []
    }]).select().single();

    if (error) return showToast('Gagal menambah ampuan: ' + error.message, 'error');
    closeAddAmpuanModal();
    e.target.reset();
    activeClassId = class_id;
    activeAmpuanId = data.id;
    showToast('✅ Kelas & Mata Pelajaran ditambahkan!');
    await loadTeacherAmpuan();
}

async function deleteCurrentAmpuan() {
    const amp = getActiveAmpuan();
    if (!amp) return;
    const ok = await showAppConfirm(`Hapus mata pelajaran "${amp.mapel}" dari daftar ampuan kelas ini?`, {
        title: 'Hapus Mata Pelajaran Ampuan',
        confirmText: 'Hapus Mapel',
        tone: 'danger'
    });
    if (!ok) return;
    await db.from('teacher_settings').delete().eq('id', amp.id);
    activeAmpuanId = null;
    showToast('Mata pelajaran dihapus dari daftar ampuan.');
    await loadTeacherAmpuan();
}

// ==================== 4. NAVIGASI TAB & MUAT DATA PER PERIODE ====================
function toggleMobileSidebar(forceClose = false) {
    const sb = document.getElementById('main-sidebar');
    if (!sb) return;
    if (forceClose) sb.classList.add('hidden');
    else sb.classList.toggle('hidden');
}

function switchGuruTab(tab) {
    activeGuruTab = tab;
    const tabs = ['dashboard', 'materi', 'nilai', 'absen', 'pengumuman', 'rekap', 'kelas', 'wali', 'bobot'];
    tabs.forEach(t => {
        document.getElementById(`gcontent-${t}`)?.classList.toggle('hidden', t !== tab);
        const btn = document.getElementById(`gtab-${t}`);
        if (btn) {
            btn.className = t === tab
                ? 'w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 transition'
                : 'w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition';
        }
    });

    // Sinkronisasi highlight Bottom Navigation Bar Mobile
    const primaryMobileTabs = ['dashboard', 'nilai', 'absen', 'materi'];
    primaryMobileTabs.forEach(t => {
        const mBtn = document.getElementById(`gmnav-${t}`);
        if (!mBtn) return;
        const isActive = tab === t;
        mBtn.classList.toggle('text-blue-600', isActive);
        mBtn.classList.toggle('dark:text-blue-400', isActive);
        mBtn.classList.toggle('font-extrabold', isActive);
        mBtn.classList.toggle('text-slate-500', !isActive);
        mBtn.classList.toggle('dark:text-slate-400', !isActive);
        mBtn.classList.toggle('font-bold', !isActive);
    });
    const moreBtn = document.getElementById('gmnav-more');
    if (moreBtn) {
        const isMoreActive = !primaryMobileTabs.includes(tab);
        moreBtn.classList.toggle('text-blue-600', isMoreActive);
        moreBtn.classList.toggle('dark:text-blue-400', isMoreActive);
        moreBtn.classList.toggle('font-extrabold', isMoreActive);
        moreBtn.classList.toggle('text-slate-500', !isMoreActive);
        moreBtn.classList.toggle('dark:text-slate-400', !isMoreActive);
        moreBtn.classList.toggle('font-bold', !isMoreActive);
    }

    if (tab === 'pengumuman' && currentUser?.id && activeClassId) {
        localStorage.setItem(`sipantau_guru_last_seen_ann_${currentUser.id}_${activeClassId}`, new Date().toISOString());
        updateGuruSidebarBadges();
    }

    if (tab === 'dashboard') renderDashboard();
    if (tab === 'materi') renderGuruMaterialsTab();
    if (tab === 'kelas') renderStudentsTable();
    if (tab === 'absen') {
        loadRecordedDates();
        loadDailyAttendanceForDate();
        renderAttendanceRecapTable();
    }
    if (tab === 'nilai') renderAssessmentsDropdown();
    if (tab === 'pengumuman') renderGuruAnnouncementsTab();
    if (tab === 'rekap') renderRekapTab();
    if (tab === 'wali') loadGuruWaliTab();
    if (tab === 'bobot') {
        populateSettingsForm();
        updateGDriveConnectionUI();
        updateGeminiKeyUI();
        if (typeof updateLmsSecurityCardUI === 'function') updateLmsSecurityCardUI();
    }
}

function copyStudentPortalLink() {
    let url = window.location.origin + window.location.pathname;
    url = url.replace(/index\.html$/, '') + 'siswa.html';
    navigator.clipboard.writeText(url);
    showToast('🔗 Link LMS Siswa disalin: ' + url);
}

function onGlobalSearchInput(val) {
    globalSearchQuery = val.trim().toLowerCase();
    renderDashboard();
    renderStudentsTable();
    if (activeGuruTab === 'materi') renderGuruMaterialsTab();
    if (activeGuruTab === 'pengumuman') renderGuruAnnouncementsTab();
    if (activeGuruTab === 'wali' && typeof renderGuruWaliRows === 'function') renderGuruWaliRows();
}

function matchesActivePeriod(recordPeriode) {
    const target = activePeriodName || currentDatePeriodName;
    if (!recordPeriode) return target === 'Semester Ganjil 2026';
    return recordPeriode === target;
}

async function loadWorkspaceData() {
    if (!activeClassId) {
        studentsCache = [];
        assessmentsCache = [];
        scoresCache = [];
        attLogsCache = [];
        attRecapCache = [];
        finalGradesCache = [];
        materialsCache = [];
        materialReadsCache = [];
        openMaterialReadersIds.clear();
        attendanceSessionsCache = [];
        announcementsCache = [];
        announcementCommentsCache = [];
        renderDashboard();
        renderGuruQrSessionPanel();
        loadRecordedDates();
        loadDailyAttendanceForDate();
        renderAttendanceRecapTable();
        updateGuruChatContextBadge();
        return;
    }

    const activeAmp = getActiveAmpuan();
    const mapelName = activeAmp?.mapel || '';

    const [stuRes, assRes, attLogsRes, fgRes, matRes, annRes] = await Promise.all([
        db.from('students').select('*').eq('class_id', activeClassId).order('nama'),
        db.from('assessments').select('*').eq('class_id', activeClassId).eq('mapel', mapelName).order('id'),
        db.from('attendance_logs').select('*').eq('class_id', activeClassId),
        mapelName ? db.from('final_grades').select('*').eq('class_id', activeClassId).eq('mapel', mapelName) : Promise.resolve({ data: [] }),
        mapelName ? db.from('materials').select('*').eq('class_id', activeClassId).eq('mapel', mapelName).order('created_at', { ascending: false }) : Promise.resolve({ data: [] }),
        mapelName ? db.from('announcements').select('*').eq('class_id', activeClassId).eq('mapel', mapelName).order('created_at', { ascending: false }) : Promise.resolve({ data: [] })
    ]);

    studentsCache = stuRes.data || [];
    assessmentsCache = (assRes.data || []).filter(a => matchesActivePeriod(a.periode));
    attLogsCache = (attLogsRes.data || []).filter(l => (!l.mapel || l.mapel === mapelName) && matchesActivePeriod(l.periode));
    finalGradesCache = (fgRes.data || []).filter(f => matchesActivePeriod(f.periode));
    materialsCache = (matRes.data || []).filter(m => matchesActivePeriod(m.periode));
    announcementsCache = (annRes.data || []).filter(an => matchesActivePeriod(an.periode));

    const annIds = announcementsCache.map(a => a.id);
    if (annIds.length > 0) {
        const comRes = await db.from('announcement_comments').select('*').in('announcement_id', annIds).order('created_at');
        announcementCommentsCache = comRes.data || [];
    } else {
        announcementCommentsCache = [];
    }

    const stuIds = studentsCache.map(s => s.id);
    if (stuIds.length > 0 && mapelName) {
        const recapRes = await db.from('attendance').select('*').in('student_id', stuIds).eq('mapel', mapelName);
        attRecapCache = (recapRes.data || []).filter(r => matchesActivePeriod(r.periode));
    } else {
        attRecapCache = [];
    }

    const assIds = assessmentsCache.map(a => a.id);
    if (assIds.length > 0) {
        const scRes = await db.from('scores').select('*').in('assessment_id', assIds);
        scoresCache = scRes.data || [];
    } else {
        scoresCache = [];
    }

    if (materialsCache.length > 0) {
        const matIds = materialsCache.map(m => m.id);
        const mrRes = await db.from('material_reads').select('*').in('material_id', matIds);
        if (mrRes.error) {
            materialReadsTableAvailable = false;
            materialReadsCache = [];
        } else {
            materialReadsTableAvailable = true;
            materialReadsCache = mrRes.data || [];
        }
    } else {
        materialReadsCache = [];
    }

    if (mapelName) {
        const sessRes = await db.from('attendance_sessions')
            .select('*')
            .eq('class_id', activeClassId)
            .eq('mapel', mapelName)
            .eq('is_active', true)
            .order('created_at', { ascending: false })
            .limit(5);
        if (sessRes.error) {
            attendanceSessionsTableAvailable = false;
            attendanceSessionsCache = [];
        } else {
            attendanceSessionsTableAvailable = true;
            attendanceSessionsCache = (sessRes.data || []).filter(s => matchesActivePeriod(s.periode));
        }
    } else {
        attendanceSessionsCache = [];
    }

    syncActiveClassScoresToTeacherInbox();
    renderDashboard();
    renderGuruMaterialsTab();
    renderStudentsTable();
    renderAssessmentsDropdown();
    renderGuruAnnouncementsTab();
    renderRekapTab();
    loadRecordedDates();
    loadDailyAttendanceForDate();
    renderGuruQrSessionPanel();
    renderAttendanceRecapTable();
    updateGuruSidebarBadges();
    updateGuruChatContextBadge();
    setupGuruRealtime();
    syncGuruTaskChatContext();
}

function syncGuruTaskChatContext() {
    if (!window.TaskChatHub || !currentUser || !activeClassId) return;
    const amp = getActiveAmpuan();
    const clsObj = classesCache.find(c => Number(c.id) === Number(activeClassId));
    window.TaskChatHub.syncContext({
        role: 'guru',
        userId: currentUser.id,
        userName: currentUser.nama_lengkap || currentUser.username || 'Guru',
        gdriveEmail: currentUser.gdrive_email || null,
        classId: activeClassId,
        className: clsObj?.nama_kelas || 'Kelas',
        mapel: amp?.mapel || '',
        assessments: assessmentsCache,
        students: studentsCache,
        scores: scoresCache,
        onUnreadChange: (summary) => {
            const mMoreDot = document.getElementById('mbadge-guru-more');
            if (mMoreDot && summary.total > 0) {
                mMoreDot.classList.remove('hidden');
            }
        }
    });
}

function openGuruTaskChatHub(options = {}) {
    if (!activeClassId) return showToast('Pilih kelas & mata pelajaran terlebih dahulu.', 'info');
    if (!window.TaskChatHub) return showToast('Modul chat sedang dimuat...', 'info');
    syncGuruTaskChatContext();
    window.TaskChatHub.openHub(options);
}

function openCurrentAssessmentTaskChat(tab = 'private_task') {
    const assId = Number(document.getElementById('active-assessment')?.value || 0);
    if (!assId) return showToast('Pilih tugas terlebih dahulu.', 'info');
    if (!window.TaskChatHub) return showToast('Modul chat sedang dimuat...', 'info');
    syncGuruTaskChatContext();
    window.TaskChatHub.openTeacherTaskInbox(assId, tab);
}

function openGuruStudentTaskChat(assId, studentId) {
    if (!window.TaskChatHub) return showToast('Modul chat sedang dimuat...', 'info');
    syncGuruTaskChatContext();
    window.TaskChatHub.openTeacherStudentChat(assId, studentId);
}

// ==================== 4B. PUSAT NOTIFIKASI PENGUMPULAN & ANTREAN PENILAIAN LINTAS KELAS ====================
function safeParseJsonObj(raw) {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function getPendingEssayCountSafe(quizAnswersRaw) {
    if (typeof getQuizPendingEssayCount === 'function') {
        return getQuizPendingEssayCount(quizAnswersRaw);
    }
    const obj = safeParseJsonObj(quizAnswersRaw);
    if (!obj || !Array.isArray(obj.items)) return 0;
    return obj.items.filter(it => it && it.type === 'essay' && !it.graded).length;
}

function classifySubmissionActionable(sc) {
    if (!sc) return null;
    const isDone = sc.status_kumpul === true || sc.status_pengajuan === 'approved';
    const isPending = sc.status_pengajuan === 'pending' && !isDone;
    const hasScore = sc.nilai !== null && sc.nilai !== undefined && String(sc.nilai).trim() !== '';
    const pendingEssayCount = getPendingEssayCountSafe(sc.quiz_answers);

    let kind = null;
    if (isPending) kind = 'pending';
    else if (pendingEssayCount > 0) kind = 'essay_review';
    else if (isDone && !hasScore) kind = 'ungraded';
    else return null;

    const quizObj = safeParseJsonObj(sc.quiz_answers);
    const linksArr = safeParseJsonObj(sc.link_tugas_siswa);
    const hasFiles = Array.isArray(linksArr)
        ? linksArr.some(f => f && f.type !== 'quiz_result')
        : (typeof sc.link_tugas_siswa === 'string' && sc.link_tugas_siswa.startsWith('http'));

    const tsRaw = sc.updated_at || sc.created_at || quizObj?.submitted_at || null;
    const sortTimeMs = tsRaw ? (new Date(tsRaw).getTime() || 0) : 0;

    return {
        kind,
        pendingEssayCount,
        hasFiles,
        hasQuiz: Boolean(quizObj),
        sortTimeMs
    };
}

function getTeacherNotifSeenStorageKey() {
    return `sipantau_guru_notif_seen_${currentUser?.id || 'anon'}`;
}

function getTeacherNotifSeenSet() {
    try {
        const raw = localStorage.getItem(getTeacherNotifSeenStorageKey());
        if (!raw) return new Set();
        const parsed = JSON.parse(raw);
        return new Set(Array.isArray(parsed?.keys) ? parsed.keys : []);
    } catch {
        return new Set();
    }
}

function saveTeacherNotifSeenSet(keysSet) {
    try {
        const arr = [...keysSet].slice(-600);
        localStorage.setItem(getTeacherNotifSeenStorageKey(), JSON.stringify({
            seenAt: new Date().toISOString(),
            keys: arr
        }));
    } catch {
        // Abaikan jika storage penuh
    }
}

function getInboxItemKey(item) {
    return `${item.assessmentId}_${item.studentId}_${item.kind}_${item.pendingEssayCount || 0}`;
}

function rebuildTeacherInboxComputedState() {
    const assMap = new Map(teacherInboxCache.assessments.map(a => [Number(a.id), a]));
    const clsMap = new Map(classesCache.map(c => [Number(c.id), c.nama_kelas]));
    const seenSet = getTeacherNotifSeenSet();
    const items = [];
    const byAssessment = new Map();

    teacherInboxCache.scores.forEach(sc => {
        const ass = assMap.get(Number(sc.assessment_id));
        if (!ass) return;
        const meta = classifySubmissionActionable(sc);
        if (!meta) return;

        const stu = teacherInboxCache.studentsById.get(Number(sc.student_id));
        const amp = ampuanCache.find(a => Number(a.class_id) === Number(ass.class_id) && a.mapel === ass.mapel);
        const className = clsMap.get(Number(ass.class_id)) || amp?.classes?.nama_kelas || 'Kelas';
        const item = {
            scoreId: Number(sc.id || 0),
            classId: Number(ass.class_id),
            ampuanId: amp ? Number(amp.id) : null,
            className,
            mapel: ass.mapel || '',
            assessmentId: Number(ass.id),
            assessmentTitle: ass.judul || 'Tugas',
            kategori: ass.kategori || 'tugas',
            gradingStatus: String(ass.grading_status || 'draft').toLowerCase() === 'final' ? 'final' : 'draft',
            studentId: Number(sc.student_id),
            studentName: stu?.nama || 'Siswa',
            studentNisn: stu?.nisn || '',
            kind: meta.kind,
            pendingEssayCount: meta.pendingEssayCount,
            hasFiles: meta.hasFiles,
            hasQuiz: meta.hasQuiz,
            sortTimeMs: meta.sortTimeMs
        };
        item.key = getInboxItemKey(item);
        item.isNew = !seenSet.has(item.key);
        items.push(item);

        const existingGroup = byAssessment.get(item.assessmentId) || {
            assessmentId: item.assessmentId,
            assessmentTitle: item.assessmentTitle,
            classId: item.classId,
            ampuanId: item.ampuanId,
            className: item.className,
            mapel: item.mapel,
            kategori: item.kategori,
            gradingStatus: item.gradingStatus,
            totalActionable: 0,
            pendingCount: 0,
            ungradedCount: 0,
            essayReviewCount: 0,
            newCount: 0,
            latestSortKey: 0
        };
        existingGroup.totalActionable++;
        if (item.kind === 'pending') existingGroup.pendingCount++;
        else if (item.kind === 'essay_review') existingGroup.essayReviewCount++;
        else existingGroup.ungradedCount++;
        if (item.isNew) existingGroup.newCount++;
        const sk = item.sortTimeMs || item.scoreId;
        if (sk > existingGroup.latestSortKey) existingGroup.latestSortKey = sk;
        byAssessment.set(item.assessmentId, existingGroup);
    });

    const kindRank = { pending: 0, essay_review: 1, ungraded: 2 };
    items.sort((a, b) => {
        if (a.isNew !== b.isNew) return a.isNew ? -1 : 1;
        if (kindRank[a.kind] !== kindRank[b.kind]) return kindRank[a.kind] - kindRank[b.kind];
        if (b.sortTimeMs !== a.sortTimeMs) return b.sortTimeMs - a.sortTimeMs;
        return b.scoreId - a.scoreId;
    });

    teacherInboxCache.items = items;
    teacherInboxCache.byAssessment = byAssessment;
}

function syncActiveClassScoresToTeacherInbox() {
    if (!activeClassId) return;
    const activeAmp = getActiveAmpuan();
    const mapelName = activeAmp?.mapel || '';

    // Perbarui peta siswa kelas aktif
    studentsCache.forEach(s => {
        teacherInboxCache.studentsById.set(Number(s.id), {
            id: Number(s.id),
            class_id: Number(s.class_id || activeClassId),
            nama: s.nama,
            nisn: s.nisn
        });
    });

    // Ganti daftar assessment untuk pasangan (activeClassId, mapelName)
    const remainingAss = teacherInboxCache.assessments.filter(a =>
        !(Number(a.class_id) === Number(activeClassId) && (!mapelName || a.mapel === mapelName))
    );
    teacherInboxCache.assessments = [...remainingAss, ...assessmentsCache];

    // Ganti daftar skor untuk seluruh assessment di kelas & mapel aktif
    const activeAssIds = new Set(assessmentsCache.map(a => Number(a.id)));
    const remainingScores = teacherInboxCache.scores.filter(sc => !activeAssIds.has(Number(sc.assessment_id)));
    teacherInboxCache.scores = [...remainingScores, ...scoresCache];

    rebuildTeacherInboxComputedState();
    updateGuruSidebarBadges();
    renderTeacherNotifPanel();
    if (typeof renderDashboardGradingQueue === 'function') renderDashboardGradingQueue();
    if (typeof updateAssessmentDropdownOptionLabels === 'function') updateAssessmentDropdownOptionLabels();
}

async function loadTeacherSubmissionInbox(options = {}) {
    const { silent = true, notifyNew = false } = options;
    if (!currentUser || currentUser.role === 'admin' || teacherInboxCache.isLoading) return;
    if (!ampuanCache.length) {
        teacherInboxCache.assessments = [];
        teacherInboxCache.scores = [];
        teacherInboxCache.items = [];
        teacherInboxCache.byAssessment = new Map();
        teacherInboxCache.loadedAt = new Date();
        updateGuruSidebarBadges();
        renderTeacherNotifPanel();
        if (typeof renderDashboardGradingQueue === 'function') renderDashboardGradingQueue();
        return;
    }

    const prevKeys = new Set(teacherInboxCache.items.map(it => it.key));
    const hadLoadedBefore = Boolean(teacherInboxCache.loadedAt);
    teacherInboxCache.isLoading = true;
    if (!silent) renderTeacherNotifPanel();

    try {
        const uniqueClassIds = [...new Set(ampuanCache.map(a => Number(a.class_id)).filter(Boolean))];
        const ampPairSet = new Set(ampuanCache.map(a => `${Number(a.class_id)}::${a.mapel}`));

        const [assRes, stuRes] = await Promise.all([
            db.from('assessments')
                .select('id, class_id, mapel, periode, judul, kategori, grading_status, deadline, quiz_data')
                .in('class_id', uniqueClassIds),
            db.from('students')
                .select('id, class_id, nama, nisn')
                .in('class_id', uniqueClassIds)
        ]);

        const matchedAssessments = (assRes.data || []).filter(a =>
            ampPairSet.has(`${Number(a.class_id)}::${a.mapel}`) && matchesActivePeriod(a.periode)
        );
        const studentsMap = new Map();
        (stuRes.data || []).forEach(s => studentsMap.set(Number(s.id), s));

        let allScores = [];
        const assIds = matchedAssessments.map(a => Number(a.id));
        if (assIds.length > 0) {
            const scRes = await db.from('scores')
                .select('id, assessment_id, student_id, status_kumpul, status_pengajuan, nilai, link_tugas_siswa, quiz_answers')
                .in('assessment_id', assIds);
            allScores = scRes.data || [];
        }

        teacherInboxCache.assessments = matchedAssessments;
        teacherInboxCache.scores = allScores;
        teacherInboxCache.studentsById = studentsMap;
        teacherInboxCache.loadedAt = new Date();
        rebuildTeacherInboxComputedState();

        if (notifyNew && hadLoadedBefore && (Date.now() - (window._lastTeacherScoreSaveAt || 0) > 3500)) {
            const newlyArrived = teacherInboxCache.items.filter(it => !prevKeys.has(it.key));
            if (newlyArrived.length > 0) {
                const top = newlyArrived[0];
                const extra = newlyArrived.length > 1 ? ` (+${newlyArrived.length - 1} lainnya)` : '';
                const msg = `${top.studentName} (${top.className} · ${top.mapel}) mengumpulkan "${top.assessmentTitle}"${extra}`;
                showToast(msg, 'info', {
                    actionLabel: 'Lihat',
                    onAction: () => openSubmissionNotificationTarget(top.classId, top.mapel, top.assessmentId, top.studentId)
                });
                maybeTriggerBrowserNotif('Pengumpulan Tugas Baru — PantauBelajar', msg, () => {
                    window.focus();
                    openSubmissionNotificationTarget(top.classId, top.mapel, top.assessmentId, top.studentId);
                });
            }
        }
    } catch (err) {
        console.warn('Gagal memuat pusat notifikasi lintas kelas:', err?.message || err);
    } finally {
        teacherInboxCache.isLoading = false;
        updateGuruSidebarBadges();
        renderTeacherNotifPanel();
        if (typeof renderDashboardGradingQueue === 'function') renderDashboardGradingQueue();
        if (typeof updateAssessmentDropdownOptionLabels === 'function') updateAssessmentDropdownOptionLabels();
    }
}

function refreshTeacherSubmissionInbox(manual = false) {
    loadTeacherSubmissionInbox({ silent: !manual, notifyNew: false }).then(() => {
        if (manual) showToast('Daftar notifikasi pengumpulan diperbarui.', 'success');
    });
}

function startTeacherInboxPolling() {
    if (teacherInboxPollTimer) return;
    teacherInboxPollTimer = setInterval(() => {
        if (document.visibilityState === 'visible' && currentUser && currentUser.role !== 'admin') {
            loadTeacherSubmissionInbox({ silent: true, notifyNew: true });
        }
    }, 90000);
}

// ==================== NOTIFIKASI BROWSER OPSIONAL (OPT-IN) ====================
function getBrowserNotifPrefKey() {
    return `sipantau_browser_notif_${currentUser?.id || 'anon'}`;
}

function isBrowserNotifEnabled() {
    if (typeof Notification === 'undefined') return false;
    return localStorage.getItem(getBrowserNotifPrefKey()) === 'on' && Notification.permission === 'granted';
}

function updateBrowserNotifToggleUI() {
    const btn = document.getElementById('btn-browser-notif-toggle');
    if (!btn) return;
    if (typeof Notification === 'undefined') {
        btn.innerText = 'Notif Browser: Tidak Didukung';
        btn.disabled = true;
        btn.classList.add('opacity-50');
        return;
    }
    const enabled = isBrowserNotifEnabled();
    btn.disabled = false;
    btn.classList.remove('opacity-50');
    btn.innerText = enabled ? 'Notif Browser: Aktif' : 'Notif Browser: Mati';
    btn.className = enabled
        ? 'px-2.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300 whitespace-nowrap transition'
        : 'px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap transition';
}

async function toggleBrowserNotifPref() {
    if (typeof Notification === 'undefined') {
        return showToast('Browser ini belum mendukung notifikasi sistem.', 'info');
    }
    if (isBrowserNotifEnabled()) {
        localStorage.setItem(getBrowserNotifPrefKey(), 'off');
        updateBrowserNotifToggleUI();
        showToast('Notifikasi browser dinonaktifkan.', 'info');
        return;
    }
    if (Notification.permission === 'denied') {
        return showToast('Izin notifikasi diblokir browser. Aktifkan lewat ikon gembok di bilah alamat browser.', 'error');
    }
    let perm = Notification.permission;
    if (perm !== 'granted') {
        try {
            perm = await Notification.requestPermission();
        } catch {
            perm = 'denied';
        }
    }
    if (perm === 'granted') {
        localStorage.setItem(getBrowserNotifPrefKey(), 'on');
        updateBrowserNotifToggleUI();
        showToast('Notifikasi browser aktif! Anda akan diberi tahu saat ada pengumpulan baru.');
    } else {
        localStorage.setItem(getBrowserNotifPrefKey(), 'off');
        updateBrowserNotifToggleUI();
        showToast('Izin notifikasi tidak diberikan.', 'info');
    }
}

function maybeTriggerBrowserNotif(title, body, onClickCb) {
    if (!isBrowserNotifEnabled()) return;
    if (document.visibilityState === 'visible' && document.hasFocus()) return;
    try {
        const n = new Notification(title, {
            body,
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            tag: 'pantaubelajar-submission'
        });
        n.onclick = () => {
            n.close();
            if (typeof onClickCb === 'function') onClickCb();
        };
    } catch {
        // Abaikan jika browser membatasi constructor Notification
    }
}

// ==================== PANEL LONCENG NOTIFIKASI & LOMPATAN 1-KLIK ====================
function toggleTeacherNotifPanel(ev) {
    if (ev) ev.stopPropagation();
    closeTopbarProfileMenu();
    const panel = document.getElementById('teacher-notif-panel');
    const btn = document.getElementById('btn-topbar-notif');
    if (!panel) return;
    const willOpen = panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !willOpen);
    if (btn) btn.setAttribute('aria-expanded', String(willOpen));
    if (willOpen) {
        updateBrowserNotifToggleUI();
        renderTeacherNotifPanel();
        if (!teacherInboxCache.loadedAt && !teacherInboxCache.isLoading) {
            loadTeacherSubmissionInbox({ silent: false });
        }
    }
}

function closeTeacherNotifPanel() {
    const panel = document.getElementById('teacher-notif-panel');
    const btn = document.getElementById('btn-topbar-notif');
    if (panel) panel.classList.add('hidden');
    if (btn) btn.setAttribute('aria-expanded', 'false');
}

function setTeacherNotifFilter(filter) {
    teacherNotifFilter = filter || 'all';
    renderTeacherNotifPanel();
}

function setTeacherNotifClassFilter(val) {
    teacherNotifClassFilter = val || 'all';
    renderTeacherNotifPanel();
}

function markTeacherNotifSeen() {
    const seenSet = getTeacherNotifSeenSet();
    teacherInboxCache.items.forEach(it => seenSet.add(it.key));
    saveTeacherNotifSeenSet(seenSet);
    rebuildTeacherInboxComputedState();
    updateGuruSidebarBadges();
    renderTeacherNotifPanel();
    showToast('Semua notifikasi ditandai sudah dilihat.', 'info');
}

function renderTeacherNotifPanel() {
    const listEl = document.getElementById('teacher-notif-list');
    const summaryEl = document.getElementById('teacher-notif-summary');
    const updatedEl = document.getElementById('teacher-notif-updated');
    const clsSelect = document.getElementById('notif-class-filter');
    if (!listEl) return;

    updateBrowserNotifToggleUI();

    // Populate filter kelas/mapel jika guru mengampu lebih dari 1 ampuan
    if (clsSelect) {
        if (ampuanCache.length > 1) {
            const prevVal = teacherNotifClassFilter;
            const opts = ampuanCache.map(a => {
                const clsName = a.classes?.nama_kelas || classesCache.find(c => Number(c.id) === Number(a.class_id))?.nama_kelas || 'Kelas';
                const key = `${Number(a.class_id)}::${a.mapel}`;
                const cnt = teacherInboxCache.items.filter(it => `${it.classId}::${it.mapel}` === key).length;
                return `<option value="${escapeHtmlSafe(key)}">${escapeHtmlSafe(clsName)} · ${escapeHtmlSafe(a.mapel)}${cnt > 0 ? ` (${cnt})` : ''}</option>`;
            }).join('');
            clsSelect.innerHTML = `<option value="all">Semua Kelas &amp; Mapel Diampu (${teacherInboxCache.items.length})</option>${opts}`;
            clsSelect.value = prevVal;
            if (clsSelect.value !== prevVal) {
                teacherNotifClassFilter = 'all';
                clsSelect.value = 'all';
            }
            clsSelect.classList.remove('hidden');
        } else {
            clsSelect.classList.add('hidden');
            teacherNotifClassFilter = 'all';
        }
    }

    const baseItems = teacherNotifClassFilter === 'all'
        ? teacherInboxCache.items
        : teacherInboxCache.items.filter(it => `${it.classId}::${it.mapel}` === teacherNotifClassFilter);

    const pendingItems = baseItems.filter(it => it.kind === 'pending');
    const ungradedItems = baseItems.filter(it => it.kind === 'ungraded' || it.kind === 'essay_review');

    const tabsMeta = [
        { id: 'all', label: `Semua (${baseItems.length})` },
        { id: 'pending', label: `Baru (${pendingItems.length})` },
        { id: 'ungraded', label: `Belum Nilai (${ungradedItems.length})` }
    ];
    tabsMeta.forEach(t => {
        const btn = document.getElementById(`notif-tab-${t.id}`);
        if (!btn) return;
        btn.innerText = t.label;
        const active = teacherNotifFilter === t.id;
        btn.className = active
            ? 'min-w-0 px-1.5 sm:px-2 py-1.5 rounded-lg text-[10.5px] sm:text-[11px] font-extrabold bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs truncate transition tabular-nums'
            : 'min-w-0 px-1.5 sm:px-2 py-1.5 rounded-lg text-[10.5px] sm:text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white truncate transition tabular-nums';
    });

    if (summaryEl) {
        if (teacherInboxCache.isLoading && !teacherInboxCache.loadedAt) {
            summaryEl.innerText = 'Memeriksa pengumpulan lintas kelas...';
        } else if (teacherInboxCache.items.length === 0) {
            summaryEl.innerText = 'Semua pengumpulan siswa sudah dinilai';
        } else {
            const totPending = teacherInboxCache.items.filter(i => i.kind === 'pending').length;
            const totUngraded = teacherInboxCache.items.length - totPending;
            summaryEl.innerText = `${teacherInboxCache.items.length} antrean · ${totPending} baru kumpul · ${totUngraded} belum nilai`;
        }
    }

    if (updatedEl) {
        if (teacherInboxCache.loadedAt) {
            const hh = String(teacherInboxCache.loadedAt.getHours()).padStart(2, '0');
            const mm = String(teacherInboxCache.loadedAt.getMinutes()).padStart(2, '0');
            updatedEl.innerText = `Diperbarui ${hh}:${mm}`;
        } else {
            updatedEl.innerText = 'Sinkron otomatis aktif';
        }
    }

    if (teacherInboxCache.isLoading && !teacherInboxCache.loadedAt) {
        listEl.innerHTML = `<div class="p-6 text-center text-xs text-slate-400">Memuat daftar pengumpulan siswa...</div>`;
        return;
    }

    const filtered = teacherNotifFilter === 'pending'
        ? pendingItems
        : (teacherNotifFilter === 'ungraded' ? ungradedItems : baseItems);

    if (filtered.length === 0) {
        const emptyText = teacherNotifFilter === 'pending'
            ? 'Tidak ada pengajuan pengumpulan baru yang menunggu verifikasi.'
            : (teacherNotifFilter === 'ungraded'
                ? 'Tidak ada tugas terkumpul yang nilainya masih kosong.'
                : 'Semua pengumpulan siswa di kelas Anda sudah selesai dinilai.');
        listEl.innerHTML = `
            <div class="p-7 text-center space-y-1.5">
                <div class="text-2xl text-emerald-500"><i class="fa-regular fa-circle-check"></i></div>
                <p class="text-xs font-extrabold text-slate-800 dark:text-slate-200">Antrean Bersih</p>
                <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">${emptyText}</p>
            </div>
        `;
        return;
    }

    listEl.innerHTML = filtered.slice(0, 60).map(item => {
        const statusText = item.kind === 'pending'
            ? 'Menunggu Verifikasi'
            : (item.kind === 'essay_review' ? `${item.pendingEssayCount} Esai Perlu Koreksi` : 'Sudah Kumpul · Belum Dinilai');
        const statusCls = item.kind === 'pending'
            ? 'text-amber-700 dark:text-amber-300'
            : (item.kind === 'essay_review' ? 'text-indigo-700 dark:text-indigo-300' : 'text-blue-700 dark:text-blue-300');
        const iconCls = item.kind === 'pending'
            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-300 border-amber-200/80 dark:border-amber-800'
            : (item.kind === 'essay_review'
                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800'
                : 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-300 border-blue-200/80 dark:border-blue-800');
        const iconHtml = item.kind === 'pending'
            ? '<i class="fa-solid fa-paper-plane"></i>'
            : (item.kind === 'essay_review' ? '<i class="fa-solid fa-pen-nib"></i>' : '<i class="fa-solid fa-clipboard-check"></i>');

        const mapelEsc = encodeURIComponent(item.mapel || '');
        return `
            <button type="button" onclick="openSubmissionNotificationTarget(${item.classId}, decodeURIComponent('${mapelEsc}'), ${item.assessmentId}, ${item.studentId})" class="w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition flex items-start gap-3 ${item.isNew ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''}">
                <div class="w-9 h-9 rounded-xl border ${iconCls} flex items-center justify-center text-xs shrink-0 mt-0.5">
                    ${iconHtml}
                </div>
                <div class="min-w-0 flex-1 space-y-0.5">
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-xs font-extrabold text-slate-900 dark:text-white truncate">${escapeHtmlSafe(item.studentName)}</span>
                        <span class="text-[11px] font-bold text-blue-600 dark:text-blue-400 shrink-0">${item.isNew ? 'Baru · ' : ''}Nilai →</span>
                    </div>
                    <div class="text-[11px] font-semibold text-slate-700 dark:text-slate-300 truncate">${escapeHtmlSafe(item.assessmentTitle)}</div>
                    <div class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span class="font-bold ${statusCls}">${statusText}</span>
                        <span aria-hidden="true">·</span>
                        <span class="truncate">${escapeHtmlSafe(item.className)} · ${escapeHtmlSafe(item.mapel)}</span>
                    </div>
                </div>
            </button>
        `;
    }).join('');

    if (filtered.length > 60) {
        listEl.innerHTML += `<div class="px-4 py-2.5 text-center text-[11px] text-slate-400 tabular-nums">Menampilkan 60 dari ${filtered.length} antrean. Gunakan filter kelas untuk menyaring lebih spesifik.</div>`;
    }
}

async function openSubmissionNotificationTarget(classId, mapel, assessmentId, studentId = null) {
    closeTeacherNotifPanel();
    toggleMobileSidebar(true);

    const targetClassId = Number(classId);
    const targetAssId = Number(assessmentId);
    const targetStuId = studentId ? Number(studentId) : null;

    // Tandai item siswa ini sudah dilihat di localStorage
    if (targetStuId) {
        const seenSet = getTeacherNotifSeenSet();
        teacherInboxCache.items
            .filter(it => it.assessmentId === targetAssId && it.studentId === targetStuId)
            .forEach(it => seenSet.add(it.key));
        saveTeacherNotifSeenSet(seenSet);
        rebuildTeacherInboxComputedState();
        updateGuruSidebarBadges();
    }

    const activeAmp = getActiveAmpuan();
    const needSwitchWorkspace = Number(activeClassId) !== targetClassId || (mapel && activeAmp?.mapel !== mapel);

    if (needSwitchWorkspace) {
        const targetAmp = ampuanCache.find(a => Number(a.class_id) === targetClassId && (!mapel || a.mapel === mapel))
            || ampuanCache.find(a => Number(a.class_id) === targetClassId);
        if (targetAmp) {
            activeClassId = Number(targetAmp.class_id);
            activeAmpuanId = Number(targetAmp.id);
            const clsSel = document.getElementById('guru-active-class');
            if (clsSel) clsSel.value = String(activeClassId);
            await onGuruClassDropdownChange(true);
        }
    }

    switchGuruTab('nilai');
    if (typeof setScoresTableFilter === 'function') {
        setScoresTableFilter('all', true);
    }

    const sel = document.getElementById('active-assessment');
    if (sel && targetAssId) {
        sel.value = String(targetAssId);
        if (typeof loadAssessmentScores === 'function') loadAssessmentScores();
    }

    if (targetStuId) {
        setTimeout(() => {
            const tr = document.querySelector(`#scores-tbody tr[data-score-stu="${targetStuId}"]`);
            if (tr) {
                tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
                tr.classList.add('bg-blue-50', 'dark:bg-blue-950/60', 'ring-2', 'ring-blue-500/70');
                setTimeout(() => {
                    tr.classList.remove('bg-blue-50', 'dark:bg-blue-950/60', 'ring-2', 'ring-blue-500/70');
                }, 3200);
            }
        }, 120);
    }
}

function updateGuruSidebarBadges() {
    const assIdsSet = new Set(assessmentsCache.map(a => Number(a.id)));
    const activeNeedReviewCount = scoresCache.filter(sc => {
        if (!assIdsSet.has(Number(sc.assessment_id))) return false;
        return Boolean(classifySubmissionActionable(sc));
    }).length;

    const globalActionableCount = teacherInboxCache.loadedAt
        ? teacherInboxCache.items.length
        : activeNeedReviewCount;

    const topBellBadge = document.getElementById('badge-guru-notif-top');
    if (topBellBadge) {
        topBellBadge.innerText = globalActionableCount > 99 ? '99+' : String(globalActionableCount);
        topBellBadge.classList.toggle('hidden', globalActionableCount === 0);
    }

    const nilaiBadge = document.getElementById('badge-guru-nilai');
    if (nilaiBadge) {
        nilaiBadge.innerText = activeNeedReviewCount > 99 ? '99+' : String(activeNeedReviewCount);
        nilaiBadge.classList.toggle('hidden', activeNeedReviewCount === 0);
    }
    const mobileNilaiBadge = document.getElementById('mbadge-guru-nilai');
    if (mobileNilaiBadge) {
        mobileNilaiBadge.innerText = activeNeedReviewCount > 99 ? '99+' : String(activeNeedReviewCount);
        mobileNilaiBadge.classList.toggle('hidden', activeNeedReviewCount === 0);
    }

    if (activeGuruTab === 'pengumuman' && currentUser?.id && activeClassId) {
        localStorage.setItem(`sipantau_guru_last_seen_ann_${currentUser.id}_${activeClassId}`, new Date().toISOString());
    }
    const key = `sipantau_guru_last_seen_ann_${currentUser?.id}_${activeClassId}`;
    const lastSeenIso = localStorage.getItem(key) || '1970-01-01T00:00:00.000Z';
    const unreadComments = announcementCommentsCache.filter(c =>
        c.author_role === 'siswa' && new Date(c.created_at).toISOString() > lastSeenIso
    ).length;

    const annBadge = document.getElementById('badge-guru-pengumuman');
    if (annBadge) {
        annBadge.innerText = unreadComments > 99 ? '99+' : String(unreadComments);
        annBadge.classList.toggle('hidden', unreadComments === 0);
    }
    const chatUnread = window.TaskChatHub ? (window.TaskChatHub.getUnreadSummary()?.total || 0) : 0;
    const mobileMoreDot = document.getElementById('mbadge-guru-more');
    if (mobileMoreDot) {
        mobileMoreDot.classList.toggle('hidden', (unreadComments + chatUnread) === 0);
    }
}

function setupGuruRealtime() {
    if (guruRealtimeChannel || typeof db.channel !== 'function' || !currentUser) return;

    const scheduleRefresh = (toastMsg) => {
        if (toastMsg) showToast(toastMsg, 'info');
        clearTimeout(guruRealtimeRefreshTimer);
        guruRealtimeRefreshTimer = setTimeout(() => {
            if (currentUser && activeClassId) loadWorkspaceData();
        }, 500);
    };

    const scheduleInboxSync = () => {
        clearTimeout(teacherInboxRefreshTimer);
        teacherInboxRefreshTimer = setTimeout(() => {
            loadTeacherSubmissionInbox({ silent: true, notifyNew: false });
        }, 450);
    };

    let channelBuilder = db.channel(`guru-live-${currentUser.id}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'scores' }, (payload) => {
            const row = payload.new;
            if (!row) return;

            const assId = Number(row.assessment_id);
            const activeAss = assessmentsCache.find(a => Number(a.id) === assId);
            const inboxAss = teacherInboxCache.assessments.find(a => Number(a.id) === assId);
            const matchedAss = activeAss || inboxAss;
            if (!matchedAss) return;

            // Update cache inbox di memori secara cepat agar angka Lonceng langsung berubah
            const scIdx = teacherInboxCache.scores.findIndex(s => Number(s.id) === Number(row.id));
            if (scIdx >= 0) teacherInboxCache.scores[scIdx] = { ...teacherInboxCache.scores[scIdx], ...row };
            else teacherInboxCache.scores.push(row);
            rebuildTeacherInboxComputedState();
            updateGuruSidebarBadges();
            renderTeacherNotifPanel();
            if (typeof renderDashboardGradingQueue === 'function') renderDashboardGradingQueue();

            const actionable = classifySubmissionActionable(row);
            const isRecentOwnSave = (Date.now() - (window._lastTeacherScoreSaveAt || 0)) < 3500;
            if (actionable && !isRecentOwnSave) {
                const stu = teacherInboxCache.studentsById.get(Number(row.student_id))
                    || studentsCache.find(s => Number(s.id) === Number(row.student_id));
                const clsName = classesCache.find(c => Number(c.id) === Number(matchedAss.class_id))?.nama_kelas || 'Kelas';
                const stuName = stu?.nama || 'Siswa';
                const msg = `${stuName} (${clsName} · ${matchedAss.mapel || ''}) mengumpulkan "${matchedAss.judul || 'Tugas'}"`;
                showToast(msg, 'info', {
                    actionLabel: 'Lihat',
                    onAction: () => openSubmissionNotificationTarget(matchedAss.class_id, matchedAss.mapel, matchedAss.id, row.student_id)
                });
                maybeTriggerBrowserNotif('Pengumpulan Tugas Baru — PantauBelajar', msg, () => {
                    window.focus();
                    openSubmissionNotificationTarget(matchedAss.class_id, matchedAss.mapel, matchedAss.id, row.student_id);
                });
            }

            if (activeAss) {
                // Jangan menimpa draf lokal guru yang sedang mengetik nilai
                if (typeof hasUnsavedScoresDraft !== 'undefined' && hasUnsavedScoresDraft) {
                    scheduleInboxSync();
                } else {
                    scheduleRefresh(null);
                }
            } else {
                scheduleInboxSync();
            }
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'announcement_comments' }, (payload) => {
            const row = payload.new;
            if (!row || row.author_role !== 'siswa') return;
            const isClassAnnouncement = announcementsCache.some(an => Number(an.id) === Number(row.announcement_id));
            if (isClassAnnouncement) {
                scheduleRefresh(`💬 Komentar baru dari ${row.author_name || 'siswa'} di diskusi kelas!`);
            }
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance_logs' }, (payload) => {
            const row = payload.new || payload.old;
            if (!row) return;
            const activeAmp = getActiveAmpuan();
            if (Number(row.class_id) === Number(activeClassId) && (!row.mapel || row.mapel === activeAmp?.mapel)) {
                scheduleRefresh(payload.eventType === 'INSERT' && row.status === 'H' ? '⚡ Siswa baru saja check-in kehadiran!' : null);
            }
        });

    if (materialReadsTableAvailable) {
        channelBuilder = channelBuilder.on('postgres_changes', { event: '*', schema: 'public', table: 'material_reads' }, (payload) => {
            const row = payload.new || payload.old;
            if (!row) return;
            if (materialsCache.some(m => Number(m.id) === Number(row.material_id))) {
                scheduleRefresh(null);
            }
        });
    }

    if (attendanceSessionsTableAvailable) {
        channelBuilder = channelBuilder.on('postgres_changes', { event: '*', schema: 'public', table: 'attendance_sessions' }, (payload) => {
            const row = payload.new || payload.old;
            if (!row) return;
            if (Number(row.class_id) === Number(activeClassId)) {
                scheduleRefresh(null);
            }
        });
    }

    guruRealtimeChannel = channelBuilder.subscribe();
}

// ==================== HELPER UPLOAD MULTI-FILE GURU KE GOOGLE DRIVE ====================
async function uploadTeacherFilesToDrive(fileList, subFolderLabel, onStatus) {
    const files = [...(fileList || [])];
    if (!files.length) return [];

    if (!currentUser?.gdrive_email) {
        throw new Error('Hubungkan Google Drive Anda terlebih dahulu di menu Pengaturan agar dapat mengunggah lampiran file.');
    }

    const activeAmp = getActiveAmpuan();
    const clsObj = classesCache.find(c => Number(c.id) === Number(activeClassId));
    const className = clsObj?.nama_kelas || 'Kelas';
    const mapelName = activeAmp?.mapel || 'Umum';
    const uploaded = [];

    for (let idx = 0; idx < files.length; idx++) {
        const file = files[idx];
        if (onStatus) onStatus(`⏳ Mengunggah lampiran ${idx + 1} dari ${files.length}: ${file.name}...`);

        const { data: initData, error: initErr } = await db.functions.invoke('gdrive-bridge', {
            body: {
                action: 'init_upload',
                teacher_id: currentUser.id,
                class_name: className,
                mapel: mapelName,
                task_title: subFolderLabel,
                file_name: file.name,
                mime_type: file.type || 'application/octet-stream'
            }
        });

        if (initErr || !initData?.success || !initData?.uploadUrl) {
            throw new Error(initData?.error || initErr?.message || `Gagal menyiapkan Google Drive untuk ${file.name}`);
        }

        const driveRes = await new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('PUT', initData.uploadUrl, true);
            xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
            xhr.onload = () => {
                if (xhr.status >= 200 && xhr.status < 300) {
                    try { resolve(JSON.parse(xhr.responseText)); } catch { resolve({}); }
                } else {
                    reject(new Error(`Google Drive menolak file (HTTP ${xhr.status})`));
                }
            };
            xhr.onerror = () => reject(new Error('Koneksi terputus saat mengunggah file ke Drive.'));
            xhr.send(file);
        });

        const url = driveRes.webViewLink || (driveRes.id ? `https://drive.google.com/file/d/${driveRes.id}/view` : null);
        if (url) uploaded.push({ name: file.name, url });
    }

    return uploaded;
}

// ==================== 4B. MANAJEMEN MATERI PEMBELAJARAN (RICH EDITOR + EDIT) ====================
let editingMaterialId = null;
let editingMaterialExistingFiles = [];
let editingAnnouncementId = null;

function initGuruRichEditors() {
    if (typeof initPantauRichEditor !== 'function') return;

    initPantauRichEditor({
        editorId: 'mat-deskripsi-editor',
        placeholder: 'Tulis ringkasan materi, tujuan pembelajaran, poin penting, atau catatan untuk siswa...',
        onUploadFiles: async (files, onStatus) => {
            const judulVal = document.getElementById('mat-judul')?.value.trim() || 'Materi';
            return await uploadTeacherFilesToDrive(files, `Materi_${judulVal.slice(0, 30)}`, onStatus);
        }
    });

    initPantauRichEditor({
        editorId: 'ann-isi-editor',
        placeholder: 'Tulis pesan pengumuman, informasi jadwal, atau pertanyaan pemantik diskusi kelas...',
        onUploadFiles: async (files, onStatus) => {
            const judulVal = document.getElementById('ann-judul')?.value.trim() || 'Pengumuman';
            return await uploadTeacherFilesToDrive(files, `Pengumuman_${judulVal.slice(0, 30)}`, onStatus);
        }
    });
}

function renderEditingMaterialExistingFiles() {
    const box = document.getElementById('mat-existing-files-box');
    const list = document.getElementById('mat-existing-files-list');
    if (!box || !list) return;

    if (!editingMaterialId || !editingMaterialExistingFiles.length) {
        box.classList.add('hidden');
        list.innerHTML = '';
        return;
    }

    box.classList.remove('hidden');
    list.innerHTML = editingMaterialExistingFiles.map((f, idx) => `
        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[11px] font-bold">
            <a href="${escapeHtmlSafe(f.url)}" target="_blank" rel="noopener noreferrer" class="hover:underline">📄 ${escapeHtmlSafe(f.name)}</a>
            <button type="button" onclick="removeEditingMaterialFile(${idx})" title="Hapus file dari materi" class="ml-0.5 w-4 h-4 rounded-full bg-rose-100 dark:bg-rose-900/70 text-rose-600 dark:text-rose-300 hover:bg-rose-200 inline-flex items-center justify-center text-[10px] font-black">✕</button>
        </span>
    `).join('');
}

function removeEditingMaterialFile(index) {
    editingMaterialExistingFiles.splice(index, 1);
    renderEditingMaterialExistingFiles();
}

function startEditMaterial(id) {
    const mat = materialsCache.find(m => Number(m.id) === Number(id));
    if (!mat) return showToast('Data materi tidak ditemukan.', 'error');

    initGuruRichEditors();
    editingMaterialId = Number(mat.id);
    editingMaterialExistingFiles = parseStudentSubmittedFiles(mat.file_attachments).map(f => ({ name: f.name, url: f.url }));

    const judulEl = document.getElementById('mat-judul');
    const publikEl = document.getElementById('mat-publik');
    const linkEl = document.getElementById('mat-link');
    const fileEl = document.getElementById('mat-files');
    if (judulEl) judulEl.value = mat.judul || '';
    if (publikEl) publikEl.value = mat.tampil_publik ? 'true' : 'false';
    if (linkEl) linkEl.value = mat.link_eksternal || '';
    if (fileEl) fileEl.value = '';

    const editor = getPantauRichEditor('mat-deskripsi-editor');
    if (editor) editor.setHtml(mat.deskripsi || '');

    renderEditingMaterialExistingFiles();

    const titleEl = document.getElementById('mat-form-title');
    const bannerEl = document.getElementById('mat-edit-banner');
    const bannerTxt = document.getElementById('mat-edit-banner-text');
    const submitBtn = document.getElementById('btn-submit-material');
    const cancelBtn = document.getElementById('btn-cancel-edit-mat');
    const cancelTopBtn = document.getElementById('btn-cancel-edit-mat-top');

    if (titleEl) titleEl.innerText = '✏️ Edit Materi Pembelajaran';
    if (bannerEl) bannerEl.classList.remove('hidden');
    if (bannerTxt) bannerTxt.innerText = `✏️ Sedang mengedit materi: "${mat.judul}"`;
    if (submitBtn) submitBtn.innerText = '💾 Simpan Perubahan Materi';
    if (cancelBtn) cancelBtn.classList.remove('hidden');
    if (cancelTopBtn) cancelTopBtn.classList.remove('hidden');

    document.getElementById('mat-form-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    judulEl?.focus();
}

function cancelEditMaterial() {
    editingMaterialId = null;
    editingMaterialExistingFiles = [];
    document.getElementById('form-material')?.reset();
    getPantauRichEditor('mat-deskripsi-editor')?.clear();
    renderEditingMaterialExistingFiles();

    const titleEl = document.getElementById('mat-form-title');
    const bannerEl = document.getElementById('mat-edit-banner');
    const submitBtn = document.getElementById('btn-submit-material');
    const cancelBtn = document.getElementById('btn-cancel-edit-mat');
    const cancelTopBtn = document.getElementById('btn-cancel-edit-mat-top');

    if (titleEl) titleEl.innerText = '📘 Bagikan Materi / Modul Pembelajaran';
    if (bannerEl) bannerEl.classList.add('hidden');
    if (submitBtn) submitBtn.innerText = '📤 Publikasikan Materi';
    if (cancelBtn) cancelBtn.classList.add('hidden');
    if (cancelTopBtn) cancelTopBtn.classList.add('hidden');
}

async function createMaterial(e) {
    e.preventDefault();
    const amp = getActiveAmpuan();
    if (!activeClassId || !amp) return showToast('Pilih kelas dan mata pelajaran terlebih dahulu!', 'error');

    initGuruRichEditors();
    const judul = document.getElementById('mat-judul').value.trim();
    const editor = getPantauRichEditor('mat-deskripsi-editor');
    const deskripsi = editor ? (editor.getHtml() || null) : null;
    const link_eksternal = document.getElementById('mat-link').value.trim() || null;
    const tampil_publik = document.getElementById('mat-publik').value === 'true';
    const fileInput = document.getElementById('mat-files');
    const files = [...(fileInput?.files || [])];

    const btn = document.getElementById('btn-submit-material');
    const statusBox = document.getElementById('mat-upload-status');
    btn.disabled = true;

    try {
        let uploadedFiles = [];
        if (files.length > 0) {
            statusBox.classList.remove('hidden');
            uploadedFiles = await uploadTeacherFilesToDrive(files, `Materi_${judul.slice(0, 30)}`, (msg) => {
                statusBox.innerText = msg;
            });
        }

        if (editingMaterialId) {
            const mergedFiles = [...editingMaterialExistingFiles, ...uploadedFiles];
            const { error } = await db.from('materials').update({
                judul,
                deskripsi,
                link_eksternal,
                file_attachments: mergedFiles.length > 0 ? JSON.stringify(mergedFiles) : null,
                tampil_publik
            }).eq('id', editingMaterialId);

            if (error) throw new Error(error.message);
            cancelEditMaterial();
            showToast('✅ Perubahan materi berhasil disimpan!');
        } else {
            const { error } = await db.from('materials').insert([{
                teacher_id: currentUser.id,
                class_id: activeClassId,
                mapel: amp.mapel,
                periode: activePeriodName || currentDatePeriodName,
                judul,
                deskripsi,
                link_eksternal,
                file_attachments: uploadedFiles.length > 0 ? JSON.stringify(uploadedFiles) : null,
                tampil_publik
            }]);

            if (error) throw new Error(error.message);
            e.target.reset();
            editor?.clear();
            showToast('✅ Materi pembelajaran berhasil dipublikasikan!');
        }

        await loadWorkspaceData();
    } catch (err) {
        showToast('❌ ' + err.message, 'error');
    } finally {
        btn.disabled = false;
        statusBox.classList.add('hidden');
    }
}

function toggleMaterialReadersList(materialId) {
    const id = Number(materialId);
    if (openMaterialReadersIds.has(id)) openMaterialReadersIds.delete(id);
    else openMaterialReadersIds.add(id);
    renderGuruMaterialsTab();
}

function renderGuruMaterialsTab() {
    initGuruRichEditors();
    const container = document.getElementById('guru-materials-list');
    if (!container) return;

    if (!materialsCache.length) {
        container.innerHTML = `<p class="text-xs text-slate-400 italic text-center py-6">Belum ada materi pembelajaran di kelas, mapel, & periode ini.</p>`;
        return;
    }

    const totalStu = studentsCache.length;
    const stuIdSet = new Set(studentsCache.map(s => Number(s.id)));

    const setupNoticeHtml = !materialReadsTableAvailable
        ? `<div class="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-300">
            ℹ️ Pelacakan progres baca siswa lintas perangkat memerlukan tabel <code class="font-mono font-bold">material_reads</code> di Supabase SQL Editor. Saat ini jumlah pembaca ditampilkan 0.
           </div>`
        : '';

    const filteredMaterials = materialsCache.filter(m => {
        if (!globalSearchQuery) return true;
        return String(m.judul || '').toLowerCase().includes(globalSearchQuery)
            || String(m.deskripsi || '').toLowerCase().includes(globalSearchQuery);
    });

    if (!filteredMaterials.length) {
        container.innerHTML = `<p class="text-xs text-slate-400 italic text-center py-6">Tidak ada materi yang cocok dengan kata kunci "${escapeHtmlSafe(globalSearchQuery)}".</p>`;
        return;
    }

    container.innerHTML = setupNoticeHtml + filteredMaterials.map(m => {
        const files = parseStudentSubmittedFiles(m.file_attachments);
        const dateStr = new Date(m.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
        const readsForMat = materialReadsCache.filter(r => Number(r.material_id) === Number(m.id) && stuIdSet.has(Number(r.student_id)));
        const readMap = new Map(readsForMat.map(r => [Number(r.student_id), r]));
        const readCount = readMap.size;
        const pct = totalStu > 0 ? Math.round((readCount / totalStu) * 100) : 0;
        const isExpanded = openMaterialReadersIds.has(Number(m.id));
        const isBeingEdited = Number(editingMaterialId) === Number(m.id);

        const readStudents = studentsCache.filter(s => readMap.has(Number(s.id)));
        const unreadStudents = studentsCache.filter(s => !readMap.has(Number(s.id)));
        const renderedDesc = m.deskripsi ? (typeof renderRichHtmlSafe === 'function' ? renderRichHtmlSafe(m.deskripsi) : escapeHtmlSafe(m.deskripsi)) : '';

        return `
            <div class="p-4 rounded-2xl border ${isBeingEdited ? 'border-amber-400 dark:border-amber-600 ring-2 ring-amber-400/30' : 'border-slate-200 dark:border-slate-700'} bg-slate-50/50 dark:bg-slate-800/50 space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2 flex-wrap">
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${m.tampil_publik ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}">
                            ${m.tampil_publik ? '🌐 Publik di Siswa' : '🔒 Draf Privat'}
                        </span>
                        <span class="text-[11px] text-slate-400">${dateStr}</span>
                    </div>
                    <div class="flex items-center gap-1.5 flex-wrap">
                        <button type="button" onclick="toggleMaterialReadersList(${m.id})" class="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold hover:bg-indigo-100">
                            👁️ Pembaca (${readCount}/${totalStu})
                        </button>
                        <button type="button" onclick="startEditMaterial(${m.id})" class="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-bold hover:bg-amber-100">
                            ✏️ Edit
                        </button>
                        <button type="button" onclick="toggleMaterialVisibility(${m.id}, ${!m.tampil_publik})" class="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold hover:bg-slate-100">
                            ${m.tampil_publik ? 'Sembunyikan' : 'Publikasikan'}
                        </button>
                        <button type="button" onclick="deleteMaterial(${m.id})" class="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 text-xs font-bold">Hapus</button>
                    </div>
                </div>
                <h4 class="font-extrabold text-sm text-slate-900 dark:text-white">${escapeHtmlSafe(m.judul)}</h4>
                ${renderedDesc ? `<div class="rich-content text-xs sm:text-sm text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200/70 dark:border-slate-700 leading-relaxed">${renderedDesc}</div>` : ''}
                <div class="flex flex-wrap gap-1.5 pt-1">
                    ${m.link_eksternal ? `<a href="${escapeHtmlSafe(m.link_eksternal)}" target="_blank" rel="noopener noreferrer" class="px-3 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-extrabold">🔗 Link Referensi ↗</a>` : ''}
                    ${files.map((f, i) => `<a href="${escapeHtmlSafe(f.url)}" target="_blank" rel="noopener noreferrer" class="px-3 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-extrabold">📄 Modul ${i + 1}: ${escapeHtmlSafe(f.name)} ↗</a>`).join('')}
                </div>
                <div class="pt-1.5 space-y-1.5">
                    <div class="flex items-center justify-between text-[11px] font-bold">
                        <span class="text-slate-500 dark:text-slate-400">Progres Baca Siswa</span>
                        <span class="${pct >= 75 ? 'text-emerald-600' : pct >= 40 ? 'text-blue-600' : 'text-amber-600'}">${readCount} dari ${totalStu} siswa (${pct}%)</span>
                    </div>
                    <div class="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                        <div class="h-full bg-indigo-600 transition-all duration-300" style="width: ${pct}%"></div>
                    </div>
                </div>
                ${isExpanded ? `
                    <div class="mt-2 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                        <div class="space-y-1.5">
                            <div class="font-extrabold text-emerald-700 dark:text-emerald-400">✅ Sudah Membaca (${readStudents.length})</div>
                            <div class="flex flex-wrap gap-1.5">
                                ${readStudents.length ? readStudents.map(s => {
                                    const rec = readMap.get(Number(s.id));
                                    const tStr = rec?.read_at ? new Date(rec.read_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : '';
                                    return `<span class="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-bold">${escapeHtmlSafe(s.nama)}${tStr ? ` (${tStr})` : ''}</span>`;
                                }).join('') : `<span class="text-slate-400 italic">Belum ada yang menandai selesai.</span>`}
                            </div>
                        </div>
                        <div class="space-y-1.5">
                            <div class="font-extrabold text-slate-600 dark:text-slate-300">⏳ Belum Membaca (${unreadStudents.length})</div>
                            <div class="flex flex-wrap gap-1.5">
                                ${unreadStudents.length ? unreadStudents.map(s => `<span class="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">${escapeHtmlSafe(s.nama)}</span>`).join('') : `<span class="text-emerald-600 font-bold">Semua siswa sudah membaca! 🎉</span>`}
                            </div>
                        </div>
                    </div>
                ` : ''}
            </div>
        `;
    }).join('');
}

async function toggleMaterialVisibility(id, nextState) {
    await db.from('materials').update({ tampil_publik: nextState }).eq('id', id);
    showToast(nextState ? '🌐 Materi ditampilkan di LMS Siswa' : '🔒 Materi disembunyikan');
    await loadWorkspaceData();
}

async function deleteMaterial(id) {
    const ok = await showAppConfirm('Hapus materi pembelajaran ini secara permanen?', {
        title: 'Hapus Materi',
        confirmText: 'Hapus Materi',
        tone: 'danger'
    });
    if (!ok) return;
    await db.from('materials').delete().eq('id', id);
    if (Number(editingMaterialId) === Number(id)) cancelEditMaterial();
    showToast('Materi dihapus.');
    await loadWorkspaceData();
}

// ==================== 4C. PENGUMUMAN & DISKUSI KELAS (RICH EDITOR + EDIT) ====================
function startEditAnnouncement(id) {
    const an = announcementsCache.find(a => Number(a.id) === Number(id));
    if (!an) return showToast('Data pengumuman tidak ditemukan.', 'error');

    initGuruRichEditors();
    editingAnnouncementId = Number(an.id);

    const judulEl = document.getElementById('ann-judul');
    if (judulEl) judulEl.value = an.judul || '';
    const editor = getPantauRichEditor('ann-isi-editor');
    if (editor) editor.setHtml(an.isi || '');

    const titleEl = document.getElementById('ann-form-title');
    const bannerEl = document.getElementById('ann-edit-banner');
    const bannerTxt = document.getElementById('ann-edit-banner-text');
    const submitBtn = document.getElementById('btn-submit-announcement');
    const cancelBtn = document.getElementById('btn-cancel-edit-ann');
    const cancelTopBtn = document.getElementById('btn-cancel-edit-ann-top');

    if (titleEl) titleEl.innerText = '✏️ Edit Pengumuman & Forum Diskusi';
    if (bannerEl) bannerEl.classList.remove('hidden');
    if (bannerTxt) bannerTxt.innerText = `✏️ Sedang mengedit pengumuman: "${an.judul}"`;
    if (submitBtn) submitBtn.innerText = '💾 Simpan Perubahan';
    if (cancelBtn) cancelBtn.classList.remove('hidden');
    if (cancelTopBtn) cancelTopBtn.classList.remove('hidden');

    document.getElementById('ann-form-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    judulEl?.focus();
}

function cancelEditAnnouncement() {
    editingAnnouncementId = null;
    document.getElementById('form-announcement')?.reset();
    getPantauRichEditor('ann-isi-editor')?.clear();

    const titleEl = document.getElementById('ann-form-title');
    const bannerEl = document.getElementById('ann-edit-banner');
    const submitBtn = document.getElementById('btn-submit-announcement');
    const cancelBtn = document.getElementById('btn-cancel-edit-ann');
    const cancelTopBtn = document.getElementById('btn-cancel-edit-ann-top');

    if (titleEl) titleEl.innerText = '📢 Buat Pengumuman & Forum Diskusi Kelas';
    if (bannerEl) bannerEl.classList.add('hidden');
    if (submitBtn) submitBtn.innerText = '📣 Kirim ke Kelas';
    if (cancelBtn) cancelBtn.classList.add('hidden');
    if (cancelTopBtn) cancelTopBtn.classList.add('hidden');
}

async function createAnnouncement(e) {
    e.preventDefault();
    const amp = getActiveAmpuan();
    if (!activeClassId || !amp) return showToast('Pilih kelas dan mata pelajaran terlebih dahulu!', 'error');

    initGuruRichEditors();
    const judul = document.getElementById('ann-judul').value.trim();
    const editor = getPantauRichEditor('ann-isi-editor');
    const isi = editor ? editor.getHtml() : '';

    if (!isi) {
        editor?.focus();
        return showToast('Isi pengumuman tidak boleh kosong!', 'error');
    }

    const btn = document.getElementById('btn-submit-announcement');
    if (btn) btn.disabled = true;

    try {
        if (editingAnnouncementId) {
            const { error } = await db.from('announcements').update({
                judul,
                isi
            }).eq('id', editingAnnouncementId);

            if (error) throw new Error('Gagal memperbarui pengumuman: ' + error.message);
            cancelEditAnnouncement();
            showToast('✅ Pengumuman berhasil diperbarui!');
        } else {
            const { error } = await db.from('announcements').insert([{
                teacher_id: currentUser.id,
                class_id: activeClassId,
                mapel: amp.mapel,
                periode: activePeriodName || currentDatePeriodName,
                judul,
                isi
            }]);

            if (error) throw new Error('Gagal mengirim pengumuman: ' + error.message);
            e.target.reset();
            editor?.clear();
            showToast('📣 Pengumuman berhasil dikirim ke kelas!');
        }
        await loadWorkspaceData();
    } catch (err) {
        showToast('❌ ' + err.message, 'error');
    } finally {
        if (btn) btn.disabled = false;
    }
}

function renderGuruAnnouncementsTab() {
    initGuruRichEditors();
    const container = document.getElementById('guru-announcements-list');
    if (!container) return;

    if (!announcementsCache.length) {
        container.innerHTML = `<div class="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-400 italic">Belum ada pengumuman atau forum diskusi pada kelas, mapel, & periode ini.</div>`;
        return;
    }

    const filteredAnns = announcementsCache.filter(an => {
        if (!globalSearchQuery) return true;
        return String(an.judul || '').toLowerCase().includes(globalSearchQuery)
            || String(an.isi || '').toLowerCase().includes(globalSearchQuery);
    });

    if (!filteredAnns.length) {
        container.innerHTML = `<div class="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-400 italic">Tidak ada pengumuman yang cocok dengan kata kunci "${escapeHtmlSafe(globalSearchQuery)}".</div>`;
        return;
    }

    container.innerHTML = filteredAnns.map(an => {
        const comments = announcementCommentsCache.filter(c => Number(c.announcement_id) === Number(an.id));
        const dateStr = new Date(an.created_at).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        const isBeingEdited = Number(editingAnnouncementId) === Number(an.id);
        const renderedBody = typeof renderRichHtmlSafe === 'function' ? renderRichHtmlSafe(an.isi) : escapeHtmlSafe(an.isi);

        return `
            <div class="bg-white dark:bg-slate-900 p-5 rounded-2xl border ${isBeingEdited ? 'border-amber-400 dark:border-amber-600 ring-2 ring-amber-400/30' : 'border-slate-200 dark:border-slate-800'} shadow-sm space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="text-[11px] text-slate-400 font-bold">Diposting: ${dateStr}</span>
                    <div class="flex items-center gap-1.5">
                        <button type="button" onclick="startEditAnnouncement(${an.id})" class="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-bold hover:bg-amber-100">✏️ Edit</button>
                        <button type="button" onclick="deleteAnnouncement(${an.id})" class="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 text-xs font-bold">🗑️ Hapus</button>
                    </div>
                </div>
                <h4 class="font-extrabold text-base text-slate-900 dark:text-white">${escapeHtmlSafe(an.judul)}</h4>
                <div class="rich-content text-xs sm:text-sm text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 leading-relaxed">${renderedBody}</div>

                <div class="pt-2 space-y-2">
                    <span class="text-[11px] font-extrabold text-slate-500">💬 Balasan & Diskusi (${comments.length})</span>
                    <div class="space-y-1.5 max-h-48 overflow-y-auto">
                        ${comments.map(c => `
                            <div class="p-2.5 rounded-xl text-xs ${c.author_role === 'guru' ? 'bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800' : 'bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700'}">
                                <div class="flex justify-between">
                                    <b class="${c.author_role === 'guru' ? 'text-blue-800 dark:text-blue-300' : 'text-slate-800 dark:text-slate-200'}">${escapeHtmlSafe(c.author_name)} ${c.author_role === 'guru' ? '(Guru)' : ''}</b>
                                    <span class="text-[10px] text-slate-400">${new Date(c.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</span>
                                </div>
                                <p class="text-slate-700 dark:text-slate-300 mt-0.5">${escapeHtmlSafe(c.komentar)}</p>
                            </div>
                        `).join('')}
                    </div>
                    <form onsubmit="postTeacherComment(event, ${an.id})" class="flex gap-2 pt-1">
                        <input type="text" id="tch-comment-inp-${an.id}" required placeholder="Tulis balasan guru..." class="w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl px-3 py-2 text-xs">
                        <button type="submit" class="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-extrabold shrink-0">Balas</button>
                    </form>
                </div>
            </div>
        `;
    }).join('');
}

async function postTeacherComment(e, announcementId) {
    e.preventDefault();
    const inp = document.getElementById(`tch-comment-inp-${announcementId}`);
    const text = inp?.value.trim();
    if (!text) return;

    await db.from('announcement_comments').insert([{
        announcement_id: announcementId,
        author_name: currentUser.nama_lengkap || 'Guru',
        author_role: 'guru',
        komentar: text
    }]);
    inp.value = '';
    await loadWorkspaceData();
}

async function deleteAnnouncement(id) {
    const ok = await showAppConfirm('Hapus pengumuman ini beserta seluruh balasan diskusinya?', {
        title: 'Hapus Pengumuman',
        confirmText: 'Hapus',
        tone: 'danger'
    });
    if (!ok) return;
    await db.from('announcements').delete().eq('id', id);
    if (Number(editingAnnouncementId) === Number(id)) cancelEditAnnouncement();
    showToast('Pengumuman dihapus.');
    await loadWorkspaceData();
}
