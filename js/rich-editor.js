// ============================================================================
// PANTAU BELAJAR — RICH TEXT EDITOR & HTML SANITIZER (MATERI & PENGUMUMAN)
// ============================================================================

const pantauRichEditors = {};

function escapeRichTextFallback(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function sanitizeRichCssStyle(styleStr) {
    if (!styleStr) return '';
    const allowedProps = new Set(['color', 'background-color', 'text-align', 'font-size']);
    const safePairs = [];
    for (const part of String(styleStr).split(';')) {
        const colonIdx = part.indexOf(':');
        if (colonIdx === -1) continue;
        const prop = part.slice(0, colonIdx).trim().toLowerCase();
        const val = part.slice(colonIdx + 1).trim();
        if (!allowedProps.has(prop) || !val) continue;
        if (/url\s*\(|expression\s*\(|javascript:|import|behavior/i.test(val)) continue;
        if (prop === 'text-align' && !/^(left|center|right|justify)$/i.test(val)) continue;
        if (prop === 'font-size' && !/^(\d+(\.\d+)?(px|rem|em|%)|small|medium|large|x-large|xx-large)$/i.test(val)) continue;
        if ((prop === 'color' || prop === 'background-color') && !/^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]{3,20})$/i.test(val)) continue;
        safePairs.push(`${prop}: ${val}`);
    }
    return safePairs.join('; ');
}

function sanitizeRichHtml(rawInput) {
    const raw = String(rawInput ?? '').trim();
    if (!raw) return '';

    // Backwards compatibility: konten lama berupa teks polos tanpa tag HTML
    const looksLikeHtml = /<\/?[a-z][\s\S]*?>/i.test(raw);
    if (!looksLikeHtml) {
        return escapeRichTextFallback(raw).replace(/\r?\n/g, '<br>');
    }

    const ALLOWED_TAGS = new Set([
        'p', 'br', 'div', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'strike',
        'sub', 'sup', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li',
        'blockquote', 'pre', 'code', 'hr', 'a', 'font', 'img'
    ]);
    const BLOCKED_CONTAINERS = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'textarea', 'input', 'button']);

    const tpl = document.createElement('template');
    tpl.innerHTML = raw;

    const cleanNode = (node) => {
        if (node.nodeType === Node.TEXT_NODE) {
            return document.createTextNode(node.textContent || '');
        }
        if (node.nodeType !== Node.ELEMENT_NODE) {
            return null;
        }
        const tag = node.tagName.toLowerCase();
        if (BLOCKED_CONTAINERS.has(tag)) {
            return null;
        }
        if (!ALLOWED_TAGS.has(tag)) {
            const frag = document.createDocumentFragment();
            for (const child of Array.from(node.childNodes)) {
                const cleanedChild = cleanNode(child);
                if (cleanedChild) frag.appendChild(cleanedChild);
            }
            return frag;
        }

        const outEl = document.createElement(tag === 'h1' ? 'h2' : tag);

        if (tag === 'a') {
            const href = (node.getAttribute('href') || '').trim();
            if (/^(https?:\/\/|mailto:)/i.test(href)) {
                outEl.setAttribute('href', href);
                outEl.setAttribute('target', '_blank');
                outEl.setAttribute('rel', 'noopener noreferrer');
            }
        } else if (tag === 'img') {
            const src = (node.getAttribute('src') || '').trim();
            if (/^https?:\/\//i.test(src)) {
                outEl.setAttribute('src', src);
                outEl.setAttribute('alt', (node.getAttribute('alt') || 'Gambar').slice(0, 120));
                outEl.setAttribute('loading', 'lazy');
            } else {
                return null;
            }
        } else if (tag === 'font') {
            const color = (node.getAttribute('color') || '').trim();
            const size = (node.getAttribute('size') || '').trim();
            if (/^(#[0-9a-f]{3,8}|[a-z]{3,20})$/i.test(color)) outEl.setAttribute('color', color);
            if (/^[1-7]$/.test(size)) outEl.setAttribute('size', size);
        }

        const safeStyle = sanitizeRichCssStyle(node.getAttribute('style'));
        if (safeStyle) outEl.setAttribute('style', safeStyle);

        for (const child of Array.from(node.childNodes)) {
            const cleanedChild = cleanNode(child);
            if (cleanedChild) outEl.appendChild(cleanedChild);
        }
        return outEl;
    };

    const container = document.createElement('div');
    for (const child of Array.from(tpl.content.childNodes)) {
        const cleaned = cleanNode(child);
        if (cleaned) container.appendChild(cleaned);
    }
    return container.innerHTML.trim();
}

function stripRichHtmlToText(rawInput) {
    const raw = String(rawInput ?? '').trim();
    if (!raw) return '';
    if (!/<\/?[a-z][\s\S]*?>/i.test(raw)) return raw;
    const tpl = document.createElement('template');
    tpl.innerHTML = sanitizeRichHtml(raw);
    return (tpl.content.textContent || '').replace(/\s+/g, ' ').trim();
}

function renderRichHtmlSafe(rawInput) {
    return sanitizeRichHtml(rawInput);
}

function initPantauRichEditor({ editorId, placeholder = 'Tulis konten di sini...', onUploadFiles = null }) {
    const host = document.getElementById(editorId);
    if (!host) return null;
    if (pantauRichEditors[editorId]) return pantauRichEditors[editorId];

    const uid = editorId.replace(/[^a-zA-Z0-9_-]/g, '');
    const fileInputId = `${uid}-inline-file-input`;
    const linkBarId = `${uid}-link-bar`;
    const linkUrlId = `${uid}-link-url`;
    const linkTextId = `${uid}-link-text`;
    const sizeSelId = `${uid}-size-select`;
    const colorInputId = `${uid}-color-input`;
    const bgColorInputId = `${uid}-bgcolor-input`;
    const counterId = `${uid}-counter`;
    const statusId = `${uid}-inline-status`;
    const editableId = `${uid}-editable`;

    host.innerHTML = `
        <div class="rich-editor-wrap rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden transition-all focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/15">
            <div class="rich-toolbar flex flex-wrap items-center gap-1 p-1.5 sm:p-2 bg-slate-50 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200" data-rich-toolbar>
                <select id="${sizeSelId}" title="Gaya & Ukuran Teks" class="h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <option value="p">Paragraf Normal</option>
                    <option value="h2">Judul Besar</option>
                    <option value="h3">Sub Judul</option>
                    <option value="size-2">Teks Kecil</option>
                    <option value="size-4">Teks Sedang</option>
                    <option value="size-5">Teks Besar</option>
                </select>

                <span class="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5"></span>

                <button type="button" class="rich-tb-btn" data-cmd="bold" title="Tebal (Ctrl+B)"><i class="fa-solid fa-bold"></i></button>
                <button type="button" class="rich-tb-btn" data-cmd="italic" title="Miring (Ctrl+I)"><i class="fa-solid fa-italic"></i></button>
                <button type="button" class="rich-tb-btn" data-cmd="underline" title="Garis Bawah (Ctrl+U)"><i class="fa-solid fa-underline"></i></button>
                <button type="button" class="rich-tb-btn" data-cmd="strikeThrough" title="Coret"><i class="fa-solid fa-strikethrough"></i></button>

                <span class="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5"></span>

                <label class="rich-tb-btn relative cursor-pointer" title="Warna Teks">
                    <i class="fa-solid fa-font"></i>
                    <span class="absolute bottom-0.5 left-1.5 right-1.5 h-0.5 rounded bg-blue-600"></span>
                    <input type="color" id="${colorInputId}" value="#1d4ed8" class="sr-only">
                </label>
                <label class="rich-tb-btn relative cursor-pointer" title="Warna Sorotan (Stabilo)">
                    <i class="fa-solid fa-highlighter"></i>
                    <input type="color" id="${bgColorInputId}" value="#fef08a" class="sr-only">
                </label>

                <span class="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5"></span>

                <button type="button" class="rich-tb-btn" data-cmd="insertUnorderedList" title="Daftar Poin (Bullet)"><i class="fa-solid fa-list-ul"></i></button>
                <button type="button" class="rich-tb-btn" data-cmd="insertOrderedList" title="Daftar Bernomor (Numbering)"><i class="fa-solid fa-list-ol"></i></button>
                <button type="button" class="rich-tb-btn" data-block="blockquote" title="Kutipan"><i class="fa-solid fa-quote-left"></i></button>
                <button type="button" class="rich-tb-btn" data-block="pre" title="Blok Kode"><i class="fa-solid fa-code"></i></button>

                <span class="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5 hidden sm:inline-block"></span>

                <button type="button" class="rich-tb-btn" data-cmd="justifyLeft" title="Rata Kiri"><i class="fa-solid fa-align-left"></i></button>
                <button type="button" class="rich-tb-btn" data-cmd="justifyCenter" title="Rata Tengah"><i class="fa-solid fa-align-center"></i></button>
                <button type="button" class="rich-tb-btn" data-cmd="justifyRight" title="Rata Kanan"><i class="fa-solid fa-align-right"></i></button>
                <button type="button" class="rich-tb-btn" data-cmd="insertHorizontalRule" title="Garis Pemisah"><i class="fa-solid fa-minus"></i></button>

                <span class="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5"></span>

                <button type="button" class="rich-tb-btn" data-action="link" title="Sisipkan Tautan"><i class="fa-solid fa-link"></i></button>
                ${onUploadFiles ? `
                    <button type="button" class="rich-tb-btn px-2 w-auto gap-1 text-[11px] font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800" data-action="upload" title="Unggah & Sisipkan File ke Google Drive">
                        <i class="fa-solid fa-paperclip"></i><span class="hidden sm:inline">Upload File</span>
                    </button>
                    <input type="file" id="${fileInputId}" multiple class="hidden">
                ` : ''}

                <span class="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5"></span>

                <button type="button" class="rich-tb-btn" data-cmd="undo" title="Urungkan (Ctrl+Z)"><i class="fa-solid fa-rotate-left"></i></button>
                <button type="button" class="rich-tb-btn" data-cmd="redo" title="Ulangi (Ctrl+Y)"><i class="fa-solid fa-rotate-right"></i></button>
                <button type="button" class="rich-tb-btn" data-cmd="removeFormat" title="Bersihkan Format"><i class="fa-solid fa-eraser"></i></button>
            </div>

            <div id="${linkBarId}" class="hidden px-2.5 py-2 bg-indigo-50/80 dark:bg-indigo-950/50 border-b border-indigo-200 dark:border-indigo-800 flex flex-wrap items-center gap-2 text-xs">
                <input type="url" id="${linkUrlId}" placeholder="https://contoh.com" class="flex-1 min-w-[160px] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg px-2.5 py-1.5 text-xs">
                <input type="text" id="${linkTextId}" placeholder="Teks tautan (opsional)" class="flex-1 min-w-[130px] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg px-2.5 py-1.5 text-xs">
                <button type="button" data-action="confirm-link" class="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold">Sisipkan</button>
                <button type="button" data-action="cancel-link" class="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold">Batal</button>
            </div>

            <div id="${statusId}" class="hidden px-3 py-1.5 bg-blue-50 dark:bg-blue-950/60 border-b border-blue-200 dark:border-blue-800 text-[11px] font-bold text-blue-700 dark:text-blue-300"></div>

            <div id="${editableId}" contenteditable="true" spellcheck="true" data-placeholder="${escapeRichTextFallback(placeholder)}" class="rich-editor-body rich-content min-h-[140px] max-h-[420px] overflow-y-auto p-3.5 text-xs sm:text-sm text-slate-800 dark:text-slate-100 leading-relaxed focus:outline-none"></div>

            <div class="px-3 py-1.5 bg-slate-50/80 dark:bg-slate-900/70 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between text-[10px] text-slate-400">
                <span>Tip: Gunakan toolbar di atas atau pintasan Ctrl+B / Ctrl+I / Ctrl+U</span>
                <span id="${counterId}" class="font-bold">0 kata</span>
            </div>
        </div>
    `;

    const editable = document.getElementById(editableId);
    const toolbar = host.querySelector('[data-rich-toolbar]');
    const sizeSelect = document.getElementById(sizeSelId);
    const colorInput = document.getElementById(colorInputId);
    const bgColorInput = document.getElementById(bgColorInputId);
    const linkBar = document.getElementById(linkBarId);
    const linkUrlInput = document.getElementById(linkUrlId);
    const linkTextInput = document.getElementById(linkTextId);
    const counterEl = document.getElementById(counterId);
    const statusEl = document.getElementById(statusId);
    const fileInput = fileInputId ? document.getElementById(fileInputId) : null;

    let savedRange = null;

    const saveSelection = () => {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
            const range = sel.getRangeAt(0);
            if (editable.contains(range.commonAncestorContainer)) {
                savedRange = range.cloneRange();
            }
        }
    };

    const restoreSelection = () => {
        editable.focus();
        if (!savedRange) return;
        const sel = window.getSelection();
        if (sel) {
            sel.removeAllRanges();
            sel.addRange(savedRange);
        }
    };

    const updateCounter = () => {
        const txt = (editable.innerText || '').trim();
        const words = txt ? txt.split(/\s+/).filter(Boolean).length : 0;
        if (counterEl) counterEl.innerText = `${words} kata • ${txt.length} karakter`;
    };

    const updateActiveToolbarState = () => {
        const cmds = ['bold', 'italic', 'underline', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList', 'justifyLeft', 'justifyCenter', 'justifyRight'];
        for (const cmd of cmds) {
            const btn = toolbar.querySelector(`[data-cmd="${cmd}"]`);
            if (!btn) continue;
            let active = false;
            try { active = document.queryCommandState(cmd); } catch { active = false; }
            btn.classList.toggle('is-active', Boolean(active));
        }
        try {
            const blockVal = String(document.queryCommandValue('formatBlock') || '').replace(/[<>]/g, '').toLowerCase();
            if (blockVal === 'h2' || blockVal === 'h3') sizeSelect.value = blockVal;
            else sizeSelect.value = 'p';
        } catch { /* ignore */ }
    };

    const exec = (cmd, value = null) => {
        restoreSelection();
        try {
            document.execCommand(cmd, false, value);
        } catch { /* ignore */ }
        saveSelection();
        updateActiveToolbarState();
        updateCounter();
    };

    const insertHtmlAtCursor = (htmlSnippet) => {
        restoreSelection();
        try {
            document.execCommand('insertHTML', false, htmlSnippet);
        } catch {
            editable.innerHTML += htmlSnippet;
        }
        saveSelection();
        updateCounter();
    };

    toolbar.addEventListener('mousedown', (ev) => {
        const btn = ev.target.closest('button');
        if (btn) {
            ev.preventDefault(); // Pertahankan teks yang sedang diblok di editor
            saveSelection();
        }
    });

    toolbar.addEventListener('click', (ev) => {
        const btn = ev.target.closest('button');
        if (!btn) return;
        const cmd = btn.getAttribute('data-cmd');
        const block = btn.getAttribute('data-block');
        const action = btn.getAttribute('data-action');

        if (cmd) {
            exec(cmd);
        } else if (block) {
            exec('formatBlock', `<${block}>`);
        } else if (action === 'link') {
            saveSelection();
            const selText = window.getSelection()?.toString() || '';
            linkTextInput.value = selText;
            linkUrlInput.value = 'https://';
            linkBar.classList.remove('hidden');
            setTimeout(() => linkUrlInput.focus(), 20);
        } else if (action === 'upload' && fileInput) {
            saveSelection();
            fileInput.value = '';
            fileInput.click();
        }
    });

    sizeSelect.addEventListener('change', () => {
        const val = sizeSelect.value;
        if (val === 'p' || val === 'h2' || val === 'h3') {
            exec('formatBlock', `<${val}>`);
        } else if (val.startsWith('size-')) {
            exec('fontSize', val.replace('size-', ''));
        }
    });

    colorInput.addEventListener('input', () => exec('foreColor', colorInput.value));
    bgColorInput.addEventListener('input', () => exec('hiliteColor', bgColorInput.value));

    host.querySelector('[data-action="confirm-link"]')?.addEventListener('click', () => {
        const url = linkUrlInput.value.trim();
        const label = linkTextInput.value.trim() || url;
        if (!/^https?:\/\//i.test(url) && !/^mailto:/i.test(url)) {
            if (typeof showToast === 'function') showToast('Masukkan tautan yang diawali https:// atau http://', 'error');
            return;
        }
        linkBar.classList.add('hidden');
        insertHtmlAtCursor(`<a href="${escapeRichTextFallback(url)}" target="_blank" rel="noopener noreferrer">${escapeRichTextFallback(label)}</a>&nbsp;`);
    });

    host.querySelector('[data-action="cancel-link"]')?.addEventListener('click', () => {
        linkBar.classList.add('hidden');
        restoreSelection();
    });

    if (fileInput && typeof onUploadFiles === 'function') {
        fileInput.addEventListener('change', async () => {
            const picked = [...(fileInput.files || [])];
            if (!picked.length) return;
            statusEl.classList.remove('hidden');
            statusEl.innerText = `⏳ Mengunggah ${picked.length} file ke Google Drive...`;
            try {
                const uploaded = await onUploadFiles(picked, (msg) => {
                    statusEl.innerText = msg;
                });
                if (Array.isArray(uploaded) && uploaded.length > 0) {
                    const linksHtml = uploaded.map(f => {
                        const isImg = /\.(png|jpe?g|gif|webp)$/i.test(f.name || '');
                        const icon = isImg ? '🖼️' : '📎';
                        return `<p><a href="${escapeRichTextFallback(f.url)}" target="_blank" rel="noopener noreferrer"><strong>${icon} ${escapeRichTextFallback(f.name)}</strong></a></p>`;
                    }).join('');
                    insertHtmlAtCursor(linksHtml);
                    if (typeof showToast === 'function') showToast(`✅ ${uploaded.length} file diunggah & disisipkan ke editor!`);
                }
            } catch (err) {
                if (typeof showToast === 'function') showToast('❌ ' + (err.message || 'Gagal mengunggah file.'), 'error');
            } finally {
                statusEl.classList.add('hidden');
                fileInput.value = '';
            }
        });
    }

    // Bersihkan HTML berantakan saat paste dari Word / Web agar tetap aman & rapi
    editable.addEventListener('paste', (ev) => {
        const html = ev.clipboardData?.getData('text/html');
        if (html) {
            ev.preventDefault();
            const cleaned = sanitizeRichHtml(html);
            insertHtmlAtCursor(cleaned);
        }
    });

    editable.addEventListener('keyup', () => { saveSelection(); updateActiveToolbarState(); updateCounter(); });
    editable.addEventListener('mouseup', () => { saveSelection(); updateActiveToolbarState(); });
    editable.addEventListener('input', () => { updateCounter(); });

    const api = {
        getHtml() {
            const raw = editable.innerHTML.trim();
            const plain = stripRichHtmlToText(raw);
            if (!plain && !/<(img|hr)\b/i.test(raw)) return '';
            return sanitizeRichHtml(raw);
        },
        getText() {
            return stripRichHtmlToText(editable.innerHTML);
        },
        setHtml(val) {
            const clean = sanitizeRichHtml(val || '');
            editable.innerHTML = clean;
            updateCounter();
        },
        clear() {
            editable.innerHTML = '';
            linkBar.classList.add('hidden');
            updateCounter();
        },
        focus() {
            editable.focus();
        }
    };

    pantauRichEditors[editorId] = api;
    updateCounter();
    return api;
}

function getPantauRichEditor(editorId) {
    return pantauRichEditors[editorId] || null;
}
