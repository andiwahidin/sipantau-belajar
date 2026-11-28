// ============================================================================
// PANTAU BELAJAR — MODUL KUIS ONLINE GURU (PG, ISIAN SINGKAT, ESAI/URAIAN,
// IMPOR CEPAT MASSAL & KOREKSI CEPAT ESAI TERINTEGRASI BUKU NILAI)
// ============================================================================

let activeGradingQuizContext = null; // { assId, stuId }

function getQuizLetter(idx) {
    return ['A', 'B', 'C', 'D', 'E'][idx] || String(idx + 1);
}

function getQuizPendingEssayCount(attempt) {
    if (!attempt || !Array.isArray(attempt.items)) return 0;
    return attempt.items.filter(it => it.type === 'essay' && !it.graded).length;
}

function computeQuizStatsSummary(draft) {
    const qs = Array.isArray(draft?.questions) ? draft.questions : [];
    let pg = 0, short = 0, essay = 0, totalPts = 0;
    qs.forEach(q => {
        if (q.type === 'essay') essay++;
        else if (q.type === 'short') short++;
        else pg++;
        totalPts += Math.max(1, Number(q.points || 1));
    });
    return { total: qs.length, pg, short, essay, totalPts };
}

function updateQuizBuilderSummaryBar() {
    const bar = document.getElementById('qb-summary-bar');
    if (!bar) return;
    const st = computeQuizStatsSummary(quizBuilderDraft);
    bar.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-slate-100/80 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px]">
            <div class="flex flex-wrap items-center gap-3 font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                <span>Total <b class="text-slate-900 dark:text-white">${st.total}</b> Soal</span>
                <span class="text-slate-300 dark:text-slate-600">•</span>
                <span>PG <b class="text-blue-700 dark:text-blue-400">${st.pg}</b></span>
                <span>Isian <b class="text-emerald-700 dark:text-emerald-400">${st.short}</b></span>
                <span>Esai <b class="text-purple-700 dark:text-purple-400">${st.essay}</b></span>
            </div>
            <div class="font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                Total Bobot: <span class="text-indigo-700 dark:text-indigo-400">${st.totalPts} Poin</span>
            </div>
        </div>
    `;
}

function openQuizBuilderModal() {
    const assId = Number(document.getElementById('active-assessment')?.value);
    const ass = assessmentsCache.find(a => Number(a.id) === assId);
    if (!ass) return showToast('Pilih atau buat tugas/ujian terlebih dahulu!', 'error');

    quizBuilderAssId = assId;
    const existing = parseQuizDataSafe(ass.quiz_data);
    quizBuilderDraft = existing && Array.isArray(existing.questions)
        ? JSON.parse(JSON.stringify(existing))
        : {
            duration_minutes: 30,
            shuffle: false,
            shuffle_options: false,
            show_review: true,
            questions: [
                { id: 'q_' + Date.now(), type: 'pg', prompt: '', points: 1, options: ['', '', '', ''], correct_index: 0, explanation: '' }
            ]
        };

    // Normalisasi struktur soal lama agar kompatibel 100%
    quizBuilderDraft.questions = (quizBuilderDraft.questions || []).map((q, i) => ({
        id: q.id || ('q_' + Date.now() + '_' + i),
        type: q.type === 'essay' ? 'essay' : (q.type === 'short' ? 'short' : 'pg'),
        prompt: q.prompt || '',
        points: Math.max(1, Number(q.points || (q.type === 'essay' ? 5 : 1))),
        options: q.type === 'pg' || !q.type ? (Array.isArray(q.options) && q.options.length >= 2 ? q.options : ['', '', '', '']) : undefined,
        correct_index: Number(q.correct_index || 0),
        accepted_answers: Array.isArray(q.accepted_answers) ? q.accepted_answers : [],
        rubric: q.rubric || '',
        explanation: q.explanation || ''
    }));

    document.getElementById('qb-subtitle').innerText = `${ass.judul} (${getKategoriLabel(ass.kategori)})`;
    document.getElementById('qb-duration').value = Number(quizBuilderDraft.duration_minutes ?? 30);
    document.getElementById('qb-shuffle').checked = Boolean(quizBuilderDraft.shuffle);
    const shuffleOptEl = document.getElementById('qb-shuffle-options');
    if (shuffleOptEl) shuffleOptEl.checked = Boolean(quizBuilderDraft.shuffle_options);
    document.getElementById('qb-show-review').checked = quizBuilderDraft.show_review !== false;

    document.getElementById('qb-sql-banner')?.classList.add('hidden');
    document.getElementById('qb-bulk-import-panel')?.classList.add('hidden');

    renderQuizBuilderQuestions();
    document.getElementById('modal-quiz-builder').classList.remove('hidden');
}

function closeQuizBuilderModal() {
    document.getElementById('modal-quiz-builder').classList.add('hidden');
    quizBuilderAssId = null;
}

function syncQuizDraftFromDOM() {
    if (!quizBuilderDraft) return;
    quizBuilderDraft.duration_minutes = Math.max(0, Number(document.getElementById('qb-duration')?.value || 0));
    quizBuilderDraft.shuffle = Boolean(document.getElementById('qb-shuffle')?.checked);
    quizBuilderDraft.shuffle_options = Boolean(document.getElementById('qb-shuffle-options')?.checked);
    quizBuilderDraft.show_review = Boolean(document.getElementById('qb-show-review')?.checked);

    const cards = [...document.querySelectorAll('#qb-questions-list [data-qb-idx]')];
    cards.forEach(card => {
        const idx = Number(card.dataset.qbIdx);
        const q = quizBuilderDraft.questions[idx];
        if (!q) return;
        q.prompt = card.querySelector('.qb-prompt')?.value || '';
        q.points = Math.max(1, Number(card.querySelector('.qb-points')?.value || 1));
        q.explanation = card.querySelector('.qb-explanation')?.value || '';

        if (q.type === 'pg') {
            const optInputs = [...card.querySelectorAll('.qb-opt-input')];
            q.options = optInputs.map(el => el.value || '');
            const checkedRadio = card.querySelector(`input[name="qb_correct_${idx}"]:checked`);
            const rawCorrect = checkedRadio ? Number(checkedRadio.value) : 0;
            q.correct_index = Math.min(Math.max(0, rawCorrect), Math.max(0, q.options.length - 1));
        } else if (q.type === 'short') {
            const rawAns = card.querySelector('.qb-short-ans')?.value || '';
            q.accepted_answers = rawAns.split(',').map(s => s.trim()).filter(Boolean);
        } else if (q.type === 'essay') {
            q.rubric = card.querySelector('.qb-essay-rubric')?.value || '';
        }
    });
}

function addQuizQuestion(type) {
    syncQuizDraftFromDOM();
    const uid = 'q_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
    if (type === 'essay') {
        quizBuilderDraft.questions.push({
            id: uid,
            type: 'essay',
            prompt: '',
            points: 5,
            rubric: '',
            explanation: ''
        });
    } else if (type === 'short') {
        quizBuilderDraft.questions.push({
            id: uid,
            type: 'short',
            prompt: '',
            points: 2,
            accepted_answers: [],
            explanation: ''
        });
    } else {
        quizBuilderDraft.questions.push({
            id: uid,
            type: 'pg',
            prompt: '',
            points: 1,
            options: ['', '', '', ''],
            correct_index: 0,
            explanation: ''
        });
    }
    renderQuizBuilderQuestions();
    const box = document.getElementById('qb-questions-list');
    if (box && box.lastElementChild) {
        box.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function addQuizPgOption(idx) {
    syncQuizDraftFromDOM();
    const q = quizBuilderDraft.questions[idx];
    if (!q || q.type !== 'pg') return;
    if ((q.options || []).length >= 5) return showToast('Maksimal 5 opsi jawaban (A–E).', 'info');
    q.options.push('');
    renderQuizBuilderQuestions();
}

function removeQuizPgOption(idx, optIdx) {
    syncQuizDraftFromDOM();
    const q = quizBuilderDraft.questions[idx];
    if (!q || q.type !== 'pg' || (q.options || []).length <= 2) return;
    q.options.splice(optIdx, 1);
    if (q.correct_index >= q.options.length) q.correct_index = 0;
    renderQuizBuilderQuestions();
}

function moveQuizQuestion(idx, delta) {
    syncQuizDraftFromDOM();
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= quizBuilderDraft.questions.length) return;
    const [item] = quizBuilderDraft.questions.splice(idx, 1);
    quizBuilderDraft.questions.splice(nextIdx, 0, item);
    renderQuizBuilderQuestions();
}

function duplicateQuizQuestion(idx) {
    syncQuizDraftFromDOM();
    const q = quizBuilderDraft.questions[idx];
    if (!q) return;
    const copy = JSON.parse(JSON.stringify(q));
    copy.id = 'q_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
    quizBuilderDraft.questions.splice(idx + 1, 0, copy);
    renderQuizBuilderQuestions();
}

function removeQuizQuestion(idx) {
    syncQuizDraftFromDOM();
    quizBuilderDraft.questions.splice(idx, 1);
    renderQuizBuilderQuestions();
}

function toggleQuizBulkImportPanel() {
    const panel = document.getElementById('qb-bulk-import-panel');
    if (!panel) return;
    panel.classList.toggle('hidden');
    if (!panel.classList.contains('hidden')) {
        document.getElementById('qb-bulk-import-text')?.focus();
    }
}

function parseAndApplyBulkQuizImport() {
    const raw = (document.getElementById('qb-bulk-import-text')?.value || '').trim();
    if (!raw) return showToast('Tempelkan naskah soal terlebih dahulu.', 'error');

    syncQuizDraftFromDOM();

    // Pisahkan blok soal berdasarkan baris kosong ganda atau pola nomor "1." di awal baris
    const blocks = raw
        .replace(/\r\n/g, '\n')
        .split(/\n{2,}(?=\s*(?:\d+[\.\)]|Soal\s+\d+|\[ESAI\]|\[ISIAN\]|\[PG\]))/i)
        .map(b => b.trim())
        .filter(Boolean);

    const parsedQuestions = [];
    blocks.forEach((block, bIdx) => {
        const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
        if (!lines.length) return;

        const firstLineClean = lines[0].replace(/^(?:Soal\s+)?\d+[\.\)]\s*/i, '');
        const isExplicitEssay = /^\[ESAI\]/i.test(firstLineClean);
        const isExplicitShort = /^\[ISIAN\]/i.test(firstLineClean);

        const options = [];
        let correctIdx = 0;
        let kunciRaw = '';
        let rubricRaw = '';
        const promptLines = [];

        lines.forEach((line, lIdx) => {
            const cleanedLine = lIdx === 0
                ? firstLineClean.replace(/^\[(ESAI|ISIAN|PG)\]\s*/i, '')
                : line;

            const optMatch = cleanedLine.match(/^([A-E])[\.\)]\s*(.+)$/i);
            const keyMatch = cleanedLine.match(/^(?:Kunci|Jawaban|Answer)\s*[:=]\s*(.+)$/i);
            const rubricMatch = cleanedLine.match(/^(?:Rubrik|Panduan)\s*[:=]\s*(.+)$/i);

            if (optMatch && !isExplicitEssay && !isExplicitShort) {
                options.push(optMatch[2].trim());
            } else if (keyMatch) {
                kunciRaw = keyMatch[1].trim();
            } else if (rubricMatch) {
                rubricRaw = rubricMatch[1].trim();
            } else {
                promptLines.push(cleanedLine);
            }
        });

        const promptText = promptLines.join('\n').trim();
        if (!promptText) return;
        const uid = 'q_' + Date.now() + '_' + bIdx + '_' + Math.floor(Math.random() * 1000);

        if (options.length >= 2 && !isExplicitEssay && !isExplicitShort) {
            const letterKey = kunciRaw.trim().toUpperCase().charAt(0);
            const letterMap = { A: 0, B: 1, C: 2, D: 3, E: 4 };
            correctIdx = letterMap[letterKey] !== undefined ? Math.min(letterMap[letterKey], options.length - 1) : 0;
            parsedQuestions.push({
                id: uid,
                type: 'pg',
                prompt: promptText,
                points: 1,
                options: options.slice(0, 5),
                correct_index: correctIdx,
                explanation: ''
            });
        } else if (isExplicitShort || (kunciRaw && !isExplicitEssay)) {
            parsedQuestions.push({
                id: uid,
                type: 'short',
                prompt: promptText,
                points: 2,
                accepted_answers: kunciRaw.split(',').map(s => s.trim()).filter(Boolean),
                explanation: ''
            });
        } else {
            parsedQuestions.push({
                id: uid,
                type: 'essay',
                prompt: promptText,
                points: 5,
                rubric: rubricRaw || kunciRaw || '',
                explanation: ''
            });
        }
    });

    if (!parsedQuestions.length) {
        return showToast('Format soal tidak dikenali. Ikuti contoh format di kotak Impor Cepat.', 'error');
    }

    // Jika daftar saat ini hanya punya 1 soal kosong bawaan, ganti langsung
    if (quizBuilderDraft.questions.length === 1 && !quizBuilderDraft.questions[0].prompt.trim()) {
        quizBuilderDraft.questions = parsedQuestions;
    } else {
        quizBuilderDraft.questions.push(...parsedQuestions);
    }

    document.getElementById('qb-bulk-import-text').value = '';
    document.getElementById('qb-bulk-import-panel')?.classList.add('hidden');
    renderQuizBuilderQuestions();
    showToast(`✅ ${parsedQuestions.length} soal berhasil diimpor!`);
}

function renderQuizBuilderQuestions() {
    const box = document.getElementById('qb-questions-list');
    if (!box) return;
    updateQuizBuilderSummaryBar();

    if (!quizBuilderDraft.questions.length) {
        box.innerHTML = `
            <div class="text-center py-8 px-4 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-slate-400">
                <i class="fa-regular fa-clipboard text-2xl mb-2 block opacity-60"></i>
                <p class="font-semibold text-xs">Belum ada soal kuis.</p>
                <p class="text-[11px] mt-0.5">Tambahkan Pilihan Ganda, Isian Singkat, Esai/Uraian, atau gunakan Impor Cepat.</p>
            </div>`;
        return;
    }

    box.innerHTML = quizBuilderDraft.questions.map((q, idx) => {
        const isPG = q.type === 'pg';
        const isShort = q.type === 'short';
        const isEssay = q.type === 'essay';
        const typeMeta = isEssay
            ? { label: 'Esai / Uraian', cls: 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800' }
            : isShort
                ? { label: 'Isian Singkat', cls: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' }
                : { label: 'Pilihan Ganda', cls: 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800' };

        const opts = isPG ? (q.options && q.options.length >= 2 ? q.options : ['', '', '', '']) : [];

        return `
            <div data-qb-idx="${idx}" class="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 space-y-3 shadow-xs">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                        <span class="px-2.5 py-0.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white font-extrabold text-[11px] tabular-nums">Soal #${idx + 1}</span>
                        <span class="px-2 py-0.5 rounded-md border text-[10px] font-bold ${typeMeta.cls}">${typeMeta.label}</span>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <label class="text-[11px] font-bold text-slate-500 dark:text-slate-400">Bobot:</label>
                        <input type="number" min="1" max="100" value="${q.points || 1}" oninput="syncQuizDraftFromDOM(); updateQuizBuilderSummaryBar();" class="qb-points w-14 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 rounded-lg py-1 px-1.5 text-center font-bold tabular-nums">
                        <button type="button" onclick="moveQuizQuestion(${idx}, -1)" ${idx === 0 ? 'disabled' : ''} title="Naikkan urutan" class="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[11px]"><i class="fa-solid fa-arrow-up"></i></button>
                        <button type="button" onclick="moveQuizQuestion(${idx}, 1)" ${idx === quizBuilderDraft.questions.length - 1 ? 'disabled' : ''} title="Turunkan urutan" class="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[11px]"><i class="fa-solid fa-arrow-down"></i></button>
                        <button type="button" onclick="duplicateQuizQuestion(${idx})" title="Duplikat soal" class="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[11px]"><i class="fa-regular fa-copy"></i></button>
                        <button type="button" onclick="removeQuizQuestion(${idx})" title="Hapus soal" class="w-7 h-7 rounded-lg bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 text-rose-600 dark:text-rose-400 text-[11px]"><i class="fa-regular fa-trash-can"></i></button>
                    </div>
                </div>

                <textarea rows="2" placeholder="Tulis pertanyaan soal nomor ${idx + 1}..." class="qb-prompt w-full border border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900 rounded-xl p-2.5 text-xs outline-none focus:ring-2 focus:ring-indigo-500">${escapeHtmlSafe(q.prompt || '')}</textarea>

                ${isPG ? `
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        ${opts.map((optVal, optIdx) => `
                            <label class="flex items-center gap-2 p-2 rounded-xl border transition ${Number(q.correct_index) === optIdx ? 'border-emerald-400 bg-emerald-50/60 dark:bg-emerald-950/40' : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50'}">
                                <input type="radio" name="qb_correct_${idx}" value="${optIdx}" ${Number(q.correct_index) === optIdx ? 'checked' : ''} onchange="syncQuizDraftFromDOM(); renderQuizBuilderQuestions();" class="accent-emerald-600 shrink-0" title="Tandai sebagai kunci benar">
                                <span class="font-extrabold text-slate-500 dark:text-slate-400 w-4">${getQuizLetter(optIdx)}.</span>
                                <input type="text" value="${escapeHtmlSafe(optVal || '')}" placeholder="Pilihan ${getQuizLetter(optIdx)}..." class="qb-opt-input flex-1 bg-transparent outline-none text-xs text-slate-900 dark:text-white">
                                ${opts.length > 2 ? `<button type="button" onclick="removeQuizPgOption(${idx}, ${optIdx})" title="Hapus opsi" class="text-slate-400 hover:text-rose-500 px-1 text-[10px]">✕</button>` : ''}
                            </label>
                        `).join('')}
                    </div>
                    <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                        <span>Pilih lingkaran radio di kiri opsi untuk menandai kunci jawaban benar.</span>
                        ${opts.length < 5 ? `<button type="button" onclick="addQuizPgOption(${idx})" class="text-blue-600 dark:text-blue-400 font-bold hover:underline">+ Tambah Opsi ${getQuizLetter(opts.length)}</button>` : ''}
                    </div>
                ` : isShort ? `
                    <div class="space-y-1">
                        <label class="block text-[11px] font-bold text-slate-600 dark:text-slate-300">Kunci Jawaban Benar (pisahkan alternatif dengan koma, tidak peka huruf besar/kecil):</label>
                        <input type="text" value="${escapeHtmlSafe((q.accepted_answers || []).join(', '))}" placeholder="Contoh: jakarta, dki jakarta" class="qb-short-ans w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-xl p-2.5 text-xs outline-none focus:ring-2 focus:ring-emerald-500">
                    </div>
                ` : `
                    <div class="space-y-1 p-3 rounded-xl bg-purple-50/50 dark:bg-purple-950/30 border border-purple-200/80 dark:border-purple-900">
                        <label class="block text-[11px] font-bold text-purple-800 dark:text-purple-300">Rubrik / Kunci Panduan Penilaian Guru (tidak ditampilkan sebelum dinilai):</label>
                        <textarea rows="2" placeholder="Contoh: Menyebutkan 3 komponen utama (3 poin) dan memberikan contoh konkret (2 poin)..." class="qb-essay-rubric w-full border border-purple-200 dark:border-purple-800 bg-white dark:bg-slate-900 rounded-xl p-2 text-xs outline-none focus:ring-2 focus:ring-purple-500">${escapeHtmlSafe(q.rubric || '')}</textarea>
                        <p class="text-[10px] text-purple-700/80 dark:text-purple-300/80">Soal esai akan ditandai <b>Perlu Koreksi Esai</b> saat siswa mengirim, dan guru bisa memberi skor cepat di modal rincian jawaban.</p>
                    </div>
                `}

                <div>
                    <input type="text" value="${escapeHtmlSafe(q.explanation || '')}" placeholder="Pembahasan singkat (opsional, tampil ke siswa saat melihat hasil)..." class="qb-explanation w-full border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/60 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-600 dark:text-slate-300 outline-none focus:ring-1 focus:ring-indigo-400">
                </div>
            </div>
        `;
    }).join('');
}

async function saveQuizBuilder() {
    if (!quizBuilderAssId) return;
    syncQuizDraftFromDOM();

    if (!quizBuilderDraft.questions.length) {
        return showToast('Tambahkan minimal 1 soal atau klik Kosongkan Kuis.', 'error');
    }

    for (let i = 0; i < quizBuilderDraft.questions.length; i++) {
        const q = quizBuilderDraft.questions[i];
        if (!q.prompt.trim()) {
            return showToast(`Pertanyaan Soal #${i + 1} tidak boleh kosong!`, 'error');
        }
        if (q.type === 'pg') {
            const filledOpts = (q.options || []).filter(o => o.trim() !== '');
            if (filledOpts.length < 2) {
                return showToast(`Soal #${i + 1} (PG) minimal memiliki 2 pilihan jawaban terisi!`, 'error');
            }
            if (!(q.options[q.correct_index] || '').trim()) {
                return showToast(`Kunci jawaban benar Soal #${i + 1} tidak boleh kosong!`, 'error');
            }
        } else if (q.type === 'short' && (!q.accepted_answers || !q.accepted_answers.length)) {
            return showToast(`Isi kunci jawaban untuk Soal #${i + 1} (Isian Singkat)!`, 'error');
        }
    }

    const btn = document.getElementById('btn-save-quiz-builder');
    if (btn) btn.disabled = true;

    try {
        const targetAssId = quizBuilderAssId;
        const { error } = await db.from('assessments')
            .update({ quiz_data: quizBuilderDraft })
            .eq('id', targetAssId);

        if (error) {
            if (/quiz_data|does not exist|schema cache/i.test(error.message || '')) {
                document.getElementById('qb-sql-banner')?.classList.remove('hidden');
                showToast('⚠️ Kolom quiz_data belum aktif di Supabase. Klik tombol Salin Skrip SQL di atas.', 'error');
            } else {
                showToast('❌ Gagal menyimpan kuis: ' + error.message, 'error');
            }
            return;
        }

        const st = computeQuizStatsSummary(quizBuilderDraft);
        closeQuizBuilderModal();
        showToast(`✅ Kuis Online (${st.total} soal • ${st.totalPts} poin) berhasil disimpan!`);
        await loadWorkspaceData();
        document.getElementById('active-assessment').value = targetAssId;
        loadAssessmentScores();
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function disableQuizOnAssessment() {
    if (!quizBuilderAssId) return;
    const ok = await showAppConfirm('Nonaktifkan mode Kuis Online pada penilaian ini? Soal kuis akan dikosongkan.', {
        title: 'Kosongkan Kuis Online',
        confirmText: 'Ya, Kosongkan',
        tone: 'danger'
    });
    if (!ok) return;

    const targetAssId = quizBuilderAssId;
    const { error } = await db.from('assessments')
        .update({ quiz_data: null })
        .eq('id', targetAssId);
    if (error && !/quiz_data|does not exist/i.test(error.message || '')) {
        return showToast('Gagal mengosongkan kuis: ' + error.message, 'error');
    }
    closeQuizBuilderModal();
    showToast('🗑️ Mode Kuis Online dinonaktifkan pada tugas ini.');
    await loadWorkspaceData();
    document.getElementById('active-assessment').value = targetAssId;
    loadAssessmentScores();
}

// ==================== KOREKSI CEPAT ESAI & RINCIAN JAWABAN SISWA ====================
function openStudentQuizDetailModal(assId, stuId) {
    const ass = assessmentsCache.find(a => Number(a.id) === Number(assId));
    const stu = studentsCache.find(s => Number(s.id) === Number(stuId));
    const sc = scoresCache.find(x => Number(x.assessment_id) === Number(assId) && Number(x.student_id) === Number(stuId));
    const attempt = parseQuizDataSafe(sc?.quiz_answers);
    const quizData = parseQuizDataSafe(ass?.quiz_data);
    if (!attempt || !quizData) return showToast('Detail jawaban kuis belum tersedia.', 'info');

    activeGradingQuizContext = { assId: Number(assId), stuId: Number(stuId) };

    const pendingEssays = getQuizPendingEssayCount(attempt);
    const hasEssay = (attempt.items || []).some(it => it.type === 'essay');
    const scoreDisplay = sc.nilai !== null && sc.nilai !== undefined ? sc.nilai : attempt.score;

    document.getElementById('qsd-subtitle').innerText =
        `${stu?.nama || 'Siswa'} • ${ass.judul} • Skor Saat Ini: ${scoreDisplay}${pendingEssays > 0 ? ` (${pendingEssays} Esai Perlu Dikoreksi)` : ''}`;

    const durationText = attempt.duration_used_sec
        ? `${Math.floor(attempt.duration_used_sec / 60)}m ${attempt.duration_used_sec % 60}d`
        : '-';

    const summaryHeader = `
        <div class="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                <span>Skor: <b class="text-slate-900 dark:text-white text-sm">${scoreDisplay}</b></span>
                <span>•</span>
                <span>Durasi: <b>${durationText}</b></span>
                ${attempt.auto_submitted ? `<span class="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-bold">Auto-Submit Waktu Habis</span>` : ''}
            </div>
            ${pendingEssays > 0
                ? `<span class="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-extrabold text-[11px]">✍️ ${pendingEssays} Esai Menunggu Koreksi</span>`
                : `<span class="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 font-extrabold text-[11px]">✓ Semua Soal Sudah Dinilai</span>`}
        </div>
    `;

    const itemsHtml = (attempt.items || []).map((it, idx) => {
        const q = (quizData.questions || []).find(qq => String(qq.id) === String(it.q_id)) || {};
        const maxPts = Math.max(1, Number(it.points_max || q.points || 1));

        if (it.type === 'essay' || q.type === 'essay') {
            const earned = it.points_earned !== undefined && it.points_earned !== null ? Number(it.points_earned) : 0;
            const isGraded = Boolean(it.graded);
            return `
                <div data-essay-item-idx="${idx}" class="p-3.5 rounded-xl border ${isGraded ? 'border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/30' : 'border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/30'} space-y-2.5">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex items-center gap-2">
                            <span class="font-extrabold text-slate-900 dark:text-white">Soal #${idx + 1}</span>
                            <span class="px-2 py-0.5 rounded bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 text-[10px] font-bold">Esai / Uraian</span>
                        </div>
                        <span class="text-[11px] font-bold ${isGraded ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'} tabular-nums">
                            ${isGraded ? `✓ Dinilai: ${earned}/${maxPts} poin` : `⏳ Belum dinilai (Maks ${maxPts} poin)`}
                        </span>
                    </div>
                    <div class="text-slate-800 dark:text-slate-100 font-semibold whitespace-pre-line">${escapeHtmlSafe(q.prompt || '-')}</div>
                    <div class="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-1">
                        <span class="text-[10px] font-bold uppercase text-slate-400 block">Jawaban Siswa</span>
                        <div class="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">${escapeHtmlSafe(it.user_answer || '(Tidak dijawab)')}</div>
                    </div>
                    ${q.rubric ? `
                        <div class="p-2 rounded-lg bg-purple-50/70 dark:bg-purple-950/40 border border-purple-200/70 dark:border-purple-900 text-[11px] text-purple-900 dark:text-purple-200">
                            <b>Rubrik Guru:</b> ${escapeHtmlSafe(q.rubric)}
                        </div>
                    ` : ''}
                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                        <div>
                            <label class="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">Skor Esai (0 – ${maxPts})</label>
                            <input type="number" min="0" max="${maxPts}" step="0.5" value="${isGraded ? earned : ''}" placeholder="0 - ${maxPts}" class="qsd-essay-score w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg px-2.5 py-1.5 text-xs font-extrabold tabular-nums">
                        </div>
                        <div class="sm:col-span-2">
                            <label class="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">Catatan Koreksi Guru (Opsional)</label>
                            <input type="text" value="${escapeHtmlSafe(it.teacher_feedback || '')}" placeholder="Contoh: Analisis tepat, tambahkan contoh penerapan..." class="qsd-essay-feedback w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg px-2.5 py-1.5 text-xs">
                        </div>
                    </div>
                </div>
            `;
        }

        const userAnsText = q.type === 'short'
            ? (it.user_answer || '(Kosong)')
            : (it.user_answer !== null && it.user_answer !== undefined
                ? `${getQuizLetter(Number(it.user_answer))}. ${(q.options || [])[Number(it.user_answer)] || ''}`
                : '(Kosong)');
        const keyText = q.type === 'short'
            ? (q.accepted_answers || []).join(' / ')
            : `${getQuizLetter(Number(q.correct_index))}. ${(q.options || [])[Number(q.correct_index)] || ''}`;

        return `
            <div class="p-3 rounded-xl border ${it.is_correct ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/40 dark:bg-emerald-950/25' : 'border-rose-200 dark:border-rose-800/80 bg-rose-50/40 dark:bg-rose-950/25'} space-y-1">
                <div class="flex items-center justify-between gap-2 font-extrabold">
                    <span>Soal #${idx + 1} <span class="font-semibold text-[10px] text-slate-400">(${q.type === 'short' ? 'Isian' : 'PG'})</span></span>
                    <span class="${it.is_correct ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'} tabular-nums">${it.is_correct ? `✓ Benar (+${it.points_earned}/${maxPts})` : `✕ Salah (0/${maxPts})`}</span>
                </div>
                <div class="text-slate-800 dark:text-slate-200 font-semibold whitespace-pre-line">${escapeHtmlSafe(q.prompt || '-')}</div>
                <div class="text-[11px] text-slate-600 dark:text-slate-300">Jawaban Siswa: <b>${escapeHtmlSafe(userAnsText)}</b></div>
                ${!it.is_correct ? `<div class="text-[11px] text-emerald-700 dark:text-emerald-400">Kunci Benar: <b>${escapeHtmlSafe(keyText)}</b></div>` : ''}
                ${q.explanation ? `<div class="text-[11px] text-slate-500 dark:text-slate-400 italic">Pembahasan: ${escapeHtmlSafe(q.explanation)}</div>` : ''}
            </div>
        `;
    }).join('');

    document.getElementById('qsd-body').innerHTML = summaryHeader + itemsHtml;

    const footerEl = document.getElementById('qsd-footer');
    if (footerEl) {
        footerEl.classList.toggle('hidden', !hasEssay);
    }

    document.getElementById('modal-quiz-student-detail').classList.remove('hidden');
}

async function saveStudentQuizEssayGrades() {
    if (!activeGradingQuizContext) return;
    const { assId, stuId } = activeGradingQuizContext;
    const sc = scoresCache.find(x => Number(x.assessment_id) === assId && Number(x.student_id) === stuId);
    const attempt = parseQuizDataSafe(sc?.quiz_answers);
    if (!sc || !attempt || !Array.isArray(attempt.items)) return;

    const updatedAttempt = JSON.parse(JSON.stringify(attempt));
    const essayCards = [...document.querySelectorAll('#qsd-body [data-essay-item-idx]')];

    essayCards.forEach(card => {
        const idx = Number(card.dataset.essayItemIdx);
        const item = updatedAttempt.items[idx];
        if (!item) return;
        const maxPts = Math.max(1, Number(item.points_max || 1));
        const rawVal = card.querySelector('.qsd-essay-score')?.value;
        const feedback = (card.querySelector('.qsd-essay-feedback')?.value || '').trim();
        if (rawVal !== '' && rawVal !== undefined && rawVal !== null) {
            const num = Math.max(0, Math.min(maxPts, Number(rawVal)));
            item.points_earned = num;
            item.graded = true;
            item.is_correct = num >= maxPts * 0.6;
        }
        item.teacher_feedback = feedback;
    });

    // Hitung ulang total skor akhir (skala 0–100) dari seluruh soal (PG + Isian + Esai)
    let totalMax = 0;
    let totalEarned = 0;
    let pendingCount = 0;
    updatedAttempt.items.forEach(it => {
        const mx = Math.max(1, Number(it.points_max || 1));
        totalMax += mx;
        totalEarned += Number(it.points_earned || 0);
        if (it.type === 'essay' && !it.graded) pendingCount++;
    });

    const finalScore = totalMax > 0 ? Math.round((totalEarned / totalMax) * 1000) / 10 : 0;
    updatedAttempt.score = finalScore;
    updatedAttempt.pending_essay_count = pendingCount;
    updatedAttempt.graded_at = new Date().toISOString();

    const summaryLabel = pendingCount > 0
        ? `Hasil Kuis: ${finalScore} (${pendingCount} Esai Belum Dinilai)`
        : `Hasil Kuis: ${finalScore} (Lengkap)`;

    const serializedSummary = JSON.stringify([{
        type: 'quiz_result',
        name: summaryLabel,
        score: finalScore,
        pending_essay: pendingCount,
        total: updatedAttempt.items.length,
        submitted_at: updatedAttempt.submitted_at
    }]);

    const btn = document.getElementById('btn-save-essay-grades');
    if (btn) btn.disabled = true;

    try {
        window._lastTeacherScoreSaveAt = Date.now();
        const { error } = await db.from('scores')
            .update({
                nilai: finalScore,
                quiz_answers: updatedAttempt,
                link_tugas_siswa: serializedSummary
            })
            .eq('id', sc.id);

        if (error) throw new Error(error.message);

        showToast(`✅ Koreksi esai tersimpan! Skor akhir siswa: ${finalScore}`);
        document.getElementById('modal-quiz-student-detail').classList.add('hidden');
        await loadWorkspaceData();
        if (typeof syncActiveClassScoresToTeacherInbox === 'function') syncActiveClassScoresToTeacherInbox();
        document.getElementById('active-assessment').value = assId;
        loadAssessmentScores();
    } catch (err) {
        showToast('❌ Gagal menyimpan koreksi esai: ' + err.message, 'error');
    } finally {
        if (btn) btn.disabled = false;
    }
}

window.getQuizPendingEssayCount = getQuizPendingEssayCount;
window.openQuizBuilderModal = openQuizBuilderModal;
window.closeQuizBuilderModal = closeQuizBuilderModal;
window.syncQuizDraftFromDOM = syncQuizDraftFromDOM;
window.addQuizQuestion = addQuizQuestion;
window.addQuizPgOption = addQuizPgOption;
window.removeQuizPgOption = removeQuizPgOption;
window.moveQuizQuestion = moveQuizQuestion;
window.duplicateQuizQuestion = duplicateQuizQuestion;
window.removeQuizQuestion = removeQuizQuestion;
window.toggleQuizBulkImportPanel = toggleQuizBulkImportPanel;
window.parseAndApplyBulkQuizImport = parseAndApplyBulkQuizImport;
window.renderQuizBuilderQuestions = renderQuizBuilderQuestions;
window.saveQuizBuilder = saveQuizBuilder;
window.disableQuizOnAssessment = disableQuizOnAssessment;
window.openStudentQuizDetailModal = openStudentQuizDetailModal;
window.saveStudentQuizEssayGrades = saveStudentQuizEssayGrades;
