// ============================================================================
// PANTAU BELAJAR — MODUL KUIS ONLINE SISWA (FOCUS MODE, AUTO-SAVE, RAGU-RAGU,
// PG / ISIAN SINGKAT / ESAI, KEYBOARD SHORTCUTS & REVIEW HASIL)
// ============================================================================

function getStuQuizLetter(idx) {
    return ['A', 'B', 'C', 'D', 'E'][idx] || String(idx + 1);
}

function getStuQuizDraftKey(assId) {
    return `sipantau_stu_quiz_draft_${currentPortalStudent?.id || '0'}_${assId}`;
}

function saveStuQuizDraft() {
    if (!activeStuQuizState || activeStuQuizState.mode !== 'run') return;
    try {
        const payload = {
            assId: activeStuQuizState.assObj.id,
            answers: activeStuQuizState.answers,
            flagged: activeStuQuizState.flagged,
            currentIndex: activeStuQuizState.currentIndex,
            startedAtMs: activeStuQuizState.startedAtMs,
            deadlineMs: activeStuQuizState.deadlineMs,
            questionOrder: activeStuQuizState.questions.map(q => q.id),
            optionOrderMap: activeStuQuizState.optionOrderMap || {},
            savedAt: Date.now()
        };
        localStorage.setItem(getStuQuizDraftKey(activeStuQuizState.assObj.id), JSON.stringify(payload));
        const saveInd = document.getElementById('stu-quiz-autosave-ind');
        if (saveInd) {
            saveInd.textContent = '✓ Tersimpan otomatis';
            saveInd.classList.remove('opacity-0');
        }
    } catch {}
}

function clearStuQuizDraft(assId) {
    try {
        localStorage.removeItem(getStuQuizDraftKey(assId));
    } catch {}
}

function shuffleIndexArray(len) {
    const arr = Array.from({ length: len }, (_, i) => i);
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function openStudentQuizModal(assessmentId) {
    const ass = currentAssessmentsList.find(a => Number(a.id) === Number(assessmentId));
    const quizData = parseStuQuizDataSafe(ass?.quiz_data);
    if (!ass || !quizData || !Array.isArray(quizData.questions) || !quizData.questions.length) {
        return showToast('Soal kuis belum tersedia.', 'error');
    }

    const durMins = Number(quizData.duration_minutes || 0);
    let questions = quizData.questions.map(q => ({ ...q }));
    let answers = {};
    let flagged = {};
    let currentIndex = 0;
    let startedAtMs = Date.now();
    let deadlineMs = durMins > 0 ? Date.now() + durMins * 60000 : null;
    let optionOrderMap = {};
    let restoredFromDraft = false;

    // Cek apakah ada draf tersimpan otomatis (pemulihan refresh / sinyal terputus)
    try {
        const rawDraft = localStorage.getItem(getStuQuizDraftKey(ass.id));
        if (rawDraft) {
            const draft = JSON.parse(rawDraft);
            if (draft && Number(draft.assId) === Number(ass.id)) {
                answers = draft.answers || {};
                flagged = draft.flagged || {};
                currentIndex = Number(draft.currentIndex || 0);
                if (draft.startedAtMs) startedAtMs = Number(draft.startedAtMs);
                if (durMins > 0 && draft.deadlineMs) {
                    deadlineMs = Number(draft.deadlineMs);
                }
                if (Array.isArray(draft.questionOrder) && draft.questionOrder.length === questions.length) {
                    const qMap = new Map(questions.map(q => [String(q.id), q]));
                    const ordered = draft.questionOrder.map(id => qMap.get(String(id))).filter(Boolean);
                    if (ordered.length === questions.length) questions = ordered;
                }
                if (draft.optionOrderMap && typeof draft.optionOrderMap === 'object') {
                    optionOrderMap = draft.optionOrderMap;
                }
                restoredFromDraft = true;
            }
        }
    } catch {}

    if (!restoredFromDraft) {
        if (quizData.shuffle) {
            questions.sort(() => Math.random() - 0.5);
        }
        if (quizData.shuffle_options) {
            questions.forEach(q => {
                if ((q.type === 'pg' || !q.type) && Array.isArray(q.options)) {
                    const filledIndices = q.options
                        .map((opt, idx) => String(opt || '').trim() ? idx : -1)
                        .filter(idx => idx >= 0);
                    const perm = shuffleIndexArray(filledIndices.length).map(i => filledIndices[i]);
                    optionOrderMap[String(q.id)] = perm;
                }
            });
        }
    }

    currentIndex = Math.max(0, Math.min(questions.length - 1, currentIndex));

    activeStuQuizState = {
        assObj: ass,
        quizData,
        questions,
        answers,
        flagged,
        optionOrderMap,
        currentIndex,
        startedAtMs,
        deadlineMs,
        mode: 'run',
        confirmOpen: false,
        submitting: false,
        attemptResult: null
    };

    document.getElementById('stu-quiz-title').innerText = ass.judul;
    document.getElementById('stu-quiz-subtitle').innerText = `${ass.mapel} • ${questions.length} Soal${durMins ? ` • Durasi ${durMins} Menit` : ' • Tanpa Batas Waktu'}`;

    if (stuQuizTimerInterval) {
        clearInterval(stuQuizTimerInterval);
        stuQuizTimerInterval = null;
    }

    const timerBadge = document.getElementById('stu-quiz-timer-badge');
    if (activeStuQuizState.deadlineMs && timerBadge) {
        timerBadge.classList.remove('hidden');
        const tickQuiz = () => {
            if (!activeStuQuizState || activeStuQuizState.mode !== 'run') return;
            const diff = activeStuQuizState.deadlineMs - Date.now();
            if (diff <= 0) {
                timerBadge.innerHTML = `<i class="fa-regular fa-clock"></i> 00:00 (Habis)`;
                clearInterval(stuQuizTimerInterval);
                stuQuizTimerInterval = null;
                showToast('⏰ Waktu habis! Jawaban kuis dikirim otomatis.', 'info');
                submitStuQuizAnswers(true);
                return;
            }
            const formatted = formatStuCountdownMs(diff);
            const isCritical = diff <= 60000;
            const isWarning = !isCritical && diff <= 300000;

            timerBadge.className = `inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border text-xs font-extrabold font-mono tabular-nums transition ${
                isCritical
                    ? 'bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-700 animate-pulse'
                    : isWarning
                        ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700'
            }`;
            timerBadge.innerHTML = isCritical
                ? `<i class="fa-solid fa-triangle-exclamation"></i> ${formatted} • Segera Kirim`
                : isWarning
                    ? `<i class="fa-regular fa-clock"></i> ${formatted} • < 5 mnt`
                    : `<i class="fa-regular fa-clock"></i> ${formatted}`;
        };
        tickQuiz();
        stuQuizTimerInterval = setInterval(tickQuiz, 1000);
    } else if (timerBadge) {
        timerBadge.classList.add('hidden');
    }

    saveStuQuizDraft();
    renderStudentQuizModal();
    document.getElementById('modal-student-quiz').classList.remove('hidden');
    window.addEventListener('keydown', handleStuQuizKeydown);

    if (restoredFromDraft) {
        showToast('🔄 Jawaban terakhir Anda dipulihkan otomatis.', 'info');
    }
}

function openStudentQuizReviewModal(assessmentId) {
    const ass = currentAssessmentsList.find(a => Number(a.id) === Number(assessmentId));
    const quizData = parseStuQuizDataSafe(ass?.quiz_data);
    const sc = currentScoresList.find(s => Number(s.assessment_id) === Number(assessmentId));
    const attempt = parseStuQuizDataSafe(sc?.quiz_answers)
        || parseStuQuizDataSafe(localStorage.getItem(`sipantau_stu_quiz_attempt_${currentPortalStudent?.id}_${assessmentId}`));

    if (!ass || !quizData || !attempt) {
        return showToast('Pembahasan kuis tidak tersedia pada perangkat ini.', 'info');
    }

    if (stuQuizTimerInterval) {
        clearInterval(stuQuizTimerInterval);
        stuQuizTimerInterval = null;
    }
    document.getElementById('stu-quiz-timer-badge')?.classList.add('hidden');
    window.removeEventListener('keydown', handleStuQuizKeydown);

    activeStuQuizState = {
        assObj: ass,
        quizData,
        questions: quizData.questions || [],
        answers: {},
        flagged: {},
        optionOrderMap: {},
        currentIndex: 0,
        mode: 'review',
        attemptResult: attempt,
        scoreRow: sc
    };

    const scoreVal = sc?.nilai !== undefined && sc?.nilai !== null ? sc.nilai : attempt.score;
    document.getElementById('stu-quiz-title').innerText = `Hasil Kuis: ${ass.judul}`;
    document.getElementById('stu-quiz-subtitle').innerText = `${ass.mapel} • Skor: ${scoreVal}`;
    renderStudentQuizModal();
    document.getElementById('modal-student-quiz').classList.remove('hidden');
}

function closeStudentQuizModal() {
    if (activeStuQuizState?.submitting) return;
    if (activeStuQuizState?.mode === 'run') {
        saveStuQuizDraft();
    }
    if (stuQuizTimerInterval) {
        clearInterval(stuQuizTimerInterval);
        stuQuizTimerInterval = null;
    }
    window.removeEventListener('keydown', handleStuQuizKeydown);
    activeStuQuizState = null;
    document.getElementById('modal-student-quiz').classList.add('hidden');
}

function handleStuQuizKeydown(e) {
    if (!activeStuQuizState || activeStuQuizState.mode !== 'run') return;
    const tag = (e.target?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

    if (e.key === 'ArrowRight') {
        e.preventDefault();
        goStuQuizQuestion(activeStuQuizState.currentIndex + 1);
        return;
    }
    if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goStuQuizQuestion(activeStuQuizState.currentIndex - 1);
        return;
    }

    const q = activeStuQuizState.questions[activeStuQuizState.currentIndex];
    if (q && (q.type === 'pg' || !q.type)) {
        const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, '5': 4, a: 0, b: 1, c: 2, d: 3, e: 4 };
        const pos = keyMap[String(e.key || '').toLowerCase()];
        if (pos !== undefined) {
            const displayIndices = getDisplayOptionIndices(q);
            if (displayIndices[pos] !== undefined) {
                e.preventDefault();
                selectStuQuizOption(q.id, displayIndices[pos]);
            }
        }
    }
}

function getDisplayOptionIndices(q) {
    const customOrder = activeStuQuizState?.optionOrderMap?.[String(q.id)];
    if (Array.isArray(customOrder) && customOrder.length >= 2) return customOrder;
    return (q.options || [])
        .map((txt, idx) => String(txt || '').trim() ? idx : -1)
        .filter(idx => idx >= 0);
}

function selectStuQuizOption(qId, optIdx) {
    if (!activeStuQuizState || activeStuQuizState.mode !== 'run') return;
    activeStuQuizState.answers[String(qId)] = Number(optIdx);
    activeStuQuizState.confirmOpen = false;
    saveStuQuizDraft();
    renderStudentQuizModal();
}

function inputStuQuizShort(qId, val) {
    if (!activeStuQuizState || activeStuQuizState.mode !== 'run') return;
    activeStuQuizState.answers[String(qId)] = val;
    saveStuQuizDraft();
    updateStuQuizHeaderCountersOnly();
}

function inputStuQuizEssay(qId, val) {
    if (!activeStuQuizState || activeStuQuizState.mode !== 'run') return;
    activeStuQuizState.answers[String(qId)] = val;
    saveStuQuizDraft();
    const counter = document.getElementById('stu-quiz-essay-counter');
    if (counter) {
        const words = String(val || '').trim() ? String(val).trim().split(/\s+/).length : 0;
        counter.textContent = `${words} kata • ${String(val || '').length} karakter`;
    }
    updateStuQuizHeaderCountersOnly();
}

function toggleStuQuizFlag(qId) {
    if (!activeStuQuizState || activeStuQuizState.mode !== 'run') return;
    const key = String(qId);
    activeStuQuizState.flagged[key] = !activeStuQuizState.flagged[key];
    saveStuQuizDraft();
    renderStudentQuizModal();
}

function goStuQuizQuestion(nextIdx) {
    if (!activeStuQuizState || activeStuQuizState.mode !== 'run') return;
    const max = activeStuQuizState.questions.length - 1;
    activeStuQuizState.currentIndex = Math.max(0, Math.min(max, nextIdx));
    activeStuQuizState.confirmOpen = false;
    saveStuQuizDraft();
    renderStudentQuizModal();
}

function requestSubmitStuQuiz() {
    if (!activeStuQuizState || activeStuQuizState.mode !== 'run') return;
    activeStuQuizState.confirmOpen = true;
    renderStudentQuizModal();
}

function cancelSubmitStuQuiz() {
    if (!activeStuQuizState) return;
    activeStuQuizState.confirmOpen = false;
    renderStudentQuizModal();
}

function countAnsweredQuestions(questions, answers) {
    return questions.filter(qq => {
        const a = answers[String(qq.id)];
        return a !== undefined && a !== null && String(a).trim() !== '';
    }).length;
}

function updateStuQuizHeaderCountersOnly() {
    if (!activeStuQuizState) return;
    const { questions, answers, currentIndex } = activeStuQuizState;
    const answered = countAnsweredQuestions(questions, answers);
    const pct = questions.length > 0 ? Math.round((answered / questions.length) * 100) : 0;
    const lbl = document.getElementById('stu-quiz-progress-label');
    if (lbl) lbl.textContent = `Soal ${currentIndex + 1} dari ${questions.length} • Terjawab ${answered}/${questions.length}`;
    const bar = document.getElementById('stu-quiz-progress-fill');
    if (bar) bar.style.width = `${pct}%`;
}

function renderStudentQuizModal() {
    const body = document.getElementById('stu-quiz-body');
    const footer = document.getElementById('stu-quiz-footer');
    if (!body || !footer || !activeStuQuizState) return;

    if (activeStuQuizState.mode === 'review') {
        const attempt = activeStuQuizState.attemptResult;
        const qList = activeStuQuizState.quizData.questions || [];
        const showReview = activeStuQuizState.quizData.show_review !== false;
        const pendingEssays = (attempt.items || []).filter(it => it.type === 'essay' && !it.graded).length;
        const hasEssays = (attempt.items || []).some(it => it.type === 'essay');
        const displayScore = activeStuQuizState.scoreRow?.nilai !== undefined && activeStuQuizState.scoreRow?.nilai !== null
            ? activeStuQuizState.scoreRow.nilai
            : attempt.score;

        body.innerHTML = `
            <div class="p-5 rounded-2xl ${pendingEssays > 0 ? 'bg-slate-900 dark:bg-slate-800 border border-slate-700' : 'bg-gradient-to-r from-indigo-600 to-blue-600'} text-white flex flex-wrap items-center justify-between gap-4 shadow-sm">
                <div>
                    <span class="text-[11px] uppercase font-bold tracking-wider ${pendingEssays > 0 ? 'text-amber-300' : 'text-blue-100'} block">
                        ${pendingEssays > 0 ? 'Skor Sementara (PG / Isian)' : 'Nilai Akhir Kuis'}
                    </span>
                    <div class="text-3xl sm:text-4xl font-black tabular-nums mt-0.5">${displayScore}</div>
                </div>
                <div class="text-left sm:text-right text-xs space-y-1">
                    ${pendingEssays > 0
                        ? `<div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 font-bold">⏳ ${pendingEssays} Soal Esai Menunggu Koreksi Guru</div>
                           <div class="text-slate-300 text-[11px]">Nilai akhir akan diperbarui otomatis setelah guru mengoreksi esai.</div>`
                        : `<div class="font-extrabold">${attempt.correct_count || 0} dari ${attempt.total_questions || qList.length} Soal Tepat</div>
                           <div class="text-blue-100 text-[11px]">${hasEssays ? 'Semua soal PG, Isian & Esai telah dinilai.' : 'Skor otomatis tersimpan di nilai kelas.'}</div>`}
                </div>
            </div>

            ${showReview ? `
                <div class="space-y-2.5">
                    ${(attempt.items || []).map((it, idx) => {
                        const q = qList.find(qq => String(qq.id) === String(it.q_id)) || {};
                        const maxPts = Math.max(1, Number(it.points_max || q.points || 1));

                        if (it.type === 'essay' || q.type === 'essay') {
                            const graded = Boolean(it.graded);
                            return `
                                <div class="p-3.5 rounded-xl border ${graded ? 'border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/30' : 'border-amber-200 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/30'} space-y-1.5">
                                    <div class="flex items-center justify-between font-extrabold">
                                        <span>Soal #${idx + 1} <span class="text-[10px] font-semibold text-purple-600 dark:text-purple-300">(Esai)</span></span>
                                        <span class="${graded ? 'text-indigo-700 dark:text-indigo-300' : 'text-amber-700 dark:text-amber-300'} tabular-nums">
                                            ${graded ? `✓ Skor ${it.points_earned}/${maxPts}` : '⏳ Menunggu Koreksi Guru'}
                                        </span>
                                    </div>
                                    <div class="font-semibold text-slate-900 dark:text-white whitespace-pre-line">${escapeHtmlSafe(q.prompt || '-')}</div>
                                    <div class="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line">${escapeHtmlSafe(it.user_answer || '(Tidak dijawab)')}</div>
                                    ${it.teacher_feedback ? `<div class="text-[11px] text-indigo-700 dark:text-indigo-300 font-semibold">💬 Catatan Guru: ${escapeHtmlSafe(it.teacher_feedback)}</div>` : ''}
                                    ${q.explanation ? `<div class="text-[11px] text-slate-500 dark:text-slate-400 italic">Pembahasan: ${escapeHtmlSafe(q.explanation)}</div>` : ''}
                                </div>
                            `;
                        }

                        const userAnsText = q.type === 'short'
                            ? (it.user_answer || '(Tidak dijawab)')
                            : (it.user_answer !== null && it.user_answer !== undefined
                                ? `${getStuQuizLetter(Number(it.user_answer))}. ${(q.options || [])[Number(it.user_answer)] || ''}`
                                : '(Tidak dijawab)');
                        const keyText = q.type === 'short'
                            ? (q.accepted_answers || []).join(' / ')
                            : `${getStuQuizLetter(Number(q.correct_index))}. ${(q.options || [])[Number(q.correct_index)] || ''}`;

                        return `
                            <div class="p-3.5 rounded-xl border ${it.is_correct ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/25' : 'border-rose-200 dark:border-rose-800 bg-rose-50/40 dark:bg-rose-950/25'} space-y-1">
                                <div class="flex items-center justify-between font-extrabold">
                                    <span>Soal #${idx + 1}</span>
                                    <span class="${it.is_correct ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'} tabular-nums">${it.is_correct ? `✓ Benar (+${it.points_earned}/${maxPts})` : `✕ Salah (0/${maxPts})`}</span>
                                </div>
                                <div class="font-semibold text-slate-900 dark:text-white whitespace-pre-line">${escapeHtmlSafe(q.prompt || '-')}</div>
                                <div class="text-[11px] text-slate-600 dark:text-slate-300">Jawaban Anda: <b>${escapeHtmlSafe(userAnsText)}</b></div>
                                ${!it.is_correct ? `<div class="text-[11px] text-emerald-700 dark:text-emerald-400">Kunci Benar: <b>${escapeHtmlSafe(keyText)}</b></div>` : ''}
                                ${q.explanation ? `<div class="text-[11px] text-slate-500 dark:text-slate-400 italic">Pembahasan: ${escapeHtmlSafe(q.explanation)}</div>` : ''}
                            </div>
                        `;
                    }).join('')}
                </div>
            ` : `<p class="text-center text-slate-500 dark:text-slate-400 py-6">Pembahasan soal disembunyikan oleh guru. Nilai Anda sudah tercatat di sistem.</p>`}
        `;

        footer.innerHTML = `
            <span class="text-[11px] text-slate-400">Dikirim pada ${new Date(attempt.submitted_at || Date.now()).toLocaleString('id-ID')}</span>
            <button type="button" onclick="closeStudentQuizModal()" class="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white font-extrabold text-xs">Tutup</button>
        `;
        return;
    }

    // ==================== MODE MENGERJAKAN KUIS (FOCUS MODE) ====================
    const { questions, answers, flagged, currentIndex, confirmOpen } = activeStuQuizState;
    const q = questions[currentIndex];
    const ans = answers[String(q.id)];
    const isFlagged = Boolean(flagged[String(q.id)]);
    const answeredCount = countAnsweredQuestions(questions, answers);
    const flaggedCount = Object.values(flagged).filter(Boolean).length;
    const progressPct = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

    const navHtml = `
        <div class="space-y-2">
            <div class="flex flex-wrap items-center gap-1.5">
                ${questions.map((qq, idx) => {
                    const a = answers[String(qq.id)];
                    const hasAns = a !== undefined && a !== null && String(a).trim() !== '';
                    const isFlg = Boolean(flagged[String(qq.id)]);
                    const isCur = idx === currentIndex;
                    const cls = isCur
                        ? 'bg-indigo-600 text-white ring-2 ring-indigo-300 dark:ring-indigo-500/60'
                        : isFlg
                            ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-400'
                            : hasAns
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700';
                    return `<button type="button" onclick="goStuQuizQuestion(${idx})" title="Soal ${idx + 1}${isFlg ? ' (Ragu-ragu)' : hasAns ? ' (Terjawab)' : ''}" class="relative w-8 h-8 rounded-lg text-[11px] font-extrabold tabular-nums transition ${cls}">${idx + 1}${isFlg ? '<span class="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 border border-white dark:border-slate-900"></span>' : ''}</button>`;
                }).join('')}
            </div>
            <div class="flex flex-wrap items-center gap-3 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                <span class="inline-flex items-center gap-1"><span class="w-2.5 h-2.5 rounded bg-emerald-400"></span> Terjawab (${answeredCount})</span>
                <span class="inline-flex items-center gap-1"><span class="w-2.5 h-2.5 rounded bg-amber-400"></span> Ragu-ragu (${flaggedCount})</span>
                <span class="inline-flex items-center gap-1"><span class="w-2.5 h-2.5 rounded bg-slate-300 dark:bg-slate-700"></span> Belum (${questions.length - answeredCount})</span>
            </div>
        </div>
    `;

    let questionBodyHtml = '';
    if (q.type === 'essay') {
        const essayVal = String(ans || '');
        const words = essayVal.trim() ? essayVal.trim().split(/\s+/).length : 0;
        questionBodyHtml = `
            <div class="space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                    <label class="font-bold text-slate-700 dark:text-slate-300">Tulis Jawaban Uraian / Esai Anda:</label>
                    <span id="stu-quiz-essay-counter" class="text-[11px] font-mono text-slate-400 tabular-nums">${words} kata • ${essayVal.length} karakter</span>
                </div>
                <textarea rows="6" oninput="inputStuQuizEssay('${escapeHtmlSafe(q.id)}', this.value)" placeholder="Jelaskan jawaban Anda secara runtut dan jelas..." class="w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-xl p-3 text-sm leading-relaxed outline-none focus:ring-2 focus:ring-indigo-500">${escapeHtmlSafe(essayVal)}</textarea>
                <p class="text-[11px] text-slate-400">Jawaban esai tersimpan otomatis dan akan dinilai oleh guru setelah kuis dikirim.</p>
            </div>`;
    } else if (q.type === 'short') {
        questionBodyHtml = `
            <div class="space-y-1.5">
                <label class="block font-bold text-slate-700 dark:text-slate-300">Ketik Jawaban Singkat Anda:</label>
                <input type="text" value="${escapeHtmlSafe(ans || '')}" oninput="inputStuQuizShort('${escapeHtmlSafe(q.id)}', this.value)" placeholder="Tulis jawaban singkat..." class="w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-xl p-3 text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500">
            </div>`;
    } else {
        const displayIndices = getDisplayOptionIndices(q);
        questionBodyHtml = `
            <div class="space-y-2">
                ${displayIndices.map((origIdx, dispPos) => {
                    const optText = (q.options || [])[origIdx] || '';
                    const checked = ans !== undefined && ans !== null && Number(ans) === origIdx;
                    return `
                        <button type="button" onclick="selectStuQuizOption('${escapeHtmlSafe(q.id)}', ${origIdx})" class="w-full text-left p-3.5 rounded-xl border transition flex items-center gap-3 ${checked ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-950 dark:text-indigo-100 ring-1 ring-indigo-500' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/80'}">
                            <span class="w-7 h-7 rounded-lg flex items-center justify-center font-extrabold text-xs shrink-0 ${checked ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}">${getStuQuizLetter(dispPos)}</span>
                            <span class="text-xs sm:text-sm font-semibold leading-snug">${escapeHtmlSafe(optText)}</span>
                        </button>
                    `;
                }).join('')}
            </div>`;
    }

    const typeLabel = q.type === 'essay' ? 'Esai / Uraian' : q.type === 'short' ? 'Isian Singkat' : 'Pilihan Ganda';

    const confirmHtml = confirmOpen
        ? `<div class="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 flex flex-wrap items-center justify-between gap-3">
            <div class="space-y-0.5">
                <span class="font-extrabold text-amber-900 dark:text-amber-200 block">
                    ${answeredCount < questions.length
                        ? `⚠️ Masih ada ${questions.length - answeredCount} soal belum dijawab.`
                        : flaggedCount > 0
                            ? `⚑ Ada ${flaggedCount} soal yang masih ditandai ragu-ragu.`
                            : '✅ Semua soal sudah terjawab.'}
                </span>
                <span class="text-[11px] text-amber-800/90 dark:text-amber-300/90">Setelah dikirim, jawaban tidak dapat diubah lagi.</span>
            </div>
            <div class="flex items-center gap-2">
                <button type="button" onclick="cancelSubmitStuQuiz()" class="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-xs">Periksa Lagi</button>
                <button type="button" id="btn-final-submit-quiz" onclick="submitStuQuizAnswers(false)" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm">Ya, Kirim Kuis</button>
            </div>
           </div>`
        : '';

    body.innerHTML = `
        <div class="space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <span id="stu-quiz-progress-label" class="font-extrabold text-slate-700 dark:text-slate-200 tabular-nums">Soal ${currentIndex + 1} dari ${questions.length} • Terjawab ${answeredCount}/${questions.length}</span>
                <div class="flex items-center gap-2">
                    <span id="stu-quiz-autosave-ind" class="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">✓ Tersimpan otomatis</span>
                    <span class="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-bold text-slate-600 dark:text-slate-300 text-[11px] tabular-nums">${typeLabel} • ${q.points || 1} poin</span>
                </div>
            </div>
            <div class="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div id="stu-quiz-progress-fill" class="h-full bg-indigo-600 transition-all duration-200" style="width: ${progressPct}%"></div>
            </div>
        </div>

        ${navHtml}

        <div class="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-4">
            <div class="flex items-start justify-between gap-3">
                <div class="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white whitespace-pre-line leading-relaxed flex-1">${escapeHtmlSafe(q.prompt)}</div>
                <button type="button" onclick="toggleStuQuizFlag('${escapeHtmlSafe(q.id)}')" class="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition ${isFlagged ? 'bg-amber-100 dark:bg-amber-950/70 border-amber-400 text-amber-800 dark:text-amber-300' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-amber-300'}">
                    <i class="fa-solid fa-flag"></i> ${isFlagged ? 'Ragu-ragu' : 'Tandai'}
                </button>
            </div>
            ${questionBodyHtml}
        </div>

        ${confirmHtml}
    `;

    footer.innerHTML = `
        <div class="flex items-center gap-2">
            <button type="button" onclick="goStuQuizQuestion(${currentIndex - 1})" ${currentIndex === 0 ? 'disabled class="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 font-bold text-xs opacity-60 cursor-not-allowed"' : 'class="px-3.5 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs hover:bg-slate-300 dark:hover:bg-slate-700"'}>← Sebelumnya</button>
            <button type="button" onclick="goStuQuizQuestion(${currentIndex + 1})" ${currentIndex >= questions.length - 1 ? 'disabled class="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 font-bold text-xs opacity-60 cursor-not-allowed"' : 'class="px-3.5 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs hover:bg-slate-300 dark:hover:bg-slate-700"'}>Berikutnya →</button>
        </div>
        <button type="button" onclick="requestSubmitStuQuiz()" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm inline-flex items-center gap-1.5">
            <i class="fa-solid fa-paper-plane"></i> Selesai & Kirim
        </button>
    `;
}

async function submitStuQuizAnswers(autoSubmitted = false) {
    if (!activeStuQuizState || activeStuQuizState.submitting || !currentPortalStudent) return;
    activeStuQuizState.submitting = true;
    if (stuQuizTimerInterval) {
        clearInterval(stuQuizTimerInterval);
        stuQuizTimerInterval = null;
    }
    document.getElementById('stu-quiz-timer-badge')?.classList.add('hidden');
    window.removeEventListener('keydown', handleStuQuizKeydown);

    const { assObj, quizData, questions, answers, startedAtMs } = activeStuQuizState;
    const orderedQuestions = quizData.questions || questions;
    let totalPts = 0;
    let earnedPts = 0;
    let correctCount = 0;
    let pendingEssayCount = 0;

    const items = orderedQuestions.map(q => {
        const pts = Math.max(1, Number(q.points || 1));
        totalPts += pts;
        const rawAns = answers[String(q.id)];

        if (q.type === 'essay') {
            pendingEssayCount++;
            return {
                q_id: q.id,
                type: 'essay',
                user_answer: String(rawAns || '').trim(),
                is_correct: false,
                graded: false,
                points_earned: 0,
                points_max: pts,
                teacher_feedback: ''
            };
        }

        let isCorrect = false;
        let normalizedUserAns = null;

        if (q.type === 'short') {
            const userStr = String(rawAns || '').trim();
            normalizedUserAns = userStr;
            const userNorm = userStr.toLowerCase().replace(/\s+/g, ' ');
            const keys = (q.accepted_answers || []).map(k => String(k || '').trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean);
            isCorrect = Boolean(userNorm && keys.includes(userNorm));
        } else {
            normalizedUserAns = (rawAns !== undefined && rawAns !== null && rawAns !== '') ? Number(rawAns) : null;
            isCorrect = normalizedUserAns !== null && normalizedUserAns === Number(q.correct_index);
        }

        if (isCorrect) {
            earnedPts += pts;
            correctCount++;
        }

        return {
            q_id: q.id,
            type: q.type || 'pg',
            user_answer: normalizedUserAns,
            is_correct: isCorrect,
            graded: true,
            points_earned: isCorrect ? pts : 0,
            points_max: pts
        };
    });

    const finalScore = totalPts > 0 ? Math.round((earnedPts / totalPts) * 1000) / 10 : 0;
    const submittedIso = new Date().toISOString();
    const attemptPayload = {
        submitted_at: submittedIso,
        duration_used_sec: Math.max(1, Math.round((Date.now() - startedAtMs) / 1000)),
        auto_submitted: Boolean(autoSubmitted),
        correct_count: correctCount,
        total_questions: orderedQuestions.length,
        pending_essay_count: pendingEssayCount,
        score: finalScore,
        items
    };

    const summaryItem = {
        type: 'quiz_result',
        name: pendingEssayCount > 0
            ? `Kuis: ${finalScore} (${pendingEssayCount} Esai Menunggu Koreksi)`
            : `Hasil Kuis: ${finalScore} (${correctCount}/${orderedQuestions.length} Benar)`,
        score: finalScore,
        correct: correctCount,
        pending_essay: pendingEssayCount,
        total: orderedQuestions.length,
        submitted_at: submittedIso
    };
    const serializedSummary = JSON.stringify([summaryItem]);

    localStorage.setItem(`sipantau_stu_quiz_attempt_${currentPortalStudent.id}_${assObj.id}`, JSON.stringify(attemptPayload));

    try {
        const { data: existing } = await db.from('scores')
            .select('*')
            .eq('assessment_id', assObj.id)
            .eq('student_id', currentPortalStudent.id)
            .maybeSingle();

        const basePayload = {
            status_pengajuan: 'approved',
            status_kumpul: true,
            nilai: finalScore,
            link_tugas_siswa: serializedSummary
        };
        const fullPayload = { ...basePayload, quiz_answers: attemptPayload };

        let saveErr = null;
        if (existing) {
            const res = await db.from('scores').update(fullPayload).eq('id', existing.id);
            if (res.error && /quiz_answers|does not exist|schema cache/i.test(res.error.message || '')) {
                const fallbackRes = await db.from('scores').update(basePayload).eq('id', existing.id);
                saveErr = fallbackRes.error;
            } else {
                saveErr = res.error;
            }
        } else {
            const res = await db.from('scores').insert([{
                assessment_id: assObj.id,
                student_id: currentPortalStudent.id,
                ...fullPayload
            }]);
            if (res.error && /quiz_answers|does not exist|schema cache/i.test(res.error.message || '')) {
                const fallbackRes = await db.from('scores').insert([{
                    assessment_id: assObj.id,
                    student_id: currentPortalStudent.id,
                    ...basePayload
                }]);
                saveErr = fallbackRes.error;
            } else {
                saveErr = res.error;
            }
        }

        if (saveErr) throw new Error(saveErr.message);

        clearStuQuizDraft(assObj.id);
        activeStuQuizState.submitting = false;
        activeStuQuizState.mode = 'review';
        activeStuQuizState.attemptResult = attemptPayload;
        activeStuQuizState.scoreRow = { nilai: finalScore };
        document.getElementById('stu-quiz-title').innerText = `Hasil Kuis: ${assObj.judul}`;
        document.getElementById('stu-quiz-subtitle').innerText = pendingEssayCount > 0
            ? `${assObj.mapel} • Skor Sementara: ${finalScore} (${pendingEssayCount} Esai Menunggu Koreksi)`
            : `${assObj.mapel} • Skor Akhir: ${finalScore}`;
        renderStudentQuizModal();
        showToast(pendingEssayCount > 0
            ? `✅ Kuis terkirim! Skor sementara: ${finalScore} (${pendingEssayCount} esai menunggu koreksi guru).`
            : `🎉 Kuis selesai! Skor Anda: ${finalScore}`);
        await loadAllStudentLMSData();
    } catch (err) {
        activeStuQuizState.submitting = false;
        showToast('❌ Gagal menyimpan hasil kuis: ' + err.message, 'error');
    }
}

window.openStudentQuizModal = openStudentQuizModal;
window.openStudentQuizReviewModal = openStudentQuizReviewModal;
window.closeStudentQuizModal = closeStudentQuizModal;
window.selectStuQuizOption = selectStuQuizOption;
window.inputStuQuizShort = inputStuQuizShort;
window.inputStuQuizEssay = inputStuQuizEssay;
window.toggleStuQuizFlag = toggleStuQuizFlag;
window.goStuQuizQuestion = goStuQuizQuestion;
window.requestSubmitStuQuiz = requestSubmitStuQuiz;
window.cancelSubmitStuQuiz = cancelSubmitStuQuiz;
window.renderStudentQuizModal = renderStudentQuizModal;
window.submitStuQuizAnswers = submitStuQuizAnswers;
