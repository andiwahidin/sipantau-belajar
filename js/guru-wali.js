// PantauBelajar — Modul 4: Guru Wali (PA 360°, Histori Semester, AI Cache & PDF Wali)
// ==================== 10. GURU WALI (PA 360° LINTAS MAPEL, HISTORI & AI GEMINI) ====================
async function loadGuruWaliTab() {
    const tbody = document.getElementById('wali-tbody');
    if (tbody) {
        tbody.innerHTML = typeof renderSkeletonRows === 'function'
            ? renderSkeletonRows(8, 4)
            : `<tr><td colspan="8" class="p-6 text-center text-slate-400">⏳ Memuat data akademik lintas mata pelajaran siswa binaan...</td></tr>`;
    }

    const [allStuRes, binRes, setRes, usrRes, assRes] = await Promise.all([
        db.from('students').select('*, classes(nama_kelas)').order('nama'),
        db.from('wali_binaan').select('student_id').eq('teacher_id', currentUser.id),
        db.from('teacher_settings').select('*'),
        db.from('app_users').select('id, nama_lengkap'),
        db.from('assessments').select('*')
    ]);

    allStudentsGlobal = allStuRes.data || [];
    binaanIdsCache = new Set((binRes.data || []).map(x => Number(x.student_id)));
    waliGlobalSettings = setRes.data || [];
    waliGlobalUsers = usrRes.data || [];
    waliGlobalAssessments = (assRes.data || []).filter(a => matchesActivePeriod(a.periode));

    const binaanIds = [...binaanIdsCache];
    if (binaanIds.length > 0) {
        const [scRes, logRes, recRes] = await Promise.all([
            db.from('scores').select('*').in('student_id', binaanIds),
            db.from('attendance_logs').select('*').in('student_id', binaanIds),
            db.from('attendance').select('*').in('student_id', binaanIds)
        ]);
        waliGlobalScores = scRes.data || [];
        waliGlobalAttLogs = (logRes.data || []).filter(l => matchesActivePeriod(l.periode));
        waliGlobalAttRecap = (recRes.data || []).filter(r => matchesActivePeriod(r.periode));
    } else {
        waliGlobalScores = []; waliGlobalAttLogs = []; waliGlobalAttRecap = [];
    }

    computeAllWaliStudentMetrics();
    renderGuruWaliRows();
}

function computeAllWaliStudentMetrics() {
    waliMetricsCache = {};
    const binaanStudents = allStudentsGlobal.filter(s => binaanIdsCache.has(Number(s.id)));

    binaanStudents.forEach(stu => {
        const sid = Number(stu.id);
        const cid = Number(stu.class_id);
        const classSettings = waliGlobalSettings.filter(st => Number(st.class_id) === cid);
        const stuScores = waliGlobalScores.filter(sc => Number(sc.student_id) === sid);
        const stuLogs = waliGlobalAttLogs.filter(lg => Number(lg.student_id) === sid);
        const stuRecaps = waliGlobalAttRecap.filter(rc => Number(rc.student_id) === sid);

        let h = 0, s = 0, i = 0, a = 0;
        const absenceDates = [];
        if (stuLogs.length > 0) {
            stuLogs.forEach(lg => {
                if (lg.status === 'H') h++;
                else if (lg.status === 'S') { s++; absenceDates.push(`${lg.tanggal} (Sakit - ${lg.mapel || ''})`); }
                else if (lg.status === 'I') { i++; absenceDates.push(`${lg.tanggal} (Izin - ${lg.mapel || ''})`); }
                else if (lg.status === 'A') { a++; absenceDates.push(`${lg.tanggal} (Alpa - ${lg.mapel || ''})`); }
            });
        } else if (stuRecaps.length > 0) {
            stuRecaps.forEach(rc => { h += Number(rc.hadir || 0); s += Number(rc.sakit || 0); i += Number(rc.izin || 0); a += Number(rc.alpa || 0); });
        }
        const totalPert = h + s + i + a;
        const attRate = totalPert > 0 ? (h / totalPert) * 100 : 100;

        const subjectDetails = [];
        const pendingTasks = [];
        let sumSubjectFinal = 0;
        let gradedSubjectsCount = 0;
        let belowKkmCount = 0;
        let totalAssCount = 0;
        let totalDoneCount = 0;

        classSettings.forEach(st => {
            const teacherObj = waliGlobalUsers.find(u => Number(u.id) === Number(st.teacher_id));
            const mapelAss = waliGlobalAssessments.filter(as => Number(as.class_id) === cid && String(as.mapel || '').toLowerCase() === String(st.mapel || '').toLowerCase());
            const mLogs = stuLogs.filter(lg => !lg.mapel || lg.mapel === st.mapel);
            const mRec = stuRecaps.find(rc => rc.mapel === st.mapel);
            let mh = 0, ms = 0, mi = 0, ma = 0;
            if (mLogs.length > 0) {
                mLogs.forEach(lg => { if (lg.status === 'H') mh++; else if (lg.status === 'S') ms++; else if (lg.status === 'I') mi++; else if (lg.status === 'A') ma++; });
            } else if (mRec) {
                mh = Number(mRec.hadir || 0); ms = Number(mRec.sakit || 0); mi = Number(mRec.izin || 0); ma = Number(mRec.alpa || 0);
            }
            const mTot = mh + ms + mi + ma;
            const mAttScore = mTot > 0 ? ((mh * (st.p_hadir ?? 100) + ms * (st.p_sakit ?? 80) + mi * (st.p_izin ?? 80) + ma * (st.p_alpa ?? 0)) / mTot) : 100;

            const calcCat = (catKey) => {
                const list = mapelAss.filter(as => normalizeKategori(as.kategori) === catKey);
                let tot = 0;
                let counted = 0;
                list.forEach(as => {
                    const sc = stuScores.find(x => Number(x.assessment_id) === Number(as.id));
                    if (hasFilledScore(sc)) {
                        tot += Number(sc.nilai);
                        counted++;
                    } else if (typeof isAssessmentFinal === 'function' ? isAssessmentFinal(as) : String(as.grading_status || 'draft').toLowerCase() === 'final') {
                        tot += 0;
                        counted++;
                    }
                });
                return { avg: counted > 0 ? (tot / counted) : 0, hasData: counted > 0 };
            };

            const resTgs = calcCat('tugas');
            const resBab = calcCat('ujian_bab');
            const resSmt = calcCat('ujian_semester');

            let activeW = 0, weightedSum = 0;
            if (mTot > 0 && Number(st.w_absen) > 0) { weightedSum += mAttScore * Number(st.w_absen); activeW += Number(st.w_absen); }
            if (resTgs.hasData && Number(st.w_tugas) > 0) { weightedSum += resTgs.avg * Number(st.w_tugas); activeW += Number(st.w_tugas); }
            if (resBab.hasData && Number(st.w_bab) > 0) { weightedSum += resBab.avg * Number(st.w_bab); activeW += Number(st.w_bab); }
            if (resSmt.hasData && Number(st.w_uas) > 0) { weightedSum += resSmt.avg * Number(st.w_uas); activeW += Number(st.w_uas); }

            const finalVal = activeW > 0 ? (weightedSum / activeW) : 0;

            let doneInMapel = 0;
            mapelAss.forEach(as => {
                const sc = stuScores.find(x => Number(x.assessment_id) === Number(as.id));
                const isDone = sc?.status_kumpul === true || sc?.status_pengajuan === 'approved';
                if (isDone) doneInMapel++;
                else pendingTasks.push({ mapel: st.mapel, judul: as.judul, kategori: getKategoriLabel(as.kategori) });
            });

            totalAssCount += mapelAss.length;
            totalDoneCount += doneInMapel;

            const kkm = Number(st.kkm || 75);
            if (activeW > 0) {
                if (finalVal < kkm) belowKkmCount++;
                sumSubjectFinal += finalVal;
                gradedSubjectsCount++;
            }

            subjectDetails.push({
                mapel: st.mapel, guru: teacherObj?.nama_lengkap || '-',
                attPct: mTot > 0 ? Math.round((mh / mTot) * 100) : 100,
                doneCount: doneInMapel, totalCount: mapelAss.length,
                nTugas: resTgs.avg, nBab: resBab.avg, nSmt: resSmt.avg,
                finalVal, hasData: activeW > 0, kkm, tuntas: finalVal >= kkm
            });
        });

        const avgFinalAllSubjects = gradedSubjectsCount > 0 ? (sumSubjectFinal / gradedSubjectsCount) : 0;
        const taskCompletionRate = totalAssCount > 0 ? (totalDoneCount / totalAssCount) * 100 : 100;

        let ews = 'aman';
        if (a >= 3 || attRate < 80 || pendingTasks.length >= 3 || belowKkmCount >= 2) ews = 'kritis';
        else if (a >= 1 || attRate < 90 || pendingTasks.length >= 1 || belowKkmCount >= 1) ews = 'waspada';

        waliMetricsCache[sid] = {
            h, s, i, a, attRate, taskCompletionRate, absenceDates,
            pendingTasks, subjectDetails, avgFinalAllSubjects,
            hasAnySubjectData: gradedSubjectsCount > 0, ews
        };
    });
}

function renderGuruWaliRows() {
    const tbody = document.getElementById('wali-tbody');
    if (!tbody) return;
    const localQ = (document.getElementById('wali-search-input')?.value || '').trim().toLowerCase();
    const q = localQ || (typeof globalSearchQuery === 'string' ? globalSearchQuery : '');
    const filterEws = document.getElementById('wali-filter-ews')?.value || 'all';

    const allBinaan = allStudentsGlobal.filter(s => binaanIdsCache.has(Number(s.id)));
    let cntAman = 0, cntWaspada = 0, cntKritis = 0;
    allBinaan.forEach(s => {
        const m = waliMetricsCache[Number(s.id)];
        if (m?.ews === 'kritis') cntKritis++;
        else if (m?.ews === 'waspada') cntWaspada++;
        else cntAman++;
    });

    document.getElementById('wali-stat-total').innerText = `${allBinaan.length} Siswa`;
    document.getElementById('wali-stat-aman').innerText = `${cntAman} Siswa`;
    document.getElementById('wali-stat-waspada').innerText = `${cntWaspada} Siswa`;
    document.getElementById('wali-stat-kritis').innerText = `${cntKritis} Siswa`;

    const filtered = allBinaan.filter(s => {
        const m = waliMetricsCache[Number(s.id)] || { ews: 'aman' };
        return (!q || s.nama.toLowerCase().includes(q) || (s.classes?.nama_kelas || '').toLowerCase().includes(q)) && (filterEws === 'all' || m.ews === filterEws);
    });

    tbody.innerHTML = filtered.length ? filtered.map((s, idx) => {
        const m = waliMetricsCache[Number(s.id)] || { attRate: 100, pendingTasks: [], avgFinalAllSubjects: 0, hasAnySubjectData: false, ews: 'aman', h: 0, s: 0, i: 0, a: 0 };
        let ewsBadge = `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-700">🟢 Aman</span>`;
        if (m.ews === 'kritis') ewsBadge = `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-100 text-rose-700">🔴 Kritis</span>`;
        else if (m.ews === 'waspada') ewsBadge = `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-700">🟡 Waspada</span>`;

        return `
            <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <td class="p-3 text-center">${idx + 1}</td>
                <td class="p-3"><div class="font-bold text-slate-900 dark:text-white">${s.nama}</div><div class="text-[10px] text-slate-500">${s.classes?.nama_kelas || '-'} • ${s.nisn}</div></td>
                <td class="p-3 text-center"><div class="font-extrabold ${m.attRate >= 90 ? 'text-emerald-600' : m.attRate >= 80 ? 'text-amber-600' : 'text-rose-600'}">${m.attRate.toFixed(0)}%</div><div class="text-[10px] text-slate-400">H:${m.h} S:${m.s} I:${m.i} A:${m.a}</div></td>
                <td class="p-3 text-center"><span class="px-2 py-0.5 rounded-full text-[11px] font-extrabold ${m.pendingTasks.length > 0 ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 border border-rose-200 dark:border-rose-800' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}">${m.pendingTasks.length} Tugas</span></td>
                <td class="p-3 text-center font-extrabold text-blue-700 dark:text-blue-400">${m.hasAnySubjectData ? m.avgFinalAllSubjects.toFixed(1) : '-'}</td>
                <td class="p-3 text-center">${ewsBadge}</td>
                <td class="p-3 text-center"><button onclick="openWali360Modal(${s.id})" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs shadow-sm">✨ Bedah 360° & AI</button></td>
                <td class="p-3 text-center"><button onclick="openWali360Modal(${s.id})" class="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 font-bold text-xs">Jurnal</button></td>
            </tr>
        `;
    }).join('') : `<tr><td colspan="8" class="p-6 text-center text-slate-400 italic">Tidak ada siswa binaan yang sesuai filter.</td></tr>`;
}

function openManageBinaanModal() {
    const sel = document.getElementById('wali-pick-class');
    sel.innerHTML = `<option value="all">Semua Kelas</option>` + classesCache.map(c => `<option value="${c.id}">${c.nama_kelas}</option>`).join('');
    document.getElementById('modal-wali-manage').classList.remove('hidden');
    renderBinaanPickerList();
}
function renderBinaanPickerList() {
    const cls = document.getElementById('wali-pick-class').value;
    const q = (document.getElementById('wali-pick-search').value || '').toLowerCase();
    const list = allStudentsGlobal.filter(s => (cls === 'all' || String(s.class_id) === String(cls)) && (!q || s.nama.toLowerCase().includes(q) || String(s.nisn).includes(q)));
    document.getElementById('wali-picked-count-badge').innerText = `${binaanIdsCache.size} Siswa Dipilih`;
    document.getElementById('wali-picker-tbody').innerHTML = list.map(s => `
        <tr>
            <td class="p-2 text-center"><input type="checkbox" ${binaanIdsCache.has(Number(s.id)) ? 'checked' : ''} onchange="toggleBinaanCheck(${s.id}, this.checked)"></td>
            <td class="p-2 font-bold">${s.nama}</td>
            <td class="p-2 font-mono">${s.nisn}</td>
            <td class="p-2 text-center">${s.classes?.nama_kelas || '-'}</td>
        </tr>
    `).join('');
}
function toggleBinaanCheck(id, checked) {
    if (checked) binaanIdsCache.add(Number(id)); else binaanIdsCache.delete(Number(id));
    document.getElementById('wali-picked-count-badge').innerText = `${binaanIdsCache.size} Siswa Dipilih`;
}
async function saveWaliBinaanSelection() {
    await db.from('wali_binaan').delete().eq('teacher_id', currentUser.id);
    const payload = [...binaanIdsCache].map(sid => ({ teacher_id: currentUser.id, student_id: sid }));
    if (payload.length) await db.from('wali_binaan').insert(payload);
    document.getElementById('modal-wali-manage').classList.add('hidden');
    showToast('✅ Daftar siswa binaan tersimpan!');
    await loadGuruWaliTab();
}

// ==================== MODAL BEDAH 360°, HISTORI SEMESTER, RADAR & AI ====================
function switchWali360SubTab(subTab) {
    const tabs = ['overview', 'mapel', 'sw'];
    tabs.forEach(t => {
        document.getElementById(`w360-content-${t}`)?.classList.toggle('hidden', t !== subTab);
        const btn = document.getElementById(`w360-tab-${t}`);
        if (btn) {
            btn.className = t === subTab
                ? 'px-3.5 py-2 rounded-xl text-xs font-extrabold bg-blue-600 text-white shadow-sm shrink-0 transition'
                : 'px-3.5 py-2 rounded-xl text-xs font-extrabold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 shrink-0 transition';
        }
    });
    if (activeWaliStudentId) renderWali360Visuals(activeWaliStudentId);
}

async function openWali360Modal(studentId) {
    activeWaliStudentId = Number(studentId);
    const s = allStudentsGlobal.find(x => Number(x.id) === activeWaliStudentId);
    if (!s) return;

    const initials = (s.nama || 'SW').split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
    document.getElementById('w360-avatar').innerText = initials;
    document.getElementById('w360-nama').innerText = s.nama;
    document.getElementById('w360-kelas').innerText = s.classes?.nama_kelas || '-';
    document.getElementById('w360-nisn').innerText = s.nisn;
    document.getElementById('w360-active-period-badge').innerText = activePeriodName || currentDatePeriodName;

    const todayStr = new Date().toISOString().split('T')[0];
    const logDateInp = document.getElementById('w360-log-date');
    if (logDateInp && !logDateInp.value) logDateInp.value = todayStr;

    document.getElementById('modal-wali-360').classList.remove('hidden');
    switchWali360SubTab('overview');

    await loadWaliHistoricalGrades(activeWaliStudentId);
    renderWali360Visuals(activeWaliStudentId);
    await loadWaliCachedAIAnalysis(activeWaliStudentId);
    await loadWaliLogsList(activeWaliStudentId);
}

function closeWali360Modal() {
    document.getElementById('modal-wali-360').classList.add('hidden');
    activeWaliStudentId = null;
}

async function loadWaliHistoricalGrades(studentId) {
    const { data } = await db.from('wali_historical_grades')
        .select('*')
        .eq('student_id', studentId)
        .order('urutan_semester', { ascending: true })
        .order('mapel', { ascending: true });

    waliActiveHistoricalGrades = data || [];
    renderWaliHistoricalTable();
}

function renderWaliHistoricalTable() {
    const tbody = document.getElementById('w360-hist-tbody');
    if (!tbody) return;
    if (!waliActiveHistoricalGrades.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="p-3 text-center text-slate-400 italic">Belum ada riwayat nilai semester sebelumnya yang ditambahkan.</td></tr>`;
        return;
    }
    tbody.innerHTML = waliActiveHistoricalGrades.map(h => `
        <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/60">
            <td class="p-2 font-bold text-slate-800 dark:text-slate-200">${h.periode}</td>
            <td class="p-2 font-semibold">${h.mapel}</td>
            <td class="p-2 text-center font-extrabold ${Number(h.nilai_akhir) >= Number(h.kkm || 75) ? 'text-emerald-600' : 'text-rose-600'}">${Number(h.nilai_akhir).toFixed(1)}</td>
            <td class="p-2 text-center text-slate-400">${h.kkm || 75}</td>
            <td class="p-2 text-right">
                <button type="button" onclick="deleteWaliHistoricalGrade(${h.id})" class="text-rose-600 hover:underline font-bold text-[11px]">Hapus</button>
            </td>
        </tr>
    `).join('');
}

async function addWaliHistoricalGrade(e) {
    e.preventDefault();
    if (!activeWaliStudentId) return;
    const sem = document.getElementById('w360-hist-semester').value;
    const tahun = Number(document.getElementById('w360-hist-tahun').value);
    const mapel = document.getElementById('w360-hist-mapel').value.trim();
    const nilai_akhir = Number(document.getElementById('w360-hist-nilai').value);
    const periodeLabel = `${sem} ${tahun}`;
    const urutan_semester = tahun * 10 + (sem.includes('Genap') ? 1 : 2);

    const { error } = await db.from('wali_historical_grades').upsert([{
        student_id: activeWaliStudentId,
        teacher_id: currentUser.id,
        periode: periodeLabel,
        urutan_semester,
        mapel,
        nilai_akhir,
        kkm: 75
    }], { onConflict: 'student_id,periode,mapel' });

    if (error) return showToast('Gagal menambah nilai riwayat: ' + error.message, 'error');

    document.getElementById('w360-hist-mapel').value = '';
    document.getElementById('w360-hist-nilai').value = '';
    showToast(`✅ Nilai ${mapel} (${periodeLabel}) ditambahkan!`);
    await loadWaliHistoricalGrades(activeWaliStudentId);
    renderWali360Visuals(activeWaliStudentId);
}

async function deleteWaliHistoricalGrade(id) {
    const ok = await showAppConfirm('Hapus catatan nilai riwayat semester lampau ini?', {
        title: 'Hapus Nilai Riwayat',
        confirmText: 'Hapus',
        tone: 'danger'
    });
    if (!ok) return;
    await db.from('wali_historical_grades').delete().eq('id', id);
    showToast('Catatan riwayat dihapus.');
    await loadWaliHistoricalGrades(activeWaliStudentId);
    renderWali360Visuals(activeWaliStudentId);
}

function classifySubjectRumpun(mapelName) {
    const n = String(mapelName || '').toLowerCase();
    if (/(matematika|fisika|kimia|biologi|ipa|sains|kalkulus)/.test(n)) return 'Sains & Matematika';
    if (/(informatika|tik|komputer|koding|prakarya|pkwu|desain|seni|pjok|olahraga|teknik)/.test(n)) return 'Teknologi & Praktis';
    if (/(bahasa|inggris|indonesia|arab|jepang|jerman|sastra|daerah)/.test(n)) return 'Bahasa & Linguistik';
    return 'Sosial & Humaniora';
}

function buildWaliTimelineAndSW(studentId) {
    const m = waliMetricsCache[Number(studentId)] || { h: 0, s: 0, i: 0, a: 0, attRate: 100, taskCompletionRate: 100, absenceDates: [], pendingTasks: [], subjectDetails: [], avgFinalAllSubjects: 0, hasAnySubjectData: false };
    const currentPeriod = activePeriodName || currentDatePeriodName;

    // 1. Kumpulkan seluruh periode kronologis (historis + semester aktif)
    const periodOrderMap = {};
    waliActiveHistoricalGrades.forEach(h => {
        if (h.periode !== currentPeriod) {
            periodOrderMap[h.periode] = h.urutan_semester || 1;
        }
    });
    const sortedHistPeriods = Object.keys(periodOrderMap).sort((a, b) => periodOrderMap[a] - periodOrderMap[b]);
    const allPeriods = [...sortedHistPeriods, currentPeriod];

    // 2. Kumpulkan seluruh nama mata pelajaran unik
    const allMapelNames = [...new Set([
        ...waliActiveHistoricalGrades.map(h => h.mapel),
        ...m.subjectDetails.map(sb => sb.mapel)
    ].filter(Boolean))];

    // 3. Matriks Nilai per Mapel per Periode
    const mapelSeries = {};
    allMapelNames.forEach(mpl => {
        mapelSeries[mpl] = allPeriods.map(per => {
            if (per === currentPeriod) {
                const cur = m.subjectDetails.find(x => x.mapel.toLowerCase() === mpl.toLowerCase());
                return cur && cur.hasData ? Number(cur.finalVal.toFixed(1)) : null;
            }
            const hist = waliActiveHistoricalGrades.find(x => x.periode === per && x.mapel.toLowerCase() === mpl.toLowerCase());
            return hist ? Number(Number(hist.nilai_akhir).toFixed(1)) : null;
        });
    });

    // 4. Rata-rata keseluruhan per periode
    const periodAverages = allPeriods.map((per, pIdx) => {
        const vals = allMapelNames.map(mpl => mapelSeries[mpl][pIdx]).filter(v => v !== null && !isNaN(v));
        return vals.length > 0 ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)) : null;
    });

    // 5. Ringkasan Kumulatif per Mapel
    const cumulativeSummary = allMapelNames.map(mpl => {
        const vals = mapelSeries[mpl].filter(v => v !== null && !isNaN(v));
        const curObj = m.subjectDetails.find(x => x.mapel.toLowerCase() === mpl.toLowerCase());
        const avg = vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
        const maxVal = vals.length ? Math.max(...vals) : 0;
        const minVal = vals.length ? Math.min(...vals) : 0;
        const currentVal = curObj && curObj.hasData ? curObj.finalVal : (vals.length ? vals[vals.length - 1] : null);
        const kkm = curObj ? curObj.kkm : 75;
        return {
            mapel: mpl,
            guru: curObj?.guru || 'Riwayat Rapor',
            avg,
            maxVal,
            minVal,
            currentVal,
            kkm,
            tuntas: currentVal !== null ? currentVal >= kkm : true
        };
    });

    // 6. Agregasi Rumpun untuk Radar Chart & Strength/Weakness
    const rumpunBuckets = {
        'Sains & Matematika': [],
        'Teknologi & Praktis': [],
        'Bahasa & Linguistik': [],
        'Sosial & Humaniora': []
    };
    cumulativeSummary.forEach(item => {
        if (item.currentVal !== null) {
            const r = classifySubjectRumpun(item.mapel);
            rumpunBuckets[r].push(item.currentVal);
        }
    });

    const getBucketAvg = (key) => {
        const arr = rumpunBuckets[key];
        return arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)) : 75;
    };

    const karakterScore = Number(((m.attRate * 0.6) + (m.taskCompletionRate * 0.4)).toFixed(1));
    const radarLabels = ['Sains & Matematika', 'Teknologi & Praktis', 'Bahasa & Linguistik', 'Sosial & Humaniora', 'Karakter & Disiplin'];
    const radarScores = [
        getBucketAvg('Sains & Matematika'),
        getBucketAvg('Teknologi & Praktis'),
        getBucketAvg('Bahasa & Linguistik'),
        getBucketAvg('Sosial & Humaniora'),
        karakterScore
    ];

    waliCurrentTimelineData = { allPeriods, allMapelNames, mapelSeries, periodAverages, cumulativeSummary };
    waliCurrentSWData = { radarLabels, radarScores, rumpunBuckets, karakterScore };
    return { m, timeline: waliCurrentTimelineData, sw: waliCurrentSWData };
}

function renderWali360Visuals(studentId) {
    const theme = getChartThemeColors();
    const { m, timeline, sw } = buildWaliTimelineAndSW(studentId);

    // --- CHART 1: AREA LINE CHART TREN LINTAS SEMESTER ---
    destroyChart('chartWaliSemesterTrend');
    const cTrend = document.getElementById('chartWaliSemesterTrend');
    if (cTrend) {
        const validPairs = timeline.allPeriods.map((p, idx) => ({ p, v: timeline.periodAverages[idx] })).filter(x => x.v !== null);
        const labels = validPairs.length ? validPairs.map(x => x.p) : [activePeriodName];
        const values = validPairs.length ? validPairs.map(x => x.v) : [0];

        const pill = document.getElementById('w360-trend-pill');
        if (pill && values.length >= 2) {
            const diff = values[values.length - 1] - values[0];
            pill.innerText = diff > 1 ? `📈 Naik +${diff.toFixed(1)}` : diff < -1 ? `📉 Turun ${diff.toFixed(1)}` : '➡️ Stabil';
            pill.className = `px-2 py-0.5 rounded-full text-[10px] font-extrabold ${diff > 1 ? 'bg-emerald-100 text-emerald-700' : diff < -1 ? 'bg-rose-100 text-rose-700' : 'bg-blue-100 text-blue-700'}`;
        }

        chartInstances['chartWaliSemesterTrend'] = new Chart(cTrend, {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: 'Rata-rata Nilai',
                    data: values,
                    borderColor: '#3b82f6',
                    backgroundColor: 'rgba(59, 130, 246, 0.16)',
                    pointBackgroundColor: '#2563eb',
                    pointRadius: 5,
                    borderWidth: 2.5,
                    fill: true,
                    tension: 0.35
                }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                scales: {
                    x: { ticks: { color: theme.text, font: { size: 10 } }, grid: { color: theme.grid } },
                    y: { min: 50, max: 100, ticks: { color: theme.text, font: { size: 10 } }, grid: { color: theme.grid } }
                },
                plugins: { legend: { display: false }, tooltip: { backgroundColor: theme.tooltipBg } }
            }
        });
    }

    // --- CHART 2: BAR CHART CAPAIAN SEMESTER BERJALAN + GARIS KKM ---
    destroyChart('chartWaliCurrentBar');
    const cBar = document.getElementById('chartWaliCurrentBar');
    if (cBar) {
        const curSubjects = m.subjectDetails.filter(sb => sb.hasData);
        const labels = curSubjects.length ? curSubjects.map(sb => sb.mapel) : ['Belum Ada Nilai'];
        const values = curSubjects.length ? curSubjects.map(sb => Number(sb.finalVal.toFixed(1))) : [0];
        const colors = curSubjects.length
            ? curSubjects.map(sb => sb.finalVal >= 85 ? '#6366f1' : sb.finalVal >= sb.kkm ? '#10b981' : '#f43f5e')
            : ['#cbd5e1'];

        const belowCount = curSubjects.filter(sb => sb.finalVal < sb.kkm).length;
        const belowPill = document.getElementById('w360-below-kkm-pill');
        if (belowPill) {
            belowPill.innerText = belowCount > 0 ? `⚠️ ${belowCount} Mapel < KKM` : '✅ Semua Tuntas KKM';
            belowPill.className = `px-2 py-0.5 rounded-full text-[10px] font-extrabold ${belowCount > 0 ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`;
        }

        chartInstances['chartWaliCurrentBar'] = new Chart(cBar, {
            type: 'bar',
            data: {
                labels,
                datasets: [
                    { label: 'Nilai Akhir', data: values, backgroundColor: colors, borderRadius: 6, barPercentage: 0.6 },
                    { type: 'line', label: 'Batas KKM (75)', data: labels.map(() => 75), borderColor: '#f59e0b', borderDash: [5, 5], borderWidth: 1.5, pointRadius: 0, fill: false }
                ]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                scales: {
                    x: { ticks: { color: theme.text, font: { size: 10 } }, grid: { display: false } },
                    y: { min: 0, max: 100, ticks: { color: theme.text, font: { size: 10 } }, grid: { color: theme.grid } }
                },
                plugins: { legend: { display: false }, tooltip: { backgroundColor: theme.tooltipBg } }
            }
        });
    }

    // --- CHART 3: DONUT KEHADIRAN + PILLS + TUNGGAKAN ---
    destroyChart('chartWaliAttDonut');
    const cDonut = document.getElementById('chartWaliAttDonut');
    if (cDonut) {
        const tot = m.h + m.s + m.i + m.a;
        chartInstances['chartWaliAttDonut'] = new Chart(cDonut, {
            type: 'doughnut',
            data: {
                labels: tot > 0 ? ['Hadir', 'Sakit', 'Izin', 'Alpa'] : ['Belum Ada'],
                datasets: [{ data: tot > 0 ? [m.h, m.s, m.i, m.a] : [1], backgroundColor: tot > 0 ? ['#10b981', '#f59e0b', '#3b82f6', '#f43f5e'] : ['#cbd5e1'], borderWidth: 0 }]
            },
            options: { responsive: true, maintainAspectRatio: false, cutout: '68%', plugins: { legend: { display: false } } }
        });
    }

    document.getElementById('w360-att-pills').innerHTML = `
        <div class="p-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800"><b class="text-xs text-emerald-700 dark:text-emerald-300 block">${m.h}</b><span class="text-[9px] text-emerald-600 font-bold">Hadir</span></div>
        <div class="p-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800"><b class="text-xs text-amber-700 dark:text-amber-300 block">${m.s}</b><span class="text-[9px] text-amber-600 font-bold">Sakit</span></div>
        <div class="p-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800"><b class="text-xs text-blue-700 dark:text-blue-300 block">${m.i}</b><span class="text-[9px] text-blue-600 font-bold">Izin</span></div>
        <div class="p-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800"><b class="text-xs text-rose-700 dark:text-rose-300 block">${m.a}</b><span class="text-[9px] text-rose-600 font-bold">Alpa</span></div>
    `;

    document.getElementById('w360-absence-dates').innerHTML = m.absenceDates.length
        ? `<b>Catatan Ketidakhadiran:</b><br>` + m.absenceDates.map(d => `• ${d}`).join('<br>')
        : `<span class="text-emerald-700 dark:text-emerald-400 font-semibold">✅ Tidak ada catatan ketidakhadiran (S/I/A).</span>`;

    document.getElementById('w360-pending-badge').innerText = `${m.pendingTasks.length} Tunggakan`;
    document.getElementById('w360-pending-list').innerHTML = m.pendingTasks.length
        ? m.pendingTasks.map(t => `<div class="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs flex justify-between items-center"><div><b class="text-rose-800 dark:text-rose-300">${t.mapel}</b> — ${t.judul}</div><span class="text-[10px] font-bold px-2 py-0.5 rounded bg-white dark:bg-slate-800 text-rose-700 dark:text-rose-300">${t.kategori}</span></div>`).join('')
        : `<div class="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 font-bold">🎉 Seluruh tugas lintas mapel telah terkumpul!</div>`;

    // --- SUB-TAB 2: MULTI-LINE TREN PER MATA PELAJARAN ---
    const filterSel = document.getElementById('w360-mapel-filter');
    if (filterSel) {
        const prevVal = filterSel.value;
        filterSel.innerHTML = `<option value="all">Semua Mata Pelajaran (${timeline.allMapelNames.length})</option>` +
            timeline.allMapelNames.map(mpl => `<option value="${mpl}">${mpl}</option>`).join('');
        if (timeline.allMapelNames.includes(prevVal)) filterSel.value = prevVal;
    }
    renderWaliMapelTrendChart();

    const focusBox = document.getElementById('w360-focus-badges');
    if (focusBox) {
        const remedialMapels = timeline.cumulativeSummary.filter(x => x.currentVal !== null && x.currentVal < x.kkm).map(x => x.mapel);
        const topMapels = timeline.cumulativeSummary.filter(x => x.currentVal !== null && x.currentVal >= 85).map(x => x.mapel);
        focusBox.innerHTML = [
            remedialMapels.length ? `<span class="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-rose-600 text-white">Fokus Remedial: ${remedialMapels.join(', ')}</span>` : '',
            topMapels.length ? `<span class="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-emerald-600 text-white">Pertahankan: ${topMapels.join(', ')}</span>` : ''
        ].join('');
    }

    const subjTbody = document.getElementById('w360-subjects-tbody');
    if (subjTbody) {
        subjTbody.innerHTML = timeline.cumulativeSummary.length
            ? timeline.cumulativeSummary.map(sb => `
                <tr>
                    <td class="p-2.5 font-bold text-slate-900 dark:text-white">${sb.mapel}</td>
                    <td class="p-2.5 text-slate-500">${sb.guru}</td>
                    <td class="p-2.5 text-center font-bold">${sb.avg > 0 ? sb.avg.toFixed(1) : '-'}</td>
                    <td class="p-2.5 text-center text-emerald-600 font-bold">${sb.maxVal > 0 ? sb.maxVal.toFixed(1) : '-'}</td>
                    <td class="p-2.5 text-center text-amber-600 font-bold">${sb.minVal > 0 ? sb.minVal.toFixed(1) : '-'}</td>
                    <td class="p-2.5 text-center font-extrabold text-blue-700 dark:text-blue-400">${sb.currentVal !== null ? sb.currentVal.toFixed(1) : '-'}</td>
                    <td class="p-2.5 text-center"><span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${sb.currentVal === null ? 'bg-slate-100 text-slate-500' : sb.tuntas ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}">${sb.currentVal === null ? 'Belum Ada Nilai' : sb.tuntas ? 'Tuntas' : 'Remedial'}</span></td>
                </tr>
            `).join('')
            : `<tr><td colspan="7" class="p-4 text-center text-slate-400 italic">Belum ada data mata pelajaran.</td></tr>`;
    }

    // --- SUB-TAB 3: RADAR CHART & RUMPUN STRENGTH / WEAKNESS ---
    destroyChart('chartWaliRadarSW');
    const cRadar = document.getElementById('chartWaliRadarSW');
    if (cRadar) {
        chartInstances['chartWaliRadarSW'] = new Chart(cRadar, {
            type: 'radar',
            data: {
                labels: sw.radarLabels,
                datasets: [
                    {
                        label: 'Kompetensi Siswa',
                        data: sw.radarScores,
                        backgroundColor: 'rgba(59, 130, 246, 0.25)',
                        borderColor: '#2563eb',
                        pointBackgroundColor: '#2563eb',
                        borderWidth: 2
                    },
                    {
                        label: 'Batas Standar KKM (75)',
                        data: [75, 75, 75, 75, 75],
                        backgroundColor: 'rgba(245, 158, 11, 0.05)',
                        borderColor: '#f59e0b',
                        borderDash: [4, 4],
                        pointRadius: 0,
                        borderWidth: 1.5
                    }
                ]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                scales: {
                    r: {
                        min: 40, max: 100,
                        ticks: { display: false },
                        pointLabels: { color: theme.text, font: { size: 10, weight: 'bold' } },
                        grid: { color: theme.grid },
                        angleLines: { color: theme.grid }
                    }
                },
                plugins: { legend: { position: 'bottom', labels: { color: theme.text, boxWidth: 10, font: { size: 10 } } } }
            }
        });
    }

    const rumpunBox = document.getElementById('w360-rumpun-bars');
    if (rumpunBox) {
        const items = sw.radarLabels.map((lbl, idx) => ({ lbl, score: sw.radarScores[idx] }));
        rumpunBox.innerHTML = items.map(it => {
            const tier = it.score >= 82 ? { tag: 'Tinggi (Strength)', bar: 'bg-emerald-500', txt: 'text-emerald-700 dark:text-emerald-400' }
                : it.score >= 75 ? { tag: 'Stabil', bar: 'bg-blue-500', txt: 'text-blue-700 dark:text-blue-400' }
                : { tag: 'Perlu Penguatan', bar: 'bg-rose-500', txt: 'text-rose-700 dark:text-rose-400' };
            return `
                <div class="space-y-1">
                    <div class="flex justify-between font-bold">
                        <span>${it.lbl}</span>
                        <span class="${tier.txt}">${it.score.toFixed(1)} — ${tier.tag}</span>
                    </div>
                    <div class="w-full bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
                        <div class="${tier.bar} h-full rounded-full" style="width:${Math.min(100, it.score)}%"></div>
                    </div>
                </div>
            `;
        }).join('');
    }

    const swBadgesBox = document.getElementById('w360-sw-badges');
    if (swBadgesBox) {
        const badges = [];
        const sortedItems = sw.radarLabels.map((lbl, idx) => ({ lbl, score: sw.radarScores[idx] })).sort((a, b) => b.score - a.score);
        if (sortedItems[0]?.score >= 80) badges.push(`<span class="px-3 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-extrabold">🏆 Unggul di ${sortedItems[0].lbl}</span>`);
        if (m.attRate >= 95 && m.pendingTasks.length === 0) badges.push(`<span class="px-3 py-1 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-xs font-extrabold">⭐ Kedisiplinan & Tugas Teladan</span>`);
        const weak = sortedItems[sortedItems.length - 1];
        if (weak && weak.score < 75) badges.push(`<span class="px-3 py-1 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-extrabold">📌 Pendampingan ${weak.lbl}</span>`);
        swBadgesBox.innerHTML = badges.length ? badges.join('') : `<span class="text-xs text-slate-400 italic">Tambahkan nilai mata pelajaran untuk melihat lencana kompetensi otomatis.</span>`;
    }
}

function renderWaliMapelTrendChart() {
    const cMulti = document.getElementById('chartWaliAllMapelTrend');
    if (!cMulti || !waliCurrentTimelineData) return;
    const theme = getChartThemeColors();
    const selectedMpl = document.getElementById('w360-mapel-filter')?.value || 'all';
    const palette = ['#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#06b6d4', '#ec4899'];

    const targetMapels = selectedMpl === 'all'
        ? waliCurrentTimelineData.allMapelNames
        : waliCurrentTimelineData.allMapelNames.filter(m => m === selectedMpl);

    const datasets = targetMapels.map((mpl, idx) => ({
        label: mpl,
        data: waliCurrentTimelineData.mapelSeries[mpl],
        borderColor: palette[idx % palette.length],
        backgroundColor: palette[idx % palette.length],
        borderWidth: 2.5,
        pointRadius: 4,
        spanGaps: true,
        tension: 0.25
    }));

    datasets.push({
        label: 'Batas KKM (75)',
        data: waliCurrentTimelineData.allPeriods.map(() => 75),
        borderColor: '#94a3b8',
        borderDash: [5, 5],
        borderWidth: 1.5,
        pointRadius: 0
    });

    destroyChart('chartWaliAllMapelTrend');
    chartInstances['chartWaliAllMapelTrend'] = new Chart(cMulti, {
        type: 'line',
        data: { labels: waliCurrentTimelineData.allPeriods, datasets },
        options: {
            responsive: true, maintainAspectRatio: false,
            scales: {
                x: { ticks: { color: theme.text, font: { size: 10 } }, grid: { color: theme.grid } },
                y: { min: 50, max: 100, ticks: { color: theme.text, font: { size: 10 } }, grid: { color: theme.grid } }
            },
            plugins: { legend: { position: 'top', labels: { color: theme.text, boxWidth: 10, font: { size: 10 } } }, tooltip: { backgroundColor: theme.tooltipBg } }
        }
    });
}

// ==================== 10B. ENGINE ANALISIS AI GEMINI (HEMAT TOKEN / CACHE) ====================
function buildWaliStudentSummaryPayload(studentId) {
    const s = allStudentsGlobal.find(x => Number(x.id) === Number(studentId));
    const m = waliMetricsCache[Number(studentId)] || { h: 0, s: 0, i: 0, a: 0, attRate: 100, pendingTasks: [], subjectDetails: [] };
    return {
        nama: s?.nama || 'Siswa',
        kelas: s?.classes?.nama_kelas || '-',
        periode_aktif: activePeriodName || currentDatePeriodName,
        kehadiran: {
            persentase: `${m.attRate.toFixed(0)}%`,
            hadir: m.h, sakit: m.s, izin: m.i, alpa: m.a
        },
        riwayat_semester_lalu: waliActiveHistoricalGrades.map(h => ({
            periode: h.periode, mapel: h.mapel, nilai: Number(h.nilai_akhir)
        })),
        capaian_semester_berjalan: m.subjectDetails.filter(sb => sb.hasData).map(sb => ({
            mapel: sb.mapel, nilai: Number(sb.finalVal.toFixed(1)), kkm: sb.kkm
        })),
        profil_rumpun: waliCurrentSWData ? waliCurrentSWData.radarLabels.map((lbl, idx) => ({
            dimensi: lbl, skor: waliCurrentSWData.radarScores[idx]
        })) : [],
        jumlah_tugas_tertunggak: m.pendingTasks.length,
        daftar_tunggakan: m.pendingTasks.slice(0, 6).map(t => `${t.mapel}: ${t.judul}`)
    };
}

function computeDataFingerprint(obj) {
    const str = JSON.stringify(obj);
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash) + str.charCodeAt(i);
        hash |= 0;
    }
    return `fp_${Math.abs(hash)}_${str.length}`;
}

function formatAIAnalysisHTML(rawText) {
    if (!rawText) return '';
    return rawText
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => `<p>${line}</p>`)
        .join('');
}

async function loadWaliCachedAIAnalysis(studentId) {
    const outBox = document.getElementById('w360-ai-output');
    const badge = document.getElementById('w360-ai-badge');
    if (!outBox || !badge) return;

    const summary = buildWaliStudentSummaryPayload(studentId);
    const currentFp = computeDataFingerprint(summary);

    const { data: cached } = await db.from('wali_ai_analyses')
        .select('*')
        .eq('student_id', studentId)
        .maybeSingle();

    if (cached && cached.ringkasan_ai) {
        waliCurrentAIAnalysisText = cached.ringkasan_ai;
        outBox.innerHTML = formatAIAnalysisHTML(cached.ringkasan_ai);
        if (cached.data_fingerprint === currentFp) {
            badge.innerText = '✨ Tersimpan (0 Token)';
            badge.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-700 shrink-0';
        } else {
            badge.innerText = '🔄 Ada Pembaruan Data';
            badge.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800 shrink-0';
        }
    } else {
        waliCurrentAIAnalysisText = '';
        badge.innerText = 'Siap Analisis';
        badge.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-100 dark:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 shrink-0';
        outBox.innerHTML = `<p class="text-slate-400 italic">Klik tombol <b>✨ Analisis AI</b> di bawah untuk membaca tren nilai lintas semester, kekuatan (strength), dan tantangan belajar siswa ini.</p>`;
    }
}

async function runWaliAIAnalysis(forceRefresh = true) {
    if (!activeWaliStudentId) return;
    const outBox = document.getElementById('w360-ai-output');
    const badge = document.getElementById('w360-ai-badge');
    const btn = document.getElementById('btn-run-wali-ai');

    const summary = buildWaliStudentSummaryPayload(activeWaliStudentId);
    const currentFp = computeDataFingerprint(summary);

    if (!forceRefresh) {
        const { data: cached } = await db.from('wali_ai_analyses').select('*').eq('student_id', activeWaliStudentId).maybeSingle();
        if (cached && cached.data_fingerprint === currentFp) {
            waliCurrentAIAnalysisText = cached.ringkasan_ai;
            outBox.innerHTML = formatAIAnalysisHTML(cached.ringkasan_ai);
            badge.innerText = '✨ Hemat Token (0 Token)';
            return;
        }
    }

    btn.disabled = true;
    badge.innerText = '⏳ Menganalisis...';
    outBox.innerHTML = `<p class="text-indigo-600 dark:text-indigo-400 font-bold animate-pulse">🤖 Sedang menganalisis grafik perkembangan lintas semester & profil kompetensi siswa...</p>`;

    try {
        let data = null;
        let handledByExpress = false;

        if (typeof guruChatIsStaticHost === 'undefined' || guruChatIsStaticHost !== true) {
            try {
                const res = await fetch('/api/gemini/wali-analysis', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify({
                        teacherId: currentUser.id,
                        studentSummary: summary
                    })
                });
                const ct = (res.headers.get('content-type') || '').toLowerCase();
                const isExplicitStatic = res.status === 404 || res.status === 405 || res.status === 501 || ct.includes('text/html');
                if (!isExplicitStatic) {
                    const json = await res.json().catch(() => ({}));
                    handledByExpress = true;
                    if (!res.ok || !json?.success) {
                        throw new Error(json?.error || `Gagal analisis AI (HTTP ${res.status}).`);
                    }
                    data = json;
                }
            } catch (expressErr) {
                if (handledByExpress) throw expressErr;
            }
        }

        if (!handledByExpress) {
            const { data: edgeData, error } = await db.functions.invoke('ai-advisor', {
                body: {
                    teacher_id: currentUser.id,
                    student_summary: summary
                }
            });

            if (error || !edgeData?.success) {
                const realErr = typeof extractSupabaseEdgeErrorMessage === 'function'
                    ? await extractSupabaseEdgeErrorMessage(edgeData, error, 'Gagal terhubung ke layanan AI.')
                    : (edgeData?.error || error?.message || 'Gagal terhubung ke layanan AI.');
                throw new Error(realErr);
            }
            data = edgeData;
        }

        waliCurrentAIAnalysisText = data.analysis;
        outBox.innerHTML = formatAIAnalysisHTML(data.analysis);
        badge.innerText = data.key_source === 'personal' ? '✨ AI Mandiri Aktif' : '✨ AI Sekolah Aktif';
        badge.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-700 shrink-0';

        await db.from('wali_ai_analyses').upsert({
            student_id: activeWaliStudentId,
            periode: activePeriodName || currentDatePeriodName,
            data_fingerprint: currentFp,
            ringkasan_ai: data.analysis,
            model_used: data.model || 'gemini-3.5-flash-lite',
            updated_at: new Date().toISOString()
        });

        showToast('✅ Analisis AI selesai & disimpan ke cache!');
    } catch (err) {
        badge.innerText = '⚠️ Perlu API Key';
        badge.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-100 text-rose-700 shrink-0';
        outBox.innerHTML = `<p class="text-rose-600 font-bold">⚠️ ${err.message}</p><p class="text-[11px] text-slate-500">Anda dapat menempelkan API Key gratis di menu <b>Pengaturan</b> atau menekan tombol <b>Buka Prompt di Gemini Web</b> di bawah.</p>`;
    } finally {
        btn.disabled = false;
    }
}

async function saveWaliAIToJournal() {
    if (!activeWaliStudentId || !waliCurrentAIAnalysisText) {
        return showToast('Jalankan Analisis AI terlebih dahulu sebelum menyimpan ke jurnal!', 'error');
    }
    const todayStr = new Date().toISOString().split('T')[0];
    const cleanSummary = waliCurrentAIAnalysisText.replace(/\*\*/g, '');
    const { error } = await db.from('wali_logs').insert([{
        teacher_id: currentUser.id,
        student_id: activeWaliStudentId,
        tanggal: todayStr,
        topik: `Evaluasi Perkembangan Belajar (${activePeriodName})`,
        catatan: cleanSummary,
        tindak_lanjut: 'Pemantauan berkala oleh Guru Wali'
    }]);
    if (error) return showToast('Gagal menyimpan ke jurnal: ' + error.message, 'error');
    showToast('✅ Hasil analisis AI berhasil dicatat ke Jurnal Bimbingan!');
    await loadWaliLogsList(activeWaliStudentId);
}

function openWaliGeminiWebFallback() {
    if (!activeWaliStudentId) return;
    const summary = buildWaliStudentSummaryPayload(activeWaliStudentId);
    const promptText = `Analisislah perkembangan hasil belajar siswa SMA berikut secara objektif, ringkas, dan berbasis data (tren lintas semester, perbandingan per mata pelajaran, kekuatan/strength, kelemahan/weakness, serta kaitannya dengan kehadiran & tunggakan tugas):\n\n${JSON.stringify(summary, null, 2)}`;
    navigator.clipboard.writeText(promptText);
    showToast('📋 Prompt data siswa disalin! Tempel (Ctrl+V) di tab Gemini Web.');
    window.open('https://gemini.google.com/app', '_blank');
}

async function loadWaliLogsList(studentId) {
    const { data: logs } = await db.from('wali_logs').select('*').eq('student_id', studentId).order('tanggal', { ascending: false });
    waliActiveLogsCache = logs || [];
    const box = document.getElementById('w360-logs-list');
    if (!box) return;
    box.innerHTML = waliActiveLogsCache.map(l => `
        <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border dark:border-slate-700 text-xs">
            <div class="font-extrabold text-slate-900 dark:text-white">${l.tanggal} — ${l.topik}</div>
            <p class="text-slate-600 dark:text-slate-300 mt-1 whitespace-pre-line">${l.catatan}</p>
            ${l.tindak_lanjut ? `<p class="text-[11px] text-blue-700 dark:text-blue-400 font-semibold mt-1">Tindak Lanjut: ${l.tindak_lanjut}</p>` : ''}
        </div>
    `).join('') || `<p class="text-xs text-slate-400 italic">Belum ada catatan bimbingan.</p>`;
}

async function addWaliCounselingLog(e) {
    e.preventDefault();
    await db.from('wali_logs').insert([{
        teacher_id: currentUser.id, student_id: activeWaliStudentId,
        tanggal: document.getElementById('w360-log-date').value,
        topik: document.getElementById('w360-log-topic').value,
        catatan: document.getElementById('w360-log-note').value,
        tindak_lanjut: document.getElementById('w360-log-tindak').value
    }]);
    e.target.reset();
    showToast('✅ Jurnal bimbingan dicatat');
    await loadWaliLogsList(activeWaliStudentId);
}

async function printWali360PDF() {
    if (!activeWaliStudentId) return;
    if (!(await ensureJsPdfLoaded())) return;

    const btn = document.getElementById('btn-print-wali-360-pdf');
    const prevBtnHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>Menyusun PDF...</span>`;
    }

    try {
        await new Promise(resolve => setTimeout(resolve, 40));

        const s = allStudentsGlobal.find(x => Number(x.id) === Number(activeWaliStudentId));
        const built = buildWaliTimelineAndSW(activeWaliStudentId);
        const m = built.m;
        const timeline = built.timeline;
        const sw = built.sw;

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        const pageW = doc.internal.pageSize.getWidth();
        const pageH = doc.internal.pageSize.getHeight();
        const marginX = 14;
        const contentW = pageW - marginX * 2;

        const studentName = pdfSanitizeText(s?.nama || 'Siswa Binaan');
        const studentNisn = pdfSanitizeText(s?.nisn || '-');
        const studentClass = pdfSanitizeText(s?.classes?.nama_kelas || '-');
        const guruWaliName = pdfSanitizeText(currentUser?.nama_lengkap || 'Guru Wali');
        const periodLabel = pdfSanitizeText(activePeriodName || currentDatePeriodName || '-');
        const printedAt = new Date().toLocaleString('id-ID', {
            day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
        });

        const ewsMeta = m.ews === 'kritis'
            ? { label: 'PRIORITAS KRITIS', bg: [225, 29, 72], lightBg: [254, 226, 226], text: [159, 18, 57] }
            : m.ews === 'waspada'
                ? { label: 'PERLU PANTAUAN', bg: [217, 119, 6], lightBg: [254, 243, 199], text: [146, 64, 14] }
                : { label: 'STATUS AMAN', bg: [5, 150, 105], lightBg: [209, 250, 229], text: [6, 95, 70] };

        const curSubjects = (m.subjectDetails || []).filter(sb => sb.hasData);
        const tuntasSubjectsCount = curSubjects.filter(sb => sb.finalVal >= sb.kkm).length;
        const totAttLogs = (m.h || 0) + (m.s || 0) + (m.i || 0) + (m.a || 0);
        const hasAttData = totAttLogs > 0;
        const attPcts = hasAttData
            ? [
                Number(((m.h / totAttLogs) * 100).toFixed(1)),
                Number(((m.s / totAttLogs) * 100).toFixed(1)),
                Number(((m.i / totAttLogs) * 100).toFixed(1)),
                Number(((m.a / totAttLogs) * 100).toFixed(1))
            ]
            : [100];

        // ---- RENDER 4 GRAFIK OFFSCREEN RESOLUSI TINGGI (PRINT-READY LIGHT MODE) ----
        // Chart 1: Tren Nilai Lintas Semester
        const validTrendPairs = timeline.allPeriods
            .map((p, idx) => ({ p: pdfSanitizeText(p), v: timeline.periodAverages[idx] }))
            .filter(x => x.v !== null && !isNaN(x.v));
        const trendLabels = validTrendPairs.length ? validTrendPairs.map(x => x.p.replace(/^Semester\s+/i, 'Smt ')) : [periodLabel.replace(/^Semester\s+/i, 'Smt ')];
        const trendValues = validTrendPairs.length ? validTrendPairs.map(x => x.v) : [0];
        let trendDeltaLabel = 'Stabil';
        if (trendValues.length >= 2) {
            const diff = trendValues[trendValues.length - 1] - trendValues[0];
            trendDeltaLabel = diff > 1 ? `Naik +${diff.toFixed(1)}` : diff < -1 ? `Turun ${diff.toFixed(1)}` : 'Stabil';
        }

        const trendChartImg = renderOffscreenChartDataUrl(520, 290, () => ({
            type: 'line',
            data: {
                labels: trendLabels,
                datasets: [
                    {
                        label: 'Rata-rata Nilai',
                        data: trendValues,
                        borderColor: '#4f46e5',
                        backgroundColor: 'rgba(79, 70, 229, 0.16)',
                        borderWidth: 3,
                        pointBackgroundColor: '#4338ca',
                        pointBorderColor: '#ffffff',
                        pointBorderWidth: 2,
                        pointRadius: 5,
                        fill: true,
                        tension: 0.32
                    },
                    {
                        label: 'Batas KKM (75)',
                        data: trendLabels.map(() => 75),
                        borderColor: '#f59e0b',
                        borderDash: [6, 5],
                        borderWidth: 1.8,
                        pointRadius: 0,
                        fill: false
                    }
                ]
            },
            options: {
                layout: { padding: { top: 24, bottom: 8, left: 6, right: 14 } },
                scales: {
                    x: { ticks: { color: '#334155', font: { size: 11, weight: 'bold' } }, grid: { color: '#f1f5f9' } },
                    y: { min: 40, max: 100, ticks: { color: '#475569', stepSize: 15, font: { size: 11 } }, grid: { color: '#e2e8f0' } }
                },
                plugins: { legend: { display: false } }
            },
            plugins: [{
                id: 'waliTrendLabels',
                afterDatasetsDraw(chart) {
                    if (!validTrendPairs.length) return;
                    const c = chart.ctx;
                    const meta = chart.getDatasetMeta(0);
                    c.save();
                    c.fillStyle = '#312e81';
                    c.font = 'bold 12px Helvetica, Arial, sans-serif';
                    c.textAlign = 'center';
                    c.textBaseline = 'bottom';
                    meta.data.forEach((pt, idx) => {
                        c.fillText(`${trendValues[idx].toFixed(1)}`, pt.x, pt.y - 7);
                    });
                    c.restore();
                }
            }]
        }));

        // Chart 2: Capaian Semester Berjalan Per Mata Pelajaran + Garis KKM
        const curSubLabels = curSubjects.length
            ? curSubjects.map(sb => {
                const clean = pdfSanitizeText(sb.mapel);
                return clean.length > 13 ? clean.slice(0, 12) + '.' : clean;
            })
            : ['Belum Ada Nilai'];
        const curSubVals = curSubjects.length ? curSubjects.map(sb => Number(sb.finalVal.toFixed(1))) : [0];
        const curSubColors = curSubjects.length
            ? curSubjects.map(sb => sb.finalVal >= 85 ? '#4f46e5' : sb.finalVal >= sb.kkm ? '#10b981' : '#f43f5e')
            : ['#cbd5e1'];

        const currentBarImg = renderOffscreenChartDataUrl(520, 290, () => ({
            type: 'bar',
            data: {
                labels: curSubLabels,
                datasets: [
                    {
                        label: 'Nilai Akhir',
                        data: curSubVals,
                        backgroundColor: curSubColors,
                        borderRadius: 7,
                        maxBarThickness: 44
                    },
                    {
                        type: 'line',
                        label: 'KKM (75)',
                        data: curSubLabels.map(() => 75),
                        borderColor: '#f59e0b',
                        borderDash: [6, 5],
                        borderWidth: 2,
                        pointRadius: 0,
                        fill: false
                    }
                ]
            },
            options: {
                layout: { padding: { top: 24, bottom: 6, left: 6, right: 12 } },
                scales: {
                    x: { ticks: { color: '#334155', font: { size: 10, weight: 'bold' }, maxRotation: 25, minRotation: 0 }, grid: { display: false } },
                    y: { min: 0, max: 100, ticks: { color: '#475569', stepSize: 25, font: { size: 11 } }, grid: { color: '#e2e8f0' } }
                },
                plugins: { legend: { display: false } }
            },
            plugins: [{
                id: 'waliBarLabels',
                afterDatasetsDraw(chart) {
                    if (!curSubjects.length) return;
                    const c = chart.ctx;
                    const meta = chart.getDatasetMeta(0);
                    c.save();
                    c.fillStyle = '#0f172a';
                    c.font = 'bold 11px Helvetica, Arial, sans-serif';
                    c.textAlign = 'center';
                    c.textBaseline = 'bottom';
                    meta.data.forEach((bar, idx) => {
                        c.fillText(`${curSubVals[idx]}`, bar.x, bar.y - 4);
                    });
                    c.restore();
                }
            }]
        }));

        // Chart 3: Radar Kompetensi 5 Dimensi
        const radarShortLabels = ['Sains & Mat', 'Teknologi', 'Bahasa', 'Sosial Hum.', 'Karakter'];
        const radarImg = renderOffscreenChartDataUrl(500, 320, () => ({
            type: 'radar',
            data: {
                labels: radarShortLabels,
                datasets: [
                    {
                        label: 'Kompetensi Siswa',
                        data: sw.radarScores,
                        backgroundColor: 'rgba(79, 70, 229, 0.22)',
                        borderColor: '#4f46e5',
                        pointBackgroundColor: '#4338ca',
                        pointBorderColor: '#ffffff',
                        pointRadius: 4,
                        borderWidth: 2.5
                    },
                    {
                        label: 'Standar KKM (75)',
                        data: [75, 75, 75, 75, 75],
                        backgroundColor: 'rgba(245, 158, 11, 0.05)',
                        borderColor: '#f59e0b',
                        borderDash: [5, 5],
                        pointRadius: 0,
                        borderWidth: 1.8
                    }
                ]
            },
            options: {
                layout: { padding: { top: 8, bottom: 4, left: 10, right: 10 } },
                scales: {
                    r: {
                        min: 40,
                        max: 100,
                        ticks: { stepSize: 20, color: '#64748b', backdropColor: 'transparent', font: { size: 10 } },
                        pointLabels: { color: '#1e293b', font: { size: 12, weight: 'bold' } },
                        grid: { color: '#cbd5e1' },
                        angleLines: { color: '#cbd5e1' }
                    }
                },
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { color: '#334155', boxWidth: 12, padding: 10, font: { size: 11, weight: 'bold' } }
                    }
                }
            }
        }));

        // Chart 4: Doughnut Kehadiran Lintas Mapel
        const attDonutImg = renderOffscreenChartDataUrl(460, 240, () => ({
            type: 'doughnut',
            data: {
                labels: hasAttData
                    ? [`Hadir (${m.h})`, `Sakit (${m.s})`, `Izin (${m.i})`, `Alpa (${m.a})`]
                    : ['Belum Ada Data'],
                datasets: [{
                    data: attPcts,
                    backgroundColor: hasAttData ? ['#10b981', '#f59e0b', '#3b82f6', '#f43f5e'] : ['#e2e8f0'],
                    borderColor: '#ffffff',
                    borderWidth: 2
                }]
            },
            options: {
                cutout: '64%',
                layout: { padding: { top: 6, bottom: 6, left: 6, right: 10 } },
                plugins: {
                    legend: {
                        position: 'right',
                        labels: { color: '#1e293b', boxWidth: 12, padding: 10, font: { size: 12, weight: 'bold' } }
                    }
                }
            },
            plugins: [{
                id: 'waliAttCenter',
                afterDraw(chart) {
                    const meta = chart.getDatasetMeta(0);
                    if (!meta?.data?.[0]) return;
                    const { x, y } = meta.data[0];
                    const c = chart.ctx;
                    c.save();
                    c.textAlign = 'center';
                    c.textBaseline = 'middle';
                    c.fillStyle = '#0f172a';
                    c.font = 'bold 20px Helvetica, Arial, sans-serif';
                    c.fillText(hasAttData ? `${attPcts[0]}%` : '-', x, y - 6);
                    c.fillStyle = '#64748b';
                    c.font = 'bold 10px Helvetica, Arial, sans-serif';
                    c.fillText('Hadir', x, y + 12);
                    c.restore();
                }
            }]
        }));

        // ==================== HALAMAN 1: HEADER, KPI CARDS & VISUALISASI 360 ====================
        doc.setFillColor(49, 46, 129); // indigo-900
        doc.rect(0, 0, pageW, 38, 'F');
        doc.setFillColor(99, 102, 241); // indigo-500 strip
        doc.rect(0, 38, pageW, 1.8, 'F');

        doc.setTextColor(199, 210, 254);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.text('PANTAUBELAJAR  |  PEMBIMBINGAN AKADEMIK (GURU WALI 360)', marginX, 10.5);

        doc.setTextColor(255, 255, 255);
        doc.setFontSize(14.5);
        doc.text('LAPORAN PERKEMBANGAN AKADEMIK SISWA 360', marginX, 18.2);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(224, 231, 255);
        doc.text(`${studentName}`, marginX, 25.5);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.8);
        doc.text(`NISN: ${studentNisn}   |   Kelas: ${studentClass}   |   Periode: ${periodLabel}`, marginX, 31.5);

        // Right metadata & EWS badge
        doc.setFillColor(...ewsMeta.bg);
        doc.roundedRect(pageW - marginX - 44, 7.5, 44, 7.2, 2, 2, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.text(ewsMeta.label, pageW - marginX - 22, 12.2, { align: 'center' });

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        doc.setTextColor(224, 231, 255);
        doc.text(`Guru Wali: ${guruWaliName}`, pageW - marginX, 22, { align: 'right' });
        doc.text(`Dicetak: ${printedAt}`, pageW - marginX, 28.2, { align: 'right' });

        let curY = 45;

        // ---- 4 KARTU KPI VISUAL ----
        const cardGap = 3.5;
        const cardW = (contentW - cardGap * 3) / 4;
        const cardH = 26;

        const drawWaliKpi = (idx, accentRgb, title, bigVal, valRgb, footerFn) => {
            const x = marginX + idx * (cardW + cardGap);
            doc.setFillColor(255, 255, 255);
            doc.setDrawColor(226, 232, 240);
            doc.setLineWidth(0.35);
            doc.roundedRect(x, curY, cardW, cardH, 2.5, 2.5, 'FD');
            doc.setFillColor(...accentRgb);
            doc.roundedRect(x, curY, cardW, 2.2, 1.5, 1.5, 'F');
            doc.rect(x, curY + 1.1, cardW, 1.1, 'F');

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.2);
            doc.setTextColor(100, 116, 139);
            doc.text(title, x + 3, curY + 7);

            doc.setFontSize(14);
            doc.setTextColor(...valRgb);
            doc.text(bigVal, x + 3, curY + 14.5);

            footerFn(x + 3, curY + 17.3, cardW - 6);
        };

        // KPI 1: Kehadiran
        drawWaliKpi(0, [16, 185, 129], 'KEHADIRAN LINTAS MAPEL', `${(m.attRate || 0).toFixed(1)}%`, [15, 23, 42], (fx, fy, fw) => {
            doc.setFillColor(226, 232, 240);
            doc.roundedRect(fx, fy, fw, 2, 1, 1, 'F');
            if (hasAttData) {
                const segs = [
                    { v: m.h, c: [16, 185, 129] },
                    { v: m.s, c: [245, 158, 11] },
                    { v: m.i, c: [59, 130, 246] },
                    { v: m.a, c: [244, 63, 94] }
                ];
                let sx = fx;
                segs.forEach(sg => {
                    const w2 = (sg.v / totAttLogs) * fw;
                    if (w2 > 0.2) { doc.setFillColor(...sg.c); doc.rect(sx, fy, w2, 2, 'F'); sx += w2; }
                });
            }
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(100, 116, 139);
            doc.text(`H:${m.h}  S:${m.s}  I:${m.i}  A:${m.a}`, fx, fy + 5.5);
        });

        // KPI 2: Ketuntasan Tugas
        const taskRate = Number(m.taskCompletionRate ?? 100);
        drawWaliKpi(1, [37, 99, 235], 'KETUNTASAN TUGAS', `${taskRate.toFixed(1)}%`, [37, 99, 235], (fx, fy, fw) => {
            doc.setFillColor(226, 232, 240);
            doc.roundedRect(fx, fy, fw, 2, 1, 1, 'F');
            const fillW = Math.max(0, Math.min(fw, (taskRate / 100) * fw));
            if (fillW > 0.3) { doc.setFillColor(37, 99, 235); doc.roundedRect(fx, fy, fillW, 2, 1, 1, 'F'); }
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(m.pendingTasks.length > 0 ? 190 : 5, m.pendingTasks.length > 0 ? 18 : 150, m.pendingTasks.length > 0 ? 60 : 105);
            doc.text(m.pendingTasks.length > 0 ? `${m.pendingTasks.length} tugas tertunggak` : '0 tunggakan tugas', fx, fy + 5.5);
        });

        // KPI 3: Rata-rata Nilai Lintas Mapel
        const avgAll = m.hasAnySubjectData ? m.avgFinalAllSubjects : 0;
        const avgRgb = m.hasAnySubjectData && avgAll >= 75 ? [5, 150, 105] : [217, 119, 6];
        drawWaliKpi(2, [79, 70, 229], 'RATA-RATA LINTAS MAPEL', m.hasAnySubjectData ? avgAll.toFixed(1) : '-', avgRgb, (fx, fy) => {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(79, 70, 229);
            doc.text(`${tuntasSubjectsCount}/${curSubjects.length} mapel tuntas KKM`, fx, fy + 1.8);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(100, 116, 139);
            doc.text(`Tren: ${trendDeltaLabel}`, fx, fy + 5.5);
        });

        // KPI 4: Karakter & Disiplin
        const karScore = Number(sw.karakterScore || 0);
        const karTier = karScore >= 85 ? 'Teladan' : karScore >= 75 ? 'Baik / Stabil' : 'Perlu Penguatan';
        drawWaliKpi(3, ewsMeta.bg, 'KARAKTER & DISIPLIN', karScore.toFixed(1), ewsMeta.text, (fx, fy, fw) => {
            doc.setFillColor(226, 232, 240);
            doc.roundedRect(fx, fy, fw, 2, 1, 1, 'F');
            const fw2 = Math.max(0, Math.min(fw, (karScore / 100) * fw));
            if (fw2 > 0.3) { doc.setFillColor(...ewsMeta.bg); doc.roundedRect(fx, fy, fw2, 2, 1, 1, 'F'); }
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(71, 85, 105);
            doc.text(`Kategori: ${karTier}`, fx, fy + 5.5);
        });

        curY += cardH + 6;

        // ---- VISUALISASI GRAFIK BARIS 1: TREN SEMESTER & CAPAIAN MAPEL ----
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.8);
        doc.setTextColor(15, 23, 42);
        doc.text('ANALISIS GRAFIK PERKEMBANGAN & CAPAIAN AKADEMIK', marginX, curY);
        curY += 3.5;

        const halfW = (contentW - 4) / 2;
        const topChartH = 56;

        // Box Kiri: Tren Nilai Lintas Semester
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(marginX, curY, halfW, topChartH, 2.5, 2.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.3);
        doc.setTextColor(30, 41, 59);
        doc.text('Riwayat Nilai Lintas Semester', marginX + 3.5, curY + 5.6);
        doc.setFontSize(7.2);
        doc.setTextColor(79, 70, 229);
        doc.text(trendDeltaLabel, marginX + halfW - 3.5, curY + 5.6, { align: 'right' });
        doc.addImage(trendChartImg, 'PNG', marginX + 2, curY + 7.2, halfW - 4, topChartH - 9, undefined, 'FAST');

        // Box Kanan: Capaian Semester Berjalan
        const rightX = marginX + halfW + 4;
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(rightX, curY, halfW, topChartH, 2.5, 2.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.3);
        doc.setTextColor(30, 41, 59);
        doc.text('Capaian Semester Berjalan vs KKM', rightX + 3.5, curY + 5.6);
        doc.addImage(currentBarImg, 'PNG', rightX + 2, curY + 7.2, halfW - 4, topChartH - 9, undefined, 'FAST');

        curY += topChartH + 4.5;

        // ---- VISUALISASI GRAFIK BARIS 2: RADAR KOMPETENSI & PROFIL RUMPUN ----
        const midBoxH = 62;

        // Box Kiri: Radar Chart
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(marginX, curY, halfW, midBoxH, 2.5, 2.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.3);
        doc.setTextColor(30, 41, 59);
        doc.text('Radar Profil Kompetensi 5 Dimensi', marginX + 3.5, curY + 5.6);
        doc.addImage(radarImg, 'PNG', marginX + 3, curY + 7, halfW - 6, midBoxH - 9, undefined, 'FAST');

        // Box Kanan: Visual Progress Bars Rumpun (Strength & Weakness)
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(rightX, curY, halfW, midBoxH, 2.5, 2.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.3);
        doc.setTextColor(30, 41, 59);
        doc.text('Kekuatan & Tantangan Rumpun (Strength / Weakness)', rightX + 3.5, curY + 5.6);

        let ry = curY + 12;
        sw.radarLabels.forEach((lbl, idx) => {
            const scVal = Number(sw.radarScores[idx] || 0);
            const tier = scVal >= 82
                ? { tag: 'Tinggi', rgb: [16, 185, 129] }
                : scVal >= 75
                    ? { tag: 'Stabil', rgb: [37, 99, 235] }
                    : { tag: 'Penguatan', rgb: [244, 63, 94] };

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.4);
            doc.setTextColor(51, 65, 85);
            doc.text(pdfSanitizeText(lbl), rightX + 3.5, ry);

            doc.setTextColor(...tier.rgb);
            doc.text(`${scVal.toFixed(1)} (${tier.tag})`, rightX + halfW - 3.5, ry, { align: 'right' });

            const bX = rightX + 3.5;
            const bW = halfW - 7;
            doc.setFillColor(226, 232, 240);
            doc.roundedRect(bX, ry + 1.4, bW, 2.8, 1.2, 1.2, 'F');
            const fillW = Math.max(0.5, Math.min(bW, (scVal / 100) * bW));
            doc.setFillColor(...tier.rgb);
            doc.roundedRect(bX, ry + 1.4, fillW, 2.8, 1.2, 1.2, 'F');
            ry += 9.5;
        });

        curY += midBoxH + 4.5;

        // ---- PANEL KEHADIRAN (DONUT) + TUNGGAKAN TUGAS ----
        const attBoxH = 48;
        if (curY + attBoxH > pageH - 18) {
            doc.addPage();
            curY = 16;
        }

        // Kiri: Proporsi Kehadiran & Tanggal Absen
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(marginX, curY, halfW, attBoxH, 2.5, 2.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.3);
        doc.setTextColor(30, 41, 59);
        doc.text('Proporsi Kehadiran Lintas Mapel', marginX + 3.5, curY + 5.6);
        doc.addImage(attDonutImg, 'PNG', marginX + 2, curY + 7.2, halfW - 4, 31, undefined, 'FAST');

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(71, 85, 105);
        const absSummary = m.absenceDates.length
            ? `Catatan S/I/A: ${pdfSanitizeText(m.absenceDates.slice(0, 3).join('; '))}${m.absenceDates.length > 3 ? ` (+${m.absenceDates.length - 3} lainnya)` : ''}`
            : 'Tidak ada catatan ketidakhadiran (Sakit / Izin / Alpa).';
        const absLines = doc.splitTextToSize(absSummary, halfW - 7);
        doc.text(absLines.slice(0, 2), marginX + 3.5, curY + 41.5);

        // Kanan: Daftar Tunggakan Tugas Lintas Mapel
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(rightX, curY, halfW, attBoxH, 2.5, 2.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.3);
        doc.setTextColor(30, 41, 59);
        doc.text('Tunggakan Tugas Lintas Mapel', rightX + 3.5, curY + 5.6);

        const pendRgb = m.pendingTasks.length > 0 ? [225, 29, 72] : [5, 150, 105];
        doc.setFontSize(7.2);
        doc.setTextColor(...pendRgb);
        doc.text(`${m.pendingTasks.length} Tunggakan`, rightX + halfW - 3.5, curY + 5.6, { align: 'right' });

        if (m.pendingTasks.length > 0) {
            let py = curY + 11.5;
            m.pendingTasks.slice(0, 5).forEach((t, tIdx) => {
                doc.setFillColor(254, 242, 242);
                doc.roundedRect(rightX + 3, py - 3.3, halfW - 6, 5.8, 1.2, 1.2, 'F');
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(7);
                doc.setTextColor(159, 18, 57);
                const itemText = pdfSanitizeText(`${tIdx + 1}. [${t.mapel}] ${t.judul}`);
                doc.text(itemText.length > 52 ? itemText.slice(0, 51) + '...' : itemText, rightX + 5, py + 0.5);
                py += 6.8;
            });
            if (m.pendingTasks.length > 5) {
                doc.setFont('helvetica', 'italic');
                doc.setFontSize(6.8);
                doc.setTextColor(100, 116, 139);
                doc.text(`+ ${m.pendingTasks.length - 5} tugas lainnya belum terkumpul.`, rightX + 3.5, curY + attBoxH - 2.5);
            }
        } else {
            doc.setFillColor(236, 253, 245);
            doc.setDrawColor(167, 243, 208);
            doc.roundedRect(rightX + 4, curY + 14, halfW - 8, 18, 2, 2, 'FD');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.5);
            doc.setTextColor(6, 95, 70);
            doc.text('Seluruh Tugas Terkumpul!', rightX + halfW / 2, curY + 21.5, { align: 'center' });
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.2);
            doc.text('Siswa tidak memiliki tunggakan tugas lintas mapel.', rightX + halfW / 2, curY + 27, { align: 'center' });
        }

        curY += attBoxH + 7;

        // ==================== TABEL REKAP NILAI KUMULATIF LINTAS MATA PELAJARAN ====================
        if (curY > pageH - 55) {
            doc.addPage();
            curY = 16;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.8);
        doc.setTextColor(15, 23, 42);
        doc.text(`REKAP CAPAIAN LINTAS MATA PELAJARAN (${timeline.cumulativeSummary.length} Mapel)`, marginX, curY);
        curY += 3;

        if (timeline.cumulativeSummary.length > 0) {
            doc.autoTable({
                startY: curY,
                margin: { left: marginX, right: marginX, bottom: 18 },
                head: [['No', 'Mata Pelajaran', 'Guru Pengampu', 'Rata2', 'Max', 'Min', 'Aktif', 'Status']],
                body: timeline.cumulativeSummary.map((sb, idx) => [
                    idx + 1,
                    pdfSanitizeText(sb.mapel),
                    pdfSanitizeText(sb.guru || '-'),
                    sb.avg > 0 ? sb.avg.toFixed(1) : '-',
                    sb.maxVal > 0 ? sb.maxVal.toFixed(1) : '-',
                    sb.minVal > 0 ? sb.minVal.toFixed(1) : '-',
                    sb.currentVal !== null ? sb.currentVal.toFixed(1) : '-',
                    sb.currentVal === null ? 'Belum Ada' : sb.tuntas ? 'Tuntas' : 'Remedial'
                ]),
                theme: 'grid',
                headStyles: { fillColor: [49, 46, 129], textColor: 255, fontSize: 7.8, fontStyle: 'bold' },
                styles: { fontSize: 7.6, cellPadding: 2.3, textColor: [30, 41, 59], lineColor: [226, 232, 240] },
                alternateRowStyles: { fillColor: [248, 250, 252] },
                columnStyles: {
                    0: { halign: 'center', cellWidth: 9 },
                    1: { cellWidth: 44, fontStyle: 'bold' },
                    2: { cellWidth: 37 },
                    3: { halign: 'center', cellWidth: 16, fontStyle: 'bold' },
                    4: { halign: 'center', cellWidth: 15, textColor: [5, 150, 105] },
                    5: { halign: 'center', cellWidth: 15, textColor: [217, 119, 6] },
                    6: { halign: 'center', cellWidth: 18, fontStyle: 'bold', textColor: [29, 78, 216] },
                    7: { halign: 'center', cellWidth: 28, fontStyle: 'bold' }
                },
                didParseCell(data) {
                    if (data.section === 'body' && data.column.index === 7) {
                        const v = data.cell.raw;
                        if (v === 'Tuntas') {
                            data.cell.styles.fillColor = [209, 250, 229];
                            data.cell.styles.textColor = [6, 95, 70];
                        } else if (v === 'Remedial') {
                            data.cell.styles.fillColor = [254, 226, 226];
                            data.cell.styles.textColor = [159, 18, 57];
                        } else {
                            data.cell.styles.fillColor = [241, 245, 249];
                            data.cell.styles.textColor = [100, 116, 139];
                        }
                    }
                }
            });
            curY = (doc.lastAutoTable?.finalY || curY + 20) + 7;
        } else {
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(8.5);
            doc.setTextColor(100, 116, 139);
            doc.text('Belum ada data mata pelajaran lintas kelas untuk siswa ini.', marginX, curY + 4);
            curY += 11;
        }

        // ==================== RINGKASAN ANALISIS AI (BILA TERSEDIA) ====================
        if (waliCurrentAIAnalysisText) {
            const cleanAi = pdfSanitizeText(waliCurrentAIAnalysisText.replace(/\*\*/g, '').replace(/\n+/g, '  |  '));
            const aiLines = doc.splitTextToSize(cleanAi, contentW - 10);
            const lineH = 4.1;
            const maxLinesFirstChunk = Math.max(4, Math.floor((pageH - 26 - curY - 12) / lineH));

            if (curY > pageH - 45) {
                doc.addPage();
                curY = 16;
            }

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9.5);
            doc.setTextColor(49, 46, 129);
            doc.text('RINGKASAN ANALISIS PERKEMBANGAN BELAJAR (AI ADVISOR)', marginX, curY);
            curY += 3;

            let idxLine = 0;
            while (idxLine < aiLines.length) {
                const availH = pageH - 22 - curY;
                const fitCount = Math.max(1, Math.floor((availH - 8) / lineH));
                const chunk = aiLines.slice(idxLine, idxLine + fitCount);
                const boxH = chunk.length * lineH + 7;

                doc.setFillColor(238, 242, 255);
                doc.setDrawColor(199, 210, 254);
                doc.roundedRect(marginX, curY, contentW, boxH, 2.2, 2.2, 'FD');
                doc.setFillColor(79, 70, 229);
                doc.rect(marginX, curY + 1, 1.8, boxH - 2, 'F');

                doc.setFont('helvetica', 'normal');
                doc.setFontSize(8.2);
                doc.setTextColor(30, 41, 59);
                doc.text(chunk, marginX + 5, curY + 5.2, { lineHeightFactor: 1.35 });

                idxLine += chunk.length;
                curY += boxH + 5;
                if (idxLine < aiLines.length) {
                    doc.addPage();
                    curY = 16;
                }
            }
            void maxLinesFirstChunk;
        }

        // ==================== RIWAYAT JURNAL BIMBINGAN GURU WALI ====================
        if (waliActiveLogsCache.length > 0) {
            if (curY > pageH - 52) {
                doc.addPage();
                curY = 16;
            }
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9.8);
            doc.setTextColor(15, 23, 42);
            doc.text(`RIWAYAT JURNAL BIMBINGAN GURU WALI (${waliActiveLogsCache.length} Catatan)`, marginX, curY);
            curY += 3;

            doc.autoTable({
                startY: curY,
                margin: { left: marginX, right: marginX, bottom: 18 },
                head: [['Tanggal', 'Topik Bimbingan', 'Catatan Konseling', 'Tindak Lanjut']],
                body: waliActiveLogsCache.slice(0, 10).map(l => [
                    pdfSanitizeText(l.tanggal || '-'),
                    pdfSanitizeText(l.topik || '-'),
                    pdfSanitizeText(l.catatan || '-'),
                    pdfSanitizeText(l.tindak_lanjut || '-')
                ]),
                theme: 'grid',
                headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 7.8, fontStyle: 'bold' },
                styles: { fontSize: 7.5, cellPadding: 2.3, textColor: [30, 41, 59], lineColor: [226, 232, 240] },
                alternateRowStyles: { fillColor: [248, 250, 252] },
                columnStyles: {
                    0: { cellWidth: 24, halign: 'center', fontStyle: 'bold' },
                    1: { cellWidth: 40, fontStyle: 'bold' },
                    2: { cellWidth: 72 },
                    3: { cellWidth: 46 }
                }
            });
            curY = (doc.lastAutoTable?.finalY || curY + 20) + 9;
        }

        // ---- BLOK PENGESAHAN GURU WALI ----
        if (curY > pageH - 36) {
            doc.addPage();
            curY = 22;
        }
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(71, 85, 105);
        doc.text(`Dicetak melalui PantauBelajar pada ${printedAt}`, marginX, curY + 4);
        doc.text('Mengetahui,', pageW - marginX - 55, curY + 2);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text('Guru Wali (PA),', pageW - marginX - 55, curY + 7);
        doc.setDrawColor(148, 163, 184);
        doc.line(pageW - marginX - 55, curY + 23, pageW - marginX, curY + 23);
        doc.text(guruWaliName, pageW - marginX - 55, curY + 27.5);

        // ---- FOOTER NOMOR HALAMAN ----
        const totalPages = doc.internal.getNumberOfPages();
        for (let p = 1; p <= totalPages; p++) {
            doc.setPage(p);
            doc.setDrawColor(226, 232, 240);
            doc.setLineWidth(0.3);
            doc.line(marginX, pageH - 12, pageW - marginX, pageH - 12);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(100, 116, 139);
            doc.text(`PantauBelajar  |  Laporan Guru Wali 360: ${studentName} (${studentClass}) - ${periodLabel}`, marginX, pageH - 7.5);
            doc.text(`Halaman ${p} dari ${totalPages}`, pageW - marginX, pageH - 7.5, { align: 'right' });
        }

        const safeName = studentName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Siswa';
        const safePeriod = periodLabel.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Periode';
        doc.save(`Laporan_Wali_360_${safeName}_${safePeriod}.pdf`);
        showToast('📄 Laporan PDF 360° Guru Wali lengkap dengan grafik berhasil diunduh!');
    } catch (err) {
        console.error('Print Wali 360 PDF Error:', err);
        showToast('Gagal mencetak PDF 360°: ' + (err?.message || err), 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = prevBtnHtml;
        }
    }
}

async function exportWaliOverviewPDF() {
    if (!(await ensureJsPdfLoaded())) return;

    const q = (document.getElementById('wali-search-input')?.value || '').toLowerCase().trim();
    const filterEws = document.getElementById('wali-filter-ews')?.value || 'all';
    const allBinaan = allStudentsGlobal.filter(s => binaanIdsCache.has(Number(s.id)));
    const list = allBinaan.filter(s => {
        const m = waliMetricsCache[Number(s.id)] || { ews: 'aman' };
        return (!q || s.nama.toLowerCase().includes(q) || (s.classes?.nama_kelas || '').toLowerCase().includes(q)) && (filterEws === 'all' || m.ews === filterEws);
    });

    if (!list.length) {
        return showToast('Belum ada data siswa binaan yang bisa diekspor.', 'error');
    }

    const btn = document.getElementById('btn-export-wali-pdf');
    const prevBtnHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>Menyusun PDF...</span>`;
    }

    try {
        await new Promise(resolve => setTimeout(resolve, 40));

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        const pageW = doc.internal.pageSize.getWidth();
        const pageH = doc.internal.pageSize.getHeight();
        const marginX = 14;
        const contentW = pageW - marginX * 2;

        const guruWaliName = pdfSanitizeText(currentUser?.nama_lengkap || 'Guru Wali');
        const periodLabel = pdfSanitizeText(activePeriodName || currentDatePeriodName || '-');
        const printedAt = new Date().toLocaleString('id-ID', {
            day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
        });

        let cntAman = 0, cntWaspada = 0, cntKritis = 0;
        let totH = 0, totS = 0, totI = 0, totA = 0;
        let sumAtt = 0, sumAvgNilai = 0, gradedCount = 0, totalPending = 0, stuWithPending = 0;
        const classSet = new Set();

        const rowsData = list.map((s, idx) => {
            const m = waliMetricsCache[Number(s.id)] || { h: 0, s: 0, i: 0, a: 0, attRate: 100, pendingTasks: [], avgFinalAllSubjects: 0, hasAnySubjectData: false, ews: 'aman' };
            if (m.ews === 'kritis') cntKritis++;
            else if (m.ews === 'waspada') cntWaspada++;
            else cntAman++;

            totH += m.h || 0; totS += m.s || 0; totI += m.i || 0; totA += m.a || 0;
            sumAtt += Number(m.attRate ?? 100);
            if (m.hasAnySubjectData) {
                sumAvgNilai += Number(m.avgFinalAllSubjects || 0);
                gradedCount++;
            }
            const pendCnt = (m.pendingTasks || []).length;
            totalPending += pendCnt;
            if (pendCnt > 0) stuWithPending++;
            if (s.classes?.nama_kelas) classSet.add(s.classes.nama_kelas);

            return {
                no: idx + 1,
                nisn: pdfSanitizeText(s.nisn || '-'),
                nama: pdfSanitizeText(s.nama || '-'),
                kelas: pdfSanitizeText(s.classes?.nama_kelas || '-'),
                attRate: Number(m.attRate ?? 100),
                pending: pendCnt,
                avgNilai: m.hasAnySubjectData ? Number(m.avgFinalAllSubjects || 0) : null,
                ews: m.ews || 'aman'
            };
        });

        const n = rowsData.length;
        const avgAttAll = n ? (sumAtt / n) : 100;
        const avgNilaiAll = gradedCount ? (sumAvgNilai / gradedCount) : 0;
        const totLogs = totH + totS + totI + totA;

        // ---- RENDER 2 GRAFIK OFFSCREEN RESOLUSI TINGGI ----
        // Chart 1: Distribusi Status EWS (Doughnut)
        const ewsDonutImg = renderOffscreenChartDataUrl(500, 290, () => ({
            type: 'doughnut',
            data: {
                labels: [
                    `Aman (${cntAman})`,
                    `Waspada (${cntWaspada})`,
                    `Kritis (${cntKritis})`
                ],
                datasets: [{
                    data: [cntAman, cntWaspada, cntKritis],
                    backgroundColor: ['#10b981', '#f59e0b', '#f43f5e'],
                    borderColor: '#ffffff',
                    borderWidth: 2
                }]
            },
            options: {
                cutout: '64%',
                layout: { padding: { top: 8, bottom: 8, left: 6, right: 12 } },
                plugins: {
                    legend: {
                        position: 'right',
                        labels: { color: '#1e293b', boxWidth: 14, padding: 14, font: { size: 13, weight: 'bold' } }
                    }
                }
            },
            plugins: [{
                id: 'ewsCenterCount',
                afterDraw(chart) {
                    const meta = chart.getDatasetMeta(0);
                    if (!meta?.data?.[0]) return;
                    const { x, y } = meta.data[0];
                    const c = chart.ctx;
                    c.save();
                    c.textAlign = 'center';
                    c.textBaseline = 'middle';
                    c.fillStyle = '#0f172a';
                    c.font = 'bold 24px Helvetica, Arial, sans-serif';
                    c.fillText(`${n}`, x, y - 7);
                    c.fillStyle = '#64748b';
                    c.font = 'bold 11px Helvetica, Arial, sans-serif';
                    c.fillText('Binaan', x, y + 14);
                    c.restore();
                }
            }]
        }));

        // Chart 2: Distribusi Capaian Nilai & Kehadiran Siswa Binaan
        let perfChartTitle = 'Perbandingan Kehadiran & Nilai Binaan';
        let perfChartImg = '';
        if (n <= 10) {
            const pLabels = rowsData.map(r => {
                const first = r.nama.split(' ')[0];
                return first.length > 10 ? first.slice(0, 9) + '.' : first;
            });
            perfChartImg = renderOffscreenChartDataUrl(520, 290, () => ({
                type: 'bar',
                data: {
                    labels: pLabels,
                    datasets: [
                        { label: 'Kehadiran (%)', data: rowsData.map(r => Number(r.attRate.toFixed(0))), backgroundColor: '#10b981', borderRadius: 5 },
                        { label: 'Rata2 Nilai', data: rowsData.map(r => r.avgNilai !== null ? Number(r.avgNilai.toFixed(1)) : 0), backgroundColor: '#4f46e5', borderRadius: 5 }
                    ]
                },
                options: {
                    layout: { padding: { top: 14, bottom: 6, left: 4, right: 10 } },
                    scales: {
                        x: { ticks: { color: '#334155', font: { size: 10, weight: 'bold' } }, grid: { display: false } },
                        y: { min: 0, max: 100, ticks: { color: '#475569', stepSize: 25, font: { size: 10 } }, grid: { color: '#e2e8f0' } }
                    },
                    plugins: {
                        legend: { position: 'top', labels: { color: '#334155', boxWidth: 10, font: { size: 10, weight: 'bold' } } }
                    }
                }
            }));
        } else {
            perfChartTitle = 'Distribusi Rentang Nilai Rata-rata Binaan';
            const buckets = [
                { label: '< 75 (Remedial)', count: rowsData.filter(r => r.avgNilai !== null && r.avgNilai < 75).length, color: '#f43f5e' },
                { label: '75 - 84 (Baik)', count: rowsData.filter(r => r.avgNilai !== null && r.avgNilai >= 75 && r.avgNilai < 85).length, color: '#3b82f6' },
                { label: '85 - 100 (Unggul)', count: rowsData.filter(r => r.avgNilai !== null && r.avgNilai >= 85).length, color: '#10b981' },
                { label: 'Belum Dinilai', count: rowsData.filter(r => r.avgNilai === null).length, color: '#94a3b8' }
            ];
            perfChartImg = renderOffscreenChartDataUrl(520, 290, () => ({
                type: 'bar',
                data: {
                    labels: buckets.map(b => b.label),
                    datasets: [{
                        label: 'Jumlah Siswa',
                        data: buckets.map(b => b.count),
                        backgroundColor: buckets.map(b => b.color),
                        borderRadius: 7,
                        maxBarThickness: 50
                    }]
                },
                options: {
                    layout: { padding: { top: 22, bottom: 6, left: 6, right: 10 } },
                    scales: {
                        x: { ticks: { color: '#334155', font: { size: 10, weight: 'bold' } }, grid: { display: false } },
                        y: { beginAtZero: true, ticks: { color: '#475569', precision: 0, font: { size: 10 } }, grid: { color: '#e2e8f0' } }
                    },
                    plugins: { legend: { display: false } }
                },
                plugins: [{
                    id: 'waliBucketLabels',
                    afterDatasetsDraw(chart) {
                        const c = chart.ctx;
                        const meta = chart.getDatasetMeta(0);
                        c.save();
                        c.fillStyle = '#0f172a';
                        c.font = 'bold 12px Helvetica, Arial, sans-serif';
                        c.textAlign = 'center';
                        c.textBaseline = 'bottom';
                        meta.data.forEach((bar, idx) => {
                            c.fillText(`${buckets[idx].count}`, bar.x, bar.y - 4);
                        });
                        c.restore();
                    }
                }]
            }));
        }

        // ==================== HEADER BANNER ====================
        doc.setFillColor(49, 46, 129);
        doc.rect(0, 0, pageW, 34, 'F');
        doc.setFillColor(99, 102, 241);
        doc.rect(0, 34, pageW, 1.8, 'F');

        doc.setTextColor(199, 210, 254);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.text('PANTAUBELAJAR  |  PEMBIMBINGAN AKADEMIK (GURU WALI)', marginX, 11);

        doc.setTextColor(255, 255, 255);
        doc.setFontSize(14.5);
        doc.text('LAPORAN RINGKASAN SISWA BINAAN GURU WALI', marginX, 19);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.2);
        doc.setTextColor(224, 231, 255);
        doc.text(`Guru Wali: ${guruWaliName}   |   Total Binaan: ${n} Siswa (${classSet.size || 1} Kelas)`, marginX, 27);

        doc.setFontSize(8.3);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(255, 255, 255);
        doc.text(`Periode: ${periodLabel}`, pageW - marginX, 12.5, { align: 'right' });
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(224, 231, 255);
        doc.text(`Dicetak: ${printedAt}`, pageW - marginX, 19.5, { align: 'right' });

        let curY = 42;

        if (q || filterEws !== 'all') {
            doc.setFillColor(254, 243, 199);
            doc.setDrawColor(245, 158, 11);
            doc.roundedRect(marginX, curY, contentW, 7.2, 2, 2, 'FD');
            doc.setTextColor(146, 64, 14);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.8);
            const filterDesc = [
                filterEws !== 'all' ? `Status EWS: ${filterEws.toUpperCase()}` : '',
                q ? `Pencarian: "${pdfSanitizeText(q)}"` : ''
            ].filter(Boolean).join('  |  ');
            doc.text(`Filter Aktif: ${filterDesc} (Menampilkan ${n} dari ${allBinaan.length} siswa binaan)`, marginX + 3, curY + 4.7);
            curY += 10;
        }

        // ---- 4 KARTU KPI KOLEKTIF ----
        const cardGap = 3.5;
        const cardW = (contentW - cardGap * 3) / 4;
        const cardH = 25;

        const drawOverviewKpi = (idx, accentRgb, title, bigVal, valRgb, footerFn) => {
            const x = marginX + idx * (cardW + cardGap);
            doc.setFillColor(255, 255, 255);
            doc.setDrawColor(226, 232, 240);
            doc.setLineWidth(0.35);
            doc.roundedRect(x, curY, cardW, cardH, 2.5, 2.5, 'FD');
            doc.setFillColor(...accentRgb);
            doc.roundedRect(x, curY, cardW, 2.2, 1.5, 1.5, 'F');
            doc.rect(x, curY + 1.1, cardW, 1.1, 'F');

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.2);
            doc.setTextColor(100, 116, 139);
            doc.text(title, x + 3, curY + 7);

            doc.setFontSize(14);
            doc.setTextColor(...valRgb);
            doc.text(bigVal, x + 3, curY + 14.5);

            footerFn(x + 3, curY + 17.2, cardW - 6);
        };

        drawOverviewKpi(0, [79, 70, 229], 'TOTAL SISWA BINAAN', `${n} Siswa`, [15, 23, 42], (fx, fy) => {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(5, 150, 105);
            doc.text(`Aman:${cntAman}  Waspada:${cntWaspada}  Kritis:${cntKritis}`, fx, fy + 4);
        });

        drawOverviewKpi(1, [16, 185, 129], 'RATA-RATA KEHADIRAN', `${avgAttAll.toFixed(1)}%`, [5, 150, 105], (fx, fy, fw) => {
            doc.setFillColor(226, 232, 240);
            doc.roundedRect(fx, fy, fw, 2, 1, 1, 'F');
            if (totLogs > 0) {
                const segs = [
                    { v: totH, c: [16, 185, 129] },
                    { v: totS, c: [245, 158, 11] },
                    { v: totI, c: [59, 130, 246] },
                    { v: totA, c: [244, 63, 94] }
                ];
                let sx = fx;
                segs.forEach(sg => {
                    const w2 = (sg.v / totLogs) * fw;
                    if (w2 > 0.2) { doc.setFillColor(...sg.c); doc.rect(sx, fy, w2, 2, 'F'); sx += w2; }
                });
            }
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(100, 116, 139);
            doc.text(`H:${totH}  S:${totS}  I:${totI}  A:${totA}`, fx, fy + 5.4);
        });

        drawOverviewKpi(2, [37, 99, 235], 'RATA-RATA NILAI MAPEL', gradedCount > 0 ? avgNilaiAll.toFixed(1) : '-', [37, 99, 235], (fx, fy) => {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(71, 85, 105);
            doc.text(`${gradedCount}/${n} siswa memiliki nilai`, fx, fy + 4);
        });

        drawOverviewKpi(3, [225, 29, 72], 'TOTAL TUNGGAKAN TUGAS', `${totalPending} Tugas`, totalPending > 0 ? [190, 18, 60] : [5, 150, 105], (fx, fy) => {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(100, 116, 139);
            doc.text(totalPending > 0 ? `Pada ${stuWithPending} siswa binaan` : 'Semua binaan tuntas tugas', fx, fy + 4);
        });

        curY += cardH + 6;

        // ---- 2 GRAFIK VISUAL SIDE-BY-SIDE ----
        const halfW = (contentW - 4) / 2;
        const chartH = 56;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.8);
        doc.setTextColor(15, 23, 42);
        doc.text('VISUALISASI STATUS EARLY WARNING SYSTEM (EWS) & PERFORMA', marginX, curY);
        curY += 3.5;

        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(marginX, curY, halfW, chartH, 2.5, 2.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.3);
        doc.setTextColor(30, 41, 59);
        doc.text('Distribusi Status EWS Binaan', marginX + 3.5, curY + 5.6);
        doc.addImage(ewsDonutImg, 'PNG', marginX + 2, curY + 7.2, halfW - 4, chartH - 9, undefined, 'FAST');

        const rightX = marginX + halfW + 4;
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(rightX, curY, halfW, chartH, 2.5, 2.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.3);
        doc.setTextColor(30, 41, 59);
        doc.text(perfChartTitle, rightX + 3.5, curY + 5.6);
        doc.addImage(perfChartImg, 'PNG', rightX + 2, curY + 7.2, halfW - 4, chartH - 9, undefined, 'FAST');

        curY += chartH + 5;

        // ---- BAR VISUAL DISTRIBUSI EWS ----
        const barBoxH = 21;
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(marginX, curY, contentW, barBoxH, 2.5, 2.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(30, 41, 59);
        doc.text('Proporsi Kategori Pantauan EWS', marginX + 3.5, curY + 5.6);

        const bx = marginX + 3.5;
        const by = curY + 8.2;
        const bw = contentW - 7;
        doc.setFillColor(226, 232, 240);
        doc.roundedRect(bx, by, bw, 4.2, 1.5, 1.5, 'F');
        let sx = bx;
        [
            { v: cntAman, c: [16, 185, 129] },
            { v: cntWaspada, c: [245, 158, 11] },
            { v: cntKritis, c: [244, 63, 94] }
        ].forEach(sg => {
            const w2 = n ? (sg.v / n) * bw : 0;
            if (w2 > 0.3) { doc.setFillColor(...sg.c); doc.rect(sx, by, w2, 4.2, 'F'); sx += w2; }
        });

        const ly = curY + 17.5;
        const drawLeg = (lx, rgb, txt) => {
            doc.setFillColor(...rgb);
            doc.circle(lx + 1.5, ly - 1, 1.3, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.5);
            doc.setTextColor(51, 65, 85);
            doc.text(txt, lx + 4.2, ly);
        };
        drawLeg(marginX + 3.5, [16, 185, 129], `Status Aman: ${cntAman} siswa (${Math.round((cntAman / n) * 100)}%)`);
        drawLeg(marginX + 66, [245, 158, 11], `Perlu Pantauan: ${cntWaspada} siswa (${Math.round((cntWaspada / n) * 100)}%)`);
        drawLeg(marginX + 130, [244, 63, 94], `Prioritas Kritis: ${cntKritis} siswa (${Math.round((cntKritis / n) * 100)}%)`);

        curY += barBoxH + 6;

        // ---- TABEL LENGKAP SISWA BINAAN ----
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.8);
        doc.setTextColor(15, 23, 42);
        doc.text(`DAFTAR MONITORING SISWA BINAAN (${n} Siswa)`, marginX, curY);
        curY += 3;

        doc.autoTable({
            startY: curY,
            margin: { left: marginX, right: marginX, bottom: 18 },
            head: [['No', 'NISN', 'Nama Siswa', 'Kelas', 'Kehadiran', 'Tunggakan', 'Rata2', 'Status EWS']],
            body: rowsData.map(r => [
                r.no,
                r.nisn,
                r.nama,
                r.kelas,
                `${r.attRate.toFixed(0)}%`,
                `${r.pending} Tugas`,
                r.avgNilai !== null ? r.avgNilai.toFixed(1) : '-',
                r.ews === 'kritis' ? 'KRITIS' : r.ews === 'waspada' ? 'WASPADA' : 'AMAN'
            ]),
            theme: 'grid',
            headStyles: { fillColor: [49, 46, 129], textColor: 255, fontSize: 7.8, fontStyle: 'bold' },
            styles: { fontSize: 7.6, cellPadding: 2.3, textColor: [30, 41, 59], lineColor: [226, 232, 240] },
            alternateRowStyles: { fillColor: [248, 250, 252] },
            columnStyles: {
                0: { halign: 'center', cellWidth: 9 },
                1: { cellWidth: 24 },
                2: { cellWidth: 42, fontStyle: 'bold' },
                3: { halign: 'center', cellWidth: 20 },
                4: { halign: 'right', cellWidth: 28, fontStyle: 'bold' },
                5: { halign: 'center', cellWidth: 17 },
                6: { halign: 'center', cellWidth: 16, fontStyle: 'bold', textColor: [29, 78, 216] },
                7: { halign: 'center', cellWidth: 26, fontStyle: 'bold' }
            },
            didParseCell(data) {
                if (data.section === 'body' && data.column.index === 7) {
                    const v = data.cell.raw;
                    if (v === 'AMAN') {
                        data.cell.styles.fillColor = [209, 250, 229];
                        data.cell.styles.textColor = [6, 95, 70];
                    } else if (v === 'WASPADA') {
                        data.cell.styles.fillColor = [254, 243, 199];
                        data.cell.styles.textColor = [146, 64, 14];
                    } else {
                        data.cell.styles.fillColor = [254, 226, 226];
                        data.cell.styles.textColor = [159, 18, 57];
                    }
                }
            },
            didDrawCell(data) {
                if (data.section === 'body' && data.column.index === 4) {
                    const pct = rowsData[data.row.index]?.attRate || 0;
                    const cell = data.cell;
                    const bx2 = cell.x + 2;
                    const by2 = cell.y + cell.height / 2 - 1.3;
                    const bw2 = Math.max(7, cell.width - 13);
                    doc.setFillColor(226, 232, 240);
                    doc.roundedRect(bx2, by2, bw2, 2.6, 1, 1, 'F');
                    if (pct > 0) {
                        const rgb = pct >= 90 ? [16, 185, 129] : pct >= 80 ? [245, 158, 11] : [244, 63, 94];
                        doc.setFillColor(...rgb);
                        doc.roundedRect(bx2, by2, (Math.min(100, pct) / 100) * bw2, 2.6, 1, 1, 'F');
                    }
                }
            }
        });

        curY = (doc.lastAutoTable?.finalY || curY + 20) + 10;

        // ---- BLOK PENGESAHAN GURU WALI ----
        if (curY > pageH - 36) {
            doc.addPage();
            curY = 22;
        }
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(71, 85, 105);
        doc.text(`Dicetak melalui PantauBelajar pada ${printedAt}`, marginX, curY + 4);
        doc.text('Mengetahui,', pageW - marginX - 55, curY + 2);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text('Guru Wali (PA),', pageW - marginX - 55, curY + 7);
        doc.setDrawColor(148, 163, 184);
        doc.line(pageW - marginX - 55, curY + 23, pageW - marginX, curY + 23);
        doc.text(guruWaliName, pageW - marginX - 55, curY + 27.5);

        // ---- FOOTER NOMOR HALAMAN ----
        const totalPages = doc.internal.getNumberOfPages();
        for (let p = 1; p <= totalPages; p++) {
            doc.setPage(p);
            doc.setDrawColor(226, 232, 240);
            doc.setLineWidth(0.3);
            doc.line(marginX, pageH - 12, pageW - marginX, pageH - 12);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(100, 116, 139);
            doc.text(`PantauBelajar  |  Ringkasan Siswa Binaan Guru Wali (${guruWaliName}) - ${periodLabel}`, marginX, pageH - 7.5);
            doc.text(`Halaman ${p} dari ${totalPages}`, pageW - marginX, pageH - 7.5, { align: 'right' });
        }

        const safePeriod = periodLabel.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Periode';
        doc.save(`Ringkasan_Guru_Wali_${safePeriod}.pdf`);
        showToast('📄 Laporan Ringkasan PDF Guru Wali lengkap dengan grafik berhasil diunduh!');
    } catch (err) {
        console.error('Export Wali Overview PDF Error:', err);
        showToast('Gagal mengekspor PDF Guru Wali: ' + (err?.message || err), 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = prevBtnHtml;
        }
    }
}

async function exportWaliBinaanExcel() {
    if (!(await ensureXlsxLoaded())) return;
    const list = allStudentsGlobal.filter(s => binaanIdsCache.has(Number(s.id)));
    const rows = list.map((s, i) => {
        const m = waliMetricsCache[Number(s.id)] || { attRate: 100, pendingTasks: [], avgFinalAllSubjects: 0, ews: 'aman' };
        return { No: i + 1, NISN: s.nisn, Nama: s.nama, Kelas: s.classes?.nama_kelas || '-', Periode: activePeriodName, Kehadiran_Pct: Number(m.attRate.toFixed(1)), Tunggakan_Tugas: m.pendingTasks.length, Rata2_Nilai: Number(m.avgFinalAllSubjects.toFixed(1)), Status_EWS: m.ews.toUpperCase() };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Siswa_Binaan');
    XLSX.writeFile(wb, `Laporan_Siswa_Binaan_${activePeriodName}.xlsx`);
}
