// ============================================================================
// FILE: config.js
// Pusat Konfigurasi Supabase & Utilitas Umum
// ============================================================================

const SUPABASE_URL = 'https://hypajvsnlalytainfjjn.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh5cGFqdnNubGFseXRhaW5mampuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI3MjkyMzcsImV4cCI6MjEwODMwNTIzN30.iwGl4NxMeo_O5QCoeik7NlI__FBpFdPrLBaaQPmrY6Q';

// Inisialisasi Klien Supabase
const db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Fungsi Notifikasi Toast Modern (mendukung aksi cepat opsional)
function showToast(message, type = 'success', options = {}) {
    const toast = document.getElementById('toast');
    if (!toast) return;

    const toneClasses = {
        success: 'bg-slate-900 border-emerald-500/50 text-white',
        error: 'bg-rose-950 border-rose-500/60 text-rose-100',
        info: 'bg-slate-900 border-blue-500/50 text-slate-100'
    };

    const hasAction = Boolean(options && options.actionLabel && typeof options.onAction === 'function');
    toast.className = `fixed bottom-20 sm:bottom-6 right-3 sm:right-6 left-3 sm:left-auto max-w-md px-4 py-3 rounded-2xl shadow-2xl border text-xs sm:text-sm font-medium z-[120] transition-all duration-200 flex items-center justify-between gap-3 ${toneClasses[type] || toneClasses.success}`;
    toast.innerHTML = '';

    const leftWrap = document.createElement('div');
    leftWrap.className = 'flex items-center gap-2.5 min-w-0';

    const iconSpan = document.createElement('span');
    iconSpan.className = 'shrink-0';
    iconSpan.textContent = type === 'error' ? '⚠️' : (type === 'info' ? '🔔' : '✅');

    const msgSpan = document.createElement('span');
    msgSpan.className = 'leading-snug break-words';
    msgSpan.textContent = String(message ?? '');

    leftWrap.appendChild(iconSpan);
    leftWrap.appendChild(msgSpan);
    toast.appendChild(leftWrap);

    if (hasAction) {
        const actionBtn = document.createElement('button');
        actionBtn.type = 'button';
        actionBtn.className = 'px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-extrabold whitespace-nowrap shrink-0 transition';
        actionBtn.textContent = options.actionLabel;
        actionBtn.addEventListener('click', () => {
            clearTimeout(window.toastTimer);
            toast.classList.add('hidden');
            options.onAction();
        });
        toast.appendChild(actionBtn);
    }

    toast.classList.remove('hidden');

    const duration = Number(options?.duration) || (hasAction ? 6500 : 3500);
    clearTimeout(window.toastTimer);
    window.toastTimer = setTimeout(() => {
        toast.classList.add('hidden');
    }, duration);
}

// Helper untuk membuat inisial nama pada Avatar Profil
function getInitials(name) {
    if (!name) return 'S';
    const parts = name.trim().split(' ');
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
