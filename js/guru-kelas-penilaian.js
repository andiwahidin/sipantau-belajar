// PantauBelajar — Modul 3: Manajemen Kelas, Presensi QR, Tugas, Kuis & Rekapitulasi
// ==================== 6. MANAJEMEN KELAS & SISWA ====================
async function createClass(e) {
    e.preventDefault();
    const nama_kelas = document.getElementById('new-class-name').value.trim();
    const { data, error } = await db.from('classes').insert([{ nama_kelas }]).select().single();
    if (error) return showToast('Gagal membuat kelas: ' + error.message, 'error');
    e.target.reset();
    await loadAllClasses();
    showToast(`✅ Kelas "${nama_kelas}" berhasil dibuat!`);
    if (adminMode === 'students') { activeClassId = data.id; await loadWorkspaceData(); }
}

async function addStudentManual(e) {
    e.preventDefault();
    if (isSharedClassLocked) return showToast('🔒 Kelas bersama terkunci. Hubungi Admin untuk menambah siswa.', 'error');
    if (!activeClassId) return showToast('Pilih kelas terlebih dahulu!', 'error');
    const nisn = document.getElementById('stu-nisn').value.trim();
    const nama = document.getElementById('stu-nama').value.trim();
    const { error } = await db.from('students').insert([{ class_id: activeClassId, nisn, nama, password: nisn }]);
    if (error) return showToast('Gagal menambah siswa: ' + error.message, 'error');
    e.target.reset();
    showToast('✅ Siswa ditambahkan (Password default: NISN)');
    await loadWorkspaceData();
}

async function downloadTemplateSiswa() {
    if (!(await ensureXlsxLoaded())) return;
    const ws = XLSX.utils.aoa_to_sheet([['NISN', 'Nama Lengkap'], ['0081234561', 'Andi Pratama'], ['0081234562', 'Siti Rahmawati']]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template_Siswa');
    XLSX.writeFile(wb, 'Template_Import_Siswa.xlsx');
}

async function importStudentsExcel() {
    if (isSharedClassLocked) return showToast('🔒 Kelas bersama terkunci. Hubungi Admin untuk mengimpor siswa.', 'error');
    if (!activeClassId) return showToast('Pilih kelas terlebih dahulu!', 'error');
    const fileInput = document.getElementById('excel-students');
    const file = fileInput?.files?.[0];
    if (!file) return showToast('Pilih file Excel (.xlsx) terlebih dahulu!', 'error');
    if (!(await ensureXlsxLoaded())) return;

    const reader = new FileReader();
    reader.onload = async (ev) => {
        const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array' });
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
        const payload = rows.map(r => {
            const nisnVal = String(r['NISN'] || r['nisn'] || '').trim();
            return { class_id: activeClassId, nisn: nisnVal, nama: String(r['Nama Lengkap'] || r['Nama'] || r['nama'] || '').trim(), password: nisnVal };
        }).filter(x => x.nama);

        if (!payload.length) return showToast('Data siswa kosong di file Excel!', 'error');
        const { error } = await db.from('students').insert(payload);
        if (error) return showToast('Gagal import: ' + error.message, 'error');
        fileInput.value = '';
        showToast(`✅ ${payload.length} siswa berhasil diimpor!`);
        await loadWorkspaceData();
    };
    reader.readAsArrayBuffer(file);
}

function renderStudentsTable() {
    const tbody = document.getElementById('stu-tbody');
    if (!tbody) return;
    document.getElementById('stu-count-badge').innerText = `${studentsCache.length} Siswa`;

    const isAdmin = currentUser?.role === 'admin';
    const filtered = studentsCache.filter(s =>
        !globalSearchQuery || s.nama.toLowerCase().includes(globalSearchQuery) || String(s.nisn).includes(globalSearchQuery)
    );

    tbody.innerHTML = filtered.map((s, idx) => `
        <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/50">
            ${isSharedClassLocked ? '' : `<td class="p-3 text-center"><input type="checkbox" ${selectedStudentIds.has(s.id) ? 'checked' : ''} onchange="toggleSingleStudentSelect(${s.id}, this.checked)" class="w-4 h-4 accent-blue-600"></td>`}
            <td class="p-3 text-center text-slate-400">${idx + 1}</td>
            <td class="p-3 font-mono text-xs">${s.nisn}</td>
            <td class="p-3 font-bold text-slate-900 dark:text-white">${s.nama}</td>
            <td class="p-3 text-center space-x-1">
                ${isSharedClassLocked
                    ? `<span class="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 text-[11px] font-bold">🔒 Terkunci</span>`
                    : `<button onclick="openEditStudentModal(${s.id})" class="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-bold">Edit</button>
                       ${isAdmin ? `<button onclick="resetStudentPasswordToNISN(${s.id}, '${s.nisn}', '${s.nama.replace(/'/g, "\\'")}')" class="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-xs font-bold">Reset PW</button>` : ''}
                       <button onclick="initiateSingleStudentDelete(${s.id})" class="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 text-xs font-bold">Hapus</button>`
                }
            </td>
        </tr>
    `).join('');
    updateBulkDeleteButtons();
}

function toggleSingleStudentSelect(id, checked) {
    if (checked) selectedStudentIds.add(id); else selectedStudentIds.delete(id);
    updateBulkDeleteButtons();
}
function toggleSelectAllStudents(checked) {
    selectedStudentIds.clear();
    if (checked) studentsCache.forEach(s => selectedStudentIds.add(s.id));
    renderStudentsTable();
}
function updateBulkDeleteButtons() {
    const cnt = selectedStudentIds.size;
    if (document.getElementById('selected-students-badge')) document.getElementById('selected-students-badge').innerText = `${cnt} dipilih`;
    if (document.getElementById('btn-selected-count')) document.getElementById('btn-selected-count').innerText = cnt;
    if (document.getElementById('btn-bulk-promote')) document.getElementById('btn-bulk-promote').disabled = studentsCache.length === 0 || isSharedClassLocked;
    if (document.getElementById('btn-bulk-delete-selected')) document.getElementById('btn-bulk-delete-selected').disabled = cnt === 0;
    if (document.getElementById('btn-bulk-delete-all')) document.getElementById('btn-bulk-delete-all').disabled = studentsCache.length === 0;
}

function openBulkPromoteModal() {
    if (isSharedClassLocked) return showToast('🔒 Kelas bersama terkunci. Hubungi Admin untuk memindahkan siswa.', 'error');
    if (!studentsCache.length) return showToast('Belum ada siswa di kelas ini.', 'error');

    const scopeSel = document.getElementById('promote-scope');
    if (scopeSel) {
        scopeSel.innerHTML = `
            <option value="selected" ${selectedStudentIds.size === 0 ? 'disabled' : ''}>Siswa Terpilih (${selectedStudentIds.size} siswa)</option>
            <option value="all">Seluruh Siswa di Kelas Aktif (${studentsCache.length} siswa)</option>
        `;
        scopeSel.value = selectedStudentIds.size > 0 ? 'selected' : 'all';
    }

    const targetSel = document.getElementById('promote-target-class');
    const otherClasses = classesCache.filter(c => Number(c.id) !== Number(activeClassId));
    if (targetSel) {
        targetSel.innerHTML = otherClasses.map(c => `<option value="${c.id}">${c.nama_kelas}</option>`).join('') +
            `<option value="__NEW__">+ Buat Kelas Tujuan Baru...</option>`;
        if (!otherClasses.length) targetSel.value = '__NEW__';
    }
    onPromoteTargetClassChange();
    document.getElementById('modal-bulk-promote').classList.remove('hidden');
}

function closeBulkPromoteModal() {
    document.getElementById('modal-bulk-promote').classList.add('hidden');
}

function onPromoteTargetClassChange() {
    const val = document.getElementById('promote-target-class')?.value;
    const wrap = document.getElementById('promote-new-class-wrap');
    const inp = document.getElementById('promote-new-class-name');
    const isNew = val === '__NEW__';
    if (wrap) wrap.classList.toggle('hidden', !isNew);
    if (inp) {
        inp.required = isNew;
        if (!isNew) inp.value = '';
    }
}

async function executeBulkPromote(e) {
    e.preventDefault();
    if (isSharedClassLocked) return showToast('🔒 Kelas bersama terkunci.', 'error');

    const scope = document.getElementById('promote-scope').value;
    const targetIds = scope === 'selected' ? [...selectedStudentIds] : studentsCache.map(s => s.id);
    if (!targetIds.length) return showToast('Pilih minimal 1 siswa untuk dipindahkan!', 'error');

    const btn = document.getElementById('btn-execute-promote');
    if (btn) btn.disabled = true;

    try {
        let targetClassId = document.getElementById('promote-target-class').value;
        let targetClassName = '';

        if (targetClassId === '__NEW__') {
            const newName = document.getElementById('promote-new-class-name').value.trim();
            if (!newName) throw new Error('Masukkan nama kelas tujuan baru!');
            const { data: createdCls, error: clsErr } = await db.from('classes').insert([{ nama_kelas: newName }]).select().single();
            if (clsErr) throw new Error(clsErr.message);
            targetClassId = createdCls.id;
            targetClassName = createdCls.nama_kelas;
        } else {
            targetClassId = Number(targetClassId);
            targetClassName = classesCache.find(c => Number(c.id) === targetClassId)?.nama_kelas || 'Kelas Tujuan';
        }

        const { error: updErr } = await db.from('students').update({ class_id: targetClassId }).in('id', targetIds);
        if (updErr) throw new Error(updErr.message);

        selectedStudentIds.clear();
        closeBulkPromoteModal();
        showToast(`🚀 ${targetIds.length} siswa berhasil dipindahkan ke ${targetClassName}!`);
        await loadAllClasses();
        await loadWorkspaceData();
    } catch (err) {
        showToast('❌ Gagal memindahkan siswa: ' + err.message, 'error');
    } finally {
        if (btn) btn.disabled = false;
    }
}

function openEditStudentModal(id) {
    if (isSharedClassLocked) return showToast('🔒 Kelas bersama terkunci.', 'error');
    const s = studentsCache.find(x => x.id === id);
    if (!s) return;
    document.getElementById('edit-stu-id').value = s.id;
    document.getElementById('edit-stu-nisn').value = s.nisn;
    document.getElementById('edit-stu-nama').value = s.nama;
    document.getElementById('edit-stu-kelas').innerHTML = classesCache.map(c => `<option value="${c.id}" ${c.id === s.class_id ? 'selected' : ''}>${c.nama_kelas}</option>`).join('');
    document.getElementById('modal-edit-student').classList.remove('hidden');
}
function closeEditStudentModal() { document.getElementById('modal-edit-student').classList.add('hidden'); }

async function handleUpdateStudent(e) {
    e.preventDefault();
    if (isSharedClassLocked) return;
    const id = Number(document.getElementById('edit-stu-id').value);
    const nisn = document.getElementById('edit-stu-nisn').value.trim();
    const nama = document.getElementById('edit-stu-nama').value.trim();
    const class_id = Number(document.getElementById('edit-stu-kelas').value);
    await db.from('students').update({ nisn, nama, class_id }).eq('id', id);
    closeEditStudentModal();
    showToast('✅ Data siswa diperbarui');
    await loadWorkspaceData();
}

function initiateSingleStudentDelete(id) { if (!isSharedClassLocked) { deleteTargetIds = [id]; openDeleteConfirmModal(); } }
function initiateBulkDeleteSelected() { if (!isSharedClassLocked) { deleteTargetIds = [...selectedStudentIds]; openDeleteConfirmModal(); } }
function initiateDeleteAllInClass() { if (!isSharedClassLocked) { deleteTargetIds = studentsCache.map(s => s.id); openDeleteConfirmModal(); } }

function openDeleteConfirmModal() {
    if (!deleteTargetIds.length) return;
    document.getElementById('del-step-1').classList.remove('hidden');
    document.getElementById('del-step-2').classList.add('hidden');
    document.getElementById('del-final-check').checked = false;
    document.getElementById('btn-execute-delete').disabled = true;
    const names = studentsCache.filter(s => deleteTargetIds.includes(s.id)).map(s => `• ${s.nisn} - ${s.nama}`);
    document.getElementById('del-step1-desc').innerText = `Anda akan menghapus ${names.length} data siswa berikut:`;
    document.getElementById('del-names-preview').innerHTML = names.join('<br>');
    document.getElementById('modal-delete-confirm').classList.remove('hidden');
}
function closeDeleteConfirmModal() { document.getElementById('modal-delete-confirm').classList.add('hidden'); }
function proceedToDeleteStep2() {
    document.getElementById('del-step-1').classList.add('hidden');
    document.getElementById('del-step-2').classList.remove('hidden');
    document.getElementById('del-step2-desc').innerText = `Total ${deleteTargetIds.length} siswa beserta nilai & presensinya akan dihapus.`;
}
function toggleFinalDeleteButton() { document.getElementById('btn-execute-delete').disabled = !document.getElementById('del-final-check').checked; }
async function executeConfirmedStudentDelete() {
    if (isSharedClassLocked) return;
    await db.from('students').delete().in('id', deleteTargetIds);
    selectedStudentIds.clear();
    closeDeleteConfirmModal();
    showToast(`🗑️ ${deleteTargetIds.length} siswa telah dihapus.`);
    await loadWorkspaceData();
}

// ==================== 7. KEHADIRAN & PRESENSI ====================
function generateAttendanceToken(len = 6) {
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < len; i++) {
        out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
}

function getActiveGuruSession() {
    const now = Date.now();
    return attendanceSessionsCache.find(s => s.is_active === true && new Date(s.expires_at).getTime() > now) || null;
}

function formatCountdownMs(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function copyGuruCheckinText(text, label) {
    if (!text) return;
    navigator.clipboard.writeText(text)
        .then(() => showToast(`✅ ${label} disalin ke clipboard!`))
        .catch(() => showToast(`Salin manual: ${text}`, 'info'));
}

async function startGuruQrSession() {
    const amp = getActiveAmpuan();
    if (!activeClassId || !amp) return showToast('Pilih kelas dan mata pelajaran terlebih dahulu!', 'error');

    const dateInp = document.getElementById('abs-date-picker');
    let dateVal = dateInp?.value;
    if (!dateVal) {
        const now = new Date();
        dateVal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        if (dateInp) dateInp.value = dateVal;
    }

    const durationMins = Math.max(1, Number(document.getElementById('qr-session-duration')?.value || 10));
    const targetPeriod = activePeriodName || currentDatePeriodName;
    const token = generateAttendanceToken(6);
    const expiresAt = new Date(Date.now() + durationMins * 60000).toISOString();

    const deactRes = await db.from('attendance_sessions')
        .update({ is_active: false })
        .eq('class_id', activeClassId)
        .eq('mapel', amp.mapel)
        .eq('is_active', true);

    if (deactRes.error && /attendance_sessions|does not exist|schema cache/i.test(deactRes.error.message || '')) {
        attendanceSessionsTableAvailable = false;
        renderGuruQrSessionPanel();
        return showToast('⚠️ Tabel attendance_sessions belum dibuat di Supabase SQL Editor.', 'error');
    }

    const { data, error } = await db.from('attendance_sessions')
        .insert([{
            teacher_id: currentUser.id,
            class_id: activeClassId,
            mapel: amp.mapel,
            periode: targetPeriod,
            tanggal: dateVal,
            token,
            expires_at: expiresAt,
            is_active: true
        }])
        .select('*');

    if (error) {
        if (/attendance_sessions|does not exist|schema cache/i.test(error.message || '')) {
            attendanceSessionsTableAvailable = false;
            renderGuruQrSessionPanel();
            return showToast('⚠️ Tabel attendance_sessions belum dibuat di Supabase SQL Editor.', 'error');
        }
        return showToast('❌ Gagal membuka sesi QR: ' + error.message, 'error');
    }

    attendanceSessionsTableAvailable = true;
    attendanceSessionsCache = data || [];
    showToast(`⚡ Sesi Presensi Token ${token} dibuka (${durationMins} menit)!`);
    renderGuruQrSessionPanel();
    loadDailyAttendanceForDate();
}

async function closeGuruQrSession(sessionId) {
    if (!sessionId) return;
    const { error } = await db.from('attendance_sessions').update({ is_active: false }).eq('id', sessionId);
    if (error) return showToast('Gagal menutup sesi: ' + error.message, 'error');
    attendanceSessionsCache = [];
    if (guruQrCountdownTimer) {
        clearInterval(guruQrCountdownTimer);
        guruQrCountdownTimer = null;
    }
    showToast('🔒 Sesi Presensi QR / Token ditutup.');
    renderGuruQrSessionPanel();
}

function renderGuruQrSessionPanel() {
    const panel = document.getElementById('guru-qr-session-panel');
    if (!panel) return;

    if (guruQrCountdownTimer) {
        clearInterval(guruQrCountdownTimer);
        guruQrCountdownTimer = null;
    }

    if (!attendanceSessionsTableAvailable) {
        panel.classList.remove('hidden');
        panel.innerHTML = `
            <div class="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
                ℹ️ Fitur <b>Presensi Cepat QR / Token Sesi</b> membutuhkan tabel <code class="font-mono font-bold">attendance_sessions</code> di Supabase. Jalankan skrip SQL Tahap 4 di Supabase SQL Editor untuk mengaktifkannya.
            </div>
        `;
        return;
    }

    const sess = getActiveGuruSession();
    if (!sess) {
        panel.classList.add('hidden');
        panel.innerHTML = '';
        return;
    }

    const baseUrl = window.location.origin + window.location.pathname.replace(/[^/]*$/, 'siswa.html');
    const checkinUrl = `${baseUrl}?checkin=${encodeURIComponent(sess.token)}`;
    const stuIdSet = new Set(studentsCache.map(s => Number(s.id)));
    const checkedLogs = attLogsCache.filter(l =>
        l.tanggal === sess.tanggal && l.status === 'H' && stuIdSet.has(Number(l.student_id))
    );
    const checkedUniqueIds = new Set(checkedLogs.map(l => Number(l.student_id)));
    const totalStu = studentsCache.length;
    const checkedCount = checkedUniqueIds.size;
    const pct = totalStu > 0 ? Math.round((checkedCount / totalStu) * 100) : 0;

    panel.classList.remove('hidden');
    panel.innerHTML = `
        <div class="p-4 rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/30 flex flex-col md:flex-row items-center gap-4">
            <div class="shrink-0 flex flex-col items-center gap-1.5">
                <div id="guru-qr-code-box" class="bg-white p-2.5 rounded-xl border border-slate-200 shadow-sm min-w-[132px] min-h-[132px] flex items-center justify-center"></div>
                <span class="text-[10px] font-bold text-slate-500 dark:text-slate-400">Scan QR via Kamera HP</span>
            </div>
            <div class="flex-1 w-full min-w-0 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2 flex-wrap">
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-700 animate-pulse">🟢 Sesi Aktif</span>
                        <span class="text-xs font-bold text-slate-600 dark:text-slate-300">Tanggal: ${escapeHtmlSafe(sess.tanggal)}</span>
                    </div>
                    <div class="px-3 py-1 rounded-xl bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-extrabold font-mono">
                        ⏳ <span id="guru-qr-countdown">--:--</span>
                    </div>
                </div>

                <div class="flex flex-wrap items-center gap-3">
                    <div class="px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border-2 border-dashed border-indigo-300 dark:border-indigo-700">
                        <span class="text-[10px] font-bold uppercase text-slate-400 block">Kode Token Sesi</span>
                        <span class="text-2xl sm:text-3xl font-black tracking-[0.2em] font-mono text-indigo-700 dark:text-indigo-300">${escapeHtmlSafe(sess.token)}</span>
                    </div>
                    <div class="flex flex-wrap gap-2">
                        <button type="button" onclick="copyGuruCheckinText('${escapeHtmlSafe(sess.token)}', 'Token presensi')" class="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold hover:bg-slate-50">
                            📋 Salin Token
                        </button>
                        <button type="button" onclick="copyGuruCheckinText('${escapeHtmlSafe(checkinUrl)}', 'Link QR check-in')" class="px-3 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-xs font-bold hover:bg-blue-100">
                            🔗 Salin Link Check-in
                        </button>
                        <button type="button" onclick="closeGuruQrSession(${sess.id})" class="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900 text-xs font-extrabold hover:bg-rose-100">
                            🔒 Tutup Sesi
                        </button>
                    </div>
                </div>

                <div class="space-y-1">
                    <div class="flex items-center justify-between text-xs font-bold">
                        <span class="text-slate-600 dark:text-slate-300">Check-in Hadir Tercatat (${escapeHtmlSafe(sess.tanggal)})</span>
                        <span class="text-emerald-700 dark:text-emerald-400">${checkedCount} / ${totalStu} Siswa (${pct}%)</span>
                    </div>
                    <div class="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                        <div class="h-full bg-emerald-500 transition-all duration-300" style="width: ${pct}%"></div>
                    </div>
                </div>
            </div>
        </div>
    `;

    const qrBox = document.getElementById('guru-qr-code-box');
    if (qrBox) {
        const renderQrIntoBox = () => {
            const currentBox = document.getElementById('guru-qr-code-box');
            if (!currentBox) return;
            currentBox.innerHTML = '';
            new QRCode(currentBox, {
                text: checkinUrl,
                width: 124,
                height: 124,
                colorDark: '#0f172a',
                colorLight: '#ffffff',
                correctLevel: QRCode.CorrectLevel.M
            });
        };
        if (typeof QRCode !== 'undefined') {
            renderQrIntoBox();
        } else {
            qrBox.innerHTML = `<div class="text-center p-2"><span class="text-[10px] font-bold text-slate-400 block">MEMUAT QR...</span><span class="font-mono font-black text-base text-indigo-700">${escapeHtmlSafe(sess.token)}</span></div>`;
            ensureQrCodeLoaded().then((loaded) => {
                if (loaded) renderQrIntoBox();
                else {
                    const currentBox = document.getElementById('guru-qr-code-box');
                    if (currentBox) currentBox.innerHTML = `<div class="text-center p-2"><span class="text-[10px] font-bold text-slate-400 block">TOKEN</span><span class="font-mono font-black text-lg text-indigo-700">${escapeHtmlSafe(sess.token)}</span></div>`;
                }
            });
        }
    }

    const updateTick = () => {
        const el = document.getElementById('guru-qr-countdown');
        if (!el) return;
        const diff = new Date(sess.expires_at).getTime() - Date.now();
        if (diff <= 0) {
            el.innerText = '00:00 (Berakhir)';
            clearInterval(guruQrCountdownTimer);
            guruQrCountdownTimer = null;
            setTimeout(() => renderGuruQrSessionPanel(), 1200);
            return;
        }
        el.innerText = formatCountdownMs(diff);
    };
    updateTick();
    guruQrCountdownTimer = setInterval(updateTick, 1000);
}

function loadRecordedDates() {
    const dates = [...new Set(attLogsCache.map(l => l.tanggal))].sort().reverse();
    const sel = document.getElementById('abs-recorded-dates');
    const chips = document.getElementById('abs-date-chips');
    if (sel) sel.innerHTML = `<option value="">-- Riwayat Tanggal (${dates.length}) --</option>` + dates.map(d => `<option value="${d}">${d}</option>`).join('');
    if (chips) {
        chips.innerHTML = dates.length
            ? dates.map(d => `<button type="button" onclick="selectRecordedDate('${d}')" class="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 text-blue-700 dark:text-blue-300 text-[11px] font-bold border border-blue-200 dark:border-blue-800">${d}</button>`).join('')
            : `<span class="text-xs text-slate-400 italic">Belum ada pertemuan tercatat pada periode ini.</span>`;
    }
}

function selectRecordedDate(dateStr) {
    if (!dateStr) return;
    document.getElementById('abs-date-picker').value = dateStr;
    loadDailyAttendanceForDate();
}

// ==================== MESIN SIMPAN CEPAT (BATCH/PARALEL) & CADANGAN DRAF LOKAL ====================
let isSavingScores = false;
let isSavingDailyAtt = false;
let isSavingManualAtt = false;

let hasUnsavedScoresDraft = false;
let hasUnsavedDailyAttDraft = false;
let hasUnsavedManualAttDraft = false;

let scoresDraftDebounceTimer = null;
let dailyAttDraftDebounceTimer = null;
let manualAttDraftDebounceTimer = null;

function formatShortSaveClock(ts) {
    try {
        return new Date(ts || Date.now()).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    } catch {
        return '';
    }
}

function isTransientNetworkError(err) {
    const msg = String(err?.message || err || '').toLowerCase();
    return /failed to fetch|network|timeout|aborted|502|503|504|gateway|econnreset|load failed/i.test(msg);
}

async function runWithSingleRetry(taskFn) {
    try {
        return await taskFn();
    } catch (err) {
        if (isTransientNetworkError(err)) {
            await new Promise(r => setTimeout(r, 450));
            return await taskFn();
        }
        throw err;
    }
}

async function runInParallelChunks(items, chunkSize, workerFn) {
    const results = [];
    for (let i = 0; i < items.length; i += chunkSize) {
        const chunk = items.slice(i, i + chunkSize);
        const settled = await Promise.all(chunk.map(item => runWithSingleRetry(() => workerFn(item))));
        results.push(...settled);
    }
    return results;
}

function readLocalDraftSafe(key) {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return null;
        // Kedaluwarsa otomatis 7 hari agar penyimpanan browser tetap bersih
        if (parsed.savedAt && (Date.now() - Number(parsed.savedAt)) > 7 * 24 * 3600 * 1000) {
            localStorage.removeItem(key);
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

function writeLocalDraftSafe(key, data) {
    try {
        localStorage.setItem(key, JSON.stringify({ ...data, savedAt: Date.now() }));
    } catch {
        // Abaikan jika kuota localStorage penuh
    }
}

function clearLocalDraftSafe(key) {
    try {
        localStorage.removeItem(key);
    } catch {}
}

function getScoresDraftKey(assId) {
    return `pb_draft_scores_v1_${activeClassId || 0}_${assId || 0}`;
}

function getDailyAttDraftKey(dateVal) {
    const amp = getActiveAmpuan();
    const mapelSlug = String(amp?.mapel || 'mapel').trim().toLowerCase();
    return `pb_draft_att_v1_${activeClassId || 0}_${mapelSlug}_${dateVal || ''}`;
}

function getManualAttDraftKey() {
    const amp = getActiveAmpuan();
    const mapelSlug = String(amp?.mapel || 'mapel').trim().toLowerCase();
    const periodSlug = String(activePeriodName || currentDatePeriodName || '').trim().toLowerCase();
    return `pb_draft_att_manual_v1_${activeClassId || 0}_${mapelSlug}_${periodSlug}`;
}

function setSaveStatusText(elId, text, tone = 'muted') {
    const el = document.getElementById(elId);
    if (!el) return;
    el.innerText = text || '';
    const toneCls = tone === 'dirty'
        ? 'text-[11px] font-semibold text-amber-700 dark:text-amber-300 tabular-nums'
        : tone === 'saved'
            ? 'text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums'
            : tone === 'error'
                ? 'text-[11px] font-semibold text-rose-600 dark:text-rose-400 tabular-nums'
                : 'text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums';
    el.className = toneCls;
}

function setSaveButtonBusy(btnId, labelId, isBusy, busyText, idleText) {
    const btn = document.getElementById(btnId);
    const lbl = document.getElementById(labelId);
    if (btn) btn.disabled = Boolean(isBusy);
    if (lbl) lbl.innerText = isBusy ? busyText : idleText;
}

window.addEventListener('beforeunload', (e) => {
    if (hasUnsavedScoresDraft || hasUnsavedDailyAttDraft || hasUnsavedManualAttDraft) {
        e.preventDefault();
        e.returnValue = '';
    }
});

function collectDailyAttRowsSnapshot() {
    const rows = {};
    studentsCache.forEach(s => {
        const checked = document.querySelector(`input[name="att_${s.id}"]:checked`);
        rows[String(s.id)] = checked?.value || 'H';
    });
    return rows;
}

function scheduleDailyAttDraftBackup() {
    const dateVal = document.getElementById('abs-date-picker')?.value;
    if (!activeClassId || !dateVal) return;
    hasUnsavedDailyAttDraft = true;
    setSaveStatusText('daily-att-save-status', 'Perubahan belum disimpan · Cadangan lokal aktif', 'dirty');
    clearTimeout(dailyAttDraftDebounceTimer);
    dailyAttDraftDebounceTimer = setTimeout(() => {
        writeLocalDraftSafe(getDailyAttDraftKey(dateVal), {
            dateVal,
            rows: collectDailyAttRowsSnapshot()
        });
    }, 220);
}

function checkDailyAttDraftBanner(dateVal) {
    const banner = document.getElementById('daily-att-draft-restore-banner');
    const infoEl = document.getElementById('daily-att-draft-restore-info');
    if (!banner) return;
    const draft = readLocalDraftSafe(getDailyAttDraftKey(dateVal));
    if (!draft || !draft.rows) {
        banner.classList.add('hidden');
        return;
    }
    let diffCount = 0;
    studentsCache.forEach(s => {
        const log = attLogsCache.find(l => Number(l.student_id) === Number(s.id) && l.tanggal === dateVal);
        const serverSt = log?.status || 'H';
        const draftSt = draft.rows[String(s.id)];
        if (draftSt && draftSt !== serverSt) diffCount++;
    });
    if (diffCount === 0) {
        clearLocalDraftSafe(getDailyAttDraftKey(dateVal));
        banner.classList.add('hidden');
        return;
    }
    if (infoEl) {
        infoEl.innerText = `Ditemukan cadangan lokal presensi (${diffCount} siswa berubah · ${formatShortSaveClock(draft.savedAt)}) yang belum tersimpan ke server.`;
    }
    banner.classList.remove('hidden');
}

function restoreDailyAttDraft() {
    const dateVal = document.getElementById('abs-date-picker')?.value;
    if (!dateVal) return;
    const draft = readLocalDraftSafe(getDailyAttDraftKey(dateVal));
    if (!draft || !draft.rows) return;
    studentsCache.forEach(s => {
        const st = draft.rows[String(s.id)];
        if (!st) return;
        const radio = document.querySelector(`input[name="att_${s.id}"][value="${st}"]`);
        if (radio) radio.checked = true;
    });
    refreshDailyAttStats(false);
    hasUnsavedDailyAttDraft = true;
    const banner = document.getElementById('daily-att-draft-restore-banner');
    if (banner) banner.classList.add('hidden');
    setSaveStatusText('daily-att-save-status', 'Draf lokal dipulihkan · Tekan Simpan Presensi untuk mengirim', 'dirty');
    showToast('✅ Draf presensi lokal dipulihkan. Tekan Simpan Presensi untuk menyimpan ke server.');
}

function discardDailyAttDraft() {
    const dateVal = document.getElementById('abs-date-picker')?.value;
    if (dateVal) clearLocalDraftSafe(getDailyAttDraftKey(dateVal));
    hasUnsavedDailyAttDraft = false;
    const banner = document.getElementById('daily-att-draft-restore-banner');
    if (banner) banner.classList.add('hidden');
    setSaveStatusText('daily-att-save-status', '', 'muted');
}

function loadDailyAttendanceForDate() {
    const dateVal = document.getElementById('abs-date-picker')?.value;
    const tbody = document.getElementById('daily-absen-tbody');
    if (!tbody || !dateVal) return;

    let h = 0, si = 0, a = 0;
    tbody.innerHTML = studentsCache.map((s, idx) => {
        const log = attLogsCache.find(l => Number(l.student_id) === Number(s.id) && l.tanggal === dateVal);
        const st = log?.status || 'H';
        if (st === 'H') h++; else if (st === 'S' || st === 'I') si++; else if (st === 'A') a++;

        return `
            <tr data-stu-id="${s.id}">
                <td class="p-2.5 text-center text-slate-400">${idx + 1}</td>
                <td class="p-2.5 font-mono text-xs">${s.nisn}</td>
                <td class="p-2.5 font-bold text-slate-900 dark:text-white">${s.nama}</td>
                <td class="p-2.5 text-center">
                    <div class="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden text-xs font-extrabold">
                        ${['H', 'S', 'I', 'A'].map(opt => `
                            <label class="cursor-pointer px-3 py-1.5 ${st === opt ? (opt === 'H' ? 'bg-emerald-600 text-white' : opt === 'A' ? 'bg-rose-600 text-white' : 'bg-amber-500 text-white') : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50'}">
                                <input type="radio" name="att_${s.id}" value="${opt}" ${st === opt ? 'checked' : ''} onchange="refreshDailyAttStats(true)" class="hidden">
                                ${opt}
                            </label>
                        `).join('')}
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    const tot = studentsCache.length || 1;
    document.getElementById('prs-stat-rate').innerText = `${studentsCache.length ? ((h / tot) * 100).toFixed(1) : 100}%`;
    document.getElementById('prs-stat-hadir').innerText = h;
    document.getElementById('prs-stat-sakitizin').innerText = si;
    document.getElementById('prs-stat-alpa').innerText = a;

    hasUnsavedDailyAttDraft = false;
    setSaveStatusText('daily-att-save-status', '', 'muted');
    checkDailyAttDraftBanner(dateVal);
}

function refreshDailyAttStats(markDirty = false) {
    let h = 0, si = 0, a = 0;
    studentsCache.forEach(s => {
        const checked = document.querySelector(`input[name="att_${s.id}"]:checked`);
        const val = checked?.value || 'H';
        if (val === 'H') h++; else if (val === 'S' || val === 'I') si++; else if (val === 'A') a++;

        document.querySelectorAll(`input[name="att_${s.id}"]`).forEach(inp => {
            const lbl = inp.parentElement;
            lbl.className = inp.checked
                ? `cursor-pointer px-3 py-1.5 ${inp.value === 'H' ? 'bg-emerald-600 text-white' : inp.value === 'A' ? 'bg-rose-600 text-white' : 'bg-amber-500 text-white'}`
                : 'cursor-pointer px-3 py-1.5 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50';
        });
    });
    const tot = studentsCache.length || 1;
    document.getElementById('prs-stat-rate').innerText = `${studentsCache.length ? ((h / tot) * 100).toFixed(1) : 100}%`;
    document.getElementById('prs-stat-hadir').innerText = h;
    document.getElementById('prs-stat-sakitizin').innerText = si;
    document.getElementById('prs-stat-alpa').innerText = a;
    if (markDirty) scheduleDailyAttDraftBackup();
}

function markAllPresentDaily() {
    studentsCache.forEach(s => {
        const radio = document.querySelector(`input[name="att_${s.id}"][value="H"]`);
        if (radio) radio.checked = true;
    });
    refreshDailyAttStats(true);
}

async function saveDailyAttendance() {
    if (isSavingDailyAtt) return;
    const dateVal = document.getElementById('abs-date-picker')?.value;
    const amp = getActiveAmpuan();
    const targetPeriod = activePeriodName || currentDatePeriodName;
    if (!activeClassId || !dateVal || !amp) return showToast('Pilih kelas dan tanggal pertemuan!', 'error');
    if (!studentsCache.length) return showToast('Belum ada siswa di kelas ini.', 'error');

    isSavingDailyAtt = true;
    const startedAt = performance.now();
    setSaveButtonBusy('btn-save-daily-att', 'btn-save-daily-att-label', true, '⏳ Menyimpan...', '💾 Simpan Presensi');
    setSaveStatusText('daily-att-save-status', 'Menyimpan presensi ke server...', 'muted');

    // Cadangkan snapshot terbaru sebelum mengirim ke server (anti-hilang jika sinyal putus)
    writeLocalDraftSafe(getDailyAttDraftKey(dateVal), {
        dateVal,
        rows: collectDailyAttRowsSnapshot()
    });

    try {
        const existingByStu = new Map();
        const duplicateIdsToClean = [];
        attLogsCache.forEach(l => {
            if (l.tanggal === dateVal) {
                const sid = Number(l.student_id);
                if (!existingByStu.has(sid)) existingByStu.set(sid, l);
                else if (l.id) duplicateIdsToClean.push(l.id);
            }
        });

        const logsToInsert = [];
        const logsToUpdate = [];

        studentsCache.forEach(s => {
            const sid = Number(s.id);
            const selectedStatus = document.querySelector(`input[name="att_${s.id}"]:checked`)?.value || 'H';
            const existing = existingByStu.get(sid);

            if (!existing) {
                logsToInsert.push({
                    teacher_id: currentUser.id,
                    class_id: activeClassId,
                    student_id: sid,
                    mapel: amp.mapel,
                    periode: targetPeriod,
                    tanggal: dateVal,
                    status: selectedStatus
                });
            } else if (existing.status !== selectedStatus || (existing.periode || '') !== targetPeriod) {
                logsToUpdate.push({
                    id: existing.id,
                    student_id: sid,
                    payload: {
                        teacher_id: currentUser.id,
                        periode: targetPeriod,
                        status: selectedStatus
                    }
                });
            }
        });

        const totalChanged = logsToInsert.length + logsToUpdate.length;
        if (totalChanged === 0 && duplicateIdsToClean.length === 0) {
            clearLocalDraftSafe(getDailyAttDraftKey(dateVal));
            hasUnsavedDailyAttDraft = false;
            const banner = document.getElementById('daily-att-draft-restore-banner');
            if (banner) banner.classList.add('hidden');
            setSaveStatusText('daily-att-save-status', `Tersimpan · ${formatShortSaveClock()}`, 'saved');
            showToast(`✅ Presensi tanggal ${dateVal} sudah terbaru.`);
            return;
        }

        const insertedRows = [];
        if (logsToInsert.length > 0) {
            const { data, error } = await runWithSingleRetry(() =>
                db.from('attendance_logs').insert(logsToInsert).select()
            );
            if (error) throw new Error(error.message);
            if (Array.isArray(data)) insertedRows.push(...data);
        }

        const updatedRows = [];
        if (logsToUpdate.length > 0) {
            const resList = await runInParallelChunks(logsToUpdate, 8, async (item) => {
                const { data, error } = await db
                    .from('attendance_logs')
                    .update(item.payload)
                    .eq('id', item.id)
                    .select()
                    .single();
                if (error) throw new Error(error.message);
                return data;
            });
            resList.forEach(r => { if (r) updatedRows.push(r); });
        }

        // Bersihkan duplikat lama (jika ada) hanya SETELAH data baru aman tersimpan
        if (duplicateIdsToClean.length > 0) {
            await db.from('attendance_logs').delete().in('id', duplicateIdsToClean);
            const dupSet = new Set(duplicateIdsToClean.map(Number));
            attLogsCache = attLogsCache.filter(l => !dupSet.has(Number(l.id)));
        }

        // Sinkronisasi cache memori secara instan tanpa reload 10 tabel penuh
        const updatedMap = new Map(updatedRows.map(r => [Number(r.id), r]));
        attLogsCache = attLogsCache.map(l => updatedMap.get(Number(l.id)) || l);
        insertedRows.forEach(r => {
            const idx = attLogsCache.findIndex(x => Number(x.id) === Number(r.id));
            if (idx >= 0) attLogsCache[idx] = r;
            else attLogsCache.push(r);
        });

        clearLocalDraftSafe(getDailyAttDraftKey(dateVal));
        hasUnsavedDailyAttDraft = false;
        const banner = document.getElementById('daily-att-draft-restore-banner');
        if (banner) banner.classList.add('hidden');

        loadRecordedDates();
        refreshDailyAttStats(false);
        renderAttendanceRecapTable();
        if (typeof renderDashboard === 'function') renderDashboard();
        if (typeof renderRekapTab === 'function') renderRekapTab();

        const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
        setSaveStatusText('daily-att-save-status', `Tersimpan · ${formatShortSaveClock()} (${elapsedSec} dtk)`, 'saved');
        showToast(`✅ Presensi ${dateVal} tersimpan (${totalChanged} data · ${elapsedSec} dtk)!`);
    } catch (err) {
        hasUnsavedDailyAttDraft = true;
        setSaveStatusText('daily-att-save-status', 'Gagal menyimpan ke server · Data aman di cadangan lokal', 'error');
        showToast('❌ Gagal menyimpan presensi: ' + err.message + '. Data tetap aman di perangkat, silakan coba simpan lagi.', 'error');
    } finally {
        isSavingDailyAtt = false;
        setSaveButtonBusy('btn-save-daily-att', 'btn-save-daily-att-label', false, '⏳ Menyimpan...', '💾 Simpan Presensi');
    }
}

async function deleteDailyAttendanceDate() {
    const dateVal = document.getElementById('abs-date-picker').value;
    const amp = getActiveAmpuan();
    if (!dateVal || !amp) return;
    const ok = await showAppConfirm(`Hapus catatan absensi untuk tanggal ${dateVal}?`, {
        title: 'Hapus Catatan Absensi',
        confirmText: 'Hapus Tanggal',
        tone: 'danger'
    });
    if (!ok) return;
    const { error } = await db.from('attendance_logs').delete().eq('class_id', activeClassId).eq('tanggal', dateVal).eq('mapel', amp.mapel);
    if (error) return showToast('❌ Gagal menghapus tanggal: ' + error.message, 'error');

    attLogsCache = attLogsCache.filter(l => l.tanggal !== dateVal);
    clearLocalDraftSafe(getDailyAttDraftKey(dateVal));
    hasUnsavedDailyAttDraft = false;
    loadRecordedDates();
    loadDailyAttendanceForDate();
    renderAttendanceRecapTable();
    if (typeof renderDashboard === 'function') renderDashboard();
    if (typeof renderRekapTab === 'function') renderRekapTab();
    showToast('Catatan tanggal dihapus.');
}

async function exportDailyAttendanceExcel() {
    if (!(await ensureXlsxLoaded())) return;
    const dates = [...new Set(attLogsCache.map(l => l.tanggal))].sort();
    const header = ['No', 'NISN', 'Nama Siswa', ...dates, 'Hadir', 'Sakit', 'Izin', 'Alpa'];
    const rows = studentsCache.map((s, idx) => {
        const m = computeStudentMetrics(s.id);
        const dayCols = dates.map(d => attLogsCache.find(l => Number(l.student_id) === Number(s.id) && l.tanggal === d)?.status || '-');
        return [idx + 1, s.nisn, s.nama, ...dayCols, m.h, m.s, m.i, m.a];
    });
    const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Matriks_Kehadiran');
    XLSX.writeFile(wb, `Matriks_Kehadiran_${activePeriodName}.xlsx`);
}

function scheduleManualAttDraftBackup() {
    if (!activeClassId) return;
    hasUnsavedManualAttDraft = true;
    setSaveStatusText('manual-att-save-status', 'Perubahan belum disimpan · Cadangan lokal aktif', 'dirty');
    clearTimeout(manualAttDraftDebounceTimer);
    manualAttDraftDebounceTimer = setTimeout(() => {
        const rows = {};
        document.querySelectorAll('#absen-tbody tr[data-recap-stu]').forEach(tr => {
            rows[String(tr.dataset.recapStu)] = {
                h: Number(tr.querySelector('.recap-h')?.value || 0),
                s: Number(tr.querySelector('.recap-s')?.value || 0),
                i: Number(tr.querySelector('.recap-i')?.value || 0),
                a: Number(tr.querySelector('.recap-a')?.value || 0)
            };
        });
        writeLocalDraftSafe(getManualAttDraftKey(), { rows });
    }, 250);
}

function renderAttendanceRecapTable() {
    const tbody = document.getElementById('absen-tbody');
    if (!tbody) return;
    tbody.innerHTML = studentsCache.map(s => {
        const m = computeStudentMetrics(s.id);
        return `
            <tr data-recap-stu="${s.id}">
                <td class="p-2.5 font-mono text-xs">${s.nisn}</td>
                <td class="p-2.5 font-bold">${s.nama}</td>
                <td class="p-2.5 text-center"><input type="number" min="0" oninput="scheduleManualAttDraftBackup()" class="recap-h w-14 border dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg p-1 text-center tabular-nums" value="${m.h}"></td>
                <td class="p-2.5 text-center"><input type="number" min="0" oninput="scheduleManualAttDraftBackup()" class="recap-s w-14 border dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg p-1 text-center tabular-nums" value="${m.s}"></td>
                <td class="p-2.5 text-center"><input type="number" min="0" oninput="scheduleManualAttDraftBackup()" class="recap-i w-14 border dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg p-1 text-center tabular-nums" value="${m.i}"></td>
                <td class="p-2.5 text-center"><input type="number" min="0" oninput="scheduleManualAttDraftBackup()" class="recap-a w-14 border dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg p-1 text-center tabular-nums" value="${m.a}"></td>
                <td class="p-2.5 text-center font-extrabold text-blue-700 dark:text-blue-400 tabular-nums">${m.attScore.toFixed(1)}</td>
            </tr>
        `;
    }).join('');
}

async function saveAttendanceManual() {
    if (isSavingManualAtt) return;
    const amp = getActiveAmpuan();
    const targetPeriod = activePeriodName || currentDatePeriodName;
    if (!activeClassId || !amp) return;

    const trList = [...document.querySelectorAll('#absen-tbody tr[data-recap-stu]')];
    if (!trList.length) return;

    isSavingManualAtt = true;
    const startedAt = performance.now();
    setSaveButtonBusy('btn-save-manual-att', 'btn-save-manual-att-label', true, '⏳ Menyimpan...', 'Simpan Rekap Manual');
    setSaveStatusText('manual-att-save-status', 'Menyimpan rekap manual ke server...', 'muted');

    try {
        const existingByStu = new Map();
        attRecapCache.forEach(r => {
            const sid = Number(r.student_id);
            if (!existingByStu.has(sid)) existingByStu.set(sid, r);
        });

        const toInsert = [];
        const toUpdate = [];

        trList.forEach(tr => {
            const sid = Number(tr.dataset.recapStu);
            const hadir = Number(tr.querySelector('.recap-h')?.value || 0);
            const sakit = Number(tr.querySelector('.recap-s')?.value || 0);
            const izin = Number(tr.querySelector('.recap-i')?.value || 0);
            const alpa = Number(tr.querySelector('.recap-a')?.value || 0);
            const existing = existingByStu.get(sid);

            if (!existing) {
                toInsert.push({
                    teacher_id: currentUser.id,
                    student_id: sid,
                    mapel: amp.mapel,
                    periode: targetPeriod,
                    hadir, sakit, izin, alpa
                });
            } else if (
                Number(existing.hadir || 0) !== hadir ||
                Number(existing.sakit || 0) !== sakit ||
                Number(existing.izin || 0) !== izin ||
                Number(existing.alpa || 0) !== alpa
            ) {
                toUpdate.push({
                    id: existing.id,
                    payload: { teacher_id: currentUser.id, periode: targetPeriod, hadir, sakit, izin, alpa }
                });
            }
        });

        const totalChanged = toInsert.length + toUpdate.length;
        if (totalChanged === 0) {
            clearLocalDraftSafe(getManualAttDraftKey());
            hasUnsavedManualAttDraft = false;
            setSaveStatusText('manual-att-save-status', `Tersimpan · ${formatShortSaveClock()}`, 'saved');
            showToast('✅ Rekap kehadiran manual sudah terbaru.');
            return;
        }

        const insertedRows = [];
        if (toInsert.length > 0) {
            const { data, error } = await runWithSingleRetry(() =>
                db.from('attendance').insert(toInsert).select()
            );
            if (error) throw new Error(error.message);
            if (Array.isArray(data)) insertedRows.push(...data);
        }

        const updatedRows = [];
        if (toUpdate.length > 0) {
            const resList = await runInParallelChunks(toUpdate, 8, async (item) => {
                const { data, error } = await db
                    .from('attendance')
                    .update(item.payload)
                    .eq('id', item.id)
                    .select()
                    .single();
                if (error) throw new Error(error.message);
                return data;
            });
            resList.forEach(r => { if (r) updatedRows.push(r); });
        }

        const updatedMap = new Map(updatedRows.map(r => [Number(r.id), r]));
        attRecapCache = attRecapCache.map(r => updatedMap.get(Number(r.id)) || r);
        insertedRows.forEach(r => {
            const idx = attRecapCache.findIndex(x => Number(x.id) === Number(r.id));
            if (idx >= 0) attRecapCache[idx] = r;
            else attRecapCache.push(r);
        });

        clearLocalDraftSafe(getManualAttDraftKey());
        hasUnsavedManualAttDraft = false;
        renderAttendanceRecapTable();
        if (typeof renderDashboard === 'function') renderDashboard();
        if (typeof renderRekapTab === 'function') renderRekapTab();

        const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
        setSaveStatusText('manual-att-save-status', `Tersimpan · ${formatShortSaveClock()} (${elapsedSec} dtk)`, 'saved');
        showToast(`✅ Rekap kehadiran manual disimpan (${totalChanged} siswa · ${elapsedSec} dtk)!`);
    } catch (err) {
        hasUnsavedManualAttDraft = true;
        setSaveStatusText('manual-att-save-status', 'Gagal menyimpan · Cadangan lokal tetap tersimpan', 'error');
        showToast('❌ Gagal menyimpan rekap manual: ' + err.message, 'error');
    } finally {
        isSavingManualAtt = false;
        setSaveButtonBusy('btn-save-manual-att', 'btn-save-manual-att-label', false, '⏳ Menyimpan...', 'Simpan Rekap Manual');
    }
}

async function downloadTemplateAbsen() {
    if (!(await ensureXlsxLoaded())) return;
    const ws = XLSX.utils.aoa_to_sheet([['NISN', 'Nama', 'Hadir', 'Sakit', 'Izin', 'Alpa']]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Rekap_Absen');
    XLSX.writeFile(wb, 'Template_Rekap_Absensi.xlsx');
}

async function importAbsenExcel() {
    const file = document.getElementById('excel-absen')?.files?.[0];
    if (!file) return showToast('Pilih file Excel terlebih dahulu!', 'error');
    if (!(await ensureXlsxLoaded())) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
        const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array' });
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
        rows.forEach(r => {
            const stu = studentsCache.find(s => String(s.nisn) === String(r['NISN'] || '').trim());
            if (stu) {
                const tr = document.querySelector(`tr[data-recap-stu="${stu.id}"]`);
                if (tr) {
                    tr.querySelector('.recap-h').value = r['Hadir'] || 0;
                    tr.querySelector('.recap-s').value = r['Sakit'] || 0;
                    tr.querySelector('.recap-i').value = r['Izin'] || 0;
                    tr.querySelector('.recap-a').value = r['Alpa'] || 0;
                }
            }
        });
        await saveAttendanceManual();
    };
    reader.readAsArrayBuffer(file);
}

// ==================== 8. TUGAS, UJIAN & KELOMPOK ====================
async function createAssessment(e) {
    e.preventDefault();
    const amp = getActiveAmpuan();
    if (!activeClassId || !amp) return showToast('Pilih kelas dan mapel terlebih dahulu!', 'error');

    const judul = document.getElementById('ass-judul').value.trim();
    const deskripsi = document.getElementById('ass-deskripsi')?.value.trim() || null;
    const deadlineRaw = document.getElementById('ass-deadline')?.value || '';
    const deadline = deadlineRaw ? new Date(deadlineRaw).toISOString() : null;
    const teacherFiles = [...(document.getElementById('ass-teacher-files')?.files || [])];

    const btn = document.getElementById('btn-create-ass');
    if (btn) btn.disabled = true;

    try {
        let uploadedTeacherFiles = [];
        if (teacherFiles.length > 0) {
            showToast('⏳ Mengunggah file soal/panduan ke Google Drive Anda...');
            uploadedTeacherFiles = await uploadTeacherFilesToDrive(teacherFiles, `Soal_${judul.slice(0, 30)}`);
        }

        const payload = {
            class_id: activeClassId,
            teacher_id: currentUser.id,
            mapel: amp.mapel,
            periode: activePeriodName || currentDatePeriodName,
            judul,
            deskripsi,
            deadline,
            lampiran_guru: uploadedTeacherFiles.length > 0 ? JSON.stringify(uploadedTeacherFiles) : null,
            kategori: document.getElementById('ass-kategori').value,
            tipe_kerja: document.getElementById('ass-tipe').value,
            tampil_publik: document.getElementById('ass-publik').value === 'true',
            link_pengumpulan: document.getElementById('ass-link').value.trim() || null,
            grading_status: 'draft'
        };

        let { error } = await db.from('assessments').insert([payload]);
        if (error && /grading_status|does not exist|schema cache/i.test(error.message || '')) {
            const fallbackPayload = { ...payload };
            delete fallbackPayload.grading_status;
            const retryRes = await db.from('assessments').insert([fallbackPayload]);
            error = retryRes.error;
        }
        if (error) throw new Error(error.message);

        e.target.reset();
        showToast('✅ Tugas / Ujian baru ditambahkan (status awal: Draft).');
        await loadWorkspaceData();
    } catch (err) {
        showToast('❌ ' + err.message, 'error');
    } finally {
        if (btn) btn.disabled = false;
    }
}

function parseQuizDataSafe(raw) {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try { return JSON.parse(raw); } catch { return null; }
}

const GRADING_STATUS_MIGRATION_SQL = `ALTER TABLE public.assessments ADD COLUMN IF NOT EXISTS grading_status TEXT NOT NULL DEFAULT 'draft';`;

function renderGradingStatusControl(ass) {
    const bar = document.getElementById('grading-status-bar');
    const btnDraft = document.getElementById('btn-grading-draft');
    const btnFinal = document.getElementById('btn-grading-final');
    const hint = document.getElementById('grading-status-hint');
    if (!bar || !btnDraft || !btnFinal) return;

    if (!ass) {
        bar.classList.add('hidden');
        return;
    }
    bar.classList.remove('hidden');

    const isFinal = isAssessmentFinal(ass);
    btnDraft.setAttribute('aria-pressed', String(!isFinal));
    btnFinal.setAttribute('aria-pressed', String(isFinal));

    btnDraft.className = !isFinal
        ? 'px-3.5 py-1.5 rounded-lg text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300 shadow-xs ring-1 ring-amber-200 dark:ring-amber-800/80'
        : 'px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white';

    btnFinal.className = isFinal
        ? 'px-3.5 py-1.5 rounded-lg text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors bg-emerald-600 text-white shadow-xs'
        : 'px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white';

    if (hint) {
        hint.innerText = isFinal
            ? 'Mode Final · Nilai kosong dihitung sebagai 0 dalam rata-rata, nilai akhir, rekap & rapor (nilai tetap bisa diedit).'
            : 'Mode Draft · Nilai kosong diabaikan sementara dari perhitungan rata-rata & nilai akhir.';
        hint.className = isFinal
            ? 'text-[11px] font-semibold text-emerald-700 dark:text-emerald-300'
            : 'text-[11px] font-semibold text-slate-600 dark:text-slate-300';
    }
}

async function setAssessmentGradingStatus(nextStatus) {
    const normalized = nextStatus === 'final' ? 'final' : 'draft';
    const assId = Number(document.getElementById('active-assessment')?.value);
    const ass = assessmentsCache.find(a => Number(a.id) === assId);
    if (!ass) return;

    const prevStatus = getAssessmentGradingStatus(ass);
    if (prevStatus === normalized) return;

    const btnDraft = document.getElementById('btn-grading-draft');
    const btnFinal = document.getElementById('btn-grading-final');
    const sqlBanner = document.getElementById('grading-status-sql-banner');
    if (btnDraft) btnDraft.disabled = true;
    if (btnFinal) btnFinal.disabled = true;

    try {
        const { error } = await db
            .from('assessments')
            .update({ grading_status: normalized })
            .eq('id', assId);

        if (error) {
            if (/grading_status|does not exist|schema cache/i.test(error.message || '')) {
                if (sqlBanner) sqlBanner.classList.remove('hidden');
                showToast('⚠️ Kolom grading_status belum tersedia di Supabase. Jalankan skrip SQL 1-baris pada panduan di bawah.', 'error');
                renderGradingStatusControl(ass);
                return;
            }
            throw new Error(error.message);
        }

        if (sqlBanner) sqlBanner.classList.add('hidden');
        ass.grading_status = normalized;

        // Perbarui label opsi dropdown tanpa mengubah penilaian yang sedang dipilih
        const sel = document.getElementById('active-assessment');
        if (sel) {
            const opt = [...sel.options].find(o => Number(o.value) === assId);
            if (opt) {
                const qd = parseQuizDataSafe(ass.quiz_data);
                const hasQuiz = qd && Array.isArray(qd.questions) && qd.questions.length > 0;
                opt.text = `[${normalized === 'final' ? 'Final' : 'Draft'}] ${hasQuiz ? '🧩 ' : ''}${ass.judul} (${getKategoriLabel(ass.kategori)})`;
            }
        }

        loadAssessmentScores();
        if (typeof renderDashboard === 'function') renderDashboard();
        if (typeof renderRekapTab === 'function') renderRekapTab();

        showToast(
            normalized === 'final'
                ? 'Status penilaian diubah ke Final — nilai kosong kini dihitung sebagai 0.'
                : 'Status penilaian dikembalikan ke Draft — nilai kosong tidak masuk perhitungan.'
        );
    } catch (err) {
        renderGradingStatusControl(ass);
        showToast('❌ Gagal mengubah status penilaian: ' + err.message, 'error');
    } finally {
        if (btnDraft) btnDraft.disabled = false;
        if (btnFinal) btnFinal.disabled = false;
    }
}

async function copyGradingStatusSql() {
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(GRADING_STATUS_MIGRATION_SQL);
        } else {
            const ta = document.createElement('textarea');
            ta.value = GRADING_STATUS_MIGRATION_SQL;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
        }
        dismissGradingStatusSqlBanner();
        showToast('✅ Skrip SQL disalin! Jalankan di Supabase SQL Editor lalu klik Final lagi.');
    } catch {
        showToast('Gagal menyalin otomatis. Salin skrip SQL secara manual dari kotak panduan.', 'error');
    }
}

function dismissGradingStatusSqlBanner() {
    const sqlBanner = document.getElementById('grading-status-sql-banner');
    if (sqlBanner) sqlBanner.classList.add('hidden');
}

let activeScoresTableFilter = 'all';

function getAssessmentActionableSummary(assId) {
    let pending = 0, ungraded = 0, essay = 0;
    scoresCache.forEach(sc => {
        if (Number(sc.assessment_id) !== Number(assId)) return;
        const meta = typeof classifySubmissionActionable === 'function' ? classifySubmissionActionable(sc) : null;
        if (!meta) return;
        if (meta.kind === 'pending') pending++;
        else if (meta.kind === 'essay_review') essay++;
        else ungraded++;
    });
    return { pending, ungraded, essay, total: pending + ungraded + essay };
}

function buildAssessmentOptionLabel(a) {
    const qd = parseQuizDataSafe(a.quiz_data);
    const hasQuiz = qd && Array.isArray(qd.questions) && qd.questions.length > 0;
    const stTag = isAssessmentFinal(a) ? 'Final' : 'Draft';
    const cnt = getAssessmentActionableSummary(a.id);
    let suffix = '';
    if (cnt.total > 0) {
        if (cnt.pending > 0 && (cnt.ungraded + cnt.essay) > 0) {
            suffix = ` — ${cnt.pending} baru, ${cnt.ungraded + cnt.essay} belum nilai`;
        } else if (cnt.pending > 0) {
            suffix = ` — ${cnt.pending} baru kumpul`;
        } else {
            suffix = ` — ${cnt.total} belum nilai`;
        }
    }
    return `[${stTag}] ${hasQuiz ? '🧩 ' : ''}${a.judul} (${getKategoriLabel(a.kategori)})${suffix}`;
}

function updateAssessmentDropdownOptionLabels() {
    const sel = document.getElementById('active-assessment');
    if (!sel || !assessmentsCache.length) return;
    [...sel.options].forEach(opt => {
        const ass = assessmentsCache.find(a => String(a.id) === String(opt.value));
        if (ass) opt.textContent = buildAssessmentOptionLabel(ass);
    });
}

function setScoresTableFilter(mode, silent = false) {
    activeScoresTableFilter = mode || 'all';
    applyScoresTableFilter();
    if (!silent) {
        const tbody = document.getElementById('scores-tbody');
        if (tbody) tbody.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function applyScoresTableFilter(options = {}) {
    const { keepVisibleRows = false } = options;
    const tbody = document.getElementById('scores-tbody');
    const bar = document.getElementById('scores-quick-filter-bar');
    if (!tbody) return;

    const rows = [...tbody.querySelectorAll('tr[data-score-stu]')];
    const existingEmpty = document.getElementById('scores-filter-empty-row');
    if (existingEmpty) existingEmpty.remove();

    if (!rows.length) {
        if (bar) bar.classList.add('hidden');
        return;
    }
    if (bar) bar.classList.remove('hidden');

    let cntAll = rows.length, cntNeedGrade = 0, cntPending = 0, cntNotSubmitted = 0;
    let visibleCount = 0;

    rows.forEach(tr => {
        const stVal = tr.querySelector('.sc-status')?.value || 'none';
        const rawNil = String(tr.querySelector('.sc-nilai')?.value ?? '').trim();
        const pendingEssay = Number(tr.dataset.pendingEssay || 0);

        const isPending = stVal === 'pending';
        const isNeedGrade = isPending || (stVal === 'approved' && rawNil === '') || pendingEssay > 0;
        const isNotSubmitted = stVal === 'none' || stVal === 'rejected';

        if (isNeedGrade) cntNeedGrade++;
        if (isPending) cntPending++;
        if (isNotSubmitted) cntNotSubmitted++;

        let show = true;
        if (activeScoresTableFilter === 'need_grade') show = isNeedGrade;
        else if (activeScoresTableFilter === 'pending') show = isPending;
        else if (activeScoresTableFilter === 'not_submitted') show = isNotSubmitted;

        // Saat guru sedang mengetik nilai atau mengubah status di tab filter aktif,
        // jangan langsung menyembunyikan baris yang sedang tampil agar input tidak terputus di tengah jalan.
        if (keepVisibleRows && !tr.classList.contains('hidden')) {
            show = true;
        }

        tr.classList.toggle('hidden', !show);
        if (show) visibleCount++;
    });

    const buttonsMeta = [
        { id: 'all', label: `Semua (${cntAll})` },
        { id: 'need_grade', label: `Perlu Dinilai (${cntNeedGrade})` },
        { id: 'pending', label: `Pending (${cntPending})` },
        { id: 'not_submitted', label: `Belum Kumpul (${cntNotSubmitted})` }
    ];
    buttonsMeta.forEach(b => {
        const btn = document.getElementById(`btn-sf-${b.id}`);
        if (!btn) return;
        btn.innerText = b.label;
        const isActive = activeScoresTableFilter === b.id;
        btn.className = isActive
            ? 'px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs whitespace-nowrap transition tabular-nums'
            : 'px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap transition tabular-nums';
    });

    const captionEl = document.getElementById('scores-filter-caption');
    if (captionEl) {
        captionEl.innerText = activeScoresTableFilter === 'all'
            ? ''
            : `Menampilkan ${visibleCount} dari ${cntAll} siswa`;
    }

    if (visibleCount === 0) {
        const trEmpty = document.createElement('tr');
        trEmpty.id = 'scores-filter-empty-row';
        trEmpty.innerHTML = `<td colspan="7" class="p-6 text-center text-xs text-slate-400">Tidak ada siswa yang cocok dengan filter ini. <button type="button" onclick="setScoresTableFilter('all', true)" class="text-blue-600 dark:text-blue-400 font-bold hover:underline ml-1">Tampilkan semua</button></td>`;
        tbody.appendChild(trEmpty);
    }
}

function renderAssessmentsDropdown() {
    const sel = document.getElementById('active-assessment');
    if (!sel) return;
    document.getElementById('tgs-stat-total').innerText = assessmentsCache.length;

    const prevSelected = sel.value;
    sel.innerHTML = assessmentsCache.length
        ? assessmentsCache.map(a => `<option value="${a.id}">${escapeHtmlSafe(buildAssessmentOptionLabel(a))}</option>`).join('')
        : `<option value="">-- Belum Ada Tugas / Ujian --</option>`;

    if (prevSelected && assessmentsCache.some(a => String(a.id) === String(prevSelected))) {
        sel.value = prevSelected;
    }

    loadAssessmentScores();
}

function parseStudentSubmittedFiles(raw) {
    if (!raw) return [];
    try {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr;
    } catch {
        if (String(raw).startsWith('http')) return [{ name: 'File 1', url: raw }];
    }
    return [];
}

function loadAssessmentScores() {
    const assId = Number(document.getElementById('active-assessment')?.value);
    const ass = assessmentsCache.find(a => Number(a.id) === assId);
    const tbody = document.getElementById('scores-tbody');
    const thead = tbody?.parentElement?.querySelector('thead');
    const editor = document.getElementById('ass-link-editor');
    const grpBanner = document.getElementById('group-mode-banner');

    if (!ass || !tbody) {
        renderGradingStatusControl(null);
        hasUnsavedScoresDraft = false;
        setSaveStatusText('scores-save-status', '', 'neutral');
        document.getElementById('scores-draft-restore-banner')?.classList.add('hidden');
        if (editor) editor.classList.add('hidden');
        if (grpBanner) grpBanner.classList.add('hidden');
        const avgEl = document.getElementById('tgs-stat-avg');
        const avgMetaEl = document.getElementById('tgs-stat-avg-meta');
        if (avgEl) avgEl.innerText = '0.0';
        if (avgMetaEl) avgMetaEl.innerText = 'Pilih penilaian';
        if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="p-6 text-center text-slate-400 italic">Pilih atau buat penilaian baru di atas.</td></tr>`;
        document.getElementById('scores-quick-filter-bar')?.classList.add('hidden');
        return;
    }

    renderGradingStatusControl(ass);
    const isFinalMode = isAssessmentFinal(ass);
    editor.classList.remove('hidden');
    document.getElementById('edit-ass-judul').value = ass.judul;
    document.getElementById('edit-ass-kategori').value = normalizeKategori(ass.kategori);
    document.getElementById('edit-ass-tipe').value = ass.tipe_kerja || 'individu';
    document.getElementById('edit-ass-deskripsi').value = ass.deskripsi || '';
    document.getElementById('edit-ass-link').value = ass.link_pengumpulan || '';

    const editFilesInp = document.getElementById('edit-ass-teacher-files');
    if (editFilesInp) editFilesInp.value = '';

    const dlInp = document.getElementById('edit-ass-deadline');
    if (dlInp) {
        if (ass.deadline) {
            const dt = new Date(ass.deadline);
            const localIso = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
            dlInp.value = localIso;
        } else {
            dlInp.value = '';
        }
    }

    const tchFilesBox = document.getElementById('edit-ass-teacher-files-list');
    if (tchFilesBox) {
        const tFiles = parseStudentSubmittedFiles(ass.lampiran_guru);
        tchFilesBox.innerHTML = tFiles.length
            ? `<span class="text-[11px] font-bold text-slate-500 mr-1">Lampiran Terpasang:</span>` +
              tFiles.map((tf, idx) => `
                <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">
                    <a href="${tf.url}" target="_blank" class="hover:underline">📄 ${tf.name} ↗</a>
                    <button type="button" onclick="removeTeacherAssessmentFile(${ass.id}, ${idx})" title="Hapus lampiran ini" class="text-rose-600 hover:text-rose-800 font-extrabold ml-1">✕</button>
                </span>
              `).join('')
            : '';
    }

    const btnPub = document.getElementById('btn-toggle-public');
    btnPub.innerText = ass.tampil_publik ? '🌐 Publik' : '🔒 Privat';
    btnPub.className = ass.tampil_publik
        ? 'px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-100 text-emerald-700'
        : 'px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-200 text-slate-600';

    const testLink = document.getElementById('btn-test-ass-link');
    if (ass.link_pengumpulan) { testLink.href = ass.link_pengumpulan; testLink.classList.remove('hidden'); }
    else { testLink.classList.add('hidden'); }

    const qBadge = document.getElementById('edit-ass-quiz-badge');
    const quizData = parseQuizDataSafe(ass.quiz_data);
    if (qBadge) {
        if (quizData && Array.isArray(quizData.questions) && quizData.questions.length > 0) {
            const dur = Number(quizData.duration_minutes || 0);
            qBadge.innerText = `${quizData.questions.length} Soal${dur ? ` • ${dur}m` : ''}`;
            qBadge.classList.remove('hidden');
        } else {
            qBadge.classList.add('hidden');
        }
    }

    const isGroup = ass.tipe_kerja === 'kelompok';
    grpBanner.classList.toggle('hidden', !isGroup);
    if (isGroup) loadGroupPresetsDropdown();

    thead.innerHTML = `
        <tr class="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b dark:border-slate-800">
            <th class="p-3 text-center w-10">No</th>
            <th class="p-3">Nama Siswa</th>
            ${isGroup ? '<th class="p-3 w-36">Kelompok</th>' : ''}
            <th class="p-3 text-center">File / Link Siswa</th>
            <th class="p-3 text-center w-16 sm:w-36"><span class="sm:hidden">Status</span><span class="hidden sm:inline">Status Tugas</span></th>
            <th class="p-3 min-w-[190px]">Catatan / Revisi Guru</th>
            <th class="p-3 text-center w-24">Nilai (0-100)</th>
        </tr>
    `;

    let submitted = 0, ungraded = 0, sumScore = 0, gradedCount = 0;

    const getStatusUiMeta = (val) => {
        if (val === 'approved') {
            return {
                symbol: '✅',
                label: 'Sudah / Tuntas',
                colorCls: 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-300'
            };
        }
        if (val === 'rejected') {
            return {
                symbol: '❌',
                label: 'Perlu Revisi',
                colorCls: 'border-rose-300 bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:border-rose-800 dark:text-rose-300'
            };
        }
        if (val === 'pending') {
            return {
                symbol: '⏳',
                label: 'Pending',
                colorCls: 'border-amber-300 bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:border-amber-800 dark:text-amber-300'
            };
        }
        return {
            symbol: '—',
            label: 'Belum',
            colorCls: 'border-slate-300 bg-white text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'
        };
    };

    tbody.innerHTML = studentsCache.map((s, idx) => {
        const sc = scoresCache.find(x => Number(x.assessment_id) === assId && Number(x.student_id) === Number(s.id)) || {};
        const isDone = sc.status_kumpul === true || sc.status_pengajuan === 'approved';
        const isPending = sc.status_pengajuan === 'pending' && !isDone;
        const isRejected = sc.status_pengajuan === 'rejected';
        const statusVal = isRejected ? 'rejected' : (isDone ? 'approved' : (isPending ? 'pending' : 'none'));
        const val = sc.nilai !== null && sc.nilai !== undefined ? sc.nilai : '';
        const feedbackVal = escapeHtmlSafe(sc.catatan_guru || '');

        if (isDone) submitted++;
        if (isDone && val === '') ungraded++;
        if (val !== '') { sumScore += Number(val); gradedCount++; }

        const parsedFiles = parseStudentSubmittedFiles(sc.link_tugas_siswa);
        const parsedAttempt = parseQuizDataSafe(sc.quiz_answers);
        const hasQuizDetail = Boolean(parsedAttempt);
        const pendingEssayCount = typeof getQuizPendingEssayCount === 'function' ? getQuizPendingEssayCount(parsedAttempt) : 0;
        const fileLinkHtml = (parsedFiles.length > 0 || hasQuizDetail)
            ? `<div class="flex flex-wrap items-center justify-center gap-1">
                ${parsedFiles.map((f, fIdx) => {
                    if (f.type === 'quiz_result') {
                        return `<span class="inline-flex items-center gap-1 px-2 py-1 rounded-lg ${pendingEssayCount > 0 ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800' : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'} border text-[11px] font-extrabold tabular-nums">
                            ${pendingEssayCount > 0 ? '✍️' : '🧩'} ${escapeHtmlSafe(f.name || 'Kuis Selesai')}
                        </span>`;
                    }
                    const isLink = f.type === 'link' || String(f.name || '').startsWith('Link:');
                    return isLink
                        ? `<a href="${f.url}" target="_blank" title="${escapeHtmlSafe(f.name)} (${escapeHtmlSafe(f.url)})" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-extrabold">
                            🔗 Link ${fIdx + 1} ↗
                           </a>`
                        : `<a href="${f.url}" target="_blank" title="${escapeHtmlSafe(f.name)}" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-extrabold">
                            📂 File ${fIdx + 1} ↗
                           </a>`;
                }).join('')}
                ${hasQuizDetail ? `<button type="button" onclick="openStudentQuizDetailModal(${assId}, ${s.id})" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg ${pendingEssayCount > 0 ? 'bg-amber-600 hover:bg-amber-700' : 'bg-indigo-600 hover:bg-indigo-700'} text-white text-[11px] font-bold shadow-xs">${pendingEssayCount > 0 ? `✍️ Koreksi Esai (${pendingEssayCount})` : '👁️ Rincian'}</button>` : ''}
               </div>`
            : `<span class="text-[11px] text-slate-400">-</span>`;

        const stMeta = getStatusUiMeta(statusVal);

        return `
            <tr data-score-stu="${s.id}" data-pending-essay="${pendingEssayCount}" class="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                <td class="p-2.5 text-center text-slate-400">${idx + 1}</td>
                <td class="p-2.5">
                    <div class="flex items-center justify-between gap-1.5">
                        <div class="min-w-0">
                            <div class="font-bold text-slate-900 dark:text-white truncate">${escapeHtmlSafe(s.nama)}</div>
                            <div class="text-[10px] font-mono text-slate-400">${escapeHtmlSafe(s.nisn)}</div>
                        </div>
                        <button type="button" onclick="openGuruStudentTaskChat(${assId}, ${s.id})" title="Chat privat dengan ${escapeHtmlSafe(s.nama)} tentang tugas ini" class="shrink-0 w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/70 text-blue-600 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800 flex items-center justify-center text-[11px] transition">
                            <i class="fa-regular fa-comment-dots"></i>
                        </button>
                    </div>
                </td>
                ${isGroup ? `<td class="p-2.5"><input type="text" list="datalist-kelompok-options" value="${escapeHtmlSafe(sc.nama_kelompok || '')}" oninput="onScoreTextChange(${s.id})" class="sc-kelompok w-full border dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg p-1.5 text-xs font-bold"></td>` : ''}
                <td class="p-2.5 text-center">${fileLinkHtml}</td>
                <td class="p-2.5 text-center">
                    <div class="sc-status-wrap relative inline-flex sm:flex items-center justify-center sm:w-full" title="${stMeta.label}">
                        <span class="sc-status-mobile sm:hidden inline-flex items-center justify-center gap-1 min-w-[52px] px-2 py-1.5 rounded-lg border text-xs font-extrabold leading-none pointer-events-none select-none ${stMeta.colorCls}">
                            <span class="sc-status-symbol">${stMeta.symbol}</span>
                            <i class="fa-solid fa-chevron-down text-[9px] opacity-70"></i>
                        </span>
                        <select onchange="onScoreStatusChange(this, ${s.id})" aria-label="Status Tugas" class="sc-status absolute inset-0 w-full h-full opacity-0 sm:static sm:opacity-100 sm:min-w-[132px] border rounded-lg px-2 py-1.5 text-[11px] font-extrabold outline-none cursor-pointer ${stMeta.colorCls}">
                            <option value="none" ${statusVal === 'none' ? 'selected' : ''}>— Belum</option>
                            <option value="pending" ${statusVal === 'pending' ? 'selected' : ''}>⏳ Pending</option>
                            <option value="approved" ${statusVal === 'approved' ? 'selected' : ''}>✅ Sudah / Tuntas</option>
                            <option value="rejected" ${statusVal === 'rejected' ? 'selected' : ''}>❌ Perlu Revisi</option>
                        </select>
                    </div>
                </td>
                <td class="p-2.5">
                    <input type="text" value="${feedbackVal}" placeholder="Catatan / alasan revisi..." oninput="onScoreTextChange(${s.id})" class="sc-catatan w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-blue-500">
                </td>
                <td class="p-2.5 text-center">
                    <div class="inline-flex flex-col items-center">
                        <input type="number" min="0" max="100" step="0.1" value="${val}" placeholder="${isFinalMode ? '0' : '-'}" oninput="onScoreValueInput(this, ${s.id})" class="sc-nilai w-20 border ${isFinalMode && val === '' ? 'border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-amber-950/20' : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800'} rounded-lg p-1.5 text-center font-extrabold tabular-nums text-blue-800 dark:text-blue-300">
                        <span class="sc-empty-final-hint text-[10px] font-semibold text-amber-700 dark:text-amber-300 mt-0.5 tabular-nums ${isFinalMode && val === '' ? '' : 'hidden'}">kosong = 0</span>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    const tot = studentsCache.length;
    const emptyCount = Math.max(0, tot - gradedCount);
    document.getElementById('tgs-stat-submit').innerText = `${tot ? Math.round((submitted / tot) * 100) : 0}%`;
    document.getElementById('tgs-stat-ungraded').innerText = ungraded;

    const avgDisplay = isFinalMode
        ? (tot > 0 ? (sumScore / tot).toFixed(1) : '0.0')
        : (gradedCount > 0 ? (sumScore / gradedCount).toFixed(1) : '0.0');
    document.getElementById('tgs-stat-avg').innerText = avgDisplay;

    const avgMetaEl = document.getElementById('tgs-stat-avg-meta');
    if (avgMetaEl) {
        if (!tot) {
            avgMetaEl.innerText = 'Belum ada siswa';
        } else if (isFinalMode) {
            avgMetaEl.innerText = emptyCount > 0
                ? `Final · ${tot} siswa (${emptyCount} kosong = 0)`
                : `Final · semua ${tot} siswa dinilai`;
        } else {
            avgMetaEl.innerText = `Draft · dari ${gradedCount}/${tot} siswa dinilai`;
        }
    }

    hasUnsavedScoresDraft = false;
    setSaveStatusText('scores-save-status', '', 'neutral');
    checkScoresDraftBanner(ass.id);
    applyScoresTableFilter();
}

function recalcActiveAssessmentLiveStats(options = {}) {
    const assId = Number(document.getElementById('active-assessment')?.value);
    const ass = assessmentsCache.find(a => Number(a.id) === assId);
    if (!ass) return;

    const isFinalMode = isAssessmentFinal(ass);
    const rows = [...document.querySelectorAll('#scores-tbody tr[data-score-stu]')];
    const tot = rows.length;
    let sumScore = 0, gradedCount = 0, submitted = 0, ungraded = 0;

    rows.forEach(tr => {
        const stVal = tr.querySelector('.sc-status')?.value || 'none';
        const inp = tr.querySelector('.sc-nilai');
        const raw = inp ? String(inp.value).trim() : '';
        const isDone = stVal === 'approved';
        if (isDone) submitted++;
        if (isDone && raw === '') ungraded++;
        if (raw !== '' && !Number.isNaN(Number(raw))) {
            sumScore += Number(raw);
            gradedCount++;
        }

        const hintEl = tr.querySelector('.sc-empty-final-hint');
        if (hintEl) hintEl.classList.toggle('hidden', !(isFinalMode && raw === ''));
        if (inp) {
            inp.classList.toggle('border-amber-300', isFinalMode && raw === '');
            inp.classList.toggle('dark:border-amber-700', isFinalMode && raw === '');
            inp.classList.toggle('bg-amber-50/40', isFinalMode && raw === '');
            inp.classList.toggle('dark:bg-amber-950/20', isFinalMode && raw === '');
            inp.classList.toggle('border-slate-300', !(isFinalMode && raw === ''));
            inp.classList.toggle('dark:border-slate-700', !(isFinalMode && raw === ''));
            inp.classList.toggle('bg-white', !(isFinalMode && raw === ''));
            inp.classList.toggle('dark:bg-slate-800', !(isFinalMode && raw === ''));
        }
    });

    const emptyCount = Math.max(0, tot - gradedCount);
    const submitEl = document.getElementById('tgs-stat-submit');
    const ungradedEl = document.getElementById('tgs-stat-ungraded');
    const avgEl = document.getElementById('tgs-stat-avg');
    const avgMetaEl = document.getElementById('tgs-stat-avg-meta');

    if (submitEl) submitEl.innerText = `${tot ? Math.round((submitted / tot) * 100) : 0}%`;
    if (ungradedEl) ungradedEl.innerText = ungraded;
    if (avgEl) {
        avgEl.innerText = isFinalMode
            ? (tot > 0 ? (sumScore / tot).toFixed(1) : '0.0')
            : (gradedCount > 0 ? (sumScore / gradedCount).toFixed(1) : '0.0');
    }
    if (avgMetaEl) {
        if (!tot) {
            avgMetaEl.innerText = 'Belum ada siswa';
        } else if (isFinalMode) {
            avgMetaEl.innerText = emptyCount > 0
                ? `Final · ${tot} siswa (${emptyCount} kosong = 0)`
                : `Final · semua ${tot} siswa dinilai`;
        } else {
            avgMetaEl.innerText = `Draft · dari ${gradedCount}/${tot} siswa dinilai`;
        }
    }
    applyScoresTableFilter({ keepVisibleRows: Boolean(options.keepVisibleRows) });
}

function collectScoresRowsSnapshot() {
    const rows = {};
    document.querySelectorAll('#scores-tbody tr[data-score-stu]').forEach(tr => {
        const sid = String(tr.dataset.scoreStu);
        rows[sid] = {
            status: tr.querySelector('.sc-status')?.value || 'none',
            nilai: tr.querySelector('.sc-nilai')?.value ?? '',
            catatan: tr.querySelector('.sc-catatan')?.value ?? '',
            kelompok: tr.querySelector('.sc-kelompok')?.value ?? ''
        };
    });
    return rows;
}

function scheduleScoresDraftBackup() {
    const assId = Number(document.getElementById('active-assessment')?.value);
    if (!activeClassId || !assId) return;
    hasUnsavedScoresDraft = true;
    setSaveStatusText('scores-save-status', 'Perubahan belum disimpan · Cadangan lokal aktif', 'dirty');
    clearTimeout(scoresDraftDebounceTimer);
    scoresDraftDebounceTimer = setTimeout(() => {
        writeLocalDraftSafe(getScoresDraftKey(assId), {
            assId,
            rows: collectScoresRowsSnapshot()
        });
    }, 240);
}

function normalizeServerScoreRowForDiff(sc) {
    const isDone = sc?.status_kumpul === true || sc?.status_pengajuan === 'approved';
    const isPending = sc?.status_pengajuan === 'pending' && !isDone;
    const isRejected = sc?.status_pengajuan === 'rejected';
    const status = isRejected ? 'rejected' : (isDone ? 'approved' : (isPending ? 'pending' : 'none'));
    const nilai = (sc?.nilai !== null && sc?.nilai !== undefined && String(sc.nilai).trim() !== '') ? Number(sc.nilai) : null;
    return {
        status,
        nilai,
        catatan: (sc?.catatan_guru || '').trim() || null,
        kelompok: (sc?.nama_kelompok || '').trim() || null
    };
}

function checkScoresDraftBanner(assId) {
    const banner = document.getElementById('scores-draft-restore-banner');
    const infoEl = document.getElementById('scores-draft-restore-info');
    if (!banner) return;
    const draft = readLocalDraftSafe(getScoresDraftKey(assId));
    if (!draft || !draft.rows) {
        banner.classList.add('hidden');
        return;
    }

    let diffCount = 0;
    studentsCache.forEach(s => {
        const d = draft.rows[String(s.id)];
        if (!d) return;
        const sc = scoresCache.find(x => Number(x.assessment_id) === Number(assId) && Number(x.student_id) === Number(s.id));
        const srv = normalizeServerScoreRowForDiff(sc);
        const dNilai = String(d.nilai ?? '').trim() !== '' ? Number(d.nilai) : null;
        const dCat = String(d.catatan ?? '').trim() || null;
        const dKel = String(d.kelompok ?? '').trim() || null;
        if (d.status !== srv.status || dNilai !== srv.nilai || dCat !== srv.catatan || dKel !== srv.kelompok) {
            diffCount++;
        }
    });

    if (diffCount === 0) {
        clearLocalDraftSafe(getScoresDraftKey(assId));
        banner.classList.add('hidden');
        return;
    }

    if (infoEl) {
        infoEl.innerText = `Ditemukan cadangan lokal (${diffCount} siswa berubah · ${formatShortSaveClock(draft.savedAt)}) yang belum tersimpan ke server.`;
    }
    banner.classList.remove('hidden');
}

function restoreScoresDraft() {
    const assId = Number(document.getElementById('active-assessment')?.value);
    if (!assId) return;
    const draft = readLocalDraftSafe(getScoresDraftKey(assId));
    if (!draft || !draft.rows) return;

    document.querySelectorAll('#scores-tbody tr[data-score-stu]').forEach(tr => {
        const d = draft.rows[String(tr.dataset.scoreStu)];
        if (!d) return;
        const stSel = tr.querySelector('.sc-status');
        if (stSel && d.status) {
            stSel.value = d.status;
            applyScoreStatusSelectStyle(stSel);
        }
        const nilInp = tr.querySelector('.sc-nilai');
        if (nilInp) nilInp.value = d.nilai ?? '';
        const catInp = tr.querySelector('.sc-catatan');
        if (catInp) catInp.value = d.catatan ?? '';
        const kelInp = tr.querySelector('.sc-kelompok');
        if (kelInp) kelInp.value = d.kelompok ?? '';
    });

    recalcActiveAssessmentLiveStats({ keepVisibleRows: true });
    hasUnsavedScoresDraft = true;
    const banner = document.getElementById('scores-draft-restore-banner');
    if (banner) banner.classList.add('hidden');
    setSaveStatusText('scores-save-status', 'Draf lokal dipulihkan · Tekan Simpan Semua Nilai untuk mengirim', 'dirty');
    showToast('✅ Draf nilai lokal dipulihkan. Tekan Simpan Semua Nilai untuk menyimpan ke server.');
}

function discardScoresDraft() {
    const assId = Number(document.getElementById('active-assessment')?.value);
    if (assId) clearLocalDraftSafe(getScoresDraftKey(assId));
    hasUnsavedScoresDraft = false;
    const banner = document.getElementById('scores-draft-restore-banner');
    if (banner) banner.classList.add('hidden');
    setSaveStatusText('scores-save-status', '', 'muted');
}

function onScoreValueInput(inp, stuId) {
    syncGroupRowChange(stuId);
    recalcActiveAssessmentLiveStats({ keepVisibleRows: true });
    scheduleScoresDraftBackup();
}

function applyScoreStatusSelectStyle(sel) {
    if (!sel) return;
    const baseSelect = 'sc-status absolute inset-0 w-full h-full opacity-0 sm:static sm:opacity-100 sm:min-w-[132px] border rounded-lg px-2 py-1.5 text-[11px] font-extrabold outline-none cursor-pointer ';
    const baseMobile = 'sc-status-mobile sm:hidden inline-flex items-center justify-center gap-1 min-w-[52px] px-2 py-1.5 rounded-lg border text-xs font-extrabold leading-none pointer-events-none select-none ';
    const v = sel.value;

    let symbol = '—';
    let label = 'Belum';
    let colorCls = 'border-slate-300 bg-white text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300';

    if (v === 'approved') {
        symbol = '✅';
        label = 'Sudah / Tuntas';
        colorCls = 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-300';
    } else if (v === 'rejected') {
        symbol = '❌';
        label = 'Perlu Revisi';
        colorCls = 'border-rose-300 bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:border-rose-800 dark:text-rose-300';
    } else if (v === 'pending') {
        symbol = '⏳';
        label = 'Pending';
        colorCls = 'border-amber-300 bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:border-amber-800 dark:text-amber-300';
    }

    sel.className = baseSelect + colorCls;
    const wrap = sel.closest('.sc-status-wrap');
    if (wrap) {
        wrap.title = label;
        const mobPill = wrap.querySelector('.sc-status-mobile');
        if (mobPill) mobPill.className = baseMobile + colorCls;
        const mobSym = wrap.querySelector('.sc-status-symbol');
        if (mobSym) mobSym.innerText = symbol;
    }
}

function onScoreStatusChange(sel, stuId) {
    applyScoreStatusSelectStyle(sel);
    syncGroupRowChange(stuId);
    recalcActiveAssessmentLiveStats({ keepVisibleRows: true });
    scheduleScoresDraftBackup();
}

function onScoreTextChange(stuId) {
    syncGroupRowChange(stuId);
    scheduleScoresDraftBackup();
}

function syncGroupRowChange(changedStuId) {
    const assId = Number(document.getElementById('active-assessment')?.value);
    const ass = assessmentsCache.find(a => Number(a.id) === assId);
    if (!ass || ass.tipe_kerja !== 'kelompok') return;

    const sourceTr = document.querySelector(`tr[data-score-stu="${changedStuId}"]`);
    if (!sourceTr) return;
    const grpName = sourceTr.querySelector('.sc-kelompok')?.value.trim();
    if (!grpName) return;

    const statusVal = sourceTr.querySelector('.sc-status')?.value || 'none';
    const nilai = sourceTr.querySelector('.sc-nilai')?.value ?? '';
    const catatan = sourceTr.querySelector('.sc-catatan')?.value ?? '';

    document.querySelectorAll('#scores-tbody tr[data-score-stu]').forEach(tr => {
        if (Number(tr.dataset.scoreStu) === Number(changedStuId)) return;
        const g = tr.querySelector('.sc-kelompok')?.value.trim();
        if (g && g.toLowerCase() === grpName.toLowerCase()) {
            const stSel = tr.querySelector('.sc-status');
            if (stSel) {
                stSel.value = statusVal;
                applyScoreStatusSelectStyle(stSel);
            }
            const nilInp = tr.querySelector('.sc-nilai');
            if (nilInp) nilInp.value = nilai;
            const catInp = tr.querySelector('.sc-catatan');
            if (catInp) catInp.value = catatan;
        }
    });
}

async function saveAssessmentScores() {
    if (isSavingScores) return;
    const assId = Number(document.getElementById('active-assessment')?.value);
    if (!assId) return;

    const rows = [...document.querySelectorAll('#scores-tbody tr[data-score-stu]')];
    if (!rows.length) return;

    isSavingScores = true;
    window._lastTeacherScoreSaveAt = Date.now();
    const startedAt = performance.now();
    setSaveButtonBusy('btn-save-scores', 'btn-save-scores-label', true, '⏳ Menyimpan...', '💾 Simpan Semua Nilai');
    setSaveStatusText('scores-save-status', 'Menyimpan perubahan ke server...', 'muted');

    // Cadangkan snapshot terbaru terlebih dahulu (anti-hilang jika sinyal terputus)
    writeLocalDraftSafe(getScoresDraftKey(assId), {
        assId,
        rows: collectScoresRowsSnapshot()
    });

    try {
        const rowsToInsert = [];
        const rowsToUpdate = [];
        const autoApprovedSelects = [];

        rows.forEach(tr => {
            const stuId = Number(tr.dataset.scoreStu);
            const stSel = tr.querySelector('.sc-status');
            let statusVal = stSel?.value || 'none';
            const rawVal = String(tr.querySelector('.sc-nilai')?.value ?? '').trim();
            const nilai = rawVal !== '' && !Number.isNaN(Number(rawVal)) ? Number(rawVal) : null;
            const nama_kelompok = tr.querySelector('.sc-kelompok')?.value.trim() || null;
            const catatan_guru = tr.querySelector('.sc-catatan')?.value.trim() || null;

            const existing = scoresCache.find(x => Number(x.assessment_id) === assId && Number(x.student_id) === stuId);
            const srv = existing ? normalizeServerScoreRowForDiff(existing) : null;

            // Otomatis ubah status menjadi Sudah / Tuntas untuk semua siswa yang nilainya terisi saat Simpan Semua Nilai
            if (nilai !== null && statusVal !== 'approved') {
                const explicitlySwitchedToRejected = Boolean(
                    srv && srv.status !== 'rejected' && statusVal === 'rejected' && srv.nilai === nilai
                );
                if (!explicitlySwitchedToRejected) {
                    statusVal = 'approved';
                    if (stSel) autoApprovedSelects.push(stSel);
                }
            }

            const kumpul = statusVal === 'approved';
            const basePayload = {
                status_kumpul: kumpul,
                status_pengajuan: statusVal,
                nilai,
                nama_kelompok
            };

            if (!existing) {
                // Lewati baris yang sepenuhnya kosong/belum disentuh agar hemat request
                if (statusVal === 'none' && nilai === null && !nama_kelompok && !catatan_guru) return;
                rowsToInsert.push({
                    base: { assessment_id: assId, student_id: stuId, ...basePayload },
                    full: { assessment_id: assId, student_id: stuId, ...basePayload, catatan_guru }
                });
            } else {
                const isChanged =
                    srv.status !== statusVal ||
                    srv.nilai !== nilai ||
                    srv.kelompok !== nama_kelompok ||
                    srv.catatan !== catatan_guru;

                if (isChanged) {
                    rowsToUpdate.push({
                        id: existing.id,
                        base: basePayload,
                        full: { ...basePayload, catatan_guru }
                    });
                }
            }
        });

        const totalChanged = rowsToInsert.length + rowsToUpdate.length;
        if (totalChanged === 0) {
            clearLocalDraftSafe(getScoresDraftKey(assId));
            hasUnsavedScoresDraft = false;
            const banner = document.getElementById('scores-draft-restore-banner');
            if (banner) banner.classList.add('hidden');
            setSaveStatusText('scores-save-status', `Tersimpan · ${formatShortSaveClock()}`, 'saved');
            showToast('✅ Tidak ada perubahan nilai baru untuk disimpan.');
            return;
        }

        let missingCatatanCol = false;
        const insertedRows = [];
        const updatedRows = [];

        // 1. Single batch INSERT untuk seluruh baris siswa baru
        if (rowsToInsert.length > 0) {
            let res = await runWithSingleRetry(() =>
                db.from('scores').insert(rowsToInsert.map(r => r.full)).select()
            );
            if (res.error && String(res.error.message || '').toLowerCase().includes('catatan_guru')) {
                missingCatatanCol = true;
                res = await runWithSingleRetry(() =>
                    db.from('scores').insert(rowsToInsert.map(r => r.base)).select()
                );
            }
            if (res.error) throw new Error(res.error.message);
            if (Array.isArray(res.data)) insertedRows.push(...res.data);
        }

        // 2. Parallel chunked UPDATE (maks 8 bersamaan) hanya untuk baris yang berubah
        if (rowsToUpdate.length > 0) {
            const resList = await runInParallelChunks(rowsToUpdate, 8, async (item) => {
                let res = await db
                    .from('scores')
                    .update(missingCatatanCol ? item.base : item.full)
                    .eq('id', item.id)
                    .select()
                    .single();
                if (res.error && !missingCatatanCol && String(res.error.message || '').toLowerCase().includes('catatan_guru')) {
                    missingCatatanCol = true;
                    res = await db
                        .from('scores')
                        .update(item.base)
                        .eq('id', item.id)
                        .select()
                        .single();
                }
                if (res.error) throw new Error(res.error.message);
                return res.data;
            });
            resList.forEach(r => { if (r) updatedRows.push(r); });
        }

        // 3. Sinkronisasi cache memori & status dropdown di tabel secara instan
        const updatedMap = new Map(updatedRows.map(r => [Number(r.id), r]));
        scoresCache = scoresCache.map(sc => updatedMap.get(Number(sc.id)) || sc);
        insertedRows.forEach(r => {
            const idx = scoresCache.findIndex(x => Number(x.id) === Number(r.id));
            if (idx >= 0) scoresCache[idx] = r;
            else scoresCache.push(r);
        });

        autoApprovedSelects.forEach(sel => {
            sel.value = 'approved';
            applyScoreStatusSelectStyle(sel);
        });

        clearLocalDraftSafe(getScoresDraftKey(assId));
        hasUnsavedScoresDraft = false;
        const banner = document.getElementById('scores-draft-restore-banner');
        if (banner) banner.classList.add('hidden');

        recalcActiveAssessmentLiveStats();
        if (typeof renderDashboard === 'function') renderDashboard();
        if (typeof renderRekapTab === 'function') renderRekapTab();
        if (typeof syncActiveClassScoresToTeacherInbox === 'function') syncActiveClassScoresToTeacherInbox();
        else if (typeof updateGuruSidebarBadges === 'function') updateGuruSidebarBadges();
        updateAssessmentDropdownOptionLabels();

        const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
        setSaveStatusText('scores-save-status', `Tersimpan · ${formatShortSaveClock()} (${elapsedSec} dtk)`, 'saved');

        const autoCountNote = autoApprovedSelects.length > 0
            ? ` · ${autoApprovedSelects.length} status otomatis Sudah/Tuntas`
            : '';
        if (missingCatatanCol) {
            showToast(`⚠️ ${totalChanged} nilai tersimpan (${elapsedSec} dtk)${autoCountNote}, namun kolom catatan_guru belum dibuat di Supabase.`, 'info');
        } else {
            showToast(`✅ ${totalChanged} perubahan nilai tersimpan (${elapsedSec} dtk)${autoCountNote}!`);
        }
    } catch (err) {
        hasUnsavedScoresDraft = true;
        setSaveStatusText('scores-save-status', 'Gagal menyimpan ke server · Data aman di cadangan lokal', 'error');
        showToast('❌ Gagal menyimpan nilai: ' + err.message + '. Data tetap aman di perangkat, silakan coba simpan lagi.', 'error');
    } finally {
        isSavingScores = false;
        setSaveButtonBusy('btn-save-scores', 'btn-save-scores-label', false, '⏳ Menyimpan...', '💾 Simpan Semua Nilai');
    }
}

async function updateAssessmentLink() {
    const assId = Number(document.getElementById('active-assessment')?.value);
    const ass = assessmentsCache.find(a => Number(a.id) === assId);
    if (!assId || !ass) return;

    const btn = document.getElementById('btn-update-ass');
    if (btn) btn.disabled = true;

    try {
        const judul = document.getElementById('edit-ass-judul').value.trim();
        const dlRaw = document.getElementById('edit-ass-deadline')?.value || '';
        const newFiles = [...(document.getElementById('edit-ass-teacher-files')?.files || [])];

        let existingFiles = parseStudentSubmittedFiles(ass.lampiran_guru);
        if (newFiles.length > 0) {
            showToast('⏳ Mengunggah file soal tambahan ke Google Drive...');
            const uploaded = await uploadTeacherFilesToDrive(newFiles, `Soal_${judul.slice(0, 30)}`);
            existingFiles = [...existingFiles, ...uploaded];
        }

        const { error } = await db.from('assessments').update({
            judul,
            kategori: document.getElementById('edit-ass-kategori').value,
            tipe_kerja: document.getElementById('edit-ass-tipe').value,
            deskripsi: document.getElementById('edit-ass-deskripsi').value.trim() || null,
            deadline: dlRaw ? new Date(dlRaw).toISOString() : null,
            link_pengumpulan: document.getElementById('edit-ass-link').value.trim() || null,
            lampiran_guru: existingFiles.length > 0 ? JSON.stringify(existingFiles) : null
        }).eq('id', assId);

        if (error) throw new Error(error.message);

        showToast('✅ Detail & lampiran tugas berhasil diperbarui!');
        await loadWorkspaceData();
        document.getElementById('active-assessment').value = assId;
        loadAssessmentScores();
    } catch (err) {
        showToast('❌ ' + err.message, 'error');
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function removeTeacherAssessmentFile(assId, fileIndex) {
    const ass = assessmentsCache.find(a => Number(a.id) === Number(assId));
    if (!ass) return;
    const ok = await showAppConfirm('Hapus lampiran file soal ini dari tugas?', {
        title: 'Hapus Lampiran Soal',
        confirmText: 'Hapus File',
        tone: 'danger'
    });
    if (!ok) return;

    const files = parseStudentSubmittedFiles(ass.lampiran_guru);
    files.splice(fileIndex, 1);

    const { error } = await db.from('assessments')
        .update({ lampiran_guru: files.length > 0 ? JSON.stringify(files) : null })
        .eq('id', assId);

    if (error) return showToast('Gagal menghapus lampiran: ' + error.message, 'error');

    showToast('🗑️ Lampiran file dihapus dari tugas.');
    await loadWorkspaceData();
    document.getElementById('active-assessment').value = assId;
    loadAssessmentScores();
}

async function toggleAssessmentPublicVisibility() {
    const assId = Number(document.getElementById('active-assessment')?.value);
    const ass = assessmentsCache.find(a => Number(a.id) === assId);
    if (!ass) return;
    await db.from('assessments').update({ tampil_publik: !ass.tampil_publik }).eq('id', assId);
    showToast(!ass.tampil_publik ? '🌐 Tugas ditampilkan di LMS Siswa' : '🔒 Tugas disembunyikan');
    await loadWorkspaceData();
    document.getElementById('active-assessment').value = assId;
    loadAssessmentScores();
}

async function deleteCurrentAssessment() {
    const assId = Number(document.getElementById('active-assessment')?.value);
    if (!assId) return;
    const ok = await showAppConfirm('Hapus penilaian ini beserta seluruh nilai dan kiriman siswa di dalamnya?', {
        title: 'Hapus Penilaian',
        confirmText: 'Hapus Permanen',
        tone: 'danger'
    });
    if (!ok) return;
    await db.from('assessments').delete().eq('id', assId);
    showToast('Penilaian dihapus.');
    await loadWorkspaceData();
}

// ==================== 8B. PENYUSUN KUIS ONLINE (DIEKSTRAK KE js/guru-quiz.js) ====================

// Preset Kelompok
function loadGroupPresetsDropdown() {
    const amp = getActiveAmpuan();
    const raw = amp?.kelompok_template;
    groupPresetsCache = Array.isArray(raw) ? raw : [];
    const sel = document.getElementById('select-group-preset');
    if (sel) sel.innerHTML = `<option value="">-- Pilih Preset Kelompok --</option>` + groupPresetsCache.map((p, idx) => `<option value="${idx}">${p.nama_preset}</option>`).join('');
}

function applySelectedGroupPreset() {
    const idx = document.getElementById('select-group-preset').value;
    if (idx === '') return showToast('Pilih preset kelompok terlebih dahulu!', 'error');
    const preset = groupPresetsCache[Number(idx)];
    if (!preset) return;
    const mapping = preset.mapping || {};
    document.querySelectorAll('#scores-tbody tr[data-score-stu]').forEach(tr => {
        const inp = tr.querySelector('.sc-kelompok');
        if (inp && mapping[tr.dataset.scoreStu]) inp.value = mapping[tr.dataset.scoreStu];
    });
    showToast(`✅ Preset "${preset.nama_preset}" diterapkan!`);
}

async function saveCurrentTableAsGroupPreset() {
    const amp = getActiveAmpuan();
    if (!amp) return;
    const nama = typeof showAppPrompt === 'function'
        ? await showAppPrompt({
            title: 'Simpan Preset Kelompok',
            message: 'Beri nama preset agar pembagian kelompok ini dapat dipakai ulang pada tugas lain.',
            placeholder: 'Contoh: Kelompok Praktik Bab 2',
            confirmText: 'Simpan Preset'
        })
        : null;
    if (!nama) return;
    const mapping = {};
    document.querySelectorAll('#scores-tbody tr[data-score-stu]').forEach(tr => {
        const g = tr.querySelector('.sc-kelompok')?.value.trim();
        if (g) mapping[tr.dataset.scoreStu] = g;
    });
    const updatedList = [...groupPresetsCache, { nama_preset: nama, mapping }];
    await db.from('teacher_settings').update({ kelompok_template: updatedList }).eq('id', amp.id);
    amp.kelompok_template = updatedList;
    showToast('✅ Preset kelompok disimpan!');
    loadGroupPresetsDropdown();
}

function openGroupManagerModal() {
    document.getElementById('modal-group-manager').classList.remove('hidden');
    const sel = document.getElementById('gm-preset-select');
    sel.innerHTML = `<option value="">-- Preset Baru --</option>` + groupPresetsCache.map((p, idx) => `<option value="${idx}">${p.nama_preset}</option>`).join('');
    modalGroupMap = {};
    renderGroupManagerRows();
}
function closeGroupManagerModal() { document.getElementById('modal-group-manager').classList.add('hidden'); }
function loadPresetIntoModal() {
    const idx = document.getElementById('gm-preset-select').value;
    const p = idx !== '' ? groupPresetsCache[Number(idx)] : null;
    document.getElementById('gm-preset-name').value = p ? p.nama_preset : '';
    modalGroupMap = p ? { ...(p.mapping || {}) } : {};
    renderGroupManagerRows();
}
async function deleteCurrentGroupPreset() {
    const idx = document.getElementById('gm-preset-select').value;
    const amp = getActiveAmpuan();
    if (idx === '' || !amp) return;
    const ok = await showAppConfirm('Hapus preset kelompok ini dari daftar tersimpan?', {
        title: 'Hapus Preset Kelompok',
        confirmText: 'Hapus Preset',
        tone: 'danger'
    });
    if (!ok) return;
    const updatedList = groupPresetsCache.filter((_, i) => i !== Number(idx));
    await db.from('teacher_settings').update({ kelompok_template: updatedList }).eq('id', amp.id);
    amp.kelompok_template = updatedList;
    loadGroupPresetsDropdown();
    document.getElementById('gm-preset-select').value = '';
    document.getElementById('gm-preset-name').value = '';
    modalGroupMap = {};
    renderGroupManagerRows();
}
function autoGenerateGroups(mode) {
    const count = Math.max(2, Number(document.getElementById('gm-auto-count').value || 5));
    let list = [...studentsCache];
    if (mode === 'random') list.sort(() => Math.random() - 0.5);
    modalGroupMap = {};
    list.forEach((s, idx) => { modalGroupMap[s.id] = `Kelompok ${(idx % count) + 1}`; });
    renderGroupManagerRows();
}
function clearAllModalGroups() { modalGroupMap = {}; renderGroupManagerRows(); }
function renderGroupManagerRows() {
    const tbody = document.getElementById('gm-students-tbody');
    tbody.innerHTML = studentsCache.map((s, idx) => `
        <tr>
            <td class="p-2 text-center">${idx + 1}</td>
            <td class="p-2 font-mono">${s.nisn}</td>
            <td class="p-2 font-bold">${s.nama}</td>
            <td class="p-2"><input type="text" value="${modalGroupMap[s.id] || ''}" oninput="modalGroupMap[${s.id}] = this.value" class="w-full border dark:border-slate-700 bg-white dark:bg-slate-800 rounded p-1"></td>
        </tr>
    `).join('');
}
async function saveGroupPresetFromModal(andApply) {
    const amp = getActiveAmpuan();
    if (!amp) return;
    const name = document.getElementById('gm-preset-name').value.trim() || 'Kelompok Kelas';
    const idx = document.getElementById('gm-preset-select').value;
    let updatedList = [...groupPresetsCache];
    if (idx !== '') updatedList[Number(idx)] = { nama_preset: name, mapping: modalGroupMap };
    else updatedList.push({ nama_preset: name, mapping: modalGroupMap });

    await db.from('teacher_settings').update({ kelompok_template: updatedList }).eq('id', amp.id);
    amp.kelompok_template = updatedList;
    loadGroupPresetsDropdown();
    if (andApply) {
        document.querySelectorAll('#scores-tbody tr[data-score-stu]').forEach(tr => {
            const inp = tr.querySelector('.sc-kelompok');
            if (inp) inp.value = modalGroupMap[tr.dataset.scoreStu] || '';
        });
    }
    closeGroupManagerModal();
    showToast('✅ Pengaturan kelompok disimpan!');
}

// ==================== 9. REKAPITULASI, NILAI MANUAL & PUBLIKASI LMS ====================
function renderRekapTab() {
    const tbody = document.getElementById('rekap-tbody');
    if (!tbody) return;
    const theme = getChartThemeColors();

    const anyPublished = finalGradesCache.some(f => f.is_published === true);
    const pubLabel = document.getElementById('rekap-pub-label');
    if (pubLabel) {
        pubLabel.innerText = anyPublished ? '🌐 Sudah Dipublikasikan ke LMS Siswa' : '🔒 Belum Dipublikasikan (Disembunyikan dari Siswa)';
        pubLabel.className = anyPublished ? 'text-emerald-700 dark:text-emerald-400 font-extrabold' : 'text-slate-600 dark:text-slate-400 font-bold';
    }

    const modeSummaryEl = document.getElementById('rekap-grading-mode-summary');
    if (modeSummaryEl) {
        const finalCount = assessmentsCache.filter(a => isAssessmentFinal(a)).length;
        const draftCount = Math.max(0, assessmentsCache.length - finalCount);
        modeSummaryEl.innerText = assessmentsCache.length > 0
            ? `Status Penilaian: ${finalCount} Final · ${draftCount} Draft (nilai kosong pada penilaian Final dihitung 0, pada Draft diabaikan)`
            : 'Belum ada penilaian pada kelas & mata pelajaran ini.';
    }

    let tuntas = 0, belum = 0;
    let sumAbs = 0, sumTgs = 0, sumBab = 0, sumSmt = 0;

    tbody.innerHTML = studentsCache.map((s, idx) => {
        const m = computeStudentMetrics(s.id);
        sumAbs += m.attScore; sumTgs += m.avgTugas; sumBab += m.avgBab; sumSmt += m.avgSmt;
        const ok = m.finalScore >= m.kkm;
        if (ok) tuntas++; else belum++;
        const manualValStr = m.manualScore !== null ? m.manualScore : '';

        return `
            <tr data-rekap-final-stu="${s.id}" data-auto-val="${m.autoFinalScore.toFixed(1)}" data-kkm-val="${m.kkm}">
                <td class="p-2.5 text-center">${idx + 1}</td>
                <td class="p-2.5 font-mono text-xs">${s.nisn}</td>
                <td class="p-2.5 font-bold">${s.nama}</td>
                <td class="p-2.5 text-center">${m.attScore.toFixed(1)}</td>
                <td class="p-2.5 text-center">${m.avgTugas.toFixed(1)}</td>
                <td class="p-2.5 text-center">${m.avgBab.toFixed(1)}</td>
                <td class="p-2.5 text-center">${m.avgSmt.toFixed(1)}</td>
                <td class="p-2.5 text-center bg-slate-100/80 dark:bg-slate-800 font-semibold text-slate-600 dark:text-slate-300">${m.autoFinalScore.toFixed(1)}</td>
                <td class="p-2.5 text-center bg-amber-50/60 dark:bg-amber-950/40">
                    <input type="number" min="0" max="100" step="0.1" value="${manualValStr}" placeholder="Otomatis"
                        oninput="onManualFinalGradeInput(this)"
                        class="inp-manual-final w-20 border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 rounded-lg p-1 text-center font-extrabold text-amber-900 dark:text-amber-200 text-xs">
                </td>
                <td class="p-2.5 text-center font-extrabold bg-blue-50/60 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 cell-final-lms">${m.finalScore.toFixed(1)}</td>
                <td class="p-2.5 text-center cell-status-kkm">
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${ok ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}">${ok ? 'TUNTAS' : 'REMEDIAL'}</span>
                </td>
                <td class="p-2.5 text-center"><button onclick="printStudentRaporPDF(${s.id})" class="text-xs font-bold text-rose-600 hover:underline">PDF</button></td>
            </tr>
        `;
    }).join('');

    const n = studentsCache.length || 1;
    destroyChart('chartRekapComponents');
    const c1 = document.getElementById('chartRekapComponents');
    if (c1) {
        chartInstances['chartRekapComponents'] = new Chart(c1, {
            type: 'bar',
            data: {
                labels: ['Absen', 'Tugas', 'Ujian Akhir Bab', 'Ujian Semester'],
                datasets: [{ label: 'Rata-rata', data: [sumAbs / n, sumTgs / n, sumBab / n, sumSmt / n], backgroundColor: ['#3b82f6', '#10b981', '#8b5cf6', '#f59e0b'], borderRadius: 6 }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                scales: {
                    x: { ticks: { color: theme.text }, grid: { display: false } },
                    y: { min: 0, max: 100, ticks: { color: theme.text }, grid: { color: theme.grid } }
                },
                plugins: { legend: { display: false } }
            }
        });
    }

    destroyChart('chartRekapKKM');
    const c2 = document.getElementById('chartRekapKKM');
    if (c2) {
        chartInstances['chartRekapKKM'] = new Chart(c2, {
            type: 'doughnut',
            data: { labels: ['Tuntas KKM', 'Belum Tuntas'], datasets: [{ data: [tuntas, belum], backgroundColor: ['#10b981', '#f43f5e'], borderWidth: 0 }] },
            options: { responsive: true, maintainAspectRatio: false, cutout: '65%', plugins: { legend: { labels: { color: theme.text } } } }
        });
    }
}

function onManualFinalGradeInput(inp) {
    const tr = inp.closest('tr');
    if (!tr) return;
    const autoVal = Number(tr.dataset.autoVal || 0);
    const kkm = Number(tr.dataset.kkmVal || 75);
    const finalVal = inp.value !== '' ? Number(inp.value) : autoVal;
    tr.querySelector('.cell-final-lms').innerText = finalVal.toFixed(1);
    const ok = finalVal >= kkm;
    tr.querySelector('.cell-status-kkm').innerHTML = `<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${ok ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}">${ok ? 'TUNTAS' : 'REMEDIAL'}</span>`;
}

async function publishFinalGradesToLMS(publishState) {
    const amp = getActiveAmpuan();
    const targetPeriod = activePeriodName || currentDatePeriodName;
    if (!activeClassId || !amp) return showToast('Pilih kelas dan mata pelajaran terlebih dahulu!', 'error');

    const rows = [...document.querySelectorAll('#rekap-tbody tr[data-rekap-final-stu]')];
    if (!rows.length) return showToast('Belum ada data siswa di kelas ini.', 'error');

    const payload = rows.map(tr => {
        const student_id = Number(tr.dataset.rekapFinalStu);
        const autoVal = Number(tr.dataset.autoVal || 0);
        const rawManual = tr.querySelector('.inp-manual-final')?.value;
        const nilai_manual = rawManual !== '' ? Number(rawManual) : null;

        return {
            class_id: activeClassId, student_id, teacher_id: currentUser.id,
            mapel: amp.mapel, periode: targetPeriod, nilai_otomatis: autoVal, nilai_manual,
            kkm: Number(amp.kkm || 75), is_published: publishState, updated_at: new Date().toISOString()
        };
    });

    const { error } = await db.from('final_grades').upsert(payload, { onConflict: 'class_id,student_id,mapel,periode' });
    if (error) return showToast('Gagal menyimpan/publikasi nilai: ' + error.message, 'error');

    showToast(publishState ? `🌐 Nilai akhir ${amp.mapel} (${targetPeriod}) berhasil dipublikasikan!` : `🔒 Publikasi nilai ${amp.mapel} ditarik.`);
    await loadWorkspaceData();
}

async function exportRekapExcel() {
    if (!(await ensureXlsxLoaded())) return;
    const rows = studentsCache.map((s, idx) => {
        const m = computeStudentMetrics(s.id);
        return {
            No: idx + 1, NISN: s.nisn, Nama: s.nama, Periode: activePeriodName,
            Absen: Number(m.attScore.toFixed(1)), Tugas: Number(m.avgTugas.toFixed(1)),
            Ujian_Bab: Number(m.avgBab.toFixed(1)), Semester: Number(m.avgSmt.toFixed(1)),
            Otomatis: Number(m.autoFinalScore.toFixed(1)), Manual: m.manualScore !== null ? m.manualScore : '',
            Final_LMS: Number(m.finalScore.toFixed(1)), Status: m.finalScore >= m.kkm ? 'TUNTAS' : 'REMEDIAL'
        };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Rekap_Nilai');
    XLSX.writeFile(wb, `Rekap_Nilai_${activePeriodName}.xlsx`);
}

async function printClassRekapPDF() {
    if (!(await ensureJsPdfLoaded())) return;
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    const amp = getActiveAmpuan();
    const cls = classesCache.find(c => Number(c.id) === Number(activeClassId));
    doc.setFontSize(13);
    doc.text(`REKAPITULASI NILAI — ${cls?.nama_kelas || ''} (${amp?.mapel || ''})`, 14, 15);
    doc.setFontSize(10);
    doc.text(`Periode: ${activePeriodName}`, 14, 21);
    doc.autoTable({
        startY: 26,
        head: [['No', 'NISN', 'Nama Siswa', 'Absen', 'Tugas', 'Bab', 'Smt', 'Akhir', 'Status']],
        body: studentsCache.map((s, idx) => {
            const m = computeStudentMetrics(s.id);
            return [idx + 1, s.nisn, s.nama, m.attScore.toFixed(1), m.avgTugas.toFixed(1), m.avgBab.toFixed(1), m.avgSmt.toFixed(1), m.finalScore.toFixed(1), m.finalScore >= m.kkm ? 'TUNTAS' : 'REMEDIAL'];
        })
    });
    doc.save(`Rekap_Nilai_${activePeriodName}.pdf`);
}

function appendStudentRaporPage(doc, s, cls, amp) {
    const m = computeStudentMetrics(s.id);
    const statusText = m.finalScore >= m.kkm ? 'TUNTAS' : 'REMEDIAL';

    doc.setFontSize(14);
    doc.text('LAPORAN CAPAIAN BELAJAR SISWA', 14, 18);
    doc.setFontSize(10);
    doc.text(`Nama Siswa : ${s.nama} (${s.nisn})`, 14, 27);
    doc.text(`Kelas / Mapel : ${cls?.nama_kelas || '-'} / ${amp?.mapel || '-'}`, 14, 33);
    doc.text(`Guru Pengampu : ${currentUser?.nama_lengkap || '-'}`, 14, 39);
    doc.text(`Periode Akademik : ${activePeriodName || currentDatePeriodName}`, 14, 45);

    doc.autoTable({
        startY: 52,
        head: [['Komponen Penilaian', 'Bobot (%)', 'Capaian Nilai', 'Keterangan']],
        body: [
            ['Kehadiran', `${amp?.w_absen ?? 10}%`, m.attScore.toFixed(1), `H:${m.h} S:${m.s} I:${m.i} A:${m.a} (${m.attRate.toFixed(0)}%)`],
            ['Tugas', `${amp?.w_tugas ?? 30}%`, m.avgTugas.toFixed(1), `${m.doneTasks}/${m.totalTasks} penilaian selesai`],
            ['Ujian Akhir Bab', `${amp?.w_bab ?? 30}%`, m.avgBab.toFixed(1), '-'],
            ['Ujian Semester', `${amp?.w_uas ?? 30}%`, m.avgSmt.toFixed(1), '-'],
            ['Nilai Akhir Otomatis', '100%', m.autoFinalScore.toFixed(1), m.manualScore !== null ? `Nilai Manual: ${m.manualScore.toFixed(1)}` : 'Mengikuti perhitungan otomatis'],
            ['Nilai Akhir Resmi (KKM ' + m.kkm + ')', '-', m.finalScore.toFixed(1), statusText]
        ]
    });

    const finalY = (doc.lastAutoTable?.finalY || 120) + 14;
    doc.setFontSize(9.5);
    doc.text(`Dicetak pada: ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`, 14, finalY);
    doc.text(`Guru Pengampu,`, 145, finalY);
    doc.text(`${currentUser?.nama_lengkap || '____________________'}`, 145, finalY + 18);
}

async function printStudentRaporPDF(studentId) {
    if (typeof openStudentPdfStudio === 'function') {
        return openStudentPdfStudio(studentId);
    }
    const s = studentsCache.find(x => Number(x.id) === Number(studentId));
    if (!s) return;
    if (!(await ensureJsPdfLoaded())) return;
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    const cls = classesCache.find(c => Number(c.id) === Number(activeClassId));
    const amp = getActiveAmpuan();
    appendStudentRaporPage(doc, s, cls, amp);
    doc.save(`Rapor_${s.nama.replace(/\s+/g, '_')}.pdf`);
}

async function printAllStudentsRaporPDF() {
    if (!studentsCache.length) return showToast('Belum ada data siswa di kelas ini.', 'error');
    if (typeof openStudentPdfStudio === 'function') {
        openStudentPdfStudio(studentsCache[0]?.id);
        showToast('Pilih desain tampilan lalu klik "Unduh Semua Siswa (Batch)" di bagian bawah studio.', 'info');
        return;
    }
    if (!(await ensureJsPdfLoaded())) return;
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    const cls = classesCache.find(c => Number(c.id) === Number(activeClassId));
    const amp = getActiveAmpuan();

    studentsCache.forEach((s, idx) => {
        if (idx > 0) doc.addPage();
        appendStudentRaporPage(doc, s, cls, amp);
    });

    const clsName = (cls?.nama_kelas || 'Kelas').replace(/\s+/g, '_');
    const mapelName = (amp?.mapel || 'Mapel').replace(/\s+/g, '_');
    doc.save(`Rapor_Kolektif_${clsName}_${mapelName}.pdf`);
    showToast(`📚 Rapor PDF untuk ${studentsCache.length} siswa berhasil diunduh!`);
}
