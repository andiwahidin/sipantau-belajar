// ============================================================================
// PANTAU BELAJAR — TASK CHAT & GROUP CHAT REAL-TIME ENGINE (v1.0)
// Mendukung:
// 1. Chat Privat 1-on-1 Tanya Guru tentang Tugas (private_task)
// 2. Group Chat Tugas Kelompok (Anggota Kelompok + Guru Pengampu) (group_task)
// Menggunakan Supabase Database + Supabase Realtime WebSockets & Presence
// ============================================================================

(function () {
    'use strict';

    const TASK_CHAT_SETUP_SQL = `-- Jalankan 1x di Supabase Dashboard -> SQL Editor -> Run
CREATE TABLE IF NOT EXISTS public.task_chat_messages (
    id BIGSERIAL PRIMARY KEY,
    room_key TEXT NOT NULL,
    room_type TEXT NOT NULL CHECK (room_type IN ('private_task', 'group_task')),
    class_id BIGINT NOT NULL,
    mapel TEXT NOT NULL,
    assessment_id BIGINT NOT NULL,
    student_id BIGINT,
    group_name TEXT,
    sender_role TEXT NOT NULL CHECK (sender_role IN ('guru', 'siswa')),
    sender_id BIGINT NOT NULL,
    sender_name TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_task_chat_room_created
    ON public.task_chat_messages (room_key, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_task_chat_class_ass
    ON public.task_chat_messages (class_id, assessment_id, created_at DESC);

ALTER TABLE public.task_chat_messages DISABLE ROW LEVEL SECURITY;
GRANT ALL ON TABLE public.task_chat_messages TO anon, authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE public.task_chat_messages_id_seq TO anon, authenticated, service_role;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'task_chat_messages'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.task_chat_messages;
    END IF;
END $$;`;

    const state = {
        role: null, // 'guru' | 'siswa'
        userId: null,
        userName: '',
        gdriveEmail: null,
        classId: null,
        className: '',
        mapel: null,
        assessments: [],
        students: [], // daftar siswa di kelas (aman: id, nama, nisn)
        scores: [], // seluruh skor tugas untuk deteksi kelompok & anggota
        teachers: [], // khusus siswa: daftar guru pengampu
        tableAvailable: true,
        allMessages: [], // ringkasan pesan terbaru untuk kelas/konteks aktif
        activeTab: 'class_group', // 'class_group' | 'private_task' | 'group_task'
        filterAssessmentId: 'all',
        searchQuery: '',
        activeRoomKey: null,
        activeRoomMeta: null,
        roomMessagesMap: new Map(), // id -> row (idempotent deduplication)
        onlinePresence: [], // daftar peserta online di room aktif
        inboxChannel: null,
        inboxChannelKey: '',
        roomChannel: null,
        roomChannelKey: '',
        isOpen: false,
        isSending: false,
        mobileView: 'list', // 'list' | 'chat'
        showNewChatPicker: false,
        replyTarget: null, // { id, senderName, snippet }
        showEmojiPicker: false,
        showAttachSheet: false,
        showLinkBar: false,
        pendingItems: [], // { id, kind: 'image'|'file'|'link', file?, previewUrl?, name, size, ext, mime, url? }
        isUploading: false,
        uploadStatusText: '',
        uploadProgressPct: 0,
        onUnreadChange: null
    };

    const ATTACH_PAYLOAD_PREFIX = '__TC_ATTACH_V1__:';
    const MAX_INLINE_DOC_BYTES = 450 * 1024; // 450 KB fallback bila Google Drive belum terhubung
    const MAX_DRIVE_FILE_BYTES = 25 * 1024 * 1024; // 25 MB via Google Drive
    const MAX_PENDING_ATTACHMENTS = 5;

    const CHAT_QUICK_EMOJIS = [
        '😊', '🙏', '👍', '👏', '✅', '❓', '💡', '🔥',
        '📝', '📚', '🎯', '🤝', '🙌', '😅', '🤔', '🎉',
        '⭐', '💯', '🚀', '📂', '🔗', '⏰', '⚠️', '❤️',
        '👀', '✨', '😂', '👌'
    ];

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function normalizeGroupSlug(groupName) {
        return String(groupName || '')
            .trim()
            .toLowerCase()
            .replace(/\s+/g, '_')
            .replace(/[^a-z0-9_-]/g, '');
    }

    function buildPrivateRoomKey(assessmentId, studentId) {
        return `dm:ass:${Number(assessmentId)}:stu:${Number(studentId)}`;
    }

    function buildGroupRoomKey(assessmentId, groupName) {
        return `grp:ass:${Number(assessmentId)}:grp:${normalizeGroupSlug(groupName)}`;
    }

    function buildClassRoomKey(classId) {
        return `cls:${Number(classId)}`;
    }

    function getSeenStorageKey() {
        return `sipantau_taskchat_seen_${state.role || 'anon'}_${state.userId || 0}`;
    }

    function getSeenMap() {
        try {
            const parsed = JSON.parse(localStorage.getItem(getSeenStorageKey()) || '{}');
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch {
            return {};
        }
    }

    function markRoomAsSeen(roomKey, isoTime) {
        if (!roomKey || !state.userId) return;
        const map = getSeenMap();
        map[roomKey] = isoTime || new Date().toISOString();
        try {
            localStorage.setItem(getSeenStorageKey(), JSON.stringify(map));
        } catch {}
        notifyUnreadCounters();
    }

    function isOwnMessage(msg) {
        return msg && msg.sender_role === state.role && Number(msg.sender_id) === Number(state.userId);
    }

    function isTableMissingError(err) {
        if (!err) return false;
        const code = String(err.code || '').toUpperCase();
        const msg = String(err.message || '').toLowerCase();
        return (
            code === '42P01' ||
            code === 'PGRST205' ||
            msg.includes('task_chat_messages') && (msg.includes('does not exist') || msg.includes('not found') || msg.includes('schema cache'))
        );
    }

    function formatShortTime(iso) {
        if (!iso) return '';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '';
        const now = new Date();
        const sameDay = d.toDateString() === now.toDateString();
        if (sameDay) {
            return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
        }
        return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    }

    function formatBubbleClock(iso) {
        if (!iso) return '';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '';
        return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    }

    function formatDateDividerLabel(iso) {
        if (!iso) return '';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '';
        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const msgStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        const diffDays = Math.round((todayStart - msgStart) / 86400000);
        if (diffDays === 0) return 'Hari Ini';
        if (diffDays === 1) return 'Kemarin';
        if (diffDays > 1 && diffDays < 7) {
            return d.toLocaleDateString('id-ID', { weekday: 'long' });
        }
        return d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    }

    function formatFileSize(bytes) {
        const n = Number(bytes || 0);
        if (!n || n <= 0) return '';
        if (n < 1024) return `${n} B`;
        if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
        return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    }

    function getFileExtension(name) {
        const clean = String(name || '').trim();
        const dot = clean.lastIndexOf('.');
        if (dot <= 0 || dot === clean.length - 1) return 'FILE';
        return clean.slice(dot + 1).toUpperCase().slice(0, 6);
    }

    function getFileVisualMeta(name, mime = '') {
        const ext = getFileExtension(name);
        const lowExt = ext.toLowerCase();
        const lowMime = String(mime || '').toLowerCase();
        if (lowMime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(lowExt)) {
            return { ext, badge: 'IMG', bg: 'bg-sky-500', icon: 'fa-regular fa-image', label: 'Gambar' };
        }
        if (lowExt === 'pdf' || lowMime === 'application/pdf') {
            return { ext: 'PDF', badge: 'PDF', bg: 'bg-rose-600', icon: 'fa-solid fa-file-pdf', label: 'PDF' };
        }
        if (['xls', 'xlsx', 'csv', 'ods'].includes(lowExt) || lowMime.includes('spreadsheet') || lowMime.includes('excel')) {
            return { ext: ext || 'XLSX', badge: 'X', bg: 'bg-emerald-600', icon: 'fa-solid fa-file-excel', label: ext || 'XLSX' };
        }
        if (['doc', 'docx', 'odt', 'rtf'].includes(lowExt) || lowMime.includes('word')) {
            return { ext: ext || 'DOCX', badge: 'W', bg: 'bg-blue-600', icon: 'fa-solid fa-file-word', label: ext || 'DOCX' };
        }
        if (['ppt', 'pptx', 'odp'].includes(lowExt) || lowMime.includes('presentation') || lowMime.includes('powerpoint')) {
            return { ext: ext || 'PPTX', badge: 'P', bg: 'bg-orange-500', icon: 'fa-solid fa-file-powerpoint', label: ext || 'PPTX' };
        }
        if (['zip', 'rar', '7z', 'tar', 'gz'].includes(lowExt)) {
            return { ext, badge: 'ZIP', bg: 'bg-violet-600', icon: 'fa-solid fa-file-zipper', label: ext };
        }
        if (['mp4', 'mov', 'webm', 'mkv'].includes(lowExt) || lowMime.startsWith('video/')) {
            return { ext, badge: 'VID', bg: 'bg-fuchsia-600', icon: 'fa-solid fa-file-video', label: ext };
        }
        if (['mp3', 'wav', 'ogg', 'm4a'].includes(lowExt) || lowMime.startsWith('audio/')) {
            return { ext, badge: 'AUD', bg: 'bg-amber-600', icon: 'fa-solid fa-file-audio', label: ext };
        }
        return { ext, badge: ext.slice(0, 3) || 'DOC', bg: 'bg-slate-600', icon: 'fa-solid fa-file-lines', label: ext };
    }

    function parseChatMessagePayload(raw) {
        const str = String(raw || '');
        if (str.startsWith(ATTACH_PAYLOAD_PREFIX)) {
            try {
                const parsed = JSON.parse(str.slice(ATTACH_PAYLOAD_PREFIX.length));
                if (parsed && typeof parsed === 'object') {
                    return {
                        text: String(parsed.text || ''),
                        attachments: Array.isArray(parsed.attachments) ? parsed.attachments : []
                    };
                }
            } catch {
                // Fallback jika JSON rusak
            }
        }
        return { text: str, attachments: [] };
    }

    function serializeChatMessagePayload(text, attachments) {
        const cleanText = String(text || '').trim();
        const list = Array.isArray(attachments) ? attachments.filter(Boolean) : [];
        if (!list.length) return cleanText;
        return `${ATTACH_PAYLOAD_PREFIX}${JSON.stringify({ text: cleanText, attachments: list })}`;
    }

    function isSafeAttachmentUrl(url) {
        const u = String(url || '').trim();
        if (!u) return false;
        if (/^https?:\/\//i.test(u)) return true;
        if (/^data:(image\/(png|jpe?g|gif|webp)|application\/(pdf|vnd\.|msword|zip|x-zip|octet-stream)|text\/(plain|csv));base64,/i.test(u)) return true;
        return false;
    }

    function resolveDriveTeacherId() {
        if (state.role === 'guru') {
            return state.gdriveEmail ? Number(state.userId) : null;
        }
        const teachers = Array.isArray(state.teachers) ? state.teachers : [];
        const room = state.activeRoomMeta;
        if (room && room.assessmentId) {
            const ass = (state.assessments || []).find(a => Number(a.id) === Number(room.assessmentId));
            if (ass?.teacher_id) {
                const match = teachers.find(t => Number(t.id) === Number(ass.teacher_id) && t.gdrive_email);
                if (match) return Number(match.id);
            }
        }
        const anyDriveTeacher = teachers.find(t => t.gdrive_email);
        return anyDriveTeacher ? Number(anyDriveTeacher.id) : null;
    }

    function compressImageToDataUrl(file, maxDim = 1080, quality = 0.76) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const img = new Image();
                img.onload = () => {
                    let w = img.naturalWidth || img.width;
                    let h = img.naturalHeight || img.height;
                    if (w > maxDim || h > maxDim) {
                        if (w >= h) {
                            h = Math.round((h * maxDim) / w);
                            w = maxDim;
                        } else {
                            w = Math.round((w * maxDim) / h);
                            h = maxDim;
                        }
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.max(1, w);
                    canvas.height = Math.max(1, h);
                    const ctx = canvas.getContext('2d');
                    if (!ctx) return resolve(String(reader.result || ''));
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                    let out = canvas.toDataURL('image/jpeg', quality);
                    if (out.length > 320000) {
                        out = canvas.toDataURL('image/jpeg', 0.58);
                    }
                    resolve(out);
                };
                img.onerror = () => reject(new Error(`Gagal memproses gambar ${file.name}`));
                img.src = String(reader.result || '');
            };
            reader.onerror = () => reject(new Error(`Gagal membaca gambar ${file.name}`));
            reader.readAsDataURL(file);
        });
    }

    function readFileAsDataUrl(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error(`Gagal membaca file ${file.name}`));
            reader.readAsDataURL(file);
        });
    }

    function uploadFileViaXhr(uploadUrl, file, onProgress) {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('PUT', uploadUrl, true);
            xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
            xhr.upload.onprogress = (ev) => {
                if (ev.lengthComputable && typeof onProgress === 'function') {
                    onProgress(Math.round((ev.loaded / ev.total) * 100));
                }
            };
            xhr.onload = () => {
                if (xhr.status >= 200 && xhr.status < 300) {
                    try { resolve(JSON.parse(xhr.responseText)); } catch { resolve({}); }
                } else {
                    reject(new Error(`Google Drive menolak file (HTTP ${xhr.status})`));
                }
            };
            xhr.onerror = () => reject(new Error('Koneksi terputus saat mengunggah ke Google Drive.'));
            xhr.send(file);
        });
    }

    async function uploadPendingAttachment(item, idx, total) {
        if (item.kind === 'link') {
            return {
                kind: 'link',
                name: item.name || item.url,
                url: item.url,
                ext: 'LINK',
                size: 0
            };
        }

        const file = item.file;
        const isImg = item.kind === 'image' || String(file?.type || '').startsWith('image/');
        const ext = getFileExtension(file.name);
        const driveTeacherId = resolveDriveTeacherId();
        const room = state.activeRoomMeta;

        // 1. Prioritas utama: Google Drive via gdrive-bridge (file besar hingga 25 MB)
        if (driveTeacherId) {
            try {
                updateUploadProgressUI(`Menyiapkan ${idx + 1}/${total}: ${file.name}...`, Math.round((idx / total) * 100));
                const subFolder = room?.roomType === 'class_group'
                    ? `Chat_Grup_Kelas`
                    : `Chat_${String(room?.assessmentTitle || 'Tugas').replace(/[^a-zA-Z0-9\s]/g, '').trim().slice(0, 28) || 'Tugas'}`;

                const { data: initData, error: initErr } = await db.functions.invoke('gdrive-bridge', {
                    body: {
                        action: 'init_upload',
                        teacher_id: driveTeacherId,
                        class_name: state.className || 'Kelas',
                        mapel: room?.mapel || state.mapel || 'Grup Kelas',
                        task_title: subFolder,
                        file_name: `${Date.now()}_${file.name}`,
                        mime_type: file.type || 'application/octet-stream'
                    }
                });

                if (initErr || !initData?.success || !initData?.uploadUrl) {
                    throw new Error(initData?.error || initErr?.message || 'Drive bridge gagal');
                }

                const driveRes = await uploadFileViaXhr(initData.uploadUrl, file, (pct) => {
                    const overall = Math.round(((idx + pct / 100) / total) * 100);
                    updateUploadProgressUI(`Mengunggah ${idx + 1}/${total} (${pct}%): ${file.name}`, overall);
                });

                const driveId = driveRes.id || '';
                const url = driveRes.webViewLink || (driveId ? `https://drive.google.com/file/d/${driveId}/view` : '');
                if (url) {
                    return {
                        kind: isImg ? 'image' : 'file',
                        name: file.name,
                        size: file.size || 0,
                        ext,
                        mime: file.type || 'application/octet-stream',
                        url,
                        thumbUrl: isImg && driveId ? `https://drive.google.com/thumbnail?id=${driveId}&sz=w1000` : '',
                        driveId
                    };
                }
            } catch (driveErr) {
                console.warn('[TaskChat] Fallback upload lokal karena Drive gagal:', driveErr?.message || driveErr);
                // Lanjut ke fallback otomatis di bawah untuk gambar atau file <= 450 KB
            }
        }

        // 2. Mode Cepat (Fallback tanpa Google Drive): kompres foto otomatis atau file dokumen <= 450 KB
        if (isImg) {
            updateUploadProgressUI(`Memproses foto ${idx + 1}/${total}: ${file.name}...`, Math.round(((idx + 0.6) / total) * 100));
            const dataUrl = await compressImageToDataUrl(file);
            return {
                kind: 'image',
                name: file.name,
                size: file.size || 0,
                ext: 'JPG',
                mime: 'image/jpeg',
                url: dataUrl,
                thumbUrl: dataUrl
            };
        }

        if ((file.size || 0) <= MAX_INLINE_DOC_BYTES) {
            updateUploadProgressUI(`Menyiapkan dokumen ${idx + 1}/${total}: ${file.name}...`, Math.round(((idx + 0.6) / total) * 100));
            const dataUrl = await readFileAsDataUrl(file);
            return {
                kind: 'file',
                name: file.name,
                size: file.size || 0,
                ext,
                mime: file.type || 'application/octet-stream',
                url: dataUrl
            };
        }

        throw new Error(`"${file.name}" (${formatFileSize(file.size)}) melebihi 450 KB. Hubungkan Google Drive di Pengaturan untuk mengirim dokumen besar hingga 25 MB.`);
    }

    function stripMessageFormatting(text) {
        const parsed = parseChatMessagePayload(text);
        const cleanBody = String(parsed.text || '')
            .replace(/```[\s\S]*?```/g, '[Kode]')
            .replace(/^>\s?/gm, '')
            .replace(/`([^`]+)`/g, '$1')
            .replace(/\*\*([^*]+)\*\*/g, '$1')
            .replace(/\*([^*\n]+)\*/g, '$1')
            .replace(/_([^_\n]+)_/g, '$1')
            .replace(/~~([^~]+)~~/g, '$1')
            .replace(/~([^~\n]+)~/g, '$1')
            .replace(/\s+/g, ' ')
            .trim();

        if (parsed.attachments.length > 0) {
            const first = parsed.attachments[0];
            const extra = parsed.attachments.length > 1 ? ` (+${parsed.attachments.length - 1})` : '';
            const prefix = first.kind === 'image'
                ? `🖼️ ${first.name || 'Foto'}${extra}`
                : (first.kind === 'link'
                    ? `🔗 ${first.name || first.url}${extra}`
                    : `📄 ${first.name || 'Dokumen'}${extra}`);
            return cleanBody ? `${prefix} — ${cleanBody}` : prefix;
        }
        return cleanBody;
    }

    function applyInlineChatFormatting(escapedLine, isMine) {
        const tokens = [];
        const stash = (html) => {
            const idx = tokens.length;
            tokens.push(html);
            return `\u0000TK${idx}\u0000`;
        };

        // 1. Inline code (`kode`)
        const codeCls = isMine
            ? 'px-1.5 py-0.5 rounded bg-white/20 text-white font-mono text-[11px]'
            : 'px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-rose-700 dark:text-amber-300 font-mono text-[11px]';
        let out = escapedLine.replace(/`([^`\n]+)`/g, (_, code) => stash(`<code class="${codeCls}">${code}</code>`));

        // 2. Clickable URLs
        const linkCls = isMine
            ? 'underline decoration-white/70 hover:decoration-white font-semibold break-all text-white'
            : 'underline decoration-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-semibold break-all text-blue-600 dark:text-blue-400';
        out = out.replace(/(https?:\/\/[^\s<]+)/g, (url) =>
            stash(`<a href="${url}" target="_blank" rel="noopener noreferrer" class="${linkCls}">${url}</a>`)
        );

        // 3. Bold (**teks** atau *teks* gaya WhatsApp/Telegram)
        out = out.replace(/\*\*([^\s*](?:[^*]*[^\s*])?)\*\*/g, '<strong class="font-extrabold">$1</strong>');
        out = out.replace(/(^|[\s(>\[.,!?:;])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?=$|[\s)<\].,!?:;])/g, '$1<strong class="font-extrabold">$2</strong>');

        // 4. Italic (_teks_)
        out = out.replace(/(^|[\s(>\[.,!?:;])_([^\s_](?:[^_\n]*[^\s_])?)_(?=$|[\s)<\].,!?:;])/g, '$1<em class="italic">$2</em>');

        // 5. Strikethrough (~~teks~~ atau ~teks~)
        out = out.replace(/~~([^\s~](?:[^~]*[^\s~])?)~~/g, '<del class="line-through opacity-80">$1</del>');
        out = out.replace(/(^|[\s(>\[.,!?:;])~([^\s~](?:[^~\n]*[^\s~])?)~(?=$|[\s)<\].,!?:;])/g, '$1<del class="line-through opacity-80">$2</del>');

        // Restore stashed tokens
        out = out.replace(/\u0000TK(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || '');
        return out;
    }

    function formatMessageBody(text, isMine = false) {
        const raw = String(text || '').replace(/\r\n/g, '\n');
        const escaped = escapeHtml(raw);

        // Ekstrak fenced code blocks (```...```) terlebih dahulu
        const blocks = [];
        const withPlaceholders = escaped.replace(/```(?:\w+)?\n?([\s\S]*?)```/g, (_, codeContent) => {
            const idx = blocks.length;
            const preCls = isMine
                ? 'my-1.5 p-2.5 rounded-xl bg-slate-900/40 text-blue-50 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap border border-white/15'
                : 'my-1.5 p-2.5 rounded-xl bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap border border-slate-700';
            blocks.push(`<pre class="${preCls}"><code>${codeContent.replace(/^\n+|\n+$/g, '')}</code></pre>`);
            return `\u0000BLK${idx}\u0000`;
        });

        const lines = withPlaceholders.split('\n');
        const htmlParts = [];
        let quoteBuf = [];

        const flushQuote = () => {
            if (!quoteBuf.length) return;
            const quoteCls = isMine
                ? 'my-1 pl-2.5 pr-2 py-1.5 rounded-lg bg-white/15 border-l-3 border-white/80 text-[11px] text-blue-50 leading-snug'
                : 'my-1 pl-2.5 pr-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900/80 border-l-3 border-indigo-500 text-[11px] text-slate-600 dark:text-slate-300 leading-snug';
            htmlParts.push(`<div class="${quoteCls}">${quoteBuf.join('<br>')}</div>`);
            quoteBuf = [];
        };

        lines.forEach((line) => {
            const blkMatch = line.match(/^\u0000BLK(\d+)\u0000$/);
            if (blkMatch) {
                flushQuote();
                htmlParts.push(blocks[Number(blkMatch[1])] || '');
                return;
            }

            // Kutipan (> ...)
            if (/^&gt;\s?/.test(line)) {
                const content = line.replace(/^&gt;\s?/, '');
                quoteBuf.push(applyInlineChatFormatting(content, isMine));
                return;
            }

            flushQuote();

            // Bullet list (- item atau • item)
            const bulletMatch = line.match(/^[-•]\s+(.+)$/);
            if (bulletMatch) {
                htmlParts.push(
                    `<div class="flex items-start gap-1.5 pl-1"><span class="select-none opacity-80">•</span><span class="flex-1 min-w-0">${applyInlineChatFormatting(bulletMatch[1], isMine)}</span></div>`
                );
                return;
            }

            // Numbered list (1. item)
            const numMatch = line.match(/^(\d+\.)\s+(.+)$/);
            if (numMatch) {
                htmlParts.push(
                    `<div class="flex items-start gap-1.5 pl-1"><span class="select-none font-bold opacity-85 shrink-0">${numMatch[1]}</span><span class="flex-1 min-w-0">${applyInlineChatFormatting(numMatch[2], isMine)}</span></div>`
                );
                return;
            }

            if (line.trim() === '') {
                htmlParts.push('<div class="h-1.5"></div>');
            } else {
                htmlParts.push(`<div>${applyInlineChatFormatting(line, isMine)}</div>`);
            }
        });

        flushQuote();
        return htmlParts.join('');
    }

    function getTeacherNameForAssessment(ass) {
        if (state.role === 'guru') return state.userName || 'Guru Pengampu';
        const tch = (state.teachers || []).find(t => Number(t.id) === Number(ass?.teacher_id));
        return tch?.nama_lengkap || 'Guru Pengampu';
    }

    // ==================== BUILD DAFTAR ROOM YANG BERHAK DIAKSES ====================
    function getAccessibleRooms() {
        const classRooms = [];
        const privateRooms = [];
        const groupRooms = [];
        const assessments = state.assessments || [];
        const scores = state.scores || [];
        const students = state.students || [];

        const studentMap = new Map();
        students.forEach(s => studentMap.set(Number(s.id), s));

        // 0. Room Grup Kelas Utama (Guru + Seluruh Siswa dalam satu kelas)
        if (state.classId) {
            const clsLabel = state.className ? `Grup Kelas ${state.className}` : 'Grup Kelas';
            const classMembers = students
                .map(s => ({ id: Number(s.id), role: 'siswa', name: s.nama || `Siswa #${s.id}` }))
                .sort((a, b) => a.name.localeCompare(b.name, 'id'));
            if (state.role === 'guru') {
                classMembers.unshift({
                    id: Number(state.userId),
                    role: 'guru',
                    name: state.userName || 'Guru'
                });
            }
            classRooms.push({
                roomKey: buildClassRoomKey(state.classId),
                roomType: 'class_group',
                assessmentId: 0,
                assessmentTitle: 'Ruang Chat & Berbagi Informasi Kelas',
                mapel: 'Grup Kelas',
                classId: Number(state.classId),
                studentId: null,
                groupName: clsLabel,
                teacherName: state.role === 'guru' ? (state.userName || 'Guru') : 'Guru Pengampu',
                members: classMembers,
                studentCount: students.length
            });
        }

        if (state.role === 'siswa') {
            const myId = Number(state.userId);
            assessments.forEach(ass => {
                const assId = Number(ass.id);
                const teacherName = getTeacherNameForAssessment(ass);

                // 1. Room Privat Tanya Guru untuk setiap tugas
                privateRooms.push({
                    roomKey: buildPrivateRoomKey(assId, myId),
                    roomType: 'private_task',
                    assessmentId: assId,
                    assessmentTitle: ass.judul || 'Tugas',
                    mapel: ass.mapel || '-',
                    classId: Number(ass.class_id || state.classId),
                    studentId: myId,
                    studentName: state.userName,
                    teacherName,
                    groupName: null,
                    members: [
                        { id: myId, role: 'siswa', name: state.userName },
                        { id: Number(ass.teacher_id || 0), role: 'guru', name: teacherName }
                    ]
                });

                // 2. Room Group Chat jika tugas berkelompok & siswa sudah punya nama_kelompok
                if (ass.tipe_kerja === 'kelompok') {
                    const myScore = scores.find(
                        sc => Number(sc.assessment_id) === assId && Number(sc.student_id) === myId
                    );
                    const myGroupName = String(myScore?.nama_kelompok || '').trim();
                    if (myGroupName) {
                        const slug = normalizeGroupSlug(myGroupName);
                        const groupScores = scores.filter(
                            sc =>
                                Number(sc.assessment_id) === assId &&
                                normalizeGroupSlug(sc.nama_kelompok) === slug
                        );
                        const memberIds = new Set(groupScores.map(sc => Number(sc.student_id)));
                        memberIds.add(myId);

                        const members = [...memberIds].map(sid => {
                            const stuObj = studentMap.get(sid);
                            return {
                                id: sid,
                                role: 'siswa',
                                name: stuObj?.nama || (sid === myId ? state.userName : `Siswa #${sid}`)
                            };
                        }).sort((a, b) => a.name.localeCompare(b.name, 'id'));

                        members.unshift({
                            id: Number(ass.teacher_id || 0),
                            role: 'guru',
                            name: teacherName
                        });

                        groupRooms.push({
                            roomKey: buildGroupRoomKey(assId, myGroupName),
                            roomType: 'group_task',
                            assessmentId: assId,
                            assessmentTitle: ass.judul || 'Tugas Kelompok',
                            mapel: ass.mapel || '-',
                            classId: Number(ass.class_id || state.classId),
                            studentId: null,
                            groupName: myGroupName,
                            teacherName,
                            members
                        });
                    }
                }
            });
        } else if (state.role === 'guru') {
            assessments.forEach(ass => {
                const assId = Number(ass.id);
                const teacherName = state.userName || 'Guru Pengampu';

                // 1. Room Privat dengan setiap siswa di kelas
                students.forEach(stu => {
                    const stuId = Number(stu.id);
                    privateRooms.push({
                        roomKey: buildPrivateRoomKey(assId, stuId),
                        roomType: 'private_task',
                        assessmentId: assId,
                        assessmentTitle: ass.judul || 'Tugas',
                        mapel: ass.mapel || state.mapel || '-',
                        classId: Number(ass.class_id || state.classId),
                        studentId: stuId,
                        studentName: stu.nama || `Siswa #${stuId}`,
                        studentNisn: stu.nisn || '',
                        teacherName,
                        groupName: null,
                        members: [
                            { id: Number(state.userId), role: 'guru', name: teacherName },
                            { id: stuId, role: 'siswa', name: stu.nama || `Siswa #${stuId}` }
                        ]
                    });
                });

                // 2. Room Group Chat untuk setiap kelompok unik pada tugas kelompok
                if (ass.tipe_kerja === 'kelompok') {
                    const groupsBySlug = new Map();
                    scores
                        .filter(sc => Number(sc.assessment_id) === assId && String(sc.nama_kelompok || '').trim())
                        .forEach(sc => {
                            const rawName = String(sc.nama_kelompok).trim();
                            const slug = normalizeGroupSlug(rawName);
                            if (!slug) return;
                            if (!groupsBySlug.has(slug)) {
                                groupsBySlug.set(slug, { displayName: rawName, studentIds: new Set() });
                            }
                            groupsBySlug.get(slug).studentIds.add(Number(sc.student_id));
                        });

                    // Tambahkan juga grup yang mungkin sudah punya riwayat chat meski skor berubah
                    state.allMessages
                        .filter(m => m.room_type === 'group_task' && Number(m.assessment_id) === assId && m.group_name)
                        .forEach(m => {
                            const rawName = String(m.group_name).trim();
                            const slug = normalizeGroupSlug(rawName);
                            if (slug && !groupsBySlug.has(slug)) {
                                groupsBySlug.set(slug, { displayName: rawName, studentIds: new Set() });
                            }
                        });

                    [...groupsBySlug.entries()]
                        .sort((a, b) => a[1].displayName.localeCompare(b[1].displayName, 'id', { numeric: true }))
                        .forEach(([, grpInfo]) => {
                            const members = [...grpInfo.studentIds].map(sid => {
                                const stuObj = studentMap.get(sid);
                                return {
                                    id: sid,
                                    role: 'siswa',
                                    name: stuObj?.nama || `Siswa #${sid}`
                                };
                            }).sort((a, b) => a.name.localeCompare(b.name, 'id'));

                            members.unshift({
                                id: Number(state.userId),
                                role: 'guru',
                                name: teacherName
                            });

                            groupRooms.push({
                                roomKey: buildGroupRoomKey(assId, grpInfo.displayName),
                                roomType: 'group_task',
                                assessmentId: assId,
                                assessmentTitle: ass.judul || 'Tugas Kelompok',
                                mapel: ass.mapel || state.mapel || '-',
                                classId: Number(ass.class_id || state.classId),
                                studentId: null,
                                groupName: grpInfo.displayName,
                                teacherName,
                                members
                            });
                        });
                }
            });
        }

        // Hitung metadata pesan terakhir & unread per room
        const seenMap = getSeenMap();
        const statsByRoom = new Map();
        (state.allMessages || []).forEach(msg => {
            const rk = msg.room_key;
            if (!rk) return;
            let entry = statsByRoom.get(rk);
            if (!entry) {
                entry = { count: 0, unread: 0, lastMsg: null };
                statsByRoom.set(rk, entry);
            }
            entry.count += 1;
            if (!entry.lastMsg || new Date(msg.created_at) >= new Date(entry.lastMsg.created_at)) {
                entry.lastMsg = msg;
            }
            const lastSeenIso = seenMap[rk] || '1970-01-01T00:00:00.000Z';
            if (!isOwnMessage(msg) && new Date(msg.created_at).toISOString() > lastSeenIso) {
                entry.unread += 1;
            }
        });

        const enrich = (r) => {
            const st = statsByRoom.get(r.roomKey) || { count: 0, unread: 0, lastMsg: null };
            return {
                ...r,
                messageCount: st.count,
                unreadCount: r.roomKey === state.activeRoomKey && state.isOpen ? 0 : st.unread,
                lastMessage: st.lastMsg
            };
        };

        const enrichedClass = classRooms.map(enrich);

        const enrichedPrivate = privateRooms.map(enrich).sort((a, b) => {
            if (b.unreadCount !== a.unreadCount) return b.unreadCount - a.unreadCount;
            const tA = a.lastMessage ? new Date(a.lastMessage.created_at).getTime() : 0;
            const tB = b.lastMessage ? new Date(b.lastMessage.created_at).getTime() : 0;
            if (tB !== tA) return tB - tA;
            if (b.assessmentId !== a.assessmentId) return b.assessmentId - a.assessmentId;
            return String(a.studentName || '').localeCompare(String(b.studentName || ''), 'id');
        });

        const enrichedGroup = groupRooms.map(enrich).sort((a, b) => {
            if (b.unreadCount !== a.unreadCount) return b.unreadCount - a.unreadCount;
            const tA = a.lastMessage ? new Date(a.lastMessage.created_at).getTime() : 0;
            const tB = b.lastMessage ? new Date(b.lastMessage.created_at).getTime() : 0;
            if (tB !== tA) return tB - tA;
            if (b.assessmentId !== a.assessmentId) return b.assessmentId - a.assessmentId;
            return String(a.groupName || '').localeCompare(String(b.groupName || ''), 'id', { numeric: true });
        });

        return { classRooms: enrichedClass, privateRooms: enrichedPrivate, groupRooms: enrichedGroup };
    }

    function getUnreadSummary() {
        const { classRooms, privateRooms, groupRooms } = getAccessibleRooms();
        const classUnread = classRooms.reduce((acc, r) => acc + (r.unreadCount || 0), 0);
        const privateUnread = privateRooms.reduce((acc, r) => acc + (r.unreadCount || 0), 0);
        const groupUnread = groupRooms.reduce((acc, r) => acc + (r.unreadCount || 0), 0);
        const byRoom = new Map();
        const byAssessmentPrivate = new Map();
        const byAssessmentGroup = new Map();

        classRooms.forEach(r => {
            byRoom.set(r.roomKey, r.unreadCount);
        });
        privateRooms.forEach(r => {
            byRoom.set(r.roomKey, r.unreadCount);
            byAssessmentPrivate.set(r.assessmentId, (byAssessmentPrivate.get(r.assessmentId) || 0) + r.unreadCount);
        });
        groupRooms.forEach(r => {
            byRoom.set(r.roomKey, r.unreadCount);
            byAssessmentGroup.set(r.assessmentId, (byAssessmentGroup.get(r.assessmentId) || 0) + r.unreadCount);
        });

        return {
            total: classUnread + privateUnread + groupUnread,
            classUnread,
            privateUnread,
            groupUnread,
            byRoom,
            byAssessmentPrivate,
            byAssessmentGroup
        };
    }

    function notifyUnreadCounters() {
        const summary = getUnreadSummary();

        // Update badge otomatis pada elemen standar Guru & Siswa
        const badgeIds = state.role === 'guru'
            ? ['badge-guru-taskchat', 'badge-guru-taskchat-top', 'mbadge-guru-taskchat']
            : ['badge-stu-taskchat', 'badge-stu-taskchat-top', 'mbadge-stu-taskchat'];

        badgeIds.forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            el.innerText = summary.total > 99 ? '99+' : String(summary.total);
            el.classList.toggle('hidden', summary.total === 0);
        });

        // Update tab badges di dalam modal jika modal sedang terbuka
        const tabClsBadge = document.getElementById('tc-tab-badge-class');
        if (tabClsBadge) {
            tabClsBadge.innerText = summary.classUnread > 99 ? '99+' : String(summary.classUnread);
            tabClsBadge.classList.toggle('hidden', summary.classUnread === 0);
        }
        const tabPrivBadge = document.getElementById('tc-tab-badge-private');
        if (tabPrivBadge) {
            tabPrivBadge.innerText = summary.privateUnread > 99 ? '99+' : String(summary.privateUnread);
            tabPrivBadge.classList.toggle('hidden', summary.privateUnread === 0);
        }
        const tabGrpBadge = document.getElementById('tc-tab-badge-group');
        if (tabGrpBadge) {
            tabGrpBadge.innerText = summary.groupUnread > 99 ? '99+' : String(summary.groupUnread);
            tabGrpBadge.classList.toggle('hidden', summary.groupUnread === 0);
        }

        if (typeof state.onUnreadChange === 'function') {
            try { state.onUnreadChange(summary); } catch {}
        }
    }

    // ==================== FETCH & REALTIME SUBSCRIPTIONS ====================
    async function refreshMessagesSummary() {
        if (!state.classId || !state.userId) {
            state.allMessages = [];
            notifyUnreadCounters();
            return;
        }

        // Sertakan assessment_id = 0 agar pesan Grup Kelas ikut dimuat meski belum ada tugas
        const assIds = [0, ...(state.assessments || []).map(a => Number(a.id)).filter(Boolean)];

        const { data, error } = await db
            .from('task_chat_messages')
            .select('*')
            .eq('class_id', Number(state.classId))
            .in('assessment_id', assIds)
            .order('created_at', { ascending: false })
            .limit(500);

        if (error) {
            if (isTableMissingError(error)) {
                state.tableAvailable = false;
                state.allMessages = [];
            } else {
                console.error('[TaskChat] Error load summary:', error);
            }
        } else {
            state.tableAvailable = true;
            // Filter untuk siswa agar hanya menyimpan pesan dari grup kelas, chat privat miliknya, atau kelompoknya
            if (state.role === 'siswa') {
                const accessible = new Set();
                const { classRooms, privateRooms, groupRooms } = getAccessibleRooms();
                classRooms.forEach(r => accessible.add(r.roomKey));
                privateRooms.forEach(r => accessible.add(r.roomKey));
                groupRooms.forEach(r => accessible.add(r.roomKey));
                state.allMessages = (data || []).filter(m => accessible.has(m.room_key));
            } else {
                state.allMessages = data || [];
            }
        }

        notifyUnreadCounters();
        if (state.isOpen) {
            renderRoomList();
        }
    }

    function setupInboxRealtime() {
        if (!state.tableAvailable || !state.classId || !state.userId || typeof db.channel !== 'function') return;

        const key = `${state.role}-${state.userId}-${state.classId}`;
        if (state.inboxChannel && state.inboxChannelKey === key) return;

        if (state.inboxChannel && typeof db.removeChannel === 'function') {
            db.removeChannel(state.inboxChannel);
            state.inboxChannel = null;
        }

        state.inboxChannelKey = key;
        state.inboxChannel = db
            .channel(`task-chat-inbox-${key}`)
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'task_chat_messages',
                    filter: `class_id=eq.${Number(state.classId)}`
                },
                (payload) => {
                    const row = payload.new;
                    if (!row || !row.room_key) return;

                    // Pastikan pesan relevan dengan grup kelas atau assessment di konteks aktif & hak akses user
                    const { classRooms, privateRooms, groupRooms } = getAccessibleRooms();
                    const matchedRoom =
                        classRooms.find(r => r.roomKey === row.room_key) ||
                        privateRooms.find(r => r.roomKey === row.room_key) ||
                        groupRooms.find(r => r.roomKey === row.room_key);

                    if (!matchedRoom) return;

                    // Idempotent insert ke allMessages
                    if (!state.allMessages.some(m => String(m.id) === String(row.id))) {
                        state.allMessages.unshift(row);
                    }

                    // Jika sedang membuka room ini, tambahkan idempoten ke thread & tandai sudah dibaca
                    if (state.isOpen && state.activeRoomKey === row.room_key) {
                        upsertRoomMessage(row);
                        markRoomAsSeen(row.room_key, row.created_at);
                        renderChatMessages();
                    } else if (!isOwnMessage(row)) {
                        // Toast singkat untuk pesan masuk di luar room aktif
                        const cleanPreview = stripMessageFormatting(row.message).slice(0, 60);
                        const label = matchedRoom.roomType === 'class_group'
                            ? `🏫 [${matchedRoom.groupName}] ${row.sender_name}: ${cleanPreview}`
                            : (row.room_type === 'group_task'
                                ? `👥 [${row.group_name}] ${row.sender_name}: ${cleanPreview}`
                                : `💬 ${row.sender_name}: ${cleanPreview}`);
                        if (typeof showToast === 'function') {
                            showToast(label, 'info');
                        }
                    }

                    notifyUnreadCounters();
                    if (state.isOpen) {
                        renderRoomList();
                    }
                }
            )
            .subscribe((status) => {
                if (status === 'SUBSCRIBED') {
                    // Resync ringkasan jika koneksi baru tersambung / reconnect
                    refreshMessagesSummary();
                }
            });
    }

    function upsertRoomMessage(row) {
        if (!row) return;
        // Hapus pesan optimistic sementara jika cocok (sender sama & isi sama dalam 15 detik terakhir)
        if (!String(row.id).startsWith('temp_')) {
            for (const [k, existing] of state.roomMessagesMap.entries()) {
                if (
                    String(k).startsWith('temp_') &&
                    existing.sender_role === row.sender_role &&
                    Number(existing.sender_id) === Number(row.sender_id) &&
                    existing.message === row.message
                ) {
                    state.roomMessagesMap.delete(k);
                }
            }
        }
        state.roomMessagesMap.set(String(row.id), row);
    }

    async function loadActiveRoomMessages(roomKey) {
        if (!roomKey || !state.tableAvailable) return;
        const { data, error } = await db
            .from('task_chat_messages')
            .select('*')
            .eq('room_key', roomKey)
            .order('created_at', { ascending: true })
            .limit(200);

        if (error) {
            if (isTableMissingError(error)) {
                state.tableAvailable = false;
                renderModalLayout();
            }
            return;
        }

        // Hanya terapkan jika user masih di room yang sama
        if (state.activeRoomKey !== roomKey) return;

        state.roomMessagesMap.clear();
        (data || []).forEach(row => state.roomMessagesMap.set(String(row.id), row));
        markRoomAsSeen(roomKey, data?.length ? data[data.length - 1].created_at : new Date().toISOString());
        renderChatMessages(true);
    }

    function subscribeActiveRoom(roomKey) {
        if (state.roomChannel && state.roomChannelKey === roomKey) return;

        if (state.roomChannel && typeof db.removeChannel === 'function') {
            db.removeChannel(state.roomChannel);
            state.roomChannel = null;
            state.roomChannelKey = '';
            state.onlinePresence = [];
        }

        if (!roomKey || !state.tableAvailable || typeof db.channel !== 'function') return;

        state.roomChannelKey = roomKey;
        const presenceKey = `${state.role}_${state.userId}`;
        const ch = db.channel(`task-chat-room-${roomKey}`, {
            config: { presence: { key: presenceKey } }
        });

        ch.on(
            'postgres_changes',
            {
                event: 'INSERT',
                schema: 'public',
                table: 'task_chat_messages',
                filter: `room_key=eq.${roomKey}`
            },
            (payload) => {
                const row = payload.new;
                if (!row || state.activeRoomKey !== roomKey) return;
                upsertRoomMessage(row);
                if (!state.allMessages.some(m => String(m.id) === String(row.id))) {
                    state.allMessages.unshift(row);
                }
                markRoomAsSeen(roomKey, row.created_at);
                renderChatMessages(true);
                renderRoomList();
            }
        );

        ch.on('presence', { event: 'sync' }, () => {
            const presenceState = ch.presenceState() || {};
            const list = [];
            Object.values(presenceState).forEach(arr => {
                if (Array.isArray(arr) && arr.length > 0) {
                    list.push(arr[0]);
                }
            });
            state.onlinePresence = list;
            renderChatHeader();
        });

        ch.subscribe(async (status) => {
            if (status === 'SUBSCRIBED') {
                try {
                    await ch.track({
                        role: state.role,
                        id: Number(state.userId),
                        name: state.userName,
                        online_at: new Date().toISOString()
                    });
                } catch {}
                // Sinkronisasi ulang riwayat pesan setelah subscribe / reconnect
                await loadActiveRoomMessages(roomKey);
            }
        });

        state.roomChannel = ch;
    }

    function unsubscribeActiveRoom() {
        if (state.roomChannel && typeof db.removeChannel === 'function') {
            db.removeChannel(state.roomChannel);
        }
        state.roomChannel = null;
        state.roomChannelKey = '';
        state.onlinePresence = [];
    }

    // ==================== MODAL DOM & RENDERING ====================
    function ensureModalMounted() {
        if (document.getElementById('modal-task-chat-hub')) return;

        const wrapper = document.createElement('div');
        wrapper.id = 'modal-task-chat-hub';
        wrapper.className = 'hidden fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[105] flex items-center justify-center p-2 sm:p-4';
        wrapper.innerHTML = `
            <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-5xl h-[90vh] sm:h-[85vh] flex flex-col overflow-hidden">
                <!-- HEADER MODAL -->
                <div class="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-gradient-to-r from-blue-600 to-indigo-600 text-white shrink-0">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <div class="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center text-base shrink-0">
                            <i class="fa-solid fa-comments"></i>
                        </div>
                        <div class="min-w-0">
                            <h3 id="tc-modal-title" class="font-extrabold text-sm sm:text-base truncate">💬 Diskusi & Chat Tugas</h3>
                            <p id="tc-modal-subtitle" class="text-[11px] text-blue-100 truncate">Tanya Guru & Group Chat Tugas Kelompok (Real-Time)</p>
                        </div>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <button type="button" id="tc-btn-refresh" title="Segarkan percakapan" class="px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition">
                            <i class="fa-solid fa-rotate"></i>
                        </button>
                        <button type="button" id="tc-btn-close" class="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white font-extrabold flex items-center justify-center transition">✕</button>
                    </div>
                </div>

                <!-- BANNER SETUP SQL JIKA TABEL BELUM ADA -->
                <div id="tc-setup-banner" class="hidden p-4 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 text-xs space-y-2.5 shrink-0"></div>

                <!-- BODY 2 KOLOM -->
                <div class="flex-1 flex min-h-0 overflow-hidden relative">
                    <!-- KOLOM KIRI: DAFTAR ROOM -->
                    <aside id="tc-sidebar-pane" class="w-full md:w-80 lg:w-[340px] border-r border-slate-200 dark:border-slate-800 flex flex-col bg-slate-50/70 dark:bg-slate-900/80 shrink-0 min-h-0">
                        <!-- TAB SWITCH -->
                        <div class="p-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2 shrink-0 bg-white dark:bg-slate-900">
                            <div class="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                                <button type="button" id="tc-tab-class" class="px-1.5 py-1.5 rounded-lg text-[11px] font-extrabold flex items-center justify-center gap-1 transition">
                                    <span>🏫 Kelas</span>
                                    <span id="tc-tab-badge-class" class="hidden px-1.5 py-0.5 rounded-full text-[9px] font-black bg-emerald-600 text-white leading-none">0</span>
                                </button>
                                <button type="button" id="tc-tab-private" class="px-1.5 py-1.5 rounded-lg text-[11px] font-extrabold flex items-center justify-center gap-1 transition">
                                    <span>🙋 Tanya</span>
                                    <span id="tc-tab-badge-private" class="hidden px-1.5 py-0.5 rounded-full text-[9px] font-black bg-rose-500 text-white leading-none">0</span>
                                </button>
                                <button type="button" id="tc-tab-group" class="px-1.5 py-1.5 rounded-lg text-[11px] font-extrabold flex items-center justify-center gap-1 transition">
                                    <span>👥 Kelompok</span>
                                    <span id="tc-tab-badge-group" class="hidden px-1.5 py-0.5 rounded-full text-[9px] font-black bg-indigo-600 text-white leading-none">0</span>
                                </button>
                            </div>
                            <div id="tc-filter-row" class="flex gap-1.5">
                                <select id="tc-filter-ass" class="flex-1 min-w-0 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 rounded-lg px-2 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 outline-none">
                                    <option value="all">Semua Tugas</option>
                                </select>
                                <input type="text" id="tc-search-room" placeholder="Cari..." class="w-24 sm:w-28 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 rounded-lg px-2 py-1.5 text-[11px] outline-none focus:ring-2 focus:ring-blue-500">
                            </div>
                            <div id="tc-action-row" class="flex items-center justify-between gap-2 pt-0.5">
                                <span id="tc-active-count-label" class="text-[10px] font-bold text-slate-400">Menampilkan chat aktif</span>
                                <button type="button" id="tc-btn-toggle-new" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-extrabold shadow-xs transition">
                                    <i class="fa-solid fa-plus text-[10px]"></i>
                                    <span>Chat Baru</span>
                                </button>
                            </div>
                            <!-- PICKER MULAI CHAT BARU (INLINE) -->
                            <div id="tc-new-chat-panel" class="hidden p-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 space-y-2 text-[11px]"></div>
                        </div>

                        <!-- LIST ROOM (HANYA CHAT YANG ADA ISINYA) -->
                        <div id="tc-room-list" class="flex-1 overflow-y-auto p-2 space-y-1.5 min-h-0"></div>
                    </aside>

                    <!-- KOLOM KANAN: AREA CHAT AKTIF -->
                    <section id="tc-chat-pane" class="hidden md:flex flex-1 flex-col bg-white dark:bg-slate-950 min-w-0 min-h-0 relative">
                        <!-- DROP OVERLAY DRAG & DROP FILE -->
                        <div id="tc-drop-overlay" class="hidden absolute inset-2 z-30 rounded-2xl border-2 border-dashed border-emerald-500 bg-emerald-50/90 dark:bg-emerald-950/90 backdrop-blur-xs flex flex-col items-center justify-center text-center gap-2 pointer-events-none">
                            <div class="w-14 h-14 rounded-2xl bg-emerald-600 text-white flex items-center justify-center text-2xl shadow-lg">
                                <i class="fa-solid fa-cloud-arrow-up"></i>
                            </div>
                            <p class="font-extrabold text-sm text-emerald-900 dark:text-emerald-100">Lepaskan file di sini untuk melampirkan</p>
                            <p class="text-[11px] text-emerald-700 dark:text-emerald-300">Mendukung Foto, PDF, Excel, Word, PowerPoint, ZIP</p>
                        </div>

                        <!-- HEADER ROOM AKTIF -->
                        <div id="tc-chat-header" class="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0"></div>

                        <!-- STREAM PESAN (GAYA WHATSAPP) -->
                        <div id="tc-messages-stream" class="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2 bg-[#efeae2]/70 dark:bg-slate-950 min-h-0"></div>

                        <!-- COMPOSER ALA WHATSAPP (EMOJI + PESAN + UPLOAD FILE/FOTO/DOKUMEN + KIRIM) -->
                        <form id="tc-send-form" class="border-t border-slate-200 dark:border-slate-800 bg-slate-100/95 dark:bg-slate-900 shrink-0 relative">
                            <!-- INPUT FILE TERSEMBUNYI -->
                            <input type="file" id="tc-input-gallery" accept="image/*" multiple class="hidden">
                            <input type="file" id="tc-input-camera" accept="image/*" capture="environment" class="hidden">
                            <input type="file" id="tc-input-document" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.rar,.7z,application/*,text/*" multiple class="hidden">

                            <!-- BAR BALAS PESAN (REPLY QUOTE) -->
                            <div id="tc-reply-bar" class="hidden px-3.5 py-2 bg-white dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-[11px]">
                                <div class="min-w-0 border-l-3 border-emerald-500 pl-2.5">
                                    <div id="tc-reply-sender" class="font-extrabold text-emerald-700 dark:text-emerald-400 truncate">Membalas</div>
                                    <div id="tc-reply-snippet" class="text-slate-600 dark:text-slate-300 truncate"></div>
                                </div>
                                <button type="button" id="tc-btn-cancel-reply" class="w-6 h-6 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-white flex items-center justify-center shrink-0">✕</button>
                            </div>

                            <!-- TRAY PRATINJAU LAMPIRAN SEBELUM DIKIRIM -->
                            <div id="tc-attach-tray" class="hidden px-3 py-2.5 bg-white dark:bg-slate-800/95 border-b border-slate-200 dark:border-slate-700 space-y-2">
                                <div class="flex items-center justify-between gap-2">
                                    <span id="tc-attach-tray-title" class="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">📎 Lampiran siap dikirim</span>
                                    <button type="button" id="tc-btn-clear-attach" class="text-[10px] font-bold text-rose-500 hover:underline">Hapus semua</button>
                                </div>
                                <div id="tc-attach-tray-list" class="flex items-center gap-2 overflow-x-auto pb-0.5"></div>
                                <div id="tc-upload-progress-wrap" class="hidden space-y-1">
                                    <div class="flex items-center justify-between text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                        <span id="tc-upload-status-text" class="truncate">Mengunggah lampiran...</span>
                                        <span id="tc-upload-pct-text">0%</span>
                                    </div>
                                    <div class="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                                        <div id="tc-upload-progress-bar" class="h-full bg-emerald-500 rounded-full transition-all duration-150" style="width: 0%"></div>
                                    </div>
                                </div>
                            </div>

                            <!-- BAR TAMBAH TAUTAN CEPAT -->
                            <div id="tc-link-bar" class="hidden px-3 py-2.5 bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center gap-2 text-xs">
                                <input type="url" id="tc-link-url" placeholder="https://contoh.com/materi" class="flex-1 min-w-[160px] border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 rounded-xl px-3 py-1.5 text-xs outline-none focus:ring-2 focus:ring-emerald-500">
                                <input type="text" id="tc-link-label" placeholder="Judul tautan (opsional)" class="flex-1 min-w-[120px] border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 rounded-xl px-3 py-1.5 text-xs outline-none focus:ring-2 focus:ring-emerald-500">
                                <button type="button" id="tc-btn-confirm-link" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold">Lampirkan</button>
                                <button type="button" id="tc-btn-cancel-link" class="px-2.5 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold">Batal</button>
                            </div>

                            <!-- SHEET LAMPIRAN ALA WHATSAPP (GALERI, KAMERA, DOKUMEN, TAUTAN) -->
                            <div id="tc-attach-sheet" class="hidden px-4 py-3.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shadow-lg space-y-3">
                                <div class="grid grid-cols-4 gap-2 sm:gap-3 max-w-md mx-auto">
                                    <button type="button" id="tc-pick-gallery" class="flex flex-col items-center gap-1.5 p-2 rounded-2xl hover:bg-slate-100 dark:hover:bg-slate-800 transition group">
                                        <span class="w-12 h-12 rounded-2xl bg-blue-500/15 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800/80 flex items-center justify-center text-lg group-hover:scale-105 transition">
                                            <i class="fa-regular fa-images"></i>
                                        </span>
                                        <span class="text-[11px] font-bold text-slate-700 dark:text-slate-200">Galeri</span>
                                    </button>
                                    <button type="button" id="tc-pick-camera" class="flex flex-col items-center gap-1.5 p-2 rounded-2xl hover:bg-slate-100 dark:hover:bg-slate-800 transition group">
                                        <span class="w-12 h-12 rounded-2xl bg-rose-500/15 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/80 flex items-center justify-center text-lg group-hover:scale-105 transition">
                                            <i class="fa-solid fa-camera"></i>
                                        </span>
                                        <span class="text-[11px] font-bold text-slate-700 dark:text-slate-200">Kamera</span>
                                    </button>
                                    <button type="button" id="tc-pick-document" class="flex flex-col items-center gap-1.5 p-2 rounded-2xl hover:bg-slate-100 dark:hover:bg-slate-800 transition group">
                                        <span class="w-12 h-12 rounded-2xl bg-indigo-500/15 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/80 flex items-center justify-center text-lg group-hover:scale-105 transition">
                                            <i class="fa-solid fa-file-arrow-up"></i>
                                        </span>
                                        <span class="text-[11px] font-bold text-slate-700 dark:text-slate-200">Dokumen</span>
                                    </button>
                                    <button type="button" id="tc-pick-link" class="flex flex-col items-center gap-1.5 p-2 rounded-2xl hover:bg-slate-100 dark:hover:bg-slate-800 transition group">
                                        <span class="w-12 h-12 rounded-2xl bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/80 flex items-center justify-center text-lg group-hover:scale-105 transition">
                                            <i class="fa-solid fa-link"></i>
                                        </span>
                                        <span class="text-[11px] font-bold text-slate-700 dark:text-slate-200">Tautan</span>
                                    </button>
                                </div>
                                <div id="tc-storage-mode-hint" class="text-center text-[10px] font-semibold text-slate-400 dark:text-slate-500"></div>
                            </div>

                            <!-- POPOVER EMOJI -->
                            <div id="tc-emoji-popover" class="hidden absolute bottom-full left-3 mb-2 p-2 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl z-20 w-64">
                                <div class="flex items-center justify-between px-1 pb-1.5 mb-1 border-b border-slate-100 dark:border-slate-700">
                                    <span class="text-[10px] font-extrabold text-slate-500 dark:text-slate-400">Pilih Emoji</span>
                                    <button type="button" id="tc-btn-close-emoji" class="text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-white px-1">✕</button>
                                </div>
                                <div id="tc-emoji-grid" class="grid grid-cols-7 gap-1"></div>
                            </div>

                            <!-- BAR INPUT KAPSUL ALA WHATSAPP -->
                            <div class="p-2 sm:p-2.5 flex items-end gap-2">
                                <div class="flex-1 flex items-end gap-1 rounded-[24px] bg-white dark:bg-slate-800 border border-slate-300/90 dark:border-slate-700 px-2 py-1 shadow-xs focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20 transition">
                                    <button type="button" id="tc-btn-emoji" title="Emoji" class="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 hover:text-amber-500 flex items-center justify-center text-lg shrink-0 transition">
                                        <i class="fa-regular fa-face-smile"></i>
                                    </button>
                                    <textarea id="tc-message-input" rows="1" maxlength="2000" placeholder="Ketik pesan..." class="flex-1 resize-none max-h-32 bg-transparent py-2 px-1 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 outline-none leading-relaxed"></textarea>
                                    <button type="button" id="tc-btn-attach" title="Lampirkan file, dokumen, atau foto" class="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center justify-center text-base shrink-0 transition">
                                        <i class="fa-solid fa-paperclip"></i>
                                    </button>
                                    <button type="button" id="tc-btn-quick-photo" title="Kirim foto cepat" class="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 flex items-center justify-center text-base shrink-0 transition">
                                        <i class="fa-solid fa-camera"></i>
                                    </button>
                                </div>
                                <button type="submit" id="tc-btn-send" title="Kirim pesan" class="w-11 h-11 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-base shadow-md flex items-center justify-center shrink-0 transition active:scale-95">
                                    <i class="fa-solid fa-paper-plane"></i>
                                </button>
                            </div>
                        </form>
                    </section>
                </div>
            </div>

            <!-- LIGHTBOX PRATINJAU GAMBAR PENUH -->
            <div id="tc-image-lightbox" class="hidden fixed inset-0 z-[120] bg-slate-950/90 backdrop-blur-sm flex flex-col items-center justify-center p-4 gap-3">
                <div class="w-full max-w-4xl flex items-center justify-between gap-3 text-white">
                    <span id="tc-lightbox-title" class="text-xs sm:text-sm font-bold truncate">Pratinjau Gambar</span>
                    <div class="flex items-center gap-2 shrink-0">
                        <a id="tc-lightbox-open" href="#" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-extrabold transition">
                            <i class="fa-solid fa-download mr-1"></i> Buka / Unduh
                        </a>
                        <button type="button" id="tc-lightbox-close" class="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 text-white font-extrabold flex items-center justify-center transition">✕</button>
                    </div>
                </div>
                <img id="tc-lightbox-img" src="" alt="Pratinjau" class="max-w-full max-h-[80vh] rounded-2xl object-contain shadow-2xl border border-white/10">
            </div>
        `;

        document.body.appendChild(wrapper);

        // Isi grid emoji cepat
        const emojiGrid = document.getElementById('tc-emoji-grid');
        if (emojiGrid) {
            emojiGrid.innerHTML = CHAT_QUICK_EMOJIS.map(em => `
                <button type="button" data-tc-emoji="${em}" class="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 text-base flex items-center justify-center transition">${em}</button>
            `).join('');
            emojiGrid.querySelectorAll('[data-tc-emoji]').forEach(btn => {
                btn.addEventListener('click', () => {
                    insertTextAtCursor(btn.getAttribute('data-tc-emoji') || '');
                    state.showEmojiPicker = false;
                    document.getElementById('tc-emoji-popover')?.classList.add('hidden');
                });
            });
        }

        // Bind events sekali saja
        wrapper.addEventListener('click', (ev) => {
            if (ev.target === wrapper) closeHub();
        });
        document.getElementById('tc-btn-close')?.addEventListener('click', closeHub);
        document.getElementById('tc-btn-refresh')?.addEventListener('click', async () => {
            await refreshMessagesSummary();
            if (state.activeRoomKey) await loadActiveRoomMessages(state.activeRoomKey);
            if (typeof showToast === 'function') showToast('🔄 Percakapan disegarkan.', 'info');
        });
        document.getElementById('tc-tab-class')?.addEventListener('click', () => {
            state.activeTab = 'class_group';
            state.mobileView = 'list';
            state.showNewChatPicker = false;
            renderModalLayout();
        });
        document.getElementById('tc-tab-private')?.addEventListener('click', () => {
            state.activeTab = 'private_task';
            state.mobileView = 'list';
            state.showNewChatPicker = false;
            renderModalLayout();
        });
        document.getElementById('tc-tab-group')?.addEventListener('click', () => {
            state.activeTab = 'group_task';
            state.mobileView = 'list';
            state.showNewChatPicker = false;
            renderModalLayout();
        });
        document.getElementById('tc-filter-ass')?.addEventListener('change', (e) => {
            state.filterAssessmentId = e.target.value || 'all';
            renderRoomList();
        });
        document.getElementById('tc-search-room')?.addEventListener('input', (e) => {
            state.searchQuery = (e.target.value || '').trim().toLowerCase();
            renderRoomList();
        });
        document.getElementById('tc-btn-toggle-new')?.addEventListener('click', () => {
            state.showNewChatPicker = !state.showNewChatPicker;
            renderNewChatPicker();
        });
        document.getElementById('tc-btn-cancel-reply')?.addEventListener('click', () => {
            state.replyTarget = null;
            renderReplyBar();
        });
        document.getElementById('tc-btn-emoji')?.addEventListener('click', () => {
            state.showEmojiPicker = !state.showEmojiPicker;
            if (state.showEmojiPicker) {
                state.showAttachSheet = false;
                renderAttachSheet();
            }
            document.getElementById('tc-emoji-popover')?.classList.toggle('hidden', !state.showEmojiPicker);
        });
        document.getElementById('tc-btn-close-emoji')?.addEventListener('click', () => {
            state.showEmojiPicker = false;
            document.getElementById('tc-emoji-popover')?.classList.add('hidden');
        });

        // Tombol Lampiran ala WhatsApp
        document.getElementById('tc-btn-attach')?.addEventListener('click', () => {
            state.showAttachSheet = !state.showAttachSheet;
            if (state.showAttachSheet) {
                state.showEmojiPicker = false;
                document.getElementById('tc-emoji-popover')?.classList.add('hidden');
            }
            renderAttachSheet();
        });
        document.getElementById('tc-btn-quick-photo')?.addEventListener('click', () => {
            state.showAttachSheet = false;
            renderAttachSheet();
            const inp = document.getElementById('tc-input-gallery');
            if (inp) { inp.value = ''; inp.click(); }
        });
        document.getElementById('tc-pick-gallery')?.addEventListener('click', () => {
            state.showAttachSheet = false;
            renderAttachSheet();
            const inp = document.getElementById('tc-input-gallery');
            if (inp) { inp.value = ''; inp.click(); }
        });
        document.getElementById('tc-pick-camera')?.addEventListener('click', () => {
            state.showAttachSheet = false;
            renderAttachSheet();
            const inp = document.getElementById('tc-input-camera');
            if (inp) { inp.value = ''; inp.click(); }
        });
        document.getElementById('tc-pick-document')?.addEventListener('click', () => {
            state.showAttachSheet = false;
            renderAttachSheet();
            const inp = document.getElementById('tc-input-document');
            if (inp) { inp.value = ''; inp.click(); }
        });
        document.getElementById('tc-pick-link')?.addEventListener('click', () => {
            state.showAttachSheet = false;
            state.showLinkBar = true;
            renderAttachSheet();
            document.getElementById('tc-link-bar')?.classList.remove('hidden');
            const urlInp = document.getElementById('tc-link-url');
            if (urlInp) { urlInp.value = 'https://'; setTimeout(() => urlInp.focus(), 20); }
        });
        document.getElementById('tc-btn-cancel-link')?.addEventListener('click', () => {
            state.showLinkBar = false;
            document.getElementById('tc-link-bar')?.classList.add('hidden');
        });
        document.getElementById('tc-btn-confirm-link')?.addEventListener('click', () => {
            const url = String(document.getElementById('tc-link-url')?.value || '').trim();
            const label = String(document.getElementById('tc-link-label')?.value || '').trim();
            if (!/^https?:\/\/.+/i.test(url)) {
                if (typeof showToast === 'function') showToast('Masukkan tautan yang diawali https:// atau http://', 'error');
                return;
            }
            if (state.pendingItems.length >= MAX_PENDING_ATTACHMENTS) {
                if (typeof showToast === 'function') showToast(`Maksimal ${MAX_PENDING_ATTACHMENTS} lampiran per pesan.`, 'info');
                return;
            }
            state.pendingItems.push({
                id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                kind: 'link',
                name: label || url.replace(/^https?:\/\//i, '').slice(0, 60),
                url,
                ext: 'LINK',
                size: 0
            });
            state.showLinkBar = false;
            document.getElementById('tc-link-bar')?.classList.add('hidden');
            if (document.getElementById('tc-link-label')) document.getElementById('tc-link-label').value = '';
            renderAttachTray();
            document.getElementById('tc-message-input')?.focus();
        });

        ['tc-input-gallery', 'tc-input-camera', 'tc-input-document'].forEach(id => {
            document.getElementById(id)?.addEventListener('change', (ev) => {
                const picked = [...(ev.target.files || [])];
                if (picked.length) stageSelectedFiles(picked);
                ev.target.value = '';
            });
        });

        document.getElementById('tc-btn-clear-attach')?.addEventListener('click', clearPendingAttachments);

        // Lightbox close
        const lightbox = document.getElementById('tc-image-lightbox');
        document.getElementById('tc-lightbox-close')?.addEventListener('click', closeImageLightbox);
        lightbox?.addEventListener('click', (ev) => {
            if (ev.target === lightbox) closeImageLightbox();
        });

        // Drag & drop file langsung ke area chat
        const chatPane = document.getElementById('tc-chat-pane');
        const dropOverlay = document.getElementById('tc-drop-overlay');
        let dragDepth = 0;
        chatPane?.addEventListener('dragenter', (ev) => {
            if (!state.activeRoomMeta || !ev.dataTransfer?.types?.includes('Files')) return;
            ev.preventDefault();
            dragDepth += 1;
            dropOverlay?.classList.remove('hidden');
        });
        chatPane?.addEventListener('dragover', (ev) => {
            if (!state.activeRoomMeta || !ev.dataTransfer?.types?.includes('Files')) return;
            ev.preventDefault();
        });
        chatPane?.addEventListener('dragleave', () => {
            dragDepth = Math.max(0, dragDepth - 1);
            if (dragDepth === 0) dropOverlay?.classList.add('hidden');
        });
        chatPane?.addEventListener('drop', (ev) => {
            ev.preventDefault();
            dragDepth = 0;
            dropOverlay?.classList.add('hidden');
            if (!state.activeRoomMeta) return;
            const dropped = [...(ev.dataTransfer?.files || [])];
            if (dropped.length) stageSelectedFiles(dropped);
        });

        const msgInput = document.getElementById('tc-message-input');
        msgInput?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                document.getElementById('tc-send-form')?.requestSubmit();
            }
        });
        msgInput?.addEventListener('input', () => {
            msgInput.style.height = 'auto';
            msgInput.style.height = Math.min(msgInput.scrollHeight, 128) + 'px';
        });
        // Paste gambar langsung dari clipboard (Ctrl+V screenshot)
        msgInput?.addEventListener('paste', (ev) => {
            const items = [...(ev.clipboardData?.items || [])];
            const imageFiles = items
                .filter(it => it.kind === 'file' && it.type.startsWith('image/'))
                .map(it => it.getAsFile())
                .filter(Boolean);
            if (imageFiles.length) {
                ev.preventDefault();
                stageSelectedFiles(imageFiles);
            }
        });

        document.getElementById('tc-send-form')?.addEventListener('submit', handleSendMessage);

        document.addEventListener('keydown', (ev) => {
            if (ev.key === 'Escape' && state.isOpen) {
                const lb = document.getElementById('tc-image-lightbox');
                if (lb && !lb.classList.contains('hidden')) {
                    closeImageLightbox();
                } else if (state.showAttachSheet) {
                    state.showAttachSheet = false;
                    renderAttachSheet();
                } else if (state.showEmojiPicker) {
                    state.showEmojiPicker = false;
                    document.getElementById('tc-emoji-popover')?.classList.add('hidden');
                } else {
                    closeHub();
                }
            }
        });
    }

    function openImageLightbox(url, title = 'Gambar') {
        const lb = document.getElementById('tc-image-lightbox');
        const img = document.getElementById('tc-lightbox-img');
        const titleEl = document.getElementById('tc-lightbox-title');
        const openEl = document.getElementById('tc-lightbox-open');
        if (!lb || !img || !isSafeAttachmentUrl(url)) return;
        img.src = url;
        if (titleEl) titleEl.innerText = title || 'Gambar';
        if (openEl) {
            openEl.href = url;
            if (url.startsWith('data:')) {
                openEl.setAttribute('download', title || 'gambar.jpg');
                openEl.removeAttribute('target');
            } else {
                openEl.removeAttribute('download');
                openEl.setAttribute('target', '_blank');
            }
        }
        lb.classList.remove('hidden');
    }

    function closeImageLightbox() {
        const lb = document.getElementById('tc-image-lightbox');
        const img = document.getElementById('tc-lightbox-img');
        if (lb) lb.classList.add('hidden');
        if (img) img.src = '';
    }

    function stageSelectedFiles(files) {
        const hasDrive = Boolean(resolveDriveTeacherId());
        let added = 0;

        for (const file of files) {
            if (state.pendingItems.length >= MAX_PENDING_ATTACHMENTS) {
                if (typeof showToast === 'function') {
                    showToast(`Maksimal ${MAX_PENDING_ATTACHMENTS} lampiran dalam sekali kirim.`, 'info');
                }
                break;
            }
            const isImg = String(file.type || '').startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(file.name);
            if (hasDrive && file.size > MAX_DRIVE_FILE_BYTES) {
                if (typeof showToast === 'function') {
                    showToast(`"${file.name}" melebihi batas 25 MB.`, 'error');
                }
                continue;
            }
            if (!hasDrive && !isImg && file.size > MAX_INLINE_DOC_BYTES) {
                if (typeof showToast === 'function') {
                    showToast(`"${file.name}" (${formatFileSize(file.size)}) > 450 KB. Hubungkan Google Drive di Pengaturan untuk mengirim dokumen besar.`, 'error');
                }
                continue;
            }

            const previewUrl = isImg ? URL.createObjectURL(file) : '';
            state.pendingItems.push({
                id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                kind: isImg ? 'image' : 'file',
                file,
                previewUrl,
                name: file.name || (isImg ? 'foto.jpg' : 'dokumen'),
                size: file.size || 0,
                ext: getFileExtension(file.name),
                mime: file.type || 'application/octet-stream'
            });
            added += 1;
        }

        if (added > 0) {
            renderAttachTray();
            document.getElementById('tc-message-input')?.focus();
        }
    }

    function clearPendingAttachments() {
        state.pendingItems.forEach(item => {
            if (item.previewUrl && item.previewUrl.startsWith('blob:')) {
                try { URL.revokeObjectURL(item.previewUrl); } catch {}
            }
        });
        state.pendingItems = [];
        renderAttachTray();
    }

    function removePendingAttachment(attId) {
        const idx = state.pendingItems.findIndex(x => x.id === attId);
        if (idx === -1) return;
        const [removed] = state.pendingItems.splice(idx, 1);
        if (removed?.previewUrl && removed.previewUrl.startsWith('blob:')) {
            try { URL.revokeObjectURL(removed.previewUrl); } catch {}
        }
        renderAttachTray();
    }

    function renderAttachSheet() {
        const sheet = document.getElementById('tc-attach-sheet');
        const btn = document.getElementById('tc-btn-attach');
        const hint = document.getElementById('tc-storage-mode-hint');
        if (!sheet) return;

        sheet.classList.toggle('hidden', !state.showAttachSheet);
        if (btn) {
            btn.classList.toggle('text-emerald-600', state.showAttachSheet);
            btn.classList.toggle('bg-emerald-50', state.showAttachSheet);
            btn.classList.toggle('dark:bg-emerald-950/60', state.showAttachSheet);
        }
        if (hint && state.showAttachSheet) {
            const hasDrive = Boolean(resolveDriveTeacherId());
            hint.innerText = hasDrive
                ? '☁️ Penyimpanan Google Drive aktif — mendukung Foto, PDF, Excel, Word, PPT, ZIP hingga 25 MB/file'
                : '⚡ Mode Cepat aktif — foto otomatis dikompres & dokumen maks. 450 KB (hubungkan Google Drive untuk file besar)';
        }
    }

    function renderAttachTray() {
        const tray = document.getElementById('tc-attach-tray');
        const listEl = document.getElementById('tc-attach-tray-list');
        const titleEl = document.getElementById('tc-attach-tray-title');
        if (!tray || !listEl) return;

        if (!state.pendingItems.length) {
            tray.classList.add('hidden');
            listEl.innerHTML = '';
            return;
        }

        tray.classList.remove('hidden');
        if (titleEl) {
            titleEl.innerText = `📎 ${state.pendingItems.length} lampiran siap dikirim`;
        }

        listEl.innerHTML = state.pendingItems.map(item => {
            if (item.kind === 'image') {
                return `
                    <div class="relative shrink-0 w-20 group">
                        <img src="${escapeHtml(item.previewUrl)}" alt="${escapeHtml(item.name)}" class="w-20 h-16 object-cover rounded-xl border border-slate-200 dark:border-slate-700 shadow-xs">
                        <button type="button" data-tc-remove-att="${escapeHtml(item.id)}" class="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-slate-900/85 hover:bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shadow">✕</button>
                        <div class="text-[9px] text-slate-500 dark:text-slate-400 truncate mt-0.5">${escapeHtml(item.name)}</div>
                    </div>
                `;
            }
            if (item.kind === 'link') {
                return `
                    <div class="relative shrink-0 max-w-[200px] flex items-center gap-2 px-2.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
                        <div class="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center text-xs shrink-0"><i class="fa-solid fa-link"></i></div>
                        <div class="min-w-0 pr-3">
                            <div class="text-[11px] font-extrabold text-slate-800 dark:text-slate-100 truncate">${escapeHtml(item.name)}</div>
                            <div class="text-[9px] text-emerald-700 dark:text-emerald-300 truncate">${escapeHtml(item.url)}</div>
                        </div>
                        <button type="button" data-tc-remove-att="${escapeHtml(item.id)}" class="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-slate-900/85 hover:bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shadow">✕</button>
                    </div>
                `;
            }
            const meta = getFileVisualMeta(item.name, item.mime);
            return `
                <div class="relative shrink-0 max-w-[210px] flex items-center gap-2 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <div class="w-9 h-9 rounded-lg ${meta.bg} text-white flex items-center justify-center text-[10px] font-black shrink-0">${escapeHtml(meta.badge)}</div>
                    <div class="min-w-0 pr-3">
                        <div class="text-[11px] font-extrabold text-slate-800 dark:text-slate-100 truncate">${escapeHtml(item.name)}</div>
                        <div class="text-[9px] font-semibold text-slate-400">${escapeHtml(formatFileSize(item.size))}${item.size ? ' • ' : ''}${escapeHtml(meta.label)}</div>
                    </div>
                    <button type="button" data-tc-remove-att="${escapeHtml(item.id)}" class="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-slate-900/85 hover:bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shadow">✕</button>
                </div>
            `;
        }).join('');

        listEl.querySelectorAll('[data-tc-remove-att]').forEach(btn => {
            btn.addEventListener('click', () => {
                removePendingAttachment(btn.getAttribute('data-tc-remove-att'));
            });
        });
    }

    function updateUploadProgressUI(statusText, pct, visible = true) {
        const wrap = document.getElementById('tc-upload-progress-wrap');
        const txt = document.getElementById('tc-upload-status-text');
        const pctEl = document.getElementById('tc-upload-pct-text');
        const bar = document.getElementById('tc-upload-progress-bar');
        if (!wrap) return;
        wrap.classList.toggle('hidden', !visible);
        if (txt && statusText !== undefined) txt.innerText = statusText;
        if (pctEl && pct !== undefined) pctEl.innerText = `${Math.min(100, Math.max(0, Math.round(pct)))}%`;
        if (bar && pct !== undefined) bar.style.width = `${Math.min(100, Math.max(0, Math.round(pct)))}%`;
    }

    function insertTextAtCursor(snippet) {
        const inp = document.getElementById('tc-message-input');
        if (!inp) return;
        const start = inp.selectionStart ?? inp.value.length;
        const end = inp.selectionEnd ?? inp.value.length;
        const val = inp.value;
        inp.value = val.slice(0, start) + snippet + val.slice(end);
        const pos = start + snippet.length;
        inp.focus();
        inp.setSelectionRange(pos, pos);
        inp.dispatchEvent(new Event('input'));
    }

    function renderReplyBar() {
        const bar = document.getElementById('tc-reply-bar');
        const senderEl = document.getElementById('tc-reply-sender');
        const snippetEl = document.getElementById('tc-reply-snippet');
        if (!bar) return;

        if (!state.replyTarget) {
            bar.classList.add('hidden');
            return;
        }
        bar.classList.remove('hidden');
        if (senderEl) senderEl.innerText = `↩ Membalas ${state.replyTarget.senderName}`;
        if (snippetEl) snippetEl.innerText = state.replyTarget.snippet;
    }

    function renderNewChatPicker() {
        const panel = document.getElementById('tc-new-chat-panel');
        if (!panel) return;

        if (!state.showNewChatPicker) {
            panel.classList.add('hidden');
            panel.innerHTML = '';
            return;
        }

        const { privateRooms, groupRooms } = getAccessibleRooms();
        const pool = state.activeTab === 'group_task' ? groupRooms : privateRooms;

        if (!pool.length) {
            panel.classList.remove('hidden');
            panel.innerHTML = `
                <div class="flex items-center justify-between gap-2">
                    <span class="font-bold text-slate-600 dark:text-slate-300">Belum ada ${state.activeTab === 'group_task' ? 'grup kelompok' : 'tugas'} tersedia di kelas ini.</span>
                    <button type="button" id="tc-new-close" class="text-slate-400 hover:text-slate-700 font-bold">✕</button>
                </div>
            `;
            document.getElementById('tc-new-close')?.addEventListener('click', () => {
                state.showNewChatPicker = false;
                renderNewChatPicker();
            });
            return;
        }

        panel.classList.remove('hidden');
        const optionsHtml = pool.map(r => {
            const label = r.roomType === 'group_task'
                ? `👥 ${r.groupName} — ${r.assessmentTitle}`
                : (state.role === 'guru'
                    ? `🎓 ${r.studentName} — ${r.assessmentTitle}`
                    : `📝 ${r.assessmentTitle} (${r.mapel})`);
            return `<option value="${escapeHtml(r.roomKey)}">${escapeHtml(label)}</option>`;
        }).join('');

        panel.innerHTML = `
            <div class="flex items-center justify-between gap-2">
                <span class="font-extrabold text-blue-800 dark:text-blue-200">➕ Mulai ${state.activeTab === 'group_task' ? 'Diskusi Kelompok' : 'Chat Tugas Baru'}</span>
                <button type="button" id="tc-new-close" class="text-slate-400 hover:text-slate-700 dark:hover:text-white font-bold">✕</button>
            </div>
            <select id="tc-new-room-select" class="w-full border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 rounded-lg px-2 py-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-100 outline-none">
                ${optionsHtml}
            </select>
            <button type="button" id="tc-new-room-open" class="w-full py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-[11px] shadow-xs transition">
                Buka Ruang Chat →
            </button>
        `;

        document.getElementById('tc-new-close')?.addEventListener('click', () => {
            state.showNewChatPicker = false;
            renderNewChatPicker();
        });
        document.getElementById('tc-new-room-open')?.addEventListener('click', () => {
            const rk = document.getElementById('tc-new-room-select')?.value;
            const target = pool.find(r => r.roomKey === rk);
            if (target) {
                state.showNewChatPicker = false;
                renderNewChatPicker();
                selectRoom(target);
            }
        });
    }

    function renderSetupBanner() {
        const banner = document.getElementById('tc-setup-banner');
        if (!banner) return;
        if (state.tableAvailable) {
            banner.classList.add('hidden');
            banner.innerHTML = '';
            return;
        }

        banner.classList.remove('hidden');
        if (state.role === 'guru') {
            banner.innerHTML = `
                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div class="space-y-1 text-amber-900 dark:text-amber-200">
                        <p class="font-extrabold">⚙️ Tabel <code class="px-1.5 py-0.5 rounded bg-amber-200/70 dark:bg-amber-900/70 font-mono">task_chat_messages</code> belum dibuat di Supabase Anda.</p>
                        <p class="text-[11px] leading-relaxed">Salin script SQL di bawah, lalu buka <b>Supabase Dashboard → SQL Editor → Paste → Run</b>. Setelah itu klik <b>Cek Ulang Koneksi</b> untuk langsung mengaktifkan chat real-time.</p>
                    </div>
                    <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button type="button" id="tc-btn-copy-sql" class="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-[11px] shadow-sm">
                            📋 Salin Script SQL Supabase
                        </button>
                        <button type="button" id="tc-btn-recheck-table" class="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 font-extrabold text-[11px]">
                            🔄 Cek Ulang Koneksi
                        </button>
                    </div>
                </div>
            `;

            document.getElementById('tc-btn-copy-sql')?.addEventListener('click', async () => {
                try {
                    await navigator.clipboard.writeText(TASK_CHAT_SETUP_SQL);
                    if (typeof showToast === 'function') showToast('✅ Script SQL disalin! Tempel & jalankan di Supabase SQL Editor.');
                } catch {
                    if (typeof showToast === 'function') showToast('File SQL juga tersedia di supabase-task-chat.sql.', 'info');
                }
            });

            document.getElementById('tc-btn-recheck-table')?.addEventListener('click', async () => {
                await refreshMessagesSummary();
                if (state.tableAvailable) {
                    setupInboxRealtime();
                    renderModalLayout();
                    if (state.activeRoomKey) {
                        subscribeActiveRoom(state.activeRoomKey);
                        await loadActiveRoomMessages(state.activeRoomKey);
                    }
                    if (typeof showToast === 'function') showToast('✅ Tabel chat terdeteksi! Chat real-time siap digunakan.');
                } else if (typeof showToast === 'function') {
                    showToast('Tabel task_chat_messages masih belum ditemukan di Supabase.', 'error');
                }
            });
        } else {
            banner.innerHTML = `
                <div class="text-amber-900 dark:text-amber-200 flex items-center gap-2">
                    <span class="text-base">⏳</span>
                    <span>Fitur chat tugas sedang menunggu aktivasi tabel database oleh Guru/Admin di Supabase. Silakan coba lagi sebentar lagi.</span>
                </div>
            `;
        }
    }

    function renderAssessmentFilterDropdown() {
        const sel = document.getElementById('tc-filter-ass');
        if (!sel) return;
        const list = state.activeTab === 'group_task'
            ? (state.assessments || []).filter(a => a.tipe_kerja === 'kelompok')
            : (state.assessments || []);

        const prev = state.filterAssessmentId;
        sel.innerHTML = `<option value="all">${state.activeTab === 'group_task' ? 'Semua Tugas Kelompok' : 'Semua Tugas'} (${list.length})</option>` +
            list.map(a => `<option value="${a.id}">${escapeHtml(a.judul)} (${escapeHtml(a.mapel || '-')})</option>`).join('');

        if (prev !== 'all' && list.some(a => String(a.id) === String(prev))) {
            sel.value = String(prev);
        } else {
            state.filterAssessmentId = 'all';
            sel.value = 'all';
        }
    }

    function updateMobilePaneVisibility() {
        const sidePane = document.getElementById('tc-sidebar-pane');
        const chatPane = document.getElementById('tc-chat-pane');
        if (!sidePane || !chatPane) return;

        if (state.mobileView === 'chat' && state.activeRoomKey) {
            sidePane.classList.add('hidden', 'md:flex');
            chatPane.classList.remove('hidden');
            chatPane.classList.add('flex');
        } else {
            sidePane.classList.remove('hidden');
            sidePane.classList.add('flex');
            chatPane.classList.add('hidden', 'md:flex');
        }
    }

    function renderModalLayout() {
        ensureModalMounted();
        renderSetupBanner();

        const tabCls = document.getElementById('tc-tab-class');
        const tabPriv = document.getElementById('tc-tab-private');
        const tabGrp = document.getElementById('tc-tab-group');
        const activeCls = 'px-1.5 py-1.5 rounded-lg text-[11px] font-extrabold flex items-center justify-center gap-1 bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm transition';
        const idleCls = 'px-1.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition';

        if (tabCls) tabCls.className = state.activeTab === 'class_group' ? activeCls : idleCls;
        if (tabPriv) tabPriv.className = state.activeTab === 'private_task' ? activeCls : idleCls;
        if (tabGrp) tabGrp.className = state.activeTab === 'group_task' ? activeCls : idleCls;

        const isClassTab = state.activeTab === 'class_group';
        document.getElementById('tc-filter-row')?.classList.toggle('hidden', isClassTab);
        document.getElementById('tc-btn-toggle-new')?.classList.toggle('hidden', isClassTab);

        const titleEl = document.getElementById('tc-modal-title');
        const subEl = document.getElementById('tc-modal-subtitle');
        if (titleEl) {
            titleEl.innerText = state.role === 'guru'
                ? `💬 Chat Kelas & Tugas${state.className ? ` — ${state.className}` : ''}`
                : `💬 Grup Kelas, Tanya Guru & Kelompok`;
        }
        if (subEl) {
            subEl.innerText = state.role === 'guru'
                ? `Grup kelas, tanya jawab privat, dan diskusi kelompok secara real-time`
                : 'Berbagi info di Grup Kelas, bertanya ke guru, atau diskusi tugas kelompok';
        }

        renderAssessmentFilterDropdown();
        renderNewChatPicker();
        renderRoomList();
        renderChatHeader();
        renderChatMessages();
        renderReplyBar();
        renderAttachSheet();
        renderAttachTray();
        updateMobilePaneVisibility();
        notifyUnreadCounters();
    }

    function renderRoomList() {
        const listEl = document.getElementById('tc-room-list');
        if (!listEl) return;

        const { classRooms, privateRooms, groupRooms } = getAccessibleRooms();
        const isClassTab = state.activeTab === 'class_group';
        const allTabRooms = isClassTab
            ? classRooms
            : (state.activeTab === 'group_task' ? groupRooms : privateRooms);

        // Untuk tab Tanya Guru & Kelompok: hanya tampilkan chat yang sudah ada isinya (atau room draft yang sedang dibuka)
        // Untuk tab Grup Kelas: selalu tampilkan Grup Kelas agar guru & siswa langsung bisa berbagi info
        let rooms = isClassTab
            ? allTabRooms
            : allTabRooms.filter(r => r.messageCount > 0 || r.roomKey === state.activeRoomKey);

        if (!isClassTab && state.filterAssessmentId && state.filterAssessmentId !== 'all') {
            rooms = rooms.filter(r => String(r.assessmentId) === String(state.filterAssessmentId));
        }

        if (!isClassTab && state.searchQuery) {
            const q = state.searchQuery;
            rooms = rooms.filter(r =>
                String(r.assessmentTitle || '').toLowerCase().includes(q) ||
                String(r.studentName || '').toLowerCase().includes(q) ||
                String(r.groupName || '').toLowerCase().includes(q) ||
                String(r.mapel || '').toLowerCase().includes(q) ||
                String(r.teacherName || '').toLowerCase().includes(q) ||
                stripMessageFormatting(r.lastMessage?.message || '').toLowerCase().includes(q)
            );
        }

        const countLabel = document.getElementById('tc-active-count-label');
        if (countLabel) {
            if (isClassTab) {
                const clsRoom = classRooms[0];
                countLabel.innerText = clsRoom
                    ? `Ruang obrolan bersama ${clsRoom.studentCount || 0} siswa & guru`
                    : 'Pilih kelas terlebih dahulu';
            } else {
                const withMsgsCount = allTabRooms.filter(r => r.messageCount > 0).length;
                countLabel.innerText = `${withMsgsCount} percakapan berisi pesan`;
            }
        }

        if (!rooms.length) {
            const hasAnyOption = allTabRooms.length > 0;
            const emptyMsg = state.activeTab === 'group_task'
                ? (hasAnyOption
                    ? 'Belum ada diskusi kelompok yang berisi pesan.'
                    : (state.role === 'siswa'
                        ? 'Belum ada tugas kelompok yang menetapkan kelompok Anda.'
                        : 'Belum ada kelompok terbentuk pada tugas bertipe Kelompok di kelas ini.'))
                : 'Belum ada percakapan tanya tugas yang berisi pesan.';

            listEl.innerHTML = `
                <div class="p-5 text-center space-y-3">
                    <div class="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center text-lg mx-auto">
                        <i class="fa-regular fa-comment-dots"></i>
                    </div>
                    <p class="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">${escapeHtml(emptyMsg)}</p>
                    ${hasAnyOption ? `
                        <button type="button" id="tc-empty-start-new" class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-sm transition">
                            ➕ Mulai Chat Baru
                        </button>
                    ` : ''}
                </div>
            `;
            document.getElementById('tc-empty-start-new')?.addEventListener('click', () => {
                state.showNewChatPicker = true;
                renderNewChatPicker();
            });
            return;
        }

        listEl.innerHTML = rooms.map(r => {
            const isSelected = r.roomKey === state.activeRoomKey;
            const cleanLastMsg = r.lastMessage ? stripMessageFormatting(r.lastMessage.message).slice(0, 56) : '';
            const lastPreview = r.lastMessage
                ? `${r.lastMessage.sender_role === 'guru' ? '👩‍🏫 ' : ''}${escapeHtml(r.lastMessage.sender_name)}: ${escapeHtml(cleanLastMsg)}`
                : (r.roomType === 'class_group'
                    ? '<span class="italic text-emerald-600 dark:text-emerald-400">Klik untuk mulai chat & berbagi info kelas...</span>'
                    : '<span class="italic text-blue-500 dark:text-blue-400">Draft chat baru — ketik pesan pertama...</span>');
            const lastTime = r.lastMessage ? formatShortTime(r.lastMessage.created_at) : '';

            const primaryTitle = r.roomType === 'class_group'
                ? `🏫 ${r.groupName}`
                : (r.roomType === 'group_task'
                    ? `👥 ${r.groupName}`
                    : (state.role === 'guru' ? `🎓 ${r.studentName}` : `📝 ${r.assessmentTitle}`));

            const secondarySub = r.roomType === 'class_group'
                ? `Seluruh Siswa (${r.studentCount || 0}) & Guru Kelas`
                : (r.roomType === 'group_task'
                    ? `${r.assessmentTitle} • ${r.members.length} peserta`
                    : (state.role === 'guru' ? `📝 ${r.assessmentTitle}` : `👩‍🏫 ${r.teacherName} • ${r.mapel}`));

            return `
                <button type="button" data-tc-room-key="${escapeHtml(r.roomKey)}" class="w-full text-left p-2.5 rounded-xl border transition ${
                    isSelected
                        ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-700 shadow-sm'
                        : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-blue-200 dark:hover:border-slate-700'
                }">
                    <div class="flex items-start justify-between gap-2">
                        <div class="min-w-0">
                            <div class="font-extrabold text-xs text-slate-900 dark:text-white truncate">${escapeHtml(primaryTitle)}</div>
                            <div class="text-[10px] font-bold ${r.roomType === 'class_group' ? 'text-emerald-600 dark:text-emerald-400' : 'text-indigo-600 dark:text-indigo-400'} truncate mt-0.5">${escapeHtml(secondarySub)}</div>
                        </div>
                        <div class="flex flex-col items-end gap-1 shrink-0">
                            ${lastTime ? `<span class="text-[9px] font-semibold text-slate-400">${escapeHtml(lastTime)}</span>` : ''}
                            ${r.unreadCount > 0 ? `<span class="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-rose-500 text-white leading-none">${r.unreadCount}</span>` : ''}
                        </div>
                    </div>
                    <p class="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1.5">${lastPreview}</p>
                </button>
            `;
        }).join('');

        listEl.querySelectorAll('[data-tc-room-key]').forEach(btn => {
            btn.addEventListener('click', () => {
                const rk = btn.getAttribute('data-tc-room-key');
                const target = rooms.find(x => x.roomKey === rk);
                if (target) selectRoom(target);
            });
        });
    }

    function renderChatHeader() {
        const headerEl = document.getElementById('tc-chat-header');
        const sendForm = document.getElementById('tc-send-form');
        if (!headerEl) return;

        const room = state.activeRoomMeta;
        if (!room) {
            headerEl.innerHTML = `
                <div class="flex items-center gap-2 text-xs text-slate-400">
                    <i class="fa-regular fa-comment-dots"></i>
                    <span>Pilih Grup Kelas, percakapan tugas, atau grup kelompok di sebelah kiri.</span>
                </div>
            `;
            if (sendForm) sendForm.classList.add('hidden');
            return;
        }

        if (sendForm) sendForm.classList.remove('hidden');

        const onlineKeys = new Set(
            (state.onlinePresence || []).map(p => `${p.role}_${Number(p.id)}`)
        );
        const onlineCount = onlineKeys.size;

        const titleText = room.roomType === 'class_group'
            ? `🏫 ${room.groupName}`
            : (room.roomType === 'group_task'
                ? `👥 ${room.groupName} — ${room.assessmentTitle}`
                : (state.role === 'guru'
                    ? `🎓 ${room.studentName} — ${room.assessmentTitle}`
                    : `🙋 Tanya Guru — ${room.assessmentTitle}`));

        const subText = room.roomType === 'class_group'
            ? `Ruang chat & berbagi informasi untuk seluruh siswa (${room.studentCount || 0}) dan Guru kelas ini`
            : (room.roomType === 'group_task'
                ? `📘 ${room.mapel} • Grup diskusi anggota kelompok & Guru Pengampu`
                : `📘 ${room.mapel} • Percakapan privat antara ${room.studentName} & ${room.teacherName}`);

        let membersChips = '';
        if (room.roomType === 'class_group') {
            const onlineChips = (state.onlinePresence || []).slice(0, 6).map(p => `
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    p.role === 'guru'
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                        : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                }">
                    <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                    ${p.role === 'guru' ? '👩‍🏫 ' : ''}${escapeHtml(p.name)}${p.role === 'guru' ? ' (Guru)' : ''}
                </span>
            `).join('');
            membersChips = `
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                    🎓 ${room.studentCount || 0} Siswa & Guru
                </span>
                ${onlineChips}
            `;
        } else {
            membersChips = (room.members || []).map(m => {
                const isOnline = onlineKeys.has(`${m.role}_${Number(m.id)}`);
                const isGuru = m.role === 'guru';
                return `
                    <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        isGuru
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                    }">
                        <span class="w-1.5 h-1.5 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}"></span>
                        ${isGuru ? '👩‍🏫 ' : ''}${escapeHtml(m.name)}${isGuru ? ' (Guru)' : ''}
                    </span>
                `;
            }).join('');
        }

        headerEl.innerHTML = `
            <div class="space-y-2">
                <div class="flex items-start justify-between gap-2">
                    <div class="flex items-start gap-2 min-w-0">
                        <button type="button" id="tc-btn-mobile-back" class="md:hidden mt-0.5 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-extrabold shrink-0">←</button>
                        <div class="min-w-0">
                            <h4 class="font-extrabold text-xs sm:text-sm text-slate-900 dark:text-white truncate">${escapeHtml(titleText)}</h4>
                            <p class="text-[11px] text-slate-500 dark:text-slate-400 truncate">${escapeHtml(subText)}</p>
                        </div>
                    </div>
                    <span class="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                        <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                        ${onlineCount > 0 ? `${onlineCount} aktif` : 'Real-Time'}
                    </span>
                </div>
                <div class="flex flex-wrap items-center gap-1">
                    ${membersChips}
                </div>
            </div>
        `;

        document.getElementById('tc-btn-mobile-back')?.addEventListener('click', () => {
            state.mobileView = 'list';
            updateMobilePaneVisibility();
        });
    }

    function renderAttachmentCardsHtml(attachments, mine) {
        if (!Array.isArray(attachments) || !attachments.length) return '';

        return `<div class="space-y-1.5">${attachments.map(att => {
            if (!att || !isSafeAttachmentUrl(att.url)) return '';
            const safeUrl = escapeHtml(att.url);
            const safeName = escapeHtml(att.name || 'Lampiran');

            if (att.kind === 'image') {
                const imgSrc = isSafeAttachmentUrl(att.thumbUrl) ? escapeHtml(att.thumbUrl) : safeUrl;
                return `
                    <div class="overflow-hidden rounded-xl border ${mine ? 'border-white/15 bg-black/15' : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900'}">
                        <button type="button" data-tc-lightbox-url="${imgSrc}" data-tc-lightbox-title="${safeName}" class="block w-full text-left group/img relative">
                            <img src="${imgSrc}" alt="${safeName}" loading="lazy" class="max-h-60 w-full object-cover group-hover/img:brightness-95 transition">
                            <div class="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px] ${mine ? 'text-emerald-50/90' : 'text-slate-500 dark:text-slate-400'}">
                                <span class="truncate font-semibold"><i class="fa-regular fa-image mr-1"></i>${safeName}</span>
                                <span class="shrink-0 font-bold opacity-80">Perbesar</span>
                            </div>
                        </button>
                    </div>
                `;
            }

            if (att.kind === 'link') {
                const cardCls = mine
                    ? 'bg-black/15 hover:bg-black/25 border-white/15 text-white'
                    : 'bg-slate-100/90 hover:bg-slate-200/70 dark:bg-slate-900/80 dark:hover:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100';
                return `
                    <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="flex items-center gap-2.5 p-2.5 rounded-xl border transition ${cardCls}">
                        <div class="w-10 h-10 rounded-xl bg-teal-600 text-white flex items-center justify-center text-sm shrink-0 shadow-xs">
                            <i class="fa-solid fa-link"></i>
                        </div>
                        <div class="min-w-0 flex-1">
                            <div class="font-extrabold text-xs leading-snug line-clamp-2 break-all">${safeName}</div>
                            <div class="text-[10px] truncate mt-0.5 ${mine ? 'text-emerald-100/85' : 'text-slate-500 dark:text-slate-400'}">${safeUrl}</div>
                        </div>
                        <i class="fa-solid fa-arrow-up-right-from-square text-xs opacity-75 shrink-0"></i>
                    </a>
                `;
            }

            // Kartu Dokumen ala WhatsApp (PDF merah, XLSX hijau, DOCX biru, PPTX oranye, dll.)
            const meta = getFileVisualMeta(att.name, att.mime);
            const sizeStr = formatFileSize(att.size);
            const subInfo = [sizeStr, meta.label].filter(Boolean).join(' • ');
            const isDataUri = String(att.url).startsWith('data:');
            const cardCls = mine
                ? 'bg-black/20 hover:bg-black/30 border-white/10 text-white'
                : 'bg-slate-100/95 hover:bg-slate-200/80 dark:bg-slate-900/90 dark:hover:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100';

            return `
                <a href="${safeUrl}" ${isDataUri ? `download="${safeName}"` : 'target="_blank" rel="noopener noreferrer"'} class="flex items-center gap-3 p-2.5 rounded-xl border transition ${cardCls}">
                    <div class="w-10 h-11 rounded-lg ${meta.bg} text-white flex flex-col items-center justify-center shrink-0 shadow-xs">
                        <span class="text-[10px] font-black tracking-tight leading-none">${escapeHtml(meta.badge)}</span>
                    </div>
                    <div class="min-w-0 flex-1">
                        <div class="font-bold text-xs leading-snug line-clamp-2 break-words">${safeName}</div>
                        <div class="text-[10px] mt-0.5 ${mine ? 'text-emerald-100/85' : 'text-slate-500 dark:text-slate-400'}">${escapeHtml(subInfo || 'Dokumen')}</div>
                    </div>
                    <span class="w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${mine ? 'bg-white/15 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">
                        <i class="fa-solid ${isDataUri ? 'fa-download' : 'fa-arrow-up-right-from-square'} text-[11px]"></i>
                    </span>
                </a>
            `;
        }).join('')}</div>`;
    }

    function renderChatMessages(scrollToBottom = false) {
        const streamEl = document.getElementById('tc-messages-stream');
        if (!streamEl) return;

        const room = state.activeRoomMeta;
        if (!room) {
            streamEl.innerHTML = `
                <div class="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400 space-y-2">
                    <div class="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-2xl">
                        <i class="fa-regular fa-comments"></i>
                    </div>
                    <p class="font-extrabold text-sm text-slate-700 dark:text-slate-200">Mulai Diskusi Kelas & Tugas</p>
                    <p class="text-xs max-w-sm leading-relaxed">Pilih Grup Kelas, percakapan tugas, atau grup kelompok di daftar sebelah kiri. Anda dapat mengirim teks, foto, dokumen PDF/Excel/Word, dan tautan.</p>
                </div>
            `;
            return;
        }

        const msgs = [...state.roomMessagesMap.values()].sort(
            (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );

        if (!msgs.length) {
            const emptyEmoji = room.roomType === 'class_group' ? '🏫' : (room.roomType === 'group_task' ? '👥' : '🙋');
            const emptyDesc = room.roomType === 'class_group'
                ? 'Kirim pengumuman, file materi, dokumen, atau foto untuk seluruh siswa dan guru di kelas ini.'
                : (room.roomType === 'group_task'
                    ? 'Mulai pembagian tugas kelompok, kirim file pekerjaan, atau ajukan pertanyaan ke guru di sini.'
                    : 'Tanyakan bagian tugas yang belum dipahami atau lampirkan foto/dokumen secara langsung.');
            streamEl.innerHTML = `
                <div class="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400 space-y-1.5">
                    <div class="text-2xl">${emptyEmoji}</div>
                    <p class="font-bold text-xs text-slate-700 dark:text-slate-200">Belum ada pesan di ruang ini.</p>
                    <p class="text-[11px] max-w-xs text-slate-500 dark:text-slate-400">${emptyDesc}</p>
                </div>
            `;
            return;
        }

        let lastDateKey = '';
        const htmlChunks = [];

        msgs.forEach(m => {
            const d = new Date(m.created_at);
            const dateKey = Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
            if (dateKey && dateKey !== lastDateKey) {
                lastDateKey = dateKey;
                htmlChunks.push(`
                    <div class="flex justify-center py-1.5">
                        <span class="px-3 py-1 rounded-full bg-white/90 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 text-[10px] font-extrabold shadow-xs border border-slate-200/70 dark:border-slate-700/70">
                            ${escapeHtml(formatDateDividerLabel(m.created_at))}
                        </span>
                    </div>
                `);
            }

            const mine = isOwnMessage(m);
            const isGuruMsg = m.sender_role === 'guru';
            const isPending = String(m.id).startsWith('temp_');
            const payload = parseChatMessagePayload(m.message);
            const attachmentsHtml = renderAttachmentCardsHtml(payload.attachments, mine);
            const textHtml = payload.text ? formatMessageBody(payload.text, mine) : '';

            const bubbleCls = mine
                ? 'bg-emerald-600 dark:bg-emerald-800 text-white rounded-2xl rounded-tr-xs'
                : (isGuruMsg
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-indigo-200/90 dark:border-indigo-700/70 rounded-2xl rounded-tl-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700/80 rounded-2xl rounded-tl-xs');

            htmlChunks.push(`
                <div class="group flex ${mine ? 'justify-end' : 'justify-start'}">
                    <div class="max-w-[88%] sm:max-w-[74%] space-y-0.5">
                        <div class="flex items-center gap-1.5 px-1 ${mine ? 'justify-end' : 'justify-start'}">
                            ${!mine ? `
                                <span class="text-[10px] font-extrabold ${isGuruMsg ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-300'}">
                                    ${isGuruMsg ? '👩‍🏫 ' : ''}${escapeHtml(m.sender_name || 'Pengguna')}
                                </span>
                                ${isGuruMsg ? '<span class="px-1.5 py-0.2 rounded bg-indigo-100 dark:bg-indigo-900 text-indigo-700 dark:text-indigo-300 text-[9px] font-black uppercase">Guru</span>' : ''}
                            ` : ''}
                            ${!isPending ? `<button type="button" data-tc-reply-id="${escapeHtml(m.id)}" title="Balas pesan ini" class="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 text-[10px] font-bold text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 px-1 transition">↩ Balas</button>` : ''}
                        </div>
                        <div class="px-3 py-2 text-xs sm:text-[13px] leading-relaxed shadow-xs break-words space-y-1.5 ${bubbleCls} ${isPending ? 'opacity-75' : ''}">
                            ${attachmentsHtml}
                            ${textHtml ? `<div class="space-y-0.5">${textHtml}</div>` : ''}
                            <div class="flex items-center justify-end gap-1 pt-0.5 text-[10px] leading-none ${mine ? 'text-emerald-100/90' : 'text-slate-400 dark:text-slate-400'}">
                                <span>${isPending ? 'Mengirim...' : escapeHtml(formatBubbleClock(m.created_at))}</span>
                                ${mine ? (isPending ? '<i class="fa-regular fa-clock text-[9px]"></i>' : '<i class="fa-solid fa-check-double text-[10px] text-sky-200"></i>') : ''}
                            </div>
                        </div>
                    </div>
                </div>
            `);
        });

        streamEl.innerHTML = htmlChunks.join('');

        streamEl.querySelectorAll('[data-tc-reply-id]').forEach(btn => {
            btn.addEventListener('click', () => {
                const mid = btn.getAttribute('data-tc-reply-id');
                const targetMsg = state.roomMessagesMap.get(String(mid));
                if (!targetMsg) return;
                state.replyTarget = {
                    id: targetMsg.id,
                    senderName: targetMsg.sender_name || 'Pengguna',
                    snippet: stripMessageFormatting(targetMsg.message).slice(0, 90)
                };
                renderReplyBar();
                document.getElementById('tc-message-input')?.focus();
            });
        });

        streamEl.querySelectorAll('[data-tc-lightbox-url]').forEach(btn => {
            btn.addEventListener('click', () => {
                openImageLightbox(
                    btn.getAttribute('data-tc-lightbox-url') || '',
                    btn.getAttribute('data-tc-lightbox-title') || 'Gambar'
                );
            });
        });

        if (scrollToBottom) {
            requestAnimationFrame(() => {
                streamEl.scrollTop = streamEl.scrollHeight;
            });
        }
    }

    async function selectRoom(room) {
        if (!room) return;
        state.activeRoomKey = room.roomKey;
        state.activeRoomMeta = room;
        state.activeTab = room.roomType;
        state.mobileView = 'chat';
        state.replyTarget = null;
        state.showEmojiPicker = false;
        state.showAttachSheet = false;
        state.showLinkBar = false;
        document.getElementById('tc-emoji-popover')?.classList.add('hidden');
        document.getElementById('tc-link-bar')?.classList.add('hidden');
        clearPendingAttachments();
        state.roomMessagesMap.clear();

        // Prefill dari cache ringkasan agar instan sambil sinkron penuh dari DB
        (state.allMessages || [])
            .filter(m => m.room_key === room.roomKey)
            .forEach(m => state.roomMessagesMap.set(String(m.id), m));

        markRoomAsSeen(room.roomKey);
        renderModalLayout();
        renderChatMessages(true);

        if (state.tableAvailable) {
            subscribeActiveRoom(room.roomKey);
            await loadActiveRoomMessages(room.roomKey);
        }

        setTimeout(() => {
            document.getElementById('tc-message-input')?.focus();
        }, 60);
    }

    async function handleSendMessage(e) {
        e.preventDefault();
        if (state.isSending || !state.activeRoomMeta) return;

        if (!state.tableAvailable) {
            if (typeof showToast === 'function') {
                showToast('Tabel task_chat_messages belum diaktifkan di Supabase.', 'error');
            }
            return;
        }

        const inp = document.getElementById('tc-message-input');
        const btn = document.getElementById('tc-btn-send');
        const rawText = String(inp?.value || '').trim();
        const pendingCopy = [...state.pendingItems];
        if (!rawText && pendingCopy.length === 0) return;

        const replyPrefix = state.replyTarget
            ? `> *${state.replyTarget.senderName}:* ${state.replyTarget.snippet}\n`
            : '';
        const textWithReply = rawText
            ? `${replyPrefix}${rawText}`
            : (replyPrefix ? replyPrefix.trim() : '');
        const prevReply = state.replyTarget;

        state.isSending = true;
        state.showEmojiPicker = false;
        state.showAttachSheet = false;
        document.getElementById('tc-emoji-popover')?.classList.add('hidden');
        renderAttachSheet();
        if (btn) btn.disabled = true;

        // 1. Unggah seluruh lampiran terlebih dahulu (jika ada)
        let uploadedAttachments = [];
        if (pendingCopy.length > 0) {
            try {
                updateUploadProgressUI('Menyiapkan lampiran...', 5, true);
                for (let i = 0; i < pendingCopy.length; i++) {
                    const res = await uploadPendingAttachment(pendingCopy[i], i, pendingCopy.length);
                    if (res) uploadedAttachments.push(res);
                }
                updateUploadProgressUI('Lampiran siap dikirim...', 100, true);
            } catch (uploadErr) {
                state.isSending = false;
                if (btn) btn.disabled = false;
                updateUploadProgressUI('', 0, false);
                if (typeof showToast === 'function') {
                    showToast('❌ ' + (uploadErr.message || 'Gagal mengunggah lampiran.'), 'error');
                }
                return;
            }
        }

        const serializedMessage = serializeChatMessagePayload(textWithReply, uploadedAttachments);
        const room = state.activeRoomMeta;
        const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const nowIso = new Date().toISOString();

        const dbRoomType = room.roomType === 'private_task' ? 'private_task' : 'group_task';
        const optimisticRow = {
            id: tempId,
            room_key: room.roomKey,
            room_type: dbRoomType,
            class_id: Number(room.classId),
            mapel: room.roomType === 'class_group' ? 'Grup Kelas' : (room.mapel || state.mapel || 'Umum'),
            assessment_id: room.roomType === 'class_group' ? 0 : Number(room.assessmentId),
            student_id: room.roomType === 'private_task' ? Number(room.studentId) : null,
            group_name: room.roomType === 'private_task' ? null : room.groupName,
            sender_role: state.role,
            sender_id: Number(state.userId),
            sender_name: state.userName || (state.role === 'guru' ? 'Guru' : 'Siswa'),
            message: serializedMessage,
            created_at: nowIso
        };

        state.replyTarget = null;
        renderReplyBar();
        updateUploadProgressUI('', 0, false);
        clearPendingAttachments();
        if (inp) {
            inp.value = '';
            inp.style.height = 'auto';
        }

        upsertRoomMessage(optimisticRow);
        renderChatMessages(true);

        const payload = {
            room_key: optimisticRow.room_key,
            room_type: optimisticRow.room_type,
            class_id: optimisticRow.class_id,
            mapel: optimisticRow.mapel,
            assessment_id: optimisticRow.assessment_id,
            student_id: optimisticRow.student_id,
            group_name: optimisticRow.group_name,
            sender_role: optimisticRow.sender_role,
            sender_id: optimisticRow.sender_id,
            sender_name: optimisticRow.sender_name,
            message: optimisticRow.message
        };

        const { data, error } = await db
            .from('task_chat_messages')
            .insert([payload])
            .select('*')
            .single();

        state.isSending = false;
        if (btn) btn.disabled = false;

        if (error) {
            state.roomMessagesMap.delete(tempId);
            if (isTableMissingError(error)) {
                state.tableAvailable = false;
                renderModalLayout();
            }
            if (inp) inp.value = rawText;
            state.replyTarget = prevReply;
            renderReplyBar();
            renderChatMessages(true);
            if (typeof showToast === 'function') {
                showToast('Gagal mengirim pesan: ' + error.message, 'error');
            }
            return;
        }

        if (data) {
            state.roomMessagesMap.delete(tempId);
            upsertRoomMessage(data);
            if (!state.allMessages.some(m => String(m.id) === String(data.id))) {
                state.allMessages.unshift(data);
            }
            markRoomAsSeen(room.roomKey, data.created_at);
            renderChatMessages(true);
            renderRoomList();
        }
    }

    function openHub(options = {}) {
        ensureModalMounted();
        state.isOpen = true;
        if (options.tab === 'class_group' || options.tab === 'group_task' || options.tab === 'private_task') {
            state.activeTab = options.tab;
        }
        if (options.assessmentId !== undefined) {
            state.filterAssessmentId = options.assessmentId ? String(options.assessmentId) : 'all';
        }

        const modal = document.getElementById('modal-task-chat-hub');
        if (modal) modal.classList.remove('hidden');

        // Jika diminta membuka room spesifik (Grup Kelas / Tanya Guru / Chat Kelompok)
        const { classRooms, privateRooms, groupRooms } = getAccessibleRooms();
        let targetRoom = null;

        if (options.roomType === 'class_group') {
            targetRoom = classRooms[0] || null;
        } else if (options.roomType === 'private_task' && options.assessmentId) {
            const stuId = Number(options.studentId || state.userId);
            const rk = buildPrivateRoomKey(options.assessmentId, stuId);
            targetRoom = privateRooms.find(r => r.roomKey === rk) || null;
        } else if (options.roomType === 'group_task' && options.assessmentId && options.groupName) {
            const rk = buildGroupRoomKey(options.assessmentId, options.groupName);
            targetRoom = groupRooms.find(r => r.roomKey === rk) || null;
        } else if (options.roomType === 'group_task' && options.assessmentId) {
            targetRoom = groupRooms.find(r => Number(r.assessmentId) === Number(options.assessmentId)) || null;
        }

        if (targetRoom) {
            selectRoom(targetRoom);
        } else {
            state.mobileView = 'list';
            // Pertahankan room aktif jika masih valid di konteks sekarang, atau buka Grup Kelas otomatis jika di tab Kelas pada layar desktop
            const allRooms = [...classRooms, ...privateRooms, ...groupRooms];
            const stillValid = allRooms.find(r => r.roomKey === state.activeRoomKey);
            if (stillValid) {
                state.activeRoomMeta = stillValid;
            } else if (state.activeTab === 'class_group' && classRooms[0] && window.innerWidth >= 768) {
                selectRoom(classRooms[0]);
                refreshMessagesSummary();
                return;
            } else {
                state.activeRoomKey = null;
                state.activeRoomMeta = null;
                unsubscribeActiveRoom();
            }
            renderModalLayout();
        }

        refreshMessagesSummary();
    }

    function closeHub() {
        state.isOpen = false;
        const modal = document.getElementById('modal-task-chat-hub');
        if (modal) modal.classList.add('hidden');
        unsubscribeActiveRoom();
    }

    async function syncContext(ctx) {
        state.role = ctx.role || state.role;
        state.userId = ctx.userId || null;
        state.userName = ctx.userName || '';
        if (ctx.gdriveEmail !== undefined) {
            state.gdriveEmail = ctx.gdriveEmail || null;
        }
        state.classId = ctx.classId ? Number(ctx.classId) : null;
        state.className = ctx.className || '';
        state.mapel = ctx.mapel || null;
        state.assessments = Array.isArray(ctx.assessments) ? ctx.assessments : [];
        state.students = Array.isArray(ctx.students) ? ctx.students : [];
        state.scores = Array.isArray(ctx.scores) ? ctx.scores : [];
        state.teachers = Array.isArray(ctx.teachers) ? ctx.teachers : [];
        if (typeof ctx.onUnreadChange === 'function') {
            state.onUnreadChange = ctx.onUnreadChange;
        }

        await refreshMessagesSummary();
        setupInboxRealtime();
    }

    function destroy() {
        closeHub();
        if (state.inboxChannel && typeof db.removeChannel === 'function') {
            db.removeChannel(state.inboxChannel);
        }
        state.inboxChannel = null;
        state.inboxChannelKey = '';
        state.allMessages = [];
        state.activeRoomKey = null;
        state.activeRoomMeta = null;
    }

    // Export Global API
    window.TaskChatHub = {
        syncContext,
        openHub,
        closeHub,
        destroy,
        getUnreadSummary,
        buildPrivateRoomKey,
        buildGroupRoomKey,
        buildClassRoomKey,
        openClassGroupChat() {
            openHub({
                tab: 'class_group',
                roomType: 'class_group'
            });
        },
        openStudentAskTeacher(assessmentId) {
            openHub({
                tab: 'private_task',
                roomType: 'private_task',
                assessmentId: Number(assessmentId),
                studentId: Number(state.userId)
            });
        },
        openStudentGroupChat(assessmentId, groupName) {
            openHub({
                tab: 'group_task',
                roomType: 'group_task',
                assessmentId: Number(assessmentId),
                groupName
            });
        },
        openTeacherTaskInbox(assessmentId, tab = 'private_task') {
            openHub({
                tab,
                assessmentId: assessmentId ? Number(assessmentId) : 'all',
                roomType: tab === 'group_task' && assessmentId ? 'group_task' : undefined
            });
        },
        openTeacherStudentChat(assessmentId, studentId) {
            openHub({
                tab: 'private_task',
                roomType: 'private_task',
                assessmentId: Number(assessmentId),
                studentId: Number(studentId)
            });
        }
    };
})();
