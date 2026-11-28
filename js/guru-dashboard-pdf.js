// PantauBelajar — Modul 2: Engine Nilai, Dashboard Statistik & Cetak PDF Kelas
// ==================== 5. PERHITUNGAN NILAI (MENGABAIKAN NILAI KOSONG) ====================
function normalizeKategori(rawKat) {
    const k = String(rawKat || '').toLowerCase();
    if (k === 'ujian_bab' || k.includes('bab')) return 'ujian_bab';
    if (k === 'ujian_semester' || k.includes('semester') || k.includes('uas') || k.includes('pas')) return 'ujian_semester';
    return 'tugas';
}

function getKategoriLabel(rawKat) {
    const norm = normalizeKategori(rawKat);
    if (norm === 'ujian_bab') return 'Ujian Akhir Bab';
    if (norm === 'ujian_semester') return 'Ujian Semester';
    return 'Tugas';
}

function hasFilledScore(sc) {
    return sc && sc.nilai !== null && sc.nilai !== undefined && String(sc.nilai).trim() !== '';
}

function getAssessmentGradingStatus(ass) {
    return String(ass?.grading_status || 'draft').toLowerCase() === 'final' ? 'final' : 'draft';
}

function isAssessmentFinal(ass) {
    return getAssessmentGradingStatus(ass) === 'final';
}

function computeStudentMetrics(studentId) {
    const amp = getActiveAmpuan() || { kkm: 75, w_absen: 10, w_tugas: 30, w_bab: 30, w_uas: 30, p_hadir: 100, p_sakit: 80, p_izin: 80, p_alpa: 0 };

    const logs = attLogsCache.filter(l => Number(l.student_id) === Number(studentId));
    const manual = attRecapCache.find(r => Number(r.student_id) === Number(studentId));

    let h = 0, s = 0, i = 0, a = 0;
    if (logs.length > 0) {
        logs.forEach(l => {
            if (l.status === 'H') h++; else if (l.status === 'S') s++; else if (l.status === 'I') i++; else if (l.status === 'A') a++;
        });
    } else if (manual) {
        h = Number(manual.hadir || 0); s = Number(manual.sakit || 0); i = Number(manual.izin || 0); a = Number(manual.alpa || 0);
    }

    const totalPertemuan = h + s + i + a;
    const attScore = totalPertemuan > 0
        ? ((h * (amp.p_hadir ?? 100) + s * (amp.p_sakit ?? 80) + i * (amp.p_izin ?? 80) + a * (amp.p_alpa ?? 0)) / totalPertemuan)
        : 100;
    const attRate = totalPertemuan > 0 ? (h / totalPertemuan) * 100 : 100;

    const calcCatAvg = (targetNorm) => {
        const list = assessmentsCache.filter(as => normalizeKategori(as.kategori) === targetNorm);
        let sum = 0;
        let counted = 0;
        list.forEach(as => {
            const sc = scoresCache.find(x => Number(x.assessment_id) === Number(as.id) && Number(x.student_id) === Number(studentId));
            if (hasFilledScore(sc)) {
                sum += Number(sc.nilai);
                counted++;
            } else if (isAssessmentFinal(as)) {
                sum += 0;
                counted++;
            }
        });
        return { avg: counted > 0 ? (sum / counted) : 0, hasData: counted > 0 };
    };

    const resTugas = calcCatAvg('tugas');
    const resBab = calcCatAvg('ujian_bab');
    const resSmt = calcCatAvg('ujian_semester');

    let activeWeightSum = 0;
    let weightedTotal = 0;

    if (totalPertemuan > 0 && Number(amp.w_absen) > 0) {
        weightedTotal += attScore * Number(amp.w_absen);
        activeWeightSum += Number(amp.w_absen);
    }
    if (resTugas.hasData && Number(amp.w_tugas) > 0) {
        weightedTotal += resTugas.avg * Number(amp.w_tugas);
        activeWeightSum += Number(amp.w_tugas);
    }
    if (resBab.hasData && Number(amp.w_bab) > 0) {
        weightedTotal += resBab.avg * Number(amp.w_bab);
        activeWeightSum += Number(amp.w_bab);
    }
    if (resSmt.hasData && Number(amp.w_uas) > 0) {
        weightedTotal += resSmt.avg * Number(amp.w_uas);
        activeWeightSum += Number(amp.w_uas);
    }

    const autoFinalScore = activeWeightSum > 0 ? (weightedTotal / activeWeightSum) : 0;

    const fgRecord = finalGradesCache.find(f => Number(f.student_id) === Number(studentId));
    const hasManual = fgRecord && fgRecord.nilai_manual !== null && fgRecord.nilai_manual !== undefined && fgRecord.nilai_manual !== '';
    const finalScore = hasManual ? Number(fgRecord.nilai_manual) : autoFinalScore;

    const totalTasks = assessmentsCache.length;
    const doneTasks = assessmentsCache.filter(as => {
        const sc = scoresCache.find(x => Number(x.assessment_id) === Number(as.id) && Number(x.student_id) === Number(studentId));
        return sc?.status_kumpul === true || sc?.status_pengajuan === 'approved';
    }).length;

    return {
        h, s, i, a,
        attScore,
        attRate,
        avgTugas: resTugas.avg,
        avgBab: resBab.avg,
        avgSmt: resSmt.avg,
        autoFinalScore,
        manualScore: hasManual ? Number(fgRecord.nilai_manual) : null,
        finalScore,
        isPublished: Boolean(fgRecord?.is_published),
        doneTasks,
        totalTasks,
        hasAnyGrade: activeWeightSum > 0 || hasManual,
        kkm: Number(amp.kkm || 75)
    };
}

function renderDashboard() {
    const tbody = document.getElementById('dash-student-tbody');
    if (!tbody) return;

    const filtered = studentsCache.filter(s =>
        !globalSearchQuery || s.nama.toLowerCase().includes(globalSearchQuery) || String(s.nisn).includes(globalSearchQuery)
    );

    let sumAtt = 0, sumTaskPct = 0, sumFinal = 0, gradedStudentCount = 0, attentionCount = 0;
    let totH = 0, totS = 0, totI = 0, totA = 0;

    tbody.innerHTML = filtered.map(s => {
        const m = computeStudentMetrics(s.id);
        sumAtt += m.attRate;
        const tPct = m.totalTasks > 0 ? (m.doneTasks / m.totalTasks) * 100 : 100;
        sumTaskPct += tPct;
        if (m.hasAnyGrade) {
            sumFinal += m.finalScore;
            gradedStudentCount++;
        }
        totH += m.h; totS += m.s; totI += m.i; totA += m.a;

        const isAttention = (m.hasAnyGrade && m.finalScore < m.kkm) || (m.totalTasks > 0 && m.doneTasks < m.totalTasks);
        if (isAttention) attentionCount++;

        return `
            <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <td class="p-3">
                    <div class="font-bold text-slate-900 dark:text-white">${s.nama}</div>
                    <div class="text-[10px] font-mono text-slate-400">${s.nisn}</div>
                </td>
                <td class="p-3 text-center font-bold">${m.attRate.toFixed(0)}%</td>
                <td class="p-3 text-center font-bold">${m.doneTasks} / ${m.totalTasks}</td>
                <td class="p-3 text-center font-extrabold text-blue-700 dark:text-blue-400">${m.hasAnyGrade ? m.finalScore.toFixed(1) : '-'}</td>
                <td class="p-3 text-center">
                    <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${!m.hasAnyGrade ? 'bg-slate-100 dark:bg-slate-800 text-slate-500' : m.finalScore >= m.kkm ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}">
                        ${!m.hasAnyGrade ? 'Belum Dinilai' : m.finalScore >= m.kkm ? 'Tuntas' : 'Perlu Bimbingan'}
                    </span>
                </td>
                <td class="p-3 text-center">
                    <div class="inline-flex items-center justify-center gap-2.5 whitespace-nowrap">
                        <button type="button" onclick="openStudentPdfStudio(${s.id})" class="text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline">PDF</button>
                        <span class="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                        <button type="button" onclick="switchGuruTab('nilai')" class="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline">Nilai →</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    const n = filtered.length || 1;
    document.getElementById('dash-stat-attendance').innerText = `${(studentsCache.length ? sumAtt / n : 100).toFixed(1)}%`;
    document.getElementById('dash-stat-att-detail').innerHTML = `<span>H:${totH}</span><span>S:${totS}</span><span>I:${totI}</span><span>A:${totA}</span>`;

    const avgTaskPct = studentsCache.length ? sumTaskPct / n : 0;
    document.getElementById('dash-stat-tasks').innerText = `${avgTaskPct.toFixed(1)}%`;
    document.getElementById('dash-bar-tasks').style.width = `${avgTaskPct}%`;
    document.getElementById('dash-stat-tasks-detail').innerHTML = `<span>${assessmentsCache.length} Penilaian</span><span>${studentsCache.length} Siswa</span>`;

    document.getElementById('dash-stat-avg').innerText = gradedStudentCount > 0 ? (sumFinal / gradedStudentCount).toFixed(1) : '0.0';
    document.getElementById('dash-stat-attention').innerText = `${attentionCount} Siswa`;

    renderDashboardGradingQueue();
    renderDashboardDeadlines();
    renderDashboardCharts(totH, totS, totI, totA);
}

function setDashboardGradingQueueScope(scope) {
    dashGradingQueueScope = scope === 'active' ? 'active' : 'all';
    renderDashboardGradingQueue();
}

function renderDashboardGradingQueue() {
    const listEl = document.getElementById('dash-grading-queue-list');
    const subEl = document.getElementById('dash-queue-subtitle');
    const btnAll = document.getElementById('btn-dash-queue-all');
    const btnAct = document.getElementById('btn-dash-queue-active');
    if (!listEl) return;

    const isAll = (typeof dashGradingQueueScope === 'undefined' ? 'all' : dashGradingQueueScope) === 'all';
    const activeCls = 'px-3 py-1.5 rounded-lg text-[11px] font-extrabold bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs whitespace-nowrap transition';
    const idleCls = 'px-3 py-1.5 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap transition';
    if (btnAll) btnAll.className = isAll ? activeCls : idleCls;
    if (btnAct) btnAct.className = !isAll ? activeCls : idleCls;

    const activeAmp = typeof getActiveAmpuan === 'function' ? getActiveAmpuan() : null;
    const allGroups = typeof teacherInboxCache !== 'undefined' && teacherInboxCache.byAssessment
        ? [...teacherInboxCache.byAssessment.values()]
        : [];

    const scopedGroups = isAll
        ? allGroups
        : allGroups.filter(g => Number(g.classId) === Number(activeClassId) && (!activeAmp?.mapel || g.mapel === activeAmp.mapel));

    scopedGroups.sort((a, b) => {
        if (b.pendingCount !== a.pendingCount) return b.pendingCount - a.pendingCount;
        if (b.totalActionable !== a.totalActionable) return b.totalActionable - a.totalActionable;
        return b.latestSortKey - a.latestSortKey;
    });

    const totalWaiting = scopedGroups.reduce((acc, g) => acc + g.totalActionable, 0);
    const totalPending = scopedGroups.reduce((acc, g) => acc + g.pendingCount, 0);

    if (subEl) {
        if (typeof teacherInboxCache !== 'undefined' && teacherInboxCache.isLoading && !teacherInboxCache.loadedAt) {
            subEl.innerText = 'Memeriksa pengumpulan lintas kelas...';
        } else if (scopedGroups.length === 0) {
            subEl.innerText = isAll
                ? 'Semua tugas terkumpul di seluruh kelas sudah dinilai'
                : 'Semua tugas terkumpul di kelas ini sudah dinilai';
        } else {
            const parts = [`${scopedGroups.length} tugas`, `${totalWaiting} siswa perlu ditindaklanjuti`];
            if (totalPending > 0) parts.push(`${totalPending} baru dikumpulkan`);
            subEl.innerText = parts.join(' · ');
        }
    }

    if (scopedGroups.length === 0) {
        listEl.innerHTML = `
            <div class="py-5 text-center space-y-1">
                <p class="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">Semua tugas yang terkumpul sudah dinilai</p>
                <p class="text-[11px] text-slate-500 dark:text-slate-400">Pengumpulan baru dari siswa akan langsung muncul otomatis di sini dan di ikon lonceng atas.</p>
            </div>
        `;
        return;
    }

    listEl.innerHTML = scopedGroups.slice(0, 8).map(g => {
        const statusParts = [];
        if (g.pendingCount > 0) statusParts.push(`<span class="text-amber-700 dark:text-amber-300 font-extrabold">${g.pendingCount} baru kumpul</span>`);
        if (g.essayReviewCount > 0) statusParts.push(`<span class="text-indigo-700 dark:text-indigo-300 font-extrabold">${g.essayReviewCount} esai kuis</span>`);
        if (g.ungradedCount > 0) statusParts.push(`<span class="text-blue-700 dark:text-blue-300 font-extrabold">${g.ungradedCount} belum dinilai</span>`);

        const mapelEsc = encodeURIComponent(g.mapel || '');
        const modeLabel = g.gradingStatus === 'final' ? 'Final' : 'Draft';
        return `
            <button type="button" onclick="openSubmissionNotificationTarget(${g.classId}, decodeURIComponent('${mapelEsc}'), ${g.assessmentId}, null)" class="w-full text-left py-3 first:pt-1 last:pb-1 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 rounded-xl px-2 -mx-2 transition flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
                <div class="min-w-0 space-y-0.5">
                    <div class="text-xs sm:text-[13px] font-extrabold text-slate-900 dark:text-white truncate">${escapeHtmlSafe(g.assessmentTitle)}</div>
                    <div class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>${escapeHtmlSafe(g.className)}</span>
                        <span aria-hidden="true">·</span>
                        <span>${escapeHtmlSafe(g.mapel)}</span>
                        <span aria-hidden="true">·</span>
                        <span>${getKategoriLabel(g.kategori)}</span>
                        <span aria-hidden="true">·</span>
                        <span>${modeLabel}</span>
                    </div>
                </div>
                <div class="flex items-center justify-between sm:justify-end gap-3 shrink-0 text-[11px] tabular-nums">
                    <div class="flex flex-wrap items-center gap-1.5">${statusParts.join('<span class="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>')}</div>
                    <span class="text-xs font-extrabold text-blue-600 dark:text-blue-400 whitespace-nowrap">Nilai →</span>
                </div>
            </button>
        `;
    }).join('');

    if (scopedGroups.length > 8) {
        listEl.innerHTML += `
            <div class="pt-2.5 text-center">
                <button type="button" onclick="toggleTeacherNotifPanel(event)" class="text-xs font-extrabold text-blue-600 dark:text-blue-400 hover:underline">
                    Lihat semua ${scopedGroups.length} tugas di Pusat Notifikasi →
                </button>
            </div>
        `;
    }
}

function renderDashboardDeadlines() {
    const box = document.getElementById('dash-deadline-agenda');
    if (!box) return;

    const withDeadline = assessmentsCache
        .filter(a => Boolean(a.deadline))
        .map(a => ({ ...a, dl: new Date(a.deadline) }))
        .sort((a, b) => a.dl.getTime() - b.dl.getTime());

    if (!withDeadline.length) {
        box.innerHTML = `<p class="text-xs text-slate-400 italic col-span-full py-2">Belum ada tugas/ujian dengan batas waktu (deadline) di kelas & mapel ini.</p>`;
        return;
    }

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const totalStudents = studentsCache.length;

    box.innerHTML = withDeadline.slice(0, 6).map(a => {
        const dlStart = new Date(a.dl.getFullYear(), a.dl.getMonth(), a.dl.getDate()).getTime();
        const diffDays = Math.round((dlStart - todayStart) / 86400000);
        const isOverdue = a.dl.getTime() < now.getTime();

        let badgeText = `📅 ${diffDays}h lagi`;
        let badgeCls = 'bg-blue-100 text-blue-700';
        if (isOverdue) {
            badgeText = '⚠️ Berakhir';
            badgeCls = 'bg-rose-100 text-rose-700';
        } else if (diffDays === 0) {
            badgeText = '🔥 Hari Ini';
            badgeCls = 'bg-amber-100 text-amber-800';
        } else if (diffDays === 1) {
            badgeText = '⏳ Besok';
            badgeCls = 'bg-amber-100 text-amber-800';
        }

        const doneCount = scoresCache.filter(sc =>
            Number(sc.assessment_id) === Number(a.id) && (sc.status_kumpul === true || sc.status_pengajuan === 'approved')
        ).length;
        const pct = totalStudents > 0 ? Math.round((doneCount / totalStudents) * 100) : 0;

        return `
            <button type="button" onclick="openAssessmentFromDashboard(${a.id})" class="text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 hover:border-blue-400 transition space-y-2">
                <div class="flex items-center justify-between gap-2">
                    <span class="px-2 py-0.5 rounded text-[10px] font-extrabold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200">${getKategoriLabel(a.kategori)}</span>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${badgeCls}">${badgeText}</span>
                </div>
                <div class="font-extrabold text-xs text-slate-900 dark:text-white truncate">${a.judul}</div>
                <div class="text-[10px] text-slate-500 dark:text-slate-400">⏰ ${a.dl.toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
                <div class="space-y-1">
                    <div class="flex justify-between text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        <span>Terkumpul</span>
                        <span>${doneCount} / ${totalStudents} siswa (${pct}%)</span>
                    </div>
                    <div class="w-full bg-slate-200 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden">
                        <div class="bg-blue-600 h-full" style="width:${pct}%"></div>
                    </div>
                </div>
            </button>
        `;
    }).join('');
}

function openAssessmentFromDashboard(assessmentId) {
    switchGuruTab('nilai');
    const sel = document.getElementById('active-assessment');
    if (sel) {
        sel.value = String(assessmentId);
        loadAssessmentScores();
    }
}

function renderDashboardCharts(h, s, i, a) {
    const theme = getChartThemeColors();

    destroyChart('chartDashDonutAtt');
    const c1 = document.getElementById('chartDashDonutAtt');
    if (c1) {
        const tot = h + s + i + a;
        const hasData = tot > 0;
        const pctData = hasData
            ? [Number(((h / tot) * 100).toFixed(1)), Number(((s / tot) * 100).toFixed(1)), Number(((i / tot) * 100).toFixed(1)), Number(((a / tot) * 100).toFixed(1))]
            : [100];

        chartInstances['chartDashDonutAtt'] = new Chart(c1, {
            type: 'doughnut',
            data: {
                labels: hasData ? ['Hadir', 'Sakit', 'Izin', 'Alpa'] : ['Belum Ada Data'],
                datasets: [{ data: pctData, backgroundColor: hasData ? ['#10b981', '#f59e0b', '#3b82f6', '#f43f5e'] : [theme.isDark ? '#1e293b' : '#e2e8f0'], borderWidth: 0 }]
            },
            options: {
                responsive: true, maintainAspectRatio: false, cutout: '68%',
                plugins: {
                    legend: { position: 'right', labels: { color: theme.text, boxWidth: 10, font: { size: 10 } } },
                    tooltip: { backgroundColor: theme.tooltipBg, callbacks: { label: (ctx) => hasData ? ` ${ctx.label}: ${ctx.parsed}%` : ' Belum ada data' } }
                }
            }
        });
    }

    destroyChart('chartDashWeeklyTrend');
    const c2 = document.getElementById('chartDashWeeklyTrend');
    if (c2) {
        const dates = [...new Set(attLogsCache.map(l => l.tanggal))].sort();
        const rates = dates.map(d => {
            const dayLogs = attLogsCache.filter(l => l.tanggal === d);
            const hadir = dayLogs.filter(l => l.status === 'H').length;
            return dayLogs.length ? Number(((hadir / dayLogs.length) * 100).toFixed(1)) : 0;
        });
        chartInstances['chartDashWeeklyTrend'] = new Chart(c2, {
            type: 'line',
            data: {
                labels: dates.length ? dates.map(d => d.slice(5)) : ['Belum Ada'],
                datasets: [{ label: 'Kehadiran (%)', data: dates.length ? rates : [100], borderColor: '#2563eb', backgroundColor: 'rgba(37,99,235,0.12)', fill: true, tension: 0.35 }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                scales: {
                    x: { ticks: { color: theme.text, font: { size: 10 } }, grid: { color: theme.grid } },
                    y: { min: 0, max: 100, ticks: { color: theme.text, font: { size: 10 } }, grid: { color: theme.grid } }
                },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: theme.tooltipBg,
                        callbacks: {
                            title: (items) => dates[items[0].dataIndex] ? `Tanggal: ${dates[items[0].dataIndex]}` : 'Belum Ada Data',
                            label: (ctx) => ` Kehadiran: ${ctx.parsed.y}%`
                        }
                    }
                }
            }
        });
    }

    destroyChart('chartDashTaskBar');
    const c3 = document.getElementById('chartDashTaskBar');
    if (c3) {
        const categories = [
            { key: 'tugas', label: 'Tugas' },
            { key: 'ujian_bab', label: 'Ujian Akhir Bab' },
            { key: 'ujian_semester', label: 'Ujian Semester' }
        ];
        const catRates = categories.map(cat => {
            const listAss = assessmentsCache.filter(as => normalizeKategori(as.kategori) === cat.key);
            if (!listAss.length || !studentsCache.length) return 0;
            const totalExpected = listAss.length * studentsCache.length;
            let totalDone = 0;
            listAss.forEach(as => {
                totalDone += scoresCache.filter(sc => Number(sc.assessment_id) === Number(as.id) && (sc.status_kumpul === true || sc.status_pengajuan === 'approved')).length;
            });
            return Number(((totalDone / totalExpected) * 100).toFixed(1));
        });

        chartInstances['chartDashTaskBar'] = new Chart(c3, {
            type: 'bar',
            data: {
                labels: categories.map(c => c.label),
                datasets: [{ label: 'Ketuntasan (%)', data: catRates, backgroundColor: ['#3b82f6', '#8b5cf6', '#10b981'], borderRadius: 6 }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                scales: {
                    x: { ticks: { color: theme.text, font: { size: 10 } }, grid: { display: false } },
                    y: { min: 0, max: 100, ticks: { color: theme.text, font: { size: 10 } }, grid: { color: theme.grid } }
                },
                plugins: { legend: { display: false }, tooltip: { backgroundColor: theme.tooltipBg, callbacks: { label: (ctx) => ` Terkumpul: ${ctx.parsed.y}%` } } }
            }
        });
    }
}

function destroyChart(key) {
    if (chartInstances[key]) { chartInstances[key].destroy(); delete chartInstances[key]; }
}

function renderOffscreenChartDataUrl(width, height, configBuilder) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    const whiteBgPlugin = {
        id: 'pdfWhiteBackground',
        beforeDraw(chart) {
            const c = chart.ctx;
            c.save();
            c.fillStyle = '#ffffff';
            c.fillRect(0, 0, chart.width, chart.height);
            c.restore();
        }
    };

    const chartConfig = configBuilder();
    chartConfig.options = Object.assign({}, chartConfig.options, {
        responsive: false,
        maintainAspectRatio: false,
        animation: false,
        devicePixelRatio: 2
    });
    chartConfig.plugins = [whiteBgPlugin, ...(chartConfig.plugins || [])];

    const tempChart = new Chart(ctx, chartConfig);
    tempChart.update('none');
    const dataUrl = canvas.toDataURL('image/png', 1.0);
    tempChart.destroy();
    return dataUrl;
}

function pdfSanitizeText(str) {
    return String(str ?? '')
        .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

async function exportDashboardSummaryPDF() {
    if (!activeClassId) {
        return showToast('Pilih kelas dan mata pelajaran terlebih dahulu.', 'error');
    }
    if (!(await ensureJsPdfLoaded())) return;

    const btn = document.getElementById('btn-export-dashboard-pdf');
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

        const amp = getActiveAmpuan();
        const cls = classesCache.find(c => Number(c.id) === Number(activeClassId));
        const kelasName = pdfSanitizeText(cls?.nama_kelas || 'Kelas');
        const mapelName = pdfSanitizeText(amp?.mapel || 'Mata Pelajaran');
        const guruName = pdfSanitizeText(currentUser?.nama_lengkap || 'Guru Pengampu');
        const periodLabel = pdfSanitizeText(activePeriodName || currentDatePeriodName || '-');
        const kkmVal = Number(amp?.kkm || 75);
        const printedAt = new Date().toLocaleString('id-ID', {
            day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
        });

        // 1. Hitung seluruh metrik dashboard (mengikuti filter pencarian bila aktif)
        const activeStudents = studentsCache.filter(s =>
            !globalSearchQuery || s.nama.toLowerCase().includes(globalSearchQuery) || String(s.nisn).includes(globalSearchQuery)
        );
        const totalStudents = activeStudents.length;

        let sumAtt = 0, sumTaskPct = 0, sumFinal = 0, gradedStudentCount = 0, attentionCount = 0;
        let totH = 0, totS = 0, totI = 0, totA = 0;
        let countTuntas = 0, countBimbingan = 0, countBelumDinilai = 0;

        const studentRowsData = activeStudents.map((s, idx) => {
            const m = computeStudentMetrics(s.id);
            sumAtt += m.attRate;
            const tPct = m.totalTasks > 0 ? (m.doneTasks / m.totalTasks) * 100 : 100;
            sumTaskPct += tPct;
            if (m.hasAnyGrade) {
                sumFinal += m.finalScore;
                gradedStudentCount++;
                if (m.finalScore >= m.kkm) countTuntas++;
                else countBimbingan++;
            } else {
                countBelumDinilai++;
            }
            totH += m.h; totS += m.s; totI += m.i; totA += m.a;

            const isAttention = (m.hasAnyGrade && m.finalScore < m.kkm) || (m.totalTasks > 0 && m.doneTasks < m.totalTasks);
            if (isAttention) attentionCount++;

            const statusLabel = !m.hasAnyGrade ? 'Belum Dinilai' : (m.finalScore >= m.kkm ? 'Tuntas' : 'Perlu Bimbingan');
            return {
                no: idx + 1,
                nisn: pdfSanitizeText(s.nisn || '-'),
                nama: pdfSanitizeText(s.nama || '-'),
                h: m.h, s: m.s, i: m.i, a: m.a,
                attRate: m.attRate,
                doneTasks: m.doneTasks,
                totalTasks: m.totalTasks,
                hasAnyGrade: m.hasAnyGrade,
                finalScore: m.finalScore,
                status: statusLabel
            };
        });

        const denom = totalStudents || 1;
        const avgAttPct = totalStudents ? (sumAtt / denom) : 100;
        const avgTaskPct = totalStudents ? (sumTaskPct / denom) : 0;
        const avgFinalScore = gradedStudentCount > 0 ? (sumFinal / gradedStudentCount) : 0;
        const attentionPct = totalStudents > 0 ? Math.round((attentionCount / totalStudents) * 100) : 0;

        // 2. Render 3 Chart.js offscreen beresolusi tinggi (mode terang agar tajam di kertas)
        const totAttLogs = totH + totS + totI + totA;
        const hasAttData = totAttLogs > 0;
        const attPcts = hasAttData
            ? [
                Number(((totH / totAttLogs) * 100).toFixed(1)),
                Number(((totS / totAttLogs) * 100).toFixed(1)),
                Number(((totI / totAttLogs) * 100).toFixed(1)),
                Number(((totA / totAttLogs) * 100).toFixed(1))
            ]
            : [100];

        const donutImg = renderOffscreenChartDataUrl(520, 290, () => ({
            type: 'doughnut',
            data: {
                labels: hasAttData
                    ? [
                        `Hadir (${attPcts[0]}%)`,
                        `Sakit (${attPcts[1]}%)`,
                        `Izin (${attPcts[2]}%)`,
                        `Alpa (${attPcts[3]}%)`
                    ]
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
                layout: { padding: { top: 8, bottom: 8, left: 8, right: 12 } },
                plugins: {
                    legend: {
                        position: 'right',
                        labels: {
                            color: '#1e293b',
                            boxWidth: 14,
                            padding: 14,
                            font: { family: 'Helvetica, Arial, sans-serif', size: 13, weight: 'bold' }
                        }
                    }
                }
            },
            plugins: [{
                id: 'donutCenterText',
                afterDraw(chart) {
                    const meta = chart.getDatasetMeta(0);
                    if (!meta || !meta.data || !meta.data[0]) return;
                    const { x, y } = meta.data[0];
                    const c = chart.ctx;
                    c.save();
                    c.textAlign = 'center';
                    c.textBaseline = 'middle';
                    c.fillStyle = '#0f172a';
                    c.font = 'bold 22px Helvetica, Arial, sans-serif';
                    c.fillText(hasAttData ? `${attPcts[0]}%` : '-', x, y - 7);
                    c.fillStyle = '#64748b';
                    c.font = 'bold 11px Helvetica, Arial, sans-serif';
                    c.fillText(hasAttData ? 'Hadir' : 'Kosong', x, y + 14);
                    c.restore();
                }
            }]
        }));

        const categories = [
            { key: 'tugas', label: 'Tugas' },
            { key: 'ujian_bab', label: 'Ujian Bab' },
            { key: 'ujian_semester', label: 'Ujian Smt' }
        ];
        const catRates = categories.map(cat => {
            const listAss = assessmentsCache.filter(as => normalizeKategori(as.kategori) === cat.key);
            if (!listAss.length || !studentsCache.length) return 0;
            const totalExpected = listAss.length * studentsCache.length;
            let totalDone = 0;
            listAss.forEach(as => {
                totalDone += scoresCache.filter(sc =>
                    Number(sc.assessment_id) === Number(as.id) && (sc.status_kumpul === true || sc.status_pengajuan === 'approved')
                ).length;
            });
            return Number(((totalDone / totalExpected) * 100).toFixed(1));
        });

        const taskBarImg = renderOffscreenChartDataUrl(520, 290, () => ({
            type: 'bar',
            data: {
                labels: categories.map(c => c.label),
                datasets: [{
                    label: 'Ketuntasan (%)',
                    data: catRates,
                    backgroundColor: ['#2563eb', '#7c3aed', '#10b981'],
                    borderRadius: 8,
                    maxBarThickness: 56
                }]
            },
            options: {
                layout: { padding: { top: 24, bottom: 6, left: 6, right: 12 } },
                scales: {
                    x: {
                        ticks: { color: '#334155', font: { size: 12, weight: 'bold' } },
                        grid: { display: false }
                    },
                    y: {
                        min: 0,
                        max: 100,
                        ticks: { color: '#475569', stepSize: 25, font: { size: 11 }, callback: v => `${v}%` },
                        grid: { color: '#e2e8f0' }
                    }
                },
                plugins: { legend: { display: false } }
            },
            plugins: [{
                id: 'barValueLabels',
                afterDatasetsDraw(chart) {
                    const c = chart.ctx;
                    const meta = chart.getDatasetMeta(0);
                    c.save();
                    c.fillStyle = '#0f172a';
                    c.font = 'bold 12px Helvetica, Arial, sans-serif';
                    c.textAlign = 'center';
                    c.textBaseline = 'bottom';
                    meta.data.forEach((bar, index) => {
                        const val = chart.data.datasets[0].data[index];
                        c.fillText(`${val}%`, bar.x, bar.y - 5);
                    });
                    c.restore();
                }
            }]
        }));

        const dates = [...new Set(attLogsCache.map(l => l.tanggal))].sort();
        const trendRates = dates.map(d => {
            const dayLogs = attLogsCache.filter(l => l.tanggal === d);
            const hadir = dayLogs.filter(l => l.status === 'H').length;
            return dayLogs.length ? Number(((hadir / dayLogs.length) * 100).toFixed(1)) : 0;
        });

        const trendImg = renderOffscreenChartDataUrl(960, 260, () => ({
            type: 'line',
            data: {
                labels: dates.length ? dates.map(d => d.slice(5)) : ['Belum Ada Data'],
                datasets: [{
                    label: 'Kehadiran (%)',
                    data: dates.length ? trendRates : [0],
                    borderColor: '#2563eb',
                    backgroundColor: 'rgba(37, 99, 235, 0.14)',
                    borderWidth: 3,
                    pointBackgroundColor: '#1d4ed8',
                    pointBorderColor: '#ffffff',
                    pointBorderWidth: 2,
                    pointRadius: dates.length > 20 ? 3 : 5,
                    fill: true,
                    tension: 0.32
                }]
            },
            options: {
                layout: { padding: { top: 24, bottom: 8, left: 10, right: 16 } },
                scales: {
                    x: {
                        ticks: { color: '#334155', font: { size: 12, weight: 'bold' }, maxRotation: 0, autoSkip: true, maxTicksLimit: 14 },
                        grid: { color: '#f1f5f9' }
                    },
                    y: {
                        min: 0,
                        max: 100,
                        ticks: { color: '#475569', stepSize: 25, font: { size: 12 }, callback: v => `${v}%` },
                        grid: { color: '#e2e8f0' }
                    }
                },
                plugins: { legend: { display: false } }
            },
            plugins: [{
                id: 'lineValueLabels',
                afterDatasetsDraw(chart) {
                    if (!dates.length || dates.length > 14) return;
                    const c = chart.ctx;
                    const meta = chart.getDatasetMeta(0);
                    c.save();
                    c.fillStyle = '#1e3a8a';
                    c.font = 'bold 11px Helvetica, Arial, sans-serif';
                    c.textAlign = 'center';
                    c.textBaseline = 'bottom';
                    meta.data.forEach((pt, index) => {
                        const val = chart.data.datasets[0].data[index];
                        c.fillText(`${val}%`, pt.x, pt.y - 7);
                    });
                    c.restore();
                }
            }]
        }));

        // ==================== HALAMAN 1: HEADER, KPI CARDS & VISUALISASI GRAFIK ====================
        // Header Banner
        doc.setFillColor(30, 64, 175); // blue-800
        doc.rect(0, 0, pageW, 34, 'F');
        doc.setFillColor(59, 130, 246); // blue-500 accent strip
        doc.rect(0, 34, pageW, 1.8, 'F');

        doc.setTextColor(191, 219, 254);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.text('PANTAUBELAJAR  |  LMS & SISTEM MONITORING AKADEMIK', marginX, 11);

        doc.setTextColor(255, 255, 255);
        doc.setFontSize(15);
        doc.text('LAPORAN RINGKASAN DASHBOARD GURU', marginX, 19);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(219, 234, 254);
        doc.text(`Kelas: ${kelasName}   |   Mapel: ${mapelName}   |   KKM: ${kkmVal}`, marginX, 27);

        // Right metadata block in header
        doc.setFontSize(8.5);
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'bold');
        doc.text(`Periode: ${periodLabel}`, pageW - marginX, 12, { align: 'right' });
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(219, 234, 254);
        doc.text(`Guru: ${guruName}`, pageW - marginX, 18.5, { align: 'right' });
        doc.text(`Dicetak: ${printedAt}`, pageW - marginX, 25, { align: 'right' });

        let curY = 42;

        if (globalSearchQuery) {
            doc.setFillColor(254, 243, 199);
            doc.setDrawColor(245, 158, 11);
            doc.roundedRect(marginX, curY, contentW, 7.5, 2, 2, 'FD');
            doc.setTextColor(146, 64, 14);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8);
            doc.text(`Catatan Filter Aktif: Menampilkan ${totalStudents} siswa sesuai kata kunci "${pdfSanitizeText(globalSearchQuery)}".`, marginX + 3, curY + 4.9);
            curY += 10.5;
        }

        // ---- 4 KPI SUMMARY CARDS ----
        const cardGap = 3.5;
        const cardW = (contentW - cardGap * 3) / 4;
        const cardH = 26;

        const drawKpiCard = (index, accentRgb, title, bigVal, valRgb, renderFooterFn) => {
            const x = marginX + index * (cardW + cardGap);
            doc.setFillColor(255, 255, 255);
            doc.setDrawColor(226, 232, 240);
            doc.setLineWidth(0.35);
            doc.roundedRect(x, curY, cardW, cardH, 2.5, 2.5, 'FD');

            // Top accent stripe
            doc.setFillColor(...accentRgb);
            doc.roundedRect(x, curY, cardW, 2.2, 1.5, 1.5, 'F');
            doc.rect(x, curY + 1.1, cardW, 1.1, 'F');

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.5);
            doc.setTextColor(100, 116, 139);
            doc.text(title, x + 3.2, curY + 7.2);

            doc.setFontSize(14.5);
            doc.setTextColor(...valRgb);
            doc.text(bigVal, x + 3.2, curY + 14.8);

            renderFooterFn(x + 3.2, curY + 17.5, cardW - 6.4);
        };

        // Card 1: Kehadiran Kelas
        drawKpiCard(0, [16, 185, 129], 'KEHADIRAN KELAS', `${avgAttPct.toFixed(1)}%`, [15, 23, 42], (fx, fy, fw) => {
            // Mini stacked attendance bar
            doc.setFillColor(226, 232, 240);
            doc.roundedRect(fx, fy, fw, 2, 1, 1, 'F');
            if (totAttLogs > 0) {
                const segs = [
                    { v: totH, c: [16, 185, 129] },
                    { v: totS, c: [245, 158, 11] },
                    { v: totI, c: [59, 130, 246] },
                    { v: totA, c: [244, 63, 94] }
                ];
                let sx = fx;
                segs.forEach(sg => {
                    const sw = (sg.v / totAttLogs) * fw;
                    if (sw > 0.2) {
                        doc.setFillColor(...sg.c);
                        doc.rect(sx, fy, sw, 2, 'F');
                        sx += sw;
                    }
                });
            }
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(100, 116, 139);
            doc.text(`H:${totH}  S:${totS}  I:${totI}  A:${totA}`, fx, fy + 5.6);
        });

        // Card 2: Ketuntasan Tugas
        drawKpiCard(1, [37, 99, 235], 'KETUNTASAN TUGAS', `${avgTaskPct.toFixed(1)}%`, [37, 99, 235], (fx, fy, fw) => {
            doc.setFillColor(226, 232, 240);
            doc.roundedRect(fx, fy, fw, 2, 1, 1, 'F');
            const fillW = Math.max(0, Math.min(fw, (avgTaskPct / 100) * fw));
            if (fillW > 0.3) {
                doc.setFillColor(37, 99, 235);
                doc.roundedRect(fx, fy, fillW, 2, 1, 1, 'F');
            }
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(100, 116, 139);
            doc.text(`${assessmentsCache.length} Penilaian  |  ${totalStudents} Siswa`, fx, fy + 5.6);
        });

        // Card 3: Rata-rata Nilai Akhir
        const avgColor = gradedStudentCount > 0 && avgFinalScore >= kkmVal ? [5, 150, 105] : [217, 119, 6];
        drawKpiCard(2, [5, 150, 105], 'RATA-RATA NILAI AKHIR', gradedStudentCount > 0 ? avgFinalScore.toFixed(1) : '0.0', avgColor, (fx, fy) => {
            const kkmBadge = gradedStudentCount === 0 ? 'Belum ada nilai' : (avgFinalScore >= kkmVal ? `Di atas KKM (${kkmVal})` : `Di bawah KKM (${kkmVal})`);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(...avgColor);
            doc.text(kkmBadge, fx, fy + 1.8);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(100, 116, 139);
            doc.text(`${gradedStudentCount}/${totalStudents} siswa dinilai`, fx, fy + 5.6);
        });

        // Card 4: Perlu Perhatian
        drawKpiCard(3, [245, 158, 11], 'PERLU PERHATIAN', `${attentionCount} Siswa`, [217, 119, 6], (fx, fy) => {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(180, 83, 9);
            doc.text(`${attentionPct}% dari total siswa`, fx, fy + 1.8);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(100, 116, 139);
            doc.text('Di bawah KKM / tunggak tugas', fx, fy + 5.6);
        });

        curY += cardH + 6;

        // ---- VISUALISASI GRAFIK (2 KARTU ATAS + 1 KARTU TREN PENUH) ----
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(15, 23, 42);
        doc.text('VISUALISASI STATISTIK KEHADIRAN & KETUNTASAN TUGAS', marginX, curY);
        curY += 3.5;

        const halfW = (contentW - 4) / 2;
        const chartBoxH = 56;

        // Chart Box 1: Proporsi Kehadiran (Doughnut)
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(marginX, curY, halfW, chartBoxH, 2.5, 2.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(30, 41, 59);
        doc.text('Proporsi Kehadiran Kelas (%)', marginX + 3.5, curY + 5.8);
        doc.addImage(donutImg, 'PNG', marginX + 2, curY + 7.5, halfW - 4, chartBoxH - 9.5, undefined, 'FAST');

        // Chart Box 2: Ketuntasan Per Kategori (Bar)
        const rightBoxX = marginX + halfW + 4;
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(rightBoxX, curY, halfW, chartBoxH, 2.5, 2.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(30, 41, 59);
        doc.text('Ketuntasan Tugas Per Kategori (%)', rightBoxX + 3.5, curY + 5.8);
        doc.addImage(taskBarImg, 'PNG', rightBoxX + 2, curY + 7.5, halfW - 4, chartBoxH - 9.5, undefined, 'FAST');

        curY += chartBoxH + 4.5;

        // Chart Box 3: Tren Kehadiran Per Pertemuan (Full Width Line Chart)
        const trendBoxH = 52;
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(marginX, curY, contentW, trendBoxH, 2.5, 2.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(30, 41, 59);
        doc.text(`Tren Kehadiran Per Pertemuan (${dates.length} Pertemuan Tercatat)`, marginX + 3.5, curY + 5.8);
        doc.addImage(trendImg, 'PNG', marginX + 2.5, curY + 7.5, contentW - 5, trendBoxH - 9.5, undefined, 'FAST');

        curY += trendBoxH + 5;

        // ---- VISUAL BAR DISTRIBUSI STATUS CAPAIAN SISWA ----
        const distBoxH = 22;
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(marginX, curY, contentW, distBoxH, 2.5, 2.5, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(30, 41, 59);
        doc.text('Distribusi Status Ketuntasan Siswa', marginX + 3.5, curY + 5.8);

        const barX = marginX + 3.5;
        const barY = curY + 8.5;
        const barW = contentW - 7;
        const barH = 4.5;
        doc.setFillColor(226, 232, 240);
        doc.roundedRect(barX, barY, barW, barH, 1.5, 1.5, 'F');

        if (totalStudents > 0) {
            const distSegs = [
                { count: countTuntas, color: [16, 185, 129] },
                { count: countBimbingan, color: [245, 158, 11] },
                { count: countBelumDinilai, color: [148, 163, 184] }
            ];
            let dx = barX;
            distSegs.forEach(seg => {
                const segW = (seg.count / totalStudents) * barW;
                if (segW > 0.3) {
                    doc.setFillColor(...seg.color);
                    doc.rect(dx, barY, segW, barH, 'F');
                    dx += segW;
                }
            });
        }

        const legendY = curY + 18;
        const drawDistLegend = (lx, rgb, label) => {
            doc.setFillColor(...rgb);
            doc.circle(lx + 1.5, legendY - 1, 1.3, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.5);
            doc.setTextColor(51, 65, 85);
            doc.text(label, lx + 4.2, legendY);
        };
        const pctTuntas = totalStudents ? Math.round((countTuntas / totalStudents) * 100) : 0;
        const pctBimb = totalStudents ? Math.round((countBimbingan / totalStudents) * 100) : 0;
        const pctBelum = totalStudents ? Math.round((countBelumDinilai / totalStudents) * 100) : 0;

        drawDistLegend(marginX + 3.5, [16, 185, 129], `Tuntas (>= KKM ${kkmVal}): ${countTuntas} siswa (${pctTuntas}%)`);
        drawDistLegend(marginX + 68, [245, 158, 11], `Perlu Bimbingan: ${countBimbingan} siswa (${pctBimb}%)`);
        drawDistLegend(marginX + 132, [148, 163, 184], `Belum Dinilai: ${countBelumDinilai} (${pctBelum}%)`);

        curY += distBoxH + 6;

        // ---- RINGKASAN PENILAIAN & AGENDA TENGGAT ----
        if (curY > pageH - 55) {
            doc.addPage();
            curY = 16;
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(15, 23, 42);
        doc.text(`RINGKASAN KETUNTASAN PENILAIAN & TENGGAT (${assessmentsCache.length} Penilaian)`, marginX, curY);
        curY += 3;

        if (assessmentsCache.length > 0) {
            const totalClassStu = studentsCache.length;
            const assRows = assessmentsCache.map((a, idx) => {
                const doneCount = scoresCache.filter(sc =>
                    Number(sc.assessment_id) === Number(a.id) && (sc.status_kumpul === true || sc.status_pengajuan === 'approved')
                ).length;
                const pct = totalClassStu > 0 ? Math.round((doneCount / totalClassStu) * 100) : 0;
                const isFinalAss = isAssessmentFinal(a);
                const gradedScores = scoresCache
                    .filter(sc => Number(sc.assessment_id) === Number(a.id) && hasFilledScore(sc))
                    .map(sc => Number(sc.nilai));
                const sumScores = gradedScores.reduce((acc, v) => acc + v, 0);
                const avgAss = isFinalAss
                    ? (totalClassStu > 0 ? (sumScores / totalClassStu).toFixed(1) : '-')
                    : (gradedScores.length ? (sumScores / gradedScores.length).toFixed(1) : '-');
                const dlText = a.deadline
                    ? new Date(a.deadline).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
                    : 'Tanpa tenggat';

                return {
                    pct,
                    row: [
                        idx + 1,
                        pdfSanitizeText(`${a.judul || '-'} [${isFinalAss ? 'Final' : 'Draft'}]`),
                        pdfSanitizeText(getKategoriLabel(a.kategori)),
                        dlText,
                        `${doneCount}/${totalClassStu}`,
                        `${pct}%`,
                        avgAss
                    ]
                };
            });

            doc.autoTable({
                startY: curY,
                margin: { left: marginX, right: marginX, bottom: 18 },
                head: [['No', 'Judul Penilaian', 'Kategori', 'Tenggat', 'Kumpul', 'Progres', 'Rata2']],
                body: assRows.map(r => r.row),
                theme: 'grid',
                headStyles: { fillColor: [30, 64, 175], textColor: 255, fontSize: 8, fontStyle: 'bold' },
                styles: { fontSize: 7.8, cellPadding: 2.3, textColor: [30, 41, 59], lineColor: [226, 232, 240] },
                alternateRowStyles: { fillColor: [248, 250, 252] },
                columnStyles: {
                    0: { halign: 'center', cellWidth: 9 },
                    1: { cellWidth: 55 },
                    2: { cellWidth: 28 },
                    3: { cellWidth: 26, halign: 'center' },
                    4: { cellWidth: 18, halign: 'center' },
                    5: { cellWidth: 30, halign: 'right' },
                    6: { cellWidth: 16, halign: 'center', fontStyle: 'bold' }
                },
                didDrawCell(data) {
                    if (data.section === 'body' && data.column.index === 5) {
                        const pct = assRows[data.row.index]?.pct || 0;
                        const cell = data.cell;
                        const barX2 = cell.x + 2;
                        const barY2 = cell.y + cell.height / 2 - 1.3;
                        const barW2 = Math.max(8, cell.width - 13.5);
                        doc.setFillColor(226, 232, 240);
                        doc.roundedRect(barX2, barY2, barW2, 2.6, 1, 1, 'F');
                        if (pct > 0) {
                            const rgb = pct >= 80 ? [16, 185, 129] : pct >= 50 ? [37, 99, 235] : [245, 158, 11];
                            doc.setFillColor(...rgb);
                            doc.roundedRect(barX2, barY2, (pct / 100) * barW2, 2.6, 1, 1, 'F');
                        }
                    }
                }
            });
            curY = (doc.lastAutoTable?.finalY || curY + 20) + 7;
        } else {
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(8.5);
            doc.setTextColor(100, 116, 139);
            doc.text('Belum ada tugas atau ujian yang tercatat pada kelas & mata pelajaran ini.', marginX, curY + 4);
            curY += 11;
        }

        // ==================== TABEL RINGKASAN CAPAIAN SISWA ====================
        if (curY > pageH - 55) {
            doc.addPage();
            curY = 16;
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(15, 23, 42);
        doc.text(`RINGKASAN CAPAIAN SISWA (${totalStudents} Siswa)`, marginX, curY);
        curY += 3;

        if (studentRowsData.length > 0) {
            doc.autoTable({
                startY: curY,
                margin: { left: marginX, right: marginX, bottom: 18 },
                head: [['No', 'NISN', 'Nama Siswa', 'H/S/I/A', 'Hadir', 'Tugas', 'Nilai', 'Status']],
                body: studentRowsData.map(r => [
                    r.no,
                    r.nisn,
                    r.nama,
                    `${r.h}/${r.s}/${r.i}/${r.a}`,
                    `${r.attRate.toFixed(0)}%`,
                    `${r.doneTasks}/${r.totalTasks}`,
                    r.hasAnyGrade ? r.finalScore.toFixed(1) : '-',
                    r.status
                ]),
                theme: 'grid',
                headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8, fontStyle: 'bold' },
                styles: { fontSize: 7.8, cellPadding: 2.3, textColor: [30, 41, 59], lineColor: [226, 232, 240] },
                alternateRowStyles: { fillColor: [248, 250, 252] },
                columnStyles: {
                    0: { halign: 'center', cellWidth: 9 },
                    1: { cellWidth: 25, fontStyle: 'normal' },
                    2: { cellWidth: 50, fontStyle: 'bold' },
                    3: { halign: 'center', cellWidth: 20 },
                    4: { halign: 'center', cellWidth: 15, fontStyle: 'bold' },
                    5: { halign: 'center', cellWidth: 16 },
                    6: { halign: 'center', cellWidth: 16, fontStyle: 'bold', textColor: [29, 78, 216] },
                    7: { halign: 'center', cellWidth: 31, fontStyle: 'bold' }
                },
                didParseCell(data) {
                    if (data.section === 'body' && data.column.index === 7) {
                        const val = data.cell.raw;
                        if (val === 'Tuntas') {
                            data.cell.styles.fillColor = [209, 250, 229];
                            data.cell.styles.textColor = [6, 95, 70];
                        } else if (val === 'Perlu Bimbingan') {
                            data.cell.styles.fillColor = [254, 243, 199];
                            data.cell.styles.textColor = [146, 64, 14];
                        } else {
                            data.cell.styles.fillColor = [241, 245, 249];
                            data.cell.styles.textColor = [100, 116, 139];
                        }
                    }
                }
            });
            curY = (doc.lastAutoTable?.finalY || curY + 20) + 10;
        } else {
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(8.5);
            doc.setTextColor(100, 116, 139);
            doc.text('Belum ada data siswa pada kelas ini.', marginX, curY + 4);
            curY += 12;
        }

        // ---- BLOK PENGESAHAN GURU ----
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
        doc.text('Guru Pengampu,', pageW - marginX - 55, curY + 7);
        doc.setDrawColor(148, 163, 184);
        doc.line(pageW - marginX - 55, curY + 23, pageW - marginX, curY + 23);
        doc.text(guruName, pageW - marginX - 55, curY + 27.5);

        // ---- FOOTER NOMOR HALAMAN DI SETIAP HALAMAN ----
        const totalPages = doc.internal.getNumberOfPages();
        for (let p = 1; p <= totalPages; p++) {
            doc.setPage(p);
            doc.setDrawColor(226, 232, 240);
            doc.setLineWidth(0.3);
            doc.line(marginX, pageH - 12, pageW - marginX, pageH - 12);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(100, 116, 139);
            doc.text(`PantauBelajar  |  Ringkasan Dashboard ${kelasName} - ${mapelName} (${periodLabel})`, marginX, pageH - 7.5);
            doc.text(`Halaman ${p} dari ${totalPages}`, pageW - marginX, pageH - 7.5, { align: 'right' });
        }

        const safeCls = kelasName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Kelas';
        const safeMapel = mapelName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Mapel';
        const safePeriod = periodLabel.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Periode';
        doc.save(`Ringkasan_Dashboard_${safeCls}_${safeMapel}_${safePeriod}.pdf`);

        showToast('📄 Ringkasan Dashboard PDF lengkap dengan grafik berhasil diunduh!');
    } catch (err) {
        console.error('Export Dashboard PDF Error:', err);
        showToast('Gagal mengekspor PDF dashboard: ' + (err?.message || err), 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = prevBtnHtml;
        }
    }
}
