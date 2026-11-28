// ============================================================================
// PANTAU BELAJAR — MODUL STUDIO LAPORAN PDF CAPAIAN AKADEMIK PER SISWA
// Desain multi-tema & multi-chart untuk konsultasi Guru & Wali Murid
// ============================================================================

const STUDENT_PDF_TEMPLATES = {
    executive: {
        id: 'executive',
        name: 'Eksekutif Akademik',
        subtitle: 'Navy formal · Profesional & rapi',
        headerStyle: 'banner',
        fontFamily: 'helvetica',
        paperBg: [255, 255, 255],
        headerBg: [15, 23, 42],        // slate-900
        headerAccent: [37, 99, 235],   // blue-600
        headerText: [255, 255, 255],
        headerSub: [191, 219, 254],
        primary: [30, 64, 175],        // blue-800
        primaryHex: '#1e40af',
        secondary: [14, 165, 233],     // sky-500
        secondaryHex: '#0ea5e9',
        surface: [248, 250, 252],
        border: [226, 232, 240],
        ink: [15, 23, 42],
        muted: [100, 116, 139],
        success: [5, 150, 105],
        successHex: '#059669',
        warning: [217, 119, 6],
        warningHex: '#d97706',
        danger: [225, 29, 72],
        dangerHex: '#e11d48',
        swatch: ['#0f172a', '#2563eb', '#0ea5e9']
    },
    editorial: {
        id: 'editorial',
        name: 'Editorial Klasik',
        subtitle: 'Kop surat gading · Emerald elegan',
        headerStyle: 'letterhead',
        fontFamily: 'times',
        paperBg: [255, 255, 255],
        headerBg: [250, 247, 242],     // warm ivory
        headerAccent: [6, 95, 70],     // emerald-800
        headerText: [15, 23, 42],
        headerSub: [71, 85, 105],
        primary: [6, 95, 70],          // emerald-800
        primaryHex: '#065f46',
        secondary: [180, 83, 9],       // amber-700
        secondaryHex: '#b45309',
        surface: [250, 249, 246],
        border: [214, 211, 209],
        ink: [28, 25, 23],
        muted: [120, 113, 108],
        success: [4, 120, 87],
        successHex: '#047857',
        warning: [180, 83, 9],
        warningHex: '#b45309',
        danger: [190, 18, 60],
        dangerHex: '#be123c',
        swatch: ['#faf7f2', '#065f46', '#b45309']
    },
    infographic: {
        id: 'infographic',
        name: 'Modern Infografis',
        subtitle: 'Indigo cerah · Sorotan skor visual',
        headerStyle: 'hero_medallion',
        fontFamily: 'helvetica',
        paperBg: [255, 255, 255],
        headerBg: [49, 46, 129],       // indigo-900
        headerAccent: [6, 182, 212],   // cyan-500
        headerText: [255, 255, 255],
        headerSub: [199, 210, 254],
        primary: [67, 56, 202],        // indigo-700
        primaryHex: '#4338ca',
        secondary: [6, 182, 212],      // cyan-500
        secondaryHex: '#06b6d4',
        surface: [245, 247, 255],
        border: [224, 231, 255],
        ink: [15, 23, 42],
        muted: [100, 116, 139],
        success: [16, 185, 129],
        successHex: '#10b981',
        warning: [245, 158, 11],
        warningHex: '#f59e0b',
        danger: [244, 63, 94],
        dangerHex: '#f43f5e',
        swatch: ['#312e81', '#4338ca', '#06b6d4']
    },
    warm: {
        id: 'warm',
        name: 'Ramah Wali Murid',
        subtitle: 'Hangat & komunikatif · Fokus bimbingan',
        headerStyle: 'warm_card',
        fontFamily: 'helvetica',
        paperBg: [255, 255, 255],
        headerBg: [154, 52, 18],       // orange-800
        headerAccent: [245, 158, 11],  // amber-500
        headerText: [255, 255, 255],
        headerSub: [254, 215, 170],
        primary: [194, 65, 12],        // orange-700
        primaryHex: '#c2410c',
        secondary: [13, 148, 136],     // teal-600
        secondaryHex: '#0d9488',
        surface: [255, 251, 245],
        border: [254, 215, 170],
        ink: [41, 37, 36],
        muted: [120, 113, 108],
        success: [13, 148, 136],
        successHex: '#0d9488',
        warning: [217, 119, 6],
        warningHex: '#d97706',
        danger: [225, 29, 72],
        dangerHex: '#e11d48',
        swatch: ['#9a3412', '#f59e0b', '#0d9488']
    }
};

let studentPdfStudioState = {
    studentId: null,
    templateId: 'executive',
    schoolName: '',
    teacherNote: '',
    includeComponentBar: true,
    includeAttendance: true,
    includeTaskTable: true,
    includeAutoNarrative: true,
    includeSignature: true
};

// ==================== DATA & ANALITIK PER SISWA ====================
function computeClassBenchmarkMetrics() {
    const n = studentsCache.length || 1;
    let sumAtt = 0, sumTugas = 0, sumBab = 0, sumSmt = 0, sumFinal = 0, gradedCount = 0;
    const finalScores = [];

    studentsCache.forEach(s => {
        const m = computeStudentMetrics(s.id);
        sumAtt += m.attScore;
        sumTugas += m.avgTugas;
        sumBab += m.avgBab;
        sumSmt += m.avgSmt;
        if (m.hasAnyGrade) {
            sumFinal += m.finalScore;
            gradedCount++;
            finalScores.push({ studentId: Number(s.id), score: m.finalScore });
        }
    });

    finalScores.sort((a, b) => b.score - a.score);

    return {
        totalStudents: studentsCache.length,
        avgAtt: sumAtt / n,
        avgTugas: sumTugas / n,
        avgBab: sumBab / n,
        avgSmt: sumSmt / n,
        avgFinal: gradedCount > 0 ? sumFinal / gradedCount : 0,
        rankedFinals: finalScores
    };
}

function buildStudentConsultationDataset(studentId) {
    const stu = studentsCache.find(s => Number(s.id) === Number(studentId));
    if (!stu) return null;

    const amp = getActiveAmpuan() || { kkm: 75, w_absen: 10, w_tugas: 30, w_bab: 30, w_uas: 30 };
    const cls = classesCache.find(c => Number(c.id) === Number(activeClassId));
    const m = computeStudentMetrics(stu.id);
    const bench = computeClassBenchmarkMetrics();

    const rankIdx = bench.rankedFinals.findIndex(r => Number(r.studentId) === Number(stu.id));
    const rank = rankIdx >= 0 ? rankIdx + 1 : null;
    const totalRanked = bench.rankedFinals.length;
    const kkm = Number(m.kkm || amp.kkm || 75);

    const taskItems = assessmentsCache.map((a, idx) => {
        const sc = scoresCache.find(x => Number(x.assessment_id) === Number(a.id) && Number(x.student_id) === Number(stu.id)) || {};
        const isDone = sc.status_kumpul === true || sc.status_pengajuan === 'approved';
        const isPending = sc.status_pengajuan === 'pending' && !isDone;
        const isRejected = sc.status_pengajuan === 'rejected';
        const isFinalMode = isAssessmentFinal(a);
        const filled = hasFilledScore(sc);
        const effectiveScore = filled ? Number(sc.nilai) : (isFinalMode ? 0 : null);

        let statusText = 'Belum Kumpul';
        if (isDone) statusText = filled ? 'Tuntas / Dinilai' : 'Sudah Kumpul';
        else if (isPending) statusText = 'Menunggu Verifikasi';
        else if (isRejected) statusText = 'Perlu Revisi';
        else if (isFinalMode) statusText = 'Kosong (0)';

        return {
            no: idx + 1,
            id: a.id,
            judul: a.judul || `Penilaian ${idx + 1}`,
            shortLabel: (a.judul || `P${idx + 1}`).length > 14 ? `${(a.judul || '').slice(0, 13)}…` : (a.judul || `P${idx + 1}`),
            kategoriLabel: getKategoriLabel(a.kategori),
            gradingLabel: isFinalMode ? 'Final' : 'Draft',
            isDone,
            isPending,
            isRejected,
            filled,
            rawScore: filled ? Number(sc.nilai) : null,
            effectiveScore,
            statusText,
            catatan: (sc.catatan_guru || '').trim()
        };
    });

    const missingTasks = taskItems.filter(t => !t.isDone && !t.isPending);
    const trendPoints = taskItems.filter(t => t.effectiveScore !== null);

    // Hitung prediksi predikat
    let predikat = 'Belum Dinilai';
    if (m.hasAnyGrade) {
        if (m.finalScore >= 90) predikat = 'Sangat Baik (A)';
        else if (m.finalScore >= kkm) predikat = 'Baik / Tuntas (B)';
        else if (m.finalScore >= kkm - 10) predikat = 'Cukup / Perlu Penguatan (C)';
        else predikat = 'Perlu Pendampingan Intensif (D)';
    }

    // Analisis kekuatan & saran otomatis berbasis data aktual
    const compList = [
        { name: 'Kehadiran', val: m.attScore, weight: Number(amp.w_absen ?? 10) },
        { name: 'Tugas Harian', val: m.avgTugas, weight: Number(amp.w_tugas ?? 30) },
        { name: 'Ujian Akhir Bab', val: m.avgBab, weight: Number(amp.w_bab ?? 30) },
        { name: 'Ujian Semester', val: m.avgSmt, weight: Number(amp.w_uas ?? 30) }
    ].filter(c => c.weight > 0);

    const sortedComps = [...compList].sort((a, b) => b.val - a.val);
    const strongest = sortedComps[0] || null;
    const weakest = sortedComps[sortedComps.length - 1] || null;

    const strengths = [];
    const recommendations = [];

    if (m.attRate >= 90) {
        strengths.push(`Kedisiplinan kehadiran sangat baik (${m.attRate.toFixed(0)}%, Hadir ${m.h} kali).`);
    } else if (m.attRate >= 80) {
        strengths.push(`Tingkat kehadiran tergolong baik (${m.attRate.toFixed(0)}%).`);
    } else {
        recommendations.push(`Perlu perhatian bersama terkait kehadiran (${m.attRate.toFixed(0)}%, Alpa ${m.a} kali).`);
    }

    if (m.hasAnyGrade && m.finalScore >= kkm) {
        const diff = (m.finalScore - kkm).toFixed(1);
        strengths.push(`Nilai akhir (${m.finalScore.toFixed(1)}) telah melampaui KKM (${kkm}) dengan selisih +${diff} poin.`);
    } else if (m.hasAnyGrade) {
        const gap = (kkm - m.finalScore).toFixed(1);
        recommendations.push(`Nilai akhir (${m.finalScore.toFixed(1)}) masih membutuhkan tambahan ${gap} poin untuk mencapai KKM (${kkm}).`);
    } else {
        recommendations.push('Belum terdapat nilai akhir yang tercatat; mohon pantau pengumpulan tugas perdana ananda.');
    }

    if (strongest && strongest.val >= kkm) {
        strengths.push(`Aspek paling menonjol pada komponen ${strongest.name} dengan capaian ${strongest.val.toFixed(1)}.`);
    }

    if (missingTasks.length > 0) {
        const sampleTitles = missingTasks.slice(0, 2).map(t => `"${t.judul}"`).join(', ');
        recommendations.push(`Masih terdapat ${missingTasks.length} tugas/ujian yang belum terkumpul (${sampleTitles}${missingTasks.length > 2 ? ', dll.' : ''}). Mohon dukungan wali murid untuk pendampingan di rumah.`);
    } else if (m.totalTasks > 0) {
        strengths.push(`Seluruh tugas dan penilaian yang diberikan (${m.doneTasks}/${m.totalTasks}) telah diselesaikan dengan tertib.`);
    }

    if (weakest && weakest.val < kkm && weakest.val > 0) {
        recommendations.push(`Disarankan latihan tambahan terarah pada komponen ${weakest.name} (saat ini ${weakest.val.toFixed(1)}).`);
    }

    if (strengths.length === 0) {
        strengths.push('Ananda telah terdaftar aktif mengikuti pembelajaran dan siap ditingkatkan capaiannya secara bertahap.');
    }
    if (recommendations.length === 0) {
        recommendations.push('Pertahankan ritme belajar yang konsisten, tingkatkan eksplorasi materi pengayaan, dan jaga komunikasi aktif antara rumah dan sekolah.');
    }

    return {
        student: stu,
        className: cls?.nama_kelas || 'Kelas',
        mapelName: amp?.mapel || 'Mata Pelajaran',
        guruName: currentUser?.nama_lengkap || 'Guru Pengampu',
        periodLabel: activePeriodName || currentDatePeriodName || '-',
        amp,
        metrics: m,
        benchmark: bench,
        rank,
        totalRanked,
        kkm,
        predikat,
        taskItems,
        missingTasks,
        trendPoints,
        strengths,
        recommendations
    };
}

function generateDefaultConsultationNote(ds) {
    if (!ds) return '';
    const nama = ds.student.nama;
    const m = ds.metrics;
    const lines = [];
    if (m.hasAnyGrade && m.finalScore >= ds.kkm) {
        lines.push(`Perkembangan belajar ananda ${nama} pada mata pelajaran ${ds.mapelName} berjalan sangat baik dan telah melampaui KKM (${ds.kkm}).`);
    } else if (m.hasAnyGrade) {
        lines.push(`Ananda ${nama} menunjukkan usaha belajar pada mata pelajaran ${ds.mapelName}, namun masih memerlukan pendampingan bersama agar dapat mencapai KKM (${ds.kkm}).`);
    } else {
        lines.push(`Laporan ini disusun sebagai bahan komunikasi awal perkembangan belajar ananda ${nama} pada mata pelajaran ${ds.mapelName}.`);
    }

    if (ds.missingTasks.length > 0) {
        lines.push(`Mohon bantuan Bapak/Ibu Wali Murid untuk memantau penyelesaian ${ds.missingTasks.length} tugas yang belum terkumpul.`);
    } else if (m.a > 0) {
        lines.push(`Mohon kerja sama Bapak/Ibu untuk menjaga kedisiplinan kehadiran ananda di pertemuan berikutnya.`);
    } else {
        lines.push(`Terima kasih atas dukungan Bapak/Ibu Wali Murid. Mari terus jaga konsistensi belajar ananda di rumah dan di sekolah.`);
    }
    return lines.join(' ');
}

// ==================== CHART RENDERERS (OFFSCREEN 2X DPI & PREVIEW) ====================
function buildStudentComponentBarChartConfig(ds, tpl, forPreview = false) {
    const m = ds.metrics;
    const b = ds.benchmark;
    const kkmVal = ds.kkm;
    const fmtVal = (n) => {
        const num = Number(n || 0);
        return Number.isInteger(num) ? String(num) : num.toFixed(1).replace(/\.0$/, '');
    };

    return {
        type: 'bar',
        data: {
            labels: ['Kehadiran', 'Tugas', 'Ujian Bab', 'Ujian Smt', 'Nilai Akhir'],
            datasets: [
                {
                    label: 'Nilai Siswa',
                    data: [
                        Number(m.attScore.toFixed(1)),
                        Number(m.avgTugas.toFixed(1)),
                        Number(m.avgBab.toFixed(1)),
                        Number(m.avgSmt.toFixed(1)),
                        Number(m.finalScore.toFixed(1))
                    ],
                    backgroundColor: tpl.primaryHex,
                    borderRadius: { topLeft: 5, topRight: 5, bottomLeft: 0, bottomRight: 0 },
                    borderSkipped: 'bottom',
                    categoryPercentage: 0.72,
                    barPercentage: 0.84,
                    maxBarThickness: forPreview ? 20 : 28
                },
                {
                    label: 'Rata-rata Kelas',
                    data: [
                        Number(b.avgAtt.toFixed(1)),
                        Number(b.avgTugas.toFixed(1)),
                        Number(b.avgBab.toFixed(1)),
                        Number(b.avgSmt.toFixed(1)),
                        Number(b.avgFinal.toFixed(1))
                    ],
                    backgroundColor: '#cbd5e1',
                    borderRadius: { topLeft: 5, topRight: 5, bottomLeft: 0, bottomRight: 0 },
                    borderSkipped: 'bottom',
                    categoryPercentage: 0.72,
                    barPercentage: 0.84,
                    maxBarThickness: forPreview ? 20 : 28
                }
            ]
        },
        options: {
            layout: {
                padding: {
                    top: forPreview ? 12 : 16,
                    bottom: 2,
                    left: 4,
                    right: forPreview ? 8 : 12
                }
            },
            scales: {
                x: {
                    ticks: {
                        color: '#334155',
                        font: { size: forPreview ? 9 : 11.5, weight: 'bold' },
                        padding: 4
                    },
                    grid: { display: false },
                    border: { color: '#cbd5e1' }
                },
                y: {
                    min: 0,
                    max: 112,
                    ticks: {
                        color: '#64748b',
                        stepSize: 25,
                        font: { size: forPreview ? 8.5 : 10.5 },
                        callback: (value) => (value <= 100 ? value : '')
                    },
                    grid: {
                        color: (ctx) => (ctx.tick?.value > 100 ? 'transparent' : '#e2e8f0')
                    },
                    border: { display: false }
                }
            },
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        color: '#334155',
                        usePointStyle: true,
                        pointStyle: 'rectRounded',
                        boxWidth: forPreview ? 9 : 11,
                        boxHeight: forPreview ? 9 : 11,
                        padding: forPreview ? 10 : 14,
                        font: { size: forPreview ? 9.5 : 11.5, weight: 'bold' }
                    }
                }
            }
        },
        plugins: [{
            id: 'kkmLineAndBarVals',
            afterDatasetsDraw(chart) {
                const { ctx, chartArea, scales } = chart;
                if (!chartArea || !scales?.y) return;
                const yKkm = scales.y.getPixelForValue(kkmVal);
                ctx.save();

                // 1. Garis referensi KKM putus-putus
                ctx.strokeStyle = tpl.warningHex;
                ctx.lineWidth = forPreview ? 1.5 : 2;
                ctx.setLineDash([5, 4]);
                ctx.beginPath();
                ctx.moveTo(chartArea.left, yKkm);
                ctx.lineTo(chartArea.right, yKkm);
                ctx.stroke();
                ctx.setLineDash([]);

                // 2. Label angka rapi di atas batang siswa
                const meta0 = chart.getDatasetMeta(0);
                ctx.fillStyle = '#0f172a';
                ctx.font = `bold ${forPreview ? 8.5 : 11}px Helvetica, Arial, sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'bottom';
                meta0.data.forEach((bar, i) => {
                    const val = chart.data.datasets[0].data[i];
                    ctx.fillText(fmtVal(val), bar.x, bar.y - (forPreview ? 3 : 5));
                });

                // 3. Badge KKM dengan latar putih agar tidak bertabrakan dengan batang
                const badgeText = `KKM ${kkmVal}`;
                ctx.font = `bold ${forPreview ? 8 : 10.5}px Helvetica, Arial, sans-serif`;
                const textW = ctx.measureText(badgeText).width;
                const padX = forPreview ? 5 : 7;
                const badgeH = forPreview ? 14 : 18;
                const badgeW = textW + padX * 2;
                const bx = chartArea.right - badgeW - 2;
                const by = yKkm - badgeH / 2;

                ctx.fillStyle = '#fffbeb';
                ctx.strokeStyle = tpl.warningHex;
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                if (typeof ctx.roundRect === 'function') {
                    ctx.roundRect(bx, by, badgeW, badgeH, 4);
                } else {
                    ctx.rect(bx, by, badgeW, badgeH);
                }
                ctx.fill();
                ctx.stroke();

                ctx.fillStyle = tpl.warningHex;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(badgeText, bx + badgeW / 2, by + badgeH / 2 + 0.5);

                ctx.restore();
            }
        }]
    };
}

function buildStudentAttendanceDonutConfig(ds, tpl, forPreview = false) {
    const m = ds.metrics;
    const tot = m.h + m.s + m.i + m.a;
    const hasData = tot > 0;
    const vals = hasData ? [m.h, m.s, m.i, m.a] : [1];
    return {
        type: 'doughnut',
        data: {
            labels: hasData
                ? [`Hadir (${m.h})`, `Sakit (${m.s})`, `Izin (${m.i})`, `Alpa (${m.a})`]
                : ['Belum Ada Presensi'],
            datasets: [{
                data: vals,
                backgroundColor: hasData
                    ? [tpl.successHex, '#f59e0b', tpl.secondaryHex, tpl.dangerHex]
                    : ['#e2e8f0'],
                borderColor: '#ffffff',
                borderWidth: forPreview ? 2 : 3,
                hoverOffset: 2
            }]
        },
        options: {
            cutout: '66%',
            radius: '90%',
            layout: {
                padding: {
                    top: forPreview ? 4 : 8,
                    bottom: forPreview ? 4 : 8,
                    left: forPreview ? 2 : 6,
                    right: forPreview ? 4 : 8
                }
            },
            plugins: {
                legend: {
                    position: 'right',
                    align: 'center',
                    labels: {
                        color: '#1e293b',
                        usePointStyle: true,
                        pointStyle: 'circle',
                        boxWidth: forPreview ? 8 : 10,
                        boxHeight: forPreview ? 8 : 10,
                        padding: forPreview ? 8 : 13,
                        font: { size: forPreview ? 9.5 : 12, weight: 'bold' }
                    }
                }
            }
        },
        plugins: [{
            id: 'stuDonutCenter',
            afterDraw(chart) {
                const meta = chart.getDatasetMeta(0);
                if (!meta?.data?.[0]) return;
                const { x, y } = meta.data[0];
                const c = chart.ctx;
                c.save();
                c.textAlign = 'center';
                c.textBaseline = 'middle';
                c.fillStyle = '#0f172a';
                c.font = `bold ${forPreview ? 16 : 24}px Helvetica, Arial, sans-serif`;
                c.fillText(hasData ? `${m.attRate.toFixed(0)}%` : '-', x, y - (forPreview ? 5 : 8));
                c.fillStyle = '#64748b';
                c.font = `bold ${forPreview ? 8.5 : 12}px Helvetica, Arial, sans-serif`;
                c.fillText(hasData ? 'Kehadiran' : 'Kosong', x, y + (forPreview ? 10 : 14));
                c.restore();
            }
        }]
    };
}

function hexToRgba(hex, alpha) {
    const clean = String(hex || '#1e40af').replace('#', '');
    const num = parseInt(clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// ==================== STUDIO MODAL INTERAKTIF ====================
function openStudentPdfStudio(studentId = null) {
    if (!activeClassId || !studentsCache.length) {
        return showToast('Pilih kelas yang memiliki data siswa terlebih dahulu.', 'error');
    }

    const modal = document.getElementById('modal-student-pdf-studio');
    if (!modal) return;

    const savedSchool = localStorage.getItem('sipantau_pdf_school_name') || '';
    const savedTpl = localStorage.getItem('sipantau_pdf_template') || 'executive';
    if (STUDENT_PDF_TEMPLATES[savedTpl]) studentPdfStudioState.templateId = savedTpl;
    studentPdfStudioState.schoolName = savedSchool;

    const targetStu = studentId
        ? studentsCache.find(s => Number(s.id) === Number(studentId))
        : (studentsCache.find(s => Number(s.id) === Number(studentPdfStudioState.studentId)) || studentsCache[0]);
    studentPdfStudioState.studentId = targetStu ? Number(targetStu.id) : Number(studentsCache[0].id);

    const sel = document.getElementById('pdf-studio-student-select');
    if (sel) {
        sel.innerHTML = studentsCache.map(s => {
            const m = computeStudentMetrics(s.id);
            const scoreStr = m.hasAnyGrade ? m.finalScore.toFixed(1) : '-';
            return `<option value="${s.id}">${escapeHtmlSafe(s.nama)} (${escapeHtmlSafe(s.nisn)}) — Nilai: ${scoreStr}</option>`;
        }).join('');
        sel.value = String(studentPdfStudioState.studentId);
    }

    const schoolInp = document.getElementById('pdf-studio-school-name');
    if (schoolInp) schoolInp.value = studentPdfStudioState.schoolName;

    const ds = buildStudentConsultationDataset(studentPdfStudioState.studentId);
    studentPdfStudioState.teacherNote = generateDefaultConsultationNote(ds);
    const noteInp = document.getElementById('pdf-studio-teacher-note');
    if (noteInp) noteInp.value = studentPdfStudioState.teacherNote;

    // Sinkronkan checkbox opsi
    const bindChk = (id, key) => {
        const el = document.getElementById(id);
        if (el) el.checked = Boolean(studentPdfStudioState[key]);
    };
    bindChk('pdf-opt-bar', 'includeComponentBar');
    bindChk('pdf-opt-att', 'includeAttendance');
    bindChk('pdf-opt-tasks', 'includeTaskTable');
    bindChk('pdf-opt-narrative', 'includeAutoNarrative');
    bindChk('pdf-opt-sign', 'includeSignature');

    renderStudentPdfTemplatePicker();
    modal.classList.remove('hidden');
    renderStudentPdfLivePreview();
}

function closeStudentPdfStudio() {
    document.getElementById('modal-student-pdf-studio')?.classList.add('hidden');
    destroyChart('previewPdfBar');
    destroyChart('previewPdfAtt');
}

function selectStudentPdfTemplate(tplId) {
    if (!STUDENT_PDF_TEMPLATES[tplId]) return;
    studentPdfStudioState.templateId = tplId;
    localStorage.setItem('sipantau_pdf_template', tplId);
    renderStudentPdfTemplatePicker();
    renderStudentPdfLivePreview();
}

function renderStudentPdfTemplatePicker() {
    const grid = document.getElementById('pdf-studio-template-grid');
    if (!grid) return;

    grid.innerHTML = Object.values(STUDENT_PDF_TEMPLATES).map(t => {
        const active = studentPdfStudioState.templateId === t.id;
        return `
            <button type="button" onclick="selectStudentPdfTemplate('${t.id}')" aria-pressed="${active}" class="text-left p-2.5 rounded-xl border transition min-w-0 ${active ? 'border-blue-600 dark:border-blue-400 bg-blue-50/70 dark:bg-blue-950/50 ring-2 ring-blue-500/20' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:border-slate-300 dark:hover:border-slate-600'}">
                <div class="flex items-center justify-between gap-2 mb-1.5">
                    <div class="flex items-center gap-1">
                        ${t.swatch.map(hex => `<span class="w-3.5 h-3.5 rounded-full border border-black/10 shrink-0" style="background:${hex}"></span>`).join('')}
                    </div>
                    ${active ? '<span class="text-[10px] font-extrabold text-blue-600 dark:text-blue-400">Aktif</span>' : ''}
                </div>
                <div class="text-xs font-extrabold text-slate-900 dark:text-white truncate">${t.name}</div>
                <div class="text-[10px] text-slate-500 dark:text-slate-400 truncate">${t.subtitle}</div>
            </button>
        `;
    }).join('');
}

function onStudentPdfStudioStudentChange(val) {
    studentPdfStudioState.studentId = Number(val);
    const ds = buildStudentConsultationDataset(studentPdfStudioState.studentId);
    studentPdfStudioState.teacherNote = generateDefaultConsultationNote(ds);
    const noteInp = document.getElementById('pdf-studio-teacher-note');
    if (noteInp) noteInp.value = studentPdfStudioState.teacherNote;
    renderStudentPdfLivePreview();
}

function onStudentPdfStudioOptionChange() {
    const schoolInp = document.getElementById('pdf-studio-school-name');
    if (schoolInp) {
        studentPdfStudioState.schoolName = schoolInp.value.trim();
        localStorage.setItem('sipantau_pdf_school_name', studentPdfStudioState.schoolName);
    }
    const noteInp = document.getElementById('pdf-studio-teacher-note');
    if (noteInp) studentPdfStudioState.teacherNote = noteInp.value;

    studentPdfStudioState.includeComponentBar = Boolean(document.getElementById('pdf-opt-bar')?.checked);
    studentPdfStudioState.includeAttendance = Boolean(document.getElementById('pdf-opt-att')?.checked);
    studentPdfStudioState.includeTaskTable = Boolean(document.getElementById('pdf-opt-tasks')?.checked);
    studentPdfStudioState.includeAutoNarrative = Boolean(document.getElementById('pdf-opt-narrative')?.checked);
    studentPdfStudioState.includeSignature = Boolean(document.getElementById('pdf-opt-sign')?.checked);

    renderStudentPdfLivePreview();
}

function fillAutoConsultationNote() {
    const ds = buildStudentConsultationDataset(studentPdfStudioState.studentId);
    if (!ds) return;
    studentPdfStudioState.teacherNote = generateDefaultConsultationNote(ds);
    const noteInp = document.getElementById('pdf-studio-teacher-note');
    if (noteInp) noteInp.value = studentPdfStudioState.teacherNote;
    renderStudentPdfLivePreview();
    showToast('Catatan konsultasi otomatis diisi berdasarkan data siswa.', 'info');
}

function renderStudentPdfLivePreview() {
    const host = document.getElementById('pdf-studio-preview-sheet');
    if (!host) return;
    const ds = buildStudentConsultationDataset(studentPdfStudioState.studentId);
    if (!ds) return;

    const tpl = STUDENT_PDF_TEMPLATES[studentPdfStudioState.templateId] || STUDENT_PDF_TEMPLATES.executive;
    const m = ds.metrics;
    const isTuntas = m.hasAnyGrade && m.finalScore >= ds.kkm;
    const schoolTitle = studentPdfStudioState.schoolName || 'PantauBelajar · Sistem Monitoring Akademik';
    const headerBgHex = `rgb(${tpl.headerBg.join(',')})`;
    const accentHex = `rgb(${tpl.headerAccent.join(',')})`;
    const headerTextHex = `rgb(${tpl.headerText.join(',')})`;
    const headerSubHex = `rgb(${tpl.headerSub.join(',')})`;
    const surfaceHex = `rgb(${tpl.surface.join(',')})`;
    const borderHex = `rgb(${tpl.border.join(',')})`;
    const isLightHeader = tpl.id === 'editorial';

    const headerHtml = tpl.id === 'infographic'
        ? `
            <div class="p-5 text-white relative overflow-hidden" style="background:${headerBgHex}; border-bottom: 4px solid ${accentHex};">
                <div class="flex items-start justify-between gap-4">
                    <div class="min-w-0 space-y-1">
                        <div class="text-[10px] font-bold tracking-wider uppercase" style="color:${headerSubHex}">${escapeHtmlSafe(schoolTitle)}</div>
                        <h4 class="text-base font-extrabold leading-tight">Laporan Capaian Akademik Siswa</h4>
                        <div class="text-xs font-bold pt-1">${escapeHtmlSafe(ds.student.nama)}</div>
                        <div class="text-[11px]" style="color:${headerSubHex}">NISN ${escapeHtmlSafe(ds.student.nisn)} · ${escapeHtmlSafe(ds.className)} · ${escapeHtmlSafe(ds.mapelName)}</div>
                    </div>
                    <div class="shrink-0 w-20 h-20 rounded-2xl flex flex-col items-center justify-center border border-white/20 bg-white/10 text-center">
                        <span class="text-[9px] font-bold uppercase opacity-80">Nilai Akhir</span>
                        <span class="text-2xl font-extrabold leading-none mt-0.5 tabular-nums">${m.hasAnyGrade ? m.finalScore.toFixed(1) : '-'}</span>
                        <span class="text-[9px] font-bold mt-1" style="color:${isTuntas ? '#6ee7b7' : '#fcd34d'}">${!m.hasAnyGrade ? 'Proses' : (isTuntas ? 'Tuntas' : 'Bimbingan')}</span>
                    </div>
                </div>
            </div>
        `
        : `
            <div class="p-5 ${isLightHeader ? 'font-serif' : ''}" style="background:${headerBgHex}; color:${headerTextHex}; border-bottom: ${isLightHeader ? `3px double ${accentHex}` : `3px solid ${accentHex}`};">
                <div class="flex flex-wrap items-start justify-between gap-3">
                    <div class="min-w-0 space-y-0.5">
                        <div class="text-[10px] font-bold tracking-wider uppercase" style="color:${headerSubHex}">${escapeHtmlSafe(schoolTitle)}</div>
                        <h4 class="text-base font-extrabold leading-tight">Laporan Capaian Akademik Siswa</h4>
                        <div class="text-[11px] pt-1" style="color:${headerSubHex}">
                            ${escapeHtmlSafe(ds.className)} · ${escapeHtmlSafe(ds.mapelName)} · ${escapeHtmlSafe(ds.periodLabel)}
                        </div>
                    </div>
                    <div class="text-right text-[11px] shrink-0" style="color:${headerSubHex}">
                        <div class="font-bold" style="color:${headerTextHex}">${escapeHtmlSafe(ds.student.nama)}</div>
                        <div class="font-mono text-[10px]">NISN: ${escapeHtmlSafe(ds.student.nisn)}</div>
                        <div>KKM: ${ds.kkm}</div>
                    </div>
                </div>
            </div>
        `;

    const hasCharts = studentPdfStudioState.includeComponentBar || studentPdfStudioState.includeAttendance;

    host.innerHTML = `
        <div class="bg-white text-slate-900 rounded-xl shadow-md border overflow-hidden text-xs" style="border-color:${borderHex}">
            ${headerHtml}

            <div class="p-4 sm:p-5 space-y-4">
                <!-- 4 KPI RINGKAS -->
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div class="p-2.5 rounded-lg border" style="background:${surfaceHex}; border-color:${borderHex}">
                        <div class="text-[10px] font-bold text-slate-500">Nilai Akhir</div>
                        <div class="text-lg font-extrabold tabular-nums mt-0.5" style="color:${tpl.primaryHex}">${m.hasAnyGrade ? m.finalScore.toFixed(1) : '-'}</div>
                        <div class="text-[10px] text-slate-500">${escapeHtmlSafe(ds.predikat)}</div>
                    </div>
                    <div class="p-2.5 rounded-lg border" style="background:${surfaceHex}; border-color:${borderHex}">
                        <div class="text-[10px] font-bold text-slate-500">Kehadiran</div>
                        <div class="text-lg font-extrabold tabular-nums mt-0.5" style="color:${tpl.successHex}">${m.attRate.toFixed(0)}%</div>
                        <div class="text-[10px] text-slate-500 tabular-nums">H:${m.h} · S:${m.s} · I:${m.i} · A:${m.a}</div>
                    </div>
                    <div class="p-2.5 rounded-lg border" style="background:${surfaceHex}; border-color:${borderHex}">
                        <div class="text-[10px] font-bold text-slate-500">Ketuntasan Tugas</div>
                        <div class="text-lg font-extrabold tabular-nums mt-0.5" style="color:${tpl.secondaryHex}">${m.doneTasks}/${m.totalTasks}</div>
                        <div class="text-[10px] text-slate-500">${ds.missingTasks.length > 0 ? `${ds.missingTasks.length} belum kumpul` : 'Semua selesai'}</div>
                    </div>
                    <div class="p-2.5 rounded-lg border" style="background:${surfaceHex}; border-color:${borderHex}">
                        <div class="text-[10px] font-bold text-slate-500">Posisi Kelas</div>
                        <div class="text-lg font-extrabold tabular-nums mt-0.5 text-slate-800">${ds.rank ? `#${ds.rank}` : '-'}</div>
                        <div class="text-[10px] text-slate-500 tabular-nums">Rata2 Kelas: ${ds.benchmark.avgFinal.toFixed(1)}</div>
                    </div>
                </div>

                <!-- 2 GRAFIK BERDAMPINGAN -->
                ${hasCharts ? `
                    <div class="grid grid-cols-1 ${studentPdfStudioState.includeComponentBar && studentPdfStudioState.includeAttendance ? 'sm:grid-cols-12' : ''} gap-3">
                        ${studentPdfStudioState.includeComponentBar ? `
                            <div class="${studentPdfStudioState.includeAttendance ? 'sm:col-span-7' : ''} p-3 rounded-lg border bg-white" style="border-color:${borderHex}">
                                <div class="text-[11px] font-extrabold text-slate-800 mb-1.5">Perbandingan Nilai Per Komponen</div>
                                <div class="h-44 relative"><canvas id="preview-pdf-bar"></canvas></div>
                            </div>
                        ` : ''}
                        ${studentPdfStudioState.includeAttendance ? `
                            <div class="${studentPdfStudioState.includeComponentBar ? 'sm:col-span-5' : ''} p-3 rounded-lg border bg-white" style="border-color:${borderHex}">
                                <div class="text-[11px] font-extrabold text-slate-800 mb-1.5">Proporsi Kehadiran</div>
                                <div class="h-44 relative"><canvas id="preview-pdf-att"></canvas></div>
                            </div>
                        ` : ''}
                    </div>
                ` : ''}

                <!-- ANALISIS OTOMATIS -->
                ${studentPdfStudioState.includeAutoNarrative ? `
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div class="p-3 rounded-lg border" style="background:${surfaceHex}; border-color:${borderHex}">
                            <div class="text-[11px] font-extrabold mb-1" style="color:${tpl.successHex}">Kekuatan &amp; Capaian Positif</div>
                            <ul class="space-y-1 text-[11px] text-slate-700 list-disc pl-4">
                                ${ds.strengths.map(st => `<li>${escapeHtmlSafe(st)}</li>`).join('')}
                            </ul>
                        </div>
                        <div class="p-3 rounded-lg border" style="background:${surfaceHex}; border-color:${borderHex}">
                            <div class="text-[11px] font-extrabold mb-1" style="color:${tpl.warningHex}">Fokus Bimbingan &amp; Tindak Lanjut</div>
                            <ul class="space-y-1 text-[11px] text-slate-700 list-disc pl-4">
                                ${ds.recommendations.map(rc => `<li>${escapeHtmlSafe(rc)}</li>`).join('')}
                            </ul>
                        </div>
                    </div>
                ` : ''}

                <!-- TABEL RINGKAS TUGAS (PREVIEW 5 TERATAS) -->
                ${studentPdfStudioState.includeTaskTable ? `
                    <div class="space-y-1.5">
                        <div class="text-[11px] font-extrabold text-slate-800">Rincian Penilaian (${ds.taskItems.length} Tugas &amp; Ujian)</div>
                        <div class="border rounded-lg overflow-hidden" style="border-color:${borderHex}">
                            <table class="w-full text-[10.5px] text-left">
                                <thead style="background:${surfaceHex}">
                                    <tr class="border-b" style="border-color:${borderHex}">
                                        <th class="px-2.5 py-1.5 font-extrabold text-slate-600">Penilaian</th>
                                        <th class="px-2 py-1.5 font-extrabold text-slate-600">Status</th>
                                        <th class="px-2.5 py-1.5 font-extrabold text-slate-600 text-right">Skor</th>
                                    </tr>
                                </thead>
                                <tbody class="divide-y divide-slate-100">
                                    ${ds.taskItems.length
                                        ? ds.taskItems.slice(0, 5).map(t => `
                                            <tr>
                                                <td class="px-2.5 py-1.5 font-semibold text-slate-800">${escapeHtmlSafe(t.judul)} <span class="text-slate-400">· ${t.kategoriLabel}</span></td>
                                                <td class="px-2 py-1.5 text-slate-600">${escapeHtmlSafe(t.statusText)}</td>
                                                <td class="px-2.5 py-1.5 text-right font-extrabold tabular-nums ${t.effectiveScore !== null && t.effectiveScore < ds.kkm ? 'text-rose-600' : 'text-slate-900'}">${t.effectiveScore !== null ? t.effectiveScore.toFixed(1) : '-'}</td>
                                            </tr>
                                        `).join('')
                                        : `<tr><td colspan="3" class="px-3 py-3 text-center text-slate-400 italic">Belum ada penilaian tercatat.</td></tr>`}
                                </tbody>
                            </table>
                            ${ds.taskItems.length > 5 ? `<div class="px-2.5 py-1 text-[10px] text-slate-400 bg-slate-50 border-t" style="border-color:${borderHex}">+ ${ds.taskItems.length - 5} penilaian lainnya akan tampil lengkap di file PDF</div>` : ''}
                        </div>
                    </div>
                ` : ''}

                <!-- CATATAN KONSULTASI GURU & TANDA TANGAN -->
                ${studentPdfStudioState.teacherNote?.trim() ? `
                    <div class="p-3 rounded-lg border" style="background:${surfaceHex}; border-color:${borderHex}">
                        <div class="text-[11px] font-extrabold text-slate-800 mb-1">Catatan Konsultasi Guru untuk Wali Murid</div>
                        <p class="text-[11px] text-slate-700 leading-relaxed whitespace-pre-line">${escapeHtmlSafe(studentPdfStudioState.teacherNote.trim())}</p>
                    </div>
                ` : ''}

                ${studentPdfStudioState.includeSignature ? `
                    <div class="pt-3 border-t grid grid-cols-2 gap-6 text-[10.5px] text-slate-600" style="border-color:${borderHex}">
                        <div>
                            <div>Wali Murid / Orang Tua,</div>
                            <div class="h-10"></div>
                            <div class="font-bold text-slate-800">( ______________________ )</div>
                        </div>
                        <div class="text-right">
                            <div>Guru Pengampu,</div>
                            <div class="h-10"></div>
                            <div class="font-extrabold text-slate-900">${escapeHtmlSafe(ds.guruName)}</div>
                        </div>
                    </div>
                ` : ''}
            </div>
        </div>
    `;

    // Render live preview charts cleanly
    destroyChart('previewPdfBar');
    destroyChart('previewPdfAtt');

    if (studentPdfStudioState.includeComponentBar) {
        const c = document.getElementById('preview-pdf-bar');
        if (c) {
            const cfg = buildStudentComponentBarChartConfig(ds, tpl, true);
            cfg.options = { ...cfg.options, responsive: true, maintainAspectRatio: false, animation: { duration: 200 } };
            chartInstances['previewPdfBar'] = new Chart(c, cfg);
        }
    }
    if (studentPdfStudioState.includeAttendance) {
        const c = document.getElementById('preview-pdf-att');
        if (c) {
            const cfg = buildStudentAttendanceDonutConfig(ds, tpl, true);
            cfg.options = { ...cfg.options, responsive: true, maintainAspectRatio: false, animation: { duration: 200 } };
            chartInstances['previewPdfAtt'] = new Chart(c, cfg);
        }
    }
}

// ==================== ENGINE PENYUSUNAN HALAMAN PDF A4 BERKUALITAS CETAK ====================
function renderStudentConsultationPdfToDoc(doc, ds, options = {}) {
    const tpl = STUDENT_PDF_TEMPLATES[options.templateId || studentPdfStudioState.templateId] || STUDENT_PDF_TEMPLATES.executive;
    const font = tpl.fontFamily || 'helvetica';
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const marginX = 14;
    const contentW = pageW - marginX * 2;
    const m = ds.metrics;
    const isTuntas = m.hasAnyGrade && m.finalScore >= ds.kkm;
    const schoolTitle = pdfSanitizeText(options.schoolName || studentPdfStudioState.schoolName || 'PANTAUBELAJAR  |  LAPORAN KONSULTASI WALI MURID');
    const printedDate = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    const startPageNum = doc.internal.getNumberOfPages();

    const ensureSpace = (neededH) => {
        if (curY + neededH > pageH - 18) {
            doc.addPage();
            curY = 16;
            return true;
        }
        return false;
    };

    // ---- 1. HEADER SESUAI DESAIN TEMPLATE ----
    let curY = 40;
    if (tpl.id === 'editorial') {
        doc.setFillColor(...tpl.headerBg);
        doc.rect(0, 0, pageW, 35, 'F');
        doc.setDrawColor(...tpl.headerAccent);
        doc.setLineWidth(0.9);
        doc.line(marginX, 34, pageW - marginX, 34);
        doc.setLineWidth(0.3);
        doc.line(marginX, 35.6, pageW - marginX, 35.6);

        doc.setFont(font, 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(...tpl.primary);
        doc.text(schoolTitle.toUpperCase(), marginX, 11);

        doc.setFontSize(15.5);
        doc.setTextColor(...tpl.ink);
        doc.text('Laporan Capaian Akademik Siswa', marginX, 19.5);

        doc.setFont(font, 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(...tpl.muted);
        doc.text(`${pdfSanitizeText(ds.className)}  |  ${pdfSanitizeText(ds.mapelName)}  |  ${pdfSanitizeText(ds.periodLabel)}`, marginX, 27.5);

        doc.setFont(font, 'bold');
        doc.setFontSize(10.5);
        doc.setTextColor(...tpl.ink);
        doc.text(pdfSanitizeText(ds.student.nama), pageW - marginX, 13, { align: 'right' });
        doc.setFont(font, 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(...tpl.muted);
        doc.text(`NISN: ${pdfSanitizeText(ds.student.nisn)}  |  KKM: ${ds.kkm}`, pageW - marginX, 19.5, { align: 'right' });
        doc.text(`Guru: ${pdfSanitizeText(ds.guruName)}`, pageW - marginX, 26, { align: 'right' });
        curY = 41.5;
    } else if (tpl.id === 'infographic') {
        doc.setFillColor(...tpl.headerBg);
        doc.rect(0, 0, pageW, 38, 'F');
        doc.setFillColor(...tpl.headerAccent);
        doc.rect(0, 38, pageW, 2.2, 'F');

        doc.setFont(font, 'bold');
        doc.setFontSize(8);
        doc.setTextColor(...tpl.headerSub);
        doc.text(schoolTitle.toUpperCase(), marginX, 10.5);

        doc.setFontSize(14.5);
        doc.setTextColor(255, 255, 255);
        doc.text(pdfSanitizeText(ds.student.nama), marginX, 18.5);

        doc.setFont(font, 'normal');
        doc.setFontSize(9);
        doc.setTextColor(...tpl.headerSub);
        doc.text(`NISN: ${pdfSanitizeText(ds.student.nisn)}  |  ${pdfSanitizeText(ds.className)}  |  ${pdfSanitizeText(ds.mapelName)}`, marginX, 25.5);
        doc.text(`Periode: ${pdfSanitizeText(ds.periodLabel)}  |  Guru: ${pdfSanitizeText(ds.guruName)}`, marginX, 31.5);

        // Medallion skor besar di kanan
        const medW = 36;
        const medH = 26;
        const medX = pageW - marginX - medW;
        const medY = 6;
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(medX, medY, medW, medH, 3.5, 3.5, 'F');
        doc.setFont(font, 'bold');
        doc.setFontSize(7);
        doc.setTextColor(...tpl.muted);
        doc.text('NILAI AKHIR', medX + medW / 2, medY + 6, { align: 'center' });
        doc.setFontSize(17);
        doc.setTextColor(...(isTuntas ? tpl.success : tpl.primary));
        doc.text(m.hasAnyGrade ? m.finalScore.toFixed(1) : '-', medX + medW / 2, medY + 15.5, { align: 'center' });
        doc.setFontSize(7.5);
        doc.setTextColor(...(isTuntas ? tpl.success : tpl.warning));
        doc.text(!m.hasAnyGrade ? 'Dalam Proses' : (isTuntas ? `Tuntas (>=${ds.kkm})` : `Bimbingan (<${ds.kkm})`), medX + medW / 2, medY + 22, { align: 'center' });
        curY = 46;
    } else {
        // Executive & Warm
        doc.setFillColor(...tpl.headerBg);
        doc.rect(0, 0, pageW, 35, 'F');
        doc.setFillColor(...tpl.headerAccent);
        doc.rect(0, 35, pageW, 2, 'F');

        doc.setFont(font, 'bold');
        doc.setFontSize(8);
        doc.setTextColor(...tpl.headerSub);
        doc.text(schoolTitle.toUpperCase(), marginX, 10.5);

        doc.setFontSize(14.5);
        doc.setTextColor(...tpl.headerText);
        doc.text('LAPORAN CAPAIAN AKADEMIK SISWA', marginX, 18.5);

        doc.setFont(font, 'normal');
        doc.setFontSize(9.2);
        doc.setTextColor(...tpl.headerSub);
        doc.text(`Siswa: ${pdfSanitizeText(ds.student.nama)} (${pdfSanitizeText(ds.student.nisn)})`, marginX, 26);
        doc.text(`Kelas: ${pdfSanitizeText(ds.className)}  |  Mapel: ${pdfSanitizeText(ds.mapelName)}  |  KKM: ${ds.kkm}`, marginX, 31.2);

        doc.setFont(font, 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(255, 255, 255);
        doc.text(`Periode: ${pdfSanitizeText(ds.periodLabel)}`, pageW - marginX, 12.5, { align: 'right' });
        doc.setFont(font, 'normal');
        doc.setTextColor(...tpl.headerSub);
        doc.text(`Guru: ${pdfSanitizeText(ds.guruName)}`, pageW - marginX, 19, { align: 'right' });
        doc.text(`Tanggal: ${printedDate}`, pageW - marginX, 25.5, { align: 'right' });
        curY = 43;
    }

    // ---- 2. 4 KARTU KPI RINGKAS ----
    const cardGap = 3.2;
    const cardW = (contentW - cardGap * 3) / 4;
    const cardH = 23.5;

    const drawStudentKpi = (idx, accentRgb, label, bigVal, valRgb, subLine1, subLine2) => {
        const x = marginX + idx * (cardW + cardGap);
        doc.setFillColor(...tpl.surface);
        doc.setDrawColor(...tpl.border);
        doc.setLineWidth(0.3);
        doc.roundedRect(x, curY, cardW, cardH, 2.2, 2.2, 'FD');

        doc.setFillColor(...accentRgb);
        doc.rect(x, curY, cardW, 1.8, 'F');

        doc.setFont(font, 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(...tpl.muted);
        doc.text(label, x + 3, curY + 6.5);

        doc.setFontSize(14);
        doc.setTextColor(...valRgb);
        doc.text(bigVal, x + 3, curY + 13.8);

        doc.setFont(font, 'bold');
        doc.setFontSize(6.7);
        doc.setTextColor(...tpl.ink);
        doc.text(pdfSanitizeText(subLine1), x + 3, curY + 18.2);

        doc.setFont(font, 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(...tpl.muted);
        doc.text(pdfSanitizeText(subLine2), x + 3, curY + 21.6);
    };

    const scoreRgb = !m.hasAnyGrade ? tpl.muted : (isTuntas ? tpl.success : tpl.warning);
    drawStudentKpi(
        0, tpl.primary, 'NILAI AKHIR RESMI',
        m.hasAnyGrade ? m.finalScore.toFixed(1) : '-', scoreRgb,
        ds.predikat,
        `KKM ${ds.kkm} | Rata2 Kelas ${ds.benchmark.avgFinal.toFixed(1)}`
    );
    drawStudentKpi(
        1, tpl.success, 'KEHADIRAN SISWA',
        `${m.attRate.toFixed(0)}%`, tpl.success,
        `H:${m.h}  S:${m.s}  I:${m.i}  A:${m.a}`,
        `Skor Absen: ${m.attScore.toFixed(1)}`
    );
    drawStudentKpi(
        2, tpl.secondary, 'KETUNTASAN TUGAS',
        `${m.doneTasks} / ${m.totalTasks}`, tpl.secondary,
        ds.missingTasks.length > 0 ? `${ds.missingTasks.length} belum dikumpulkan` : 'Semua tugas selesai',
        `Rata2 Tugas: ${m.avgTugas.toFixed(1)}`
    );
    drawStudentKpi(
        3, tpl.headerAccent, 'POSISI & PERBANDINGAN',
        ds.rank ? `#${ds.rank} / ${ds.totalRanked}` : '-', tpl.ink,
        m.hasAnyGrade
            ? `${m.finalScore >= ds.benchmark.avgFinal ? '+' : ''}${(m.finalScore - ds.benchmark.avgFinal).toFixed(1)} vs rata2 kelas`
            : 'Menunggu nilai',
        `Bab ${m.avgBab.toFixed(0)} | Smt ${m.avgSmt.toFixed(0)}`
    );

    curY += cardH + 5.5;

    // ---- 3. VISUALISASI 2 CHART BERDAMPINGAN (KOMPONEN NILAI & PROPORSI KEHADIRAN) ----
    const showBar = options.includeComponentBar ?? studentPdfStudioState.includeComponentBar;
    const showAtt = options.includeAttendance ?? studentPdfStudioState.includeAttendance;

    if (showBar || showAtt) {
        const boxH = 58;
        ensureSpace(boxH + 4);
        const imgTopOffset = 8.2;
        const imgH = boxH - imgTopOffset - 2.2; // 47.6mm

        if (showBar && showAtt) {
            const gap = 4;
            const barCardW = Math.round((contentW - gap) * 0.585 * 10) / 10; // ~104.1mm
            const attCardW = contentW - barCardW - gap; // ~73.9mm

            const barImgW = barCardW - 5;
            const attImgW = attCardW - 5;
            // Rasio kanvas persis sama dengan rasio kotak PDF agar lingkaran donat & teks nol distorsi
            const barCanvasH = 380;
            const barCanvasW = Math.round(barCanvasH * (barImgW / imgH));
            const attCanvasH = 380;
            const attCanvasW = Math.round(attCanvasH * (attImgW / imgH));

            const barImg = renderOffscreenChartDataUrl(barCanvasW, barCanvasH, () => buildStudentComponentBarChartConfig(ds, tpl, false));
            const attImg = renderOffscreenChartDataUrl(attCanvasW, attCanvasH, () => buildStudentAttendanceDonutConfig(ds, tpl, false));

            // Kartu Kiri: Perbandingan Nilai Per Komponen
            doc.setFillColor(255, 255, 255);
            doc.setDrawColor(...tpl.border);
            doc.setLineWidth(0.3);
            doc.roundedRect(marginX, curY, barCardW, boxH, 2.4, 2.4, 'FD');
            doc.setFont(font, 'bold');
            doc.setFontSize(8.5);
            doc.setTextColor(...tpl.ink);
            doc.text('Perbandingan Nilai Per Komponen', marginX + 3.5, curY + 5.8);
            doc.addImage(barImg, 'PNG', marginX + 2.5, curY + imgTopOffset, barImgW, imgH, undefined, 'FAST');

            // Kartu Kanan: Proporsi Kehadiran
            const ax = marginX + barCardW + gap;
            doc.setFillColor(255, 255, 255);
            doc.setDrawColor(...tpl.border);
            doc.setLineWidth(0.3);
            doc.roundedRect(ax, curY, attCardW, boxH, 2.4, 2.4, 'FD');
            doc.setFont(font, 'bold');
            doc.setFontSize(8.5);
            doc.setTextColor(...tpl.ink);
            doc.text('Proporsi Kehadiran', ax + 3.5, curY + 5.8);
            doc.addImage(attImg, 'PNG', ax + 2.5, curY + imgTopOffset, attImgW, imgH, undefined, 'FAST');
        } else if (showBar) {
            const barImgW = contentW - 8;
            const barCanvasH = 360;
            const barCanvasW = Math.round(barCanvasH * (barImgW / imgH));
            const barImg = renderOffscreenChartDataUrl(barCanvasW, barCanvasH, () => buildStudentComponentBarChartConfig(ds, tpl, false));

            doc.setFillColor(255, 255, 255);
            doc.setDrawColor(...tpl.border);
            doc.setLineWidth(0.3);
            doc.roundedRect(marginX, curY, contentW, boxH, 2.4, 2.4, 'FD');
            doc.setFont(font, 'bold');
            doc.setFontSize(8.6);
            doc.setTextColor(...tpl.ink);
            doc.text('Perbandingan Nilai Per Komponen vs Rata-rata Kelas', marginX + 3.5, curY + 5.8);
            doc.addImage(barImg, 'PNG', marginX + 4, curY + imgTopOffset, barImgW, imgH, undefined, 'FAST');
        } else {
            const attImgW = 94;
            const attCanvasH = 360;
            const attCanvasW = Math.round(attCanvasH * (attImgW / imgH));
            const attImg = renderOffscreenChartDataUrl(attCanvasW, attCanvasH, () => buildStudentAttendanceDonutConfig(ds, tpl, false));

            doc.setFillColor(255, 255, 255);
            doc.setDrawColor(...tpl.border);
            doc.setLineWidth(0.3);
            doc.roundedRect(marginX, curY, contentW, boxH, 2.4, 2.4, 'FD');
            doc.setFont(font, 'bold');
            doc.setFontSize(8.6);
            doc.setTextColor(...tpl.ink);
            doc.text('Proporsi Kehadiran Siswa', marginX + 3.5, curY + 5.8);
            doc.addImage(attImg, 'PNG', marginX + (contentW - attImgW) / 2, curY + imgTopOffset, attImgW, imgH, undefined, 'FAST');
        }
        curY += boxH + 5.5;
    }

    // ---- 5. ANALISIS KEKUATAN & REKOMENDASI OTOMATIS ----
    if (options.includeAutoNarrative ?? studentPdfStudioState.includeAutoNarrative) {
        const halfW = (contentW - 4) / 2;
        doc.setFont(font, 'normal');
        doc.setFontSize(7.8);
        const leftLines = ds.strengths.flatMap(st => doc.splitTextToSize(`- ${pdfSanitizeText(st)}`, halfW - 7));
        const rightLines = ds.recommendations.flatMap(rc => doc.splitTextToSize(`- ${pdfSanitizeText(rc)}`, halfW - 7));
        const maxLines = Math.max(leftLines.length, rightLines.length, 2);
        const narrH = Math.max(24, 10 + maxLines * 3.8 + 4);

        ensureSpace(narrH + 4);

        // Box Kiri: Kekuatan
        doc.setFillColor(...tpl.surface);
        doc.setDrawColor(...tpl.border);
        doc.roundedRect(marginX, curY, halfW, narrH, 2.2, 2.2, 'FD');
        doc.setFont(font, 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(...tpl.success);
        doc.text('Kekuatan & Capaian Positif', marginX + 3.5, curY + 6);
        doc.setFont(font, 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(...tpl.ink);
        doc.text(leftLines, marginX + 3.5, curY + 11);

        // Box Kanan: Rekomendasi
        const rx = marginX + halfW + 4;
        doc.setFillColor(...tpl.surface);
        doc.setDrawColor(...tpl.border);
        doc.roundedRect(rx, curY, halfW, narrH, 2.2, 2.2, 'FD');
        doc.setFont(font, 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(...tpl.warning);
        doc.text('Fokus Bimbingan & Tindak Lanjut', rx + 3.5, curY + 6);
        doc.setFont(font, 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(...tpl.ink);
        doc.text(rightLines, rx + 3.5, curY + 11);

        curY += narrH + 5.5;
    }

    // ---- 6. TABEL RINGKASAN KOMPONEN NILAI ----
    ensureSpace(46);
    doc.setFont(font, 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...tpl.ink);
    doc.text('RINGKASAN KOMPONEN NILAI AKHIR', marginX, curY);
    curY += 2.8;

    doc.autoTable({
        startY: curY,
        margin: { left: marginX, right: marginX, bottom: 18 },
        head: [['Komponen Penilaian', 'Bobot', 'Nilai Siswa', 'Rata2 Kelas', 'Keterangan']],
        body: [
            ['Kehadiran', `${ds.amp?.w_absen ?? 10}%`, m.attScore.toFixed(1), ds.benchmark.avgAtt.toFixed(1), `H:${m.h}  S:${m.s}  I:${m.i}  A:${m.a} (${m.attRate.toFixed(0)}%)`],
            ['Tugas Harian', `${ds.amp?.w_tugas ?? 30}%`, m.avgTugas.toFixed(1), ds.benchmark.avgTugas.toFixed(1), `${m.doneTasks}/${m.totalTasks} penilaian terkumpul`],
            ['Ujian Akhir Bab', `${ds.amp?.w_bab ?? 30}%`, m.avgBab.toFixed(1), ds.benchmark.avgBab.toFixed(1), 'Evaluasi capaian per bab'],
            ['Ujian Semester', `${ds.amp?.w_uas ?? 30}%`, m.avgSmt.toFixed(1), ds.benchmark.avgSmt.toFixed(1), 'Evaluasi akhir periode'],
            [
                `Nilai Akhir Resmi (KKM ${ds.kkm})`,
                '100%',
                m.hasAnyGrade ? m.finalScore.toFixed(1) : '-',
                ds.benchmark.avgFinal.toFixed(1),
                m.manualScore !== null ? `${ds.predikat} (Penyesuaian Guru)` : ds.predikat
            ]
        ],
        theme: 'grid',
        headStyles: { fillColor: tpl.primary, textColor: 255, font, fontSize: 8, fontStyle: 'bold' },
        styles: { font, fontSize: 7.8, cellPadding: 2.3, textColor: tpl.ink, lineColor: tpl.border },
        alternateRowStyles: { fillColor: tpl.surface },
        columnStyles: {
            0: { cellWidth: 46, fontStyle: 'bold' },
            1: { cellWidth: 16, halign: 'center' },
            2: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
            3: { cellWidth: 24, halign: 'center' },
            4: { cellWidth: contentW - 108 }
        },
        didParseCell(data) {
            if (data.section === 'body' && data.row.index === 4) {
                data.cell.styles.fillColor = tpl.surface;
                data.cell.styles.fontStyle = 'bold';
                if (data.column.index === 2) {
                    data.cell.styles.textColor = isTuntas ? tpl.success : tpl.danger;
                }
            }
        }
    });
    curY = (doc.lastAutoTable?.finalY || curY + 35) + 6;

    // ---- 7. TABEL RINCIAN TUGAS & UJIAN ----
    if ((options.includeTaskTable ?? studentPdfStudioState.includeTaskTable) && ds.taskItems.length > 0) {
        ensureSpace(34);
        doc.setFont(font, 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(...tpl.ink);
        doc.text(`RINCIAN PENILAIAN TUGAS & UJIAN (${ds.taskItems.length} Item)`, marginX, curY);
        curY += 2.8;

        doc.autoTable({
            startY: curY,
            margin: { left: marginX, right: marginX, bottom: 18 },
            head: [['No', 'Judul Penilaian', 'Kategori', 'Status', 'Skor', 'Catatan Guru']],
            body: ds.taskItems.map(t => [
                t.no,
                pdfSanitizeText(`${t.judul} [${t.gradingLabel}]`),
                pdfSanitizeText(t.kategoriLabel),
                pdfSanitizeText(t.statusText),
                t.effectiveScore !== null ? t.effectiveScore.toFixed(1) : '-',
                pdfSanitizeText(t.catatan || '-')
            ]),
            theme: 'grid',
            headStyles: { fillColor: tpl.primary, textColor: 255, font, fontSize: 7.8, fontStyle: 'bold' },
            styles: { font, fontSize: 7.5, cellPadding: 2.1, textColor: tpl.ink, lineColor: tpl.border },
            alternateRowStyles: { fillColor: tpl.surface },
            columnStyles: {
                0: { cellWidth: 9, halign: 'center' },
                1: { cellWidth: 52 },
                2: { cellWidth: 26 },
                3: { cellWidth: 28, halign: 'center' },
                4: { cellWidth: 16, halign: 'center', fontStyle: 'bold' },
                5: { cellWidth: contentW - 131 }
            },
            didParseCell(data) {
                if (data.section === 'body' && data.column.index === 4) {
                    const item = ds.taskItems[data.row.index];
                    if (item && item.effectiveScore !== null) {
                        data.cell.styles.textColor = item.effectiveScore >= ds.kkm ? tpl.success : tpl.danger;
                    }
                }
            }
        });
        curY = (doc.lastAutoTable?.finalY || curY + 24) + 6;
    }

    // ---- 8. CATATAN KONSULTASI GURU & KOLOM TANDA TANGAN WALI MURID ----
    const customNote = pdfSanitizeText(options.teacherNote !== undefined ? options.teacherNote : studentPdfStudioState.teacherNote);
    if (customNote) {
        doc.setFont(font, 'normal');
        doc.setFontSize(8.2);
        const noteLines = doc.splitTextToSize(customNote, contentW - 8);
        const noteBoxH = Math.max(18, 9 + noteLines.length * 4 + 4);
        ensureSpace(noteBoxH + 6);

        doc.setFillColor(...tpl.surface);
        doc.setDrawColor(...tpl.border);
        doc.roundedRect(marginX, curY, contentW, noteBoxH, 2.2, 2.2, 'FD');
        doc.setFont(font, 'bold');
        doc.setFontSize(8.4);
        doc.setTextColor(...tpl.primary);
        doc.text('Catatan Konsultasi Guru untuk Wali Murid', marginX + 4, curY + 6);
        doc.setFont(font, 'normal');
        doc.setFontSize(8.1);
        doc.setTextColor(...tpl.ink);
        doc.text(noteLines, marginX + 4, curY + 11.2);
        curY += noteBoxH + 7;
    }

    if (options.includeSignature ?? studentPdfStudioState.includeSignature) {
        ensureSpace(34);
        doc.setFont(font, 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(...tpl.muted);
        doc.text(`Dicetak untuk pertemuan konsultasi wali murid pada ${printedDate}`, marginX, curY);
        curY += 7;

        const leftSigX = marginX + 6;
        const rightSigX = pageW - marginX - 56;
        doc.setTextColor(...tpl.ink);
        doc.text('Wali Murid / Orang Tua,', leftSigX, curY);
        doc.text('Guru Pengampu,', rightSigX, curY);

        doc.setDrawColor(...tpl.border);
        doc.setLineWidth(0.35);
        doc.line(leftSigX, curY + 18, leftSigX + 48, curY + 18);
        doc.line(rightSigX, curY + 18, rightSigX + 52, curY + 18);

        doc.setFont(font, 'bold');
        doc.setFontSize(8.5);
        doc.text('( Nama Terang & Tanda Tangan )', leftSigX, curY + 22.5);
        doc.text(pdfSanitizeText(ds.guruName), rightSigX, curY + 22.5);
    }

    // Footer nomor halaman untuk blok siswa ini
    const endPageNum = doc.internal.getNumberOfPages();
    const stuPageTotal = endPageNum - startPageNum + 1;
    for (let p = startPageNum; p <= endPageNum; p++) {
        doc.setPage(p);
        doc.setDrawColor(...tpl.border);
        doc.setLineWidth(0.25);
        doc.line(marginX, pageH - 12, pageW - marginX, pageH - 12);
        doc.setFont(font, 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(...tpl.muted);
        doc.text(
            `Laporan Capaian Siswa  |  ${pdfSanitizeText(ds.student.nama)} (${pdfSanitizeText(ds.className)} - ${pdfSanitizeText(ds.mapelName)})`,
            marginX,
            pageH - 7.5
        );
        doc.text(`Hal ${p - startPageNum + 1}/${stuPageTotal}`, pageW - marginX, pageH - 7.5, { align: 'right' });
    }
}

// ==================== EKSPOR SINGLE & BATCH ====================
async function exportSingleStudentConsultationPDF() {
    const ds = buildStudentConsultationDataset(studentPdfStudioState.studentId);
    if (!ds) return showToast('Pilih siswa terlebih dahulu.', 'error');
    if (!(await ensureJsPdfLoaded())) return;

    const btn = document.getElementById('btn-download-single-student-pdf');
    const prevHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>Menyusun PDF...</span>`;
    }

    try {
        await new Promise(r => setTimeout(r, 40));
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        renderStudentConsultationPdfToDoc(doc, ds, studentPdfStudioState);

        const safeName = pdfSanitizeText(ds.student.nama).replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Siswa';
        const safeMapel = pdfSanitizeText(ds.mapelName).replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Mapel';
        doc.save(`Laporan_Akademik_${safeName}_${safeMapel}.pdf`);
        showToast(`✅ Laporan PDF untuk ${ds.student.nama} berhasil diunduh!`);
    } catch (err) {
        console.error(err);
        showToast('❌ Gagal membuat PDF laporan siswa: ' + err.message, 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = prevHtml;
        }
    }
}

async function exportBatchStudentsConsultationPDF() {
    if (!studentsCache.length) return showToast('Belum ada data siswa di kelas ini.', 'error');
    if (!(await ensureJsPdfLoaded())) return;

    const btn = document.getElementById('btn-download-batch-student-pdf');
    const prevHtml = btn ? btn.innerHTML : '';
    if (btn) btn.disabled = true;

    try {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

        for (let i = 0; i < studentsCache.length; i++) {
            const stu = studentsCache[i];
            if (btn) btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>Menyusun ${i + 1}/${studentsCache.length}...</span>`;
            await new Promise(r => setTimeout(r, 15));

            if (i > 0) doc.addPage();
            const ds = buildStudentConsultationDataset(stu.id);
            if (ds) {
                renderStudentConsultationPdfToDoc(doc, ds, {
                    ...studentPdfStudioState,
                    teacherNote: generateDefaultConsultationNote(ds)
                });
            }
        }

        const cls = classesCache.find(c => Number(c.id) === Number(activeClassId));
        const amp = getActiveAmpuan();
        const safeCls = pdfSanitizeText(cls?.nama_kelas || 'Kelas').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Kelas';
        const safeMapel = pdfSanitizeText(amp?.mapel || 'Mapel').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Mapel';
        doc.save(`Laporan_Akademik_Semua_Siswa_${safeCls}_${safeMapel}.pdf`);
        showToast(`📚 Laporan PDF lengkap untuk ${studentsCache.length} siswa berhasil diunduh!`);
    } catch (err) {
        console.error(err);
        showToast('❌ Gagal menyusun laporan kolektif: ' + err.message, 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = prevHtml;
        }
    }
}

// Tutup studio dengan Escape
document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
        const modal = document.getElementById('modal-student-pdf-studio');
        if (modal && !modal.classList.contains('hidden')) {
            closeStudentPdfStudio();
        }
    }
});
