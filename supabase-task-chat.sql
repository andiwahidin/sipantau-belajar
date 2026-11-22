-- ============================================================================
-- PANTAU BELAJAR — MIGRASI FITUR CHAT TANYA GURU & GROUP CHAT TUGAS KELOMPOK
-- Jalankan script ini 1x di Supabase Dashboard -> SQL Editor -> Run
-- ============================================================================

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

-- Index untuk query room chat, inbox kelas, dan sorting kronologis yang cepat
CREATE INDEX IF NOT EXISTS idx_task_chat_room_created
    ON public.task_chat_messages (room_key, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_task_chat_class_ass
    ON public.task_chat_messages (class_id, assessment_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_task_chat_student
    ON public.task_chat_messages (student_id)
    WHERE student_id IS NOT NULL;

-- Pastikan akses anon/authenticated mengikuti pola tabel PantauBelajar lainnya
ALTER TABLE public.task_chat_messages DISABLE ROW LEVEL SECURITY;
GRANT ALL ON TABLE public.task_chat_messages TO anon, authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE public.task_chat_messages_id_seq TO anon, authenticated, service_role;

-- Aktifkan Supabase Realtime agar pesan masuk langsung tampil real-time tanpa refresh
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'task_chat_messages'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.task_chat_messages;
    END IF;
END $$;
