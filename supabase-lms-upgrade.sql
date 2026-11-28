-- ============================================================================
-- PANTAU BELAJAR — SKRIP UPGRADE KEAMANAN AUTENTIKASI & KUIS ONLINE (PG/ISIAN/ESAI)
-- 100% Idempoten & Kompatibel Hosting Statis (GitHub Pages) + Supabase
-- Jalankan sekali di Supabase -> SQL Editor -> Run
-- ============================================================================

-- 1. Aktifkan ekstensi enkripsi bcrypt (pgcrypto)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. Pastikan kolom JSONB Kuis Online & status penilaian Draft/Final tersedia pada tabel assessments & scores
ALTER TABLE public.assessments
    ADD COLUMN IF NOT EXISTS quiz_data JSONB;

ALTER TABLE public.assessments
    ADD COLUMN IF NOT EXISTS grading_status TEXT NOT NULL DEFAULT 'draft';

ALTER TABLE public.scores
    ADD COLUMN IF NOT EXISTS quiz_answers JSONB;

-- 3. RPC Verifikasi Login Guru & Admin (dengan migrasi otomatis plaintext -> bcrypt)
CREATE OR REPLACE FUNCTION public.verify_user_login(
    p_username TEXT,
    p_password TEXT
)
RETURNS TABLE (
    id BIGINT,
    nama_lengkap TEXT,
    username TEXT,
    role TEXT,
    gdrive_email TEXT,
    has_gemini_key BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_user RECORD;
    v_matched BOOLEAN := FALSE;
BEGIN
    SELECT u.* INTO v_user
    FROM public.app_users u
    WHERE u.username = trim(p_username)
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    -- Cek hash bcrypt ($2a$, $2b$, $2y$) terlebih dahulu
    IF v_user.password IS NOT NULL AND v_user.password LIKE '$2%' THEN
        v_matched := (v_user.password = crypt(p_password, v_user.password));
    ELSE
        -- Kompatibilitas akun lama (plaintext) -> migrasi otomatis ke bcrypt saat login berhasil
        IF COALESCE(v_user.password, '') = p_password THEN
            v_matched := TRUE;
            UPDATE public.app_users
            SET password = crypt(p_password, gen_salt('bf', 10))
            WHERE public.app_users.id = v_user.id;
        END IF;
    END IF;

    IF NOT v_matched THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        v_user.id::BIGINT,
        v_user.nama_lengkap::TEXT,
        v_user.username::TEXT,
        v_user.role::TEXT,
        v_user.gdrive_email::TEXT,
        (COALESCE(trim(v_user.gemini_api_key), '') <> '')::BOOLEAN;
END;
$$;

-- 4. RPC Verifikasi Login Siswa (dengan migrasi otomatis NISN/plaintext -> bcrypt)
CREATE OR REPLACE FUNCTION public.verify_student_login(
    p_nisn TEXT,
    p_password TEXT
)
RETURNS TABLE (
    id BIGINT,
    class_id BIGINT,
    nisn TEXT,
    nama TEXT,
    nama_kelas TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_stu RECORD;
    v_class_name TEXT;
    v_matched BOOLEAN := FALSE;
    v_effective_plain TEXT;
BEGIN
    SELECT s.* INTO v_stu
    FROM public.students s
    WHERE s.nisn = trim(p_nisn)
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    IF v_stu.password IS NOT NULL AND v_stu.password LIKE '$2%' THEN
        v_matched := (v_stu.password = crypt(p_password, v_stu.password));
    ELSE
        v_effective_plain := CASE
            WHEN v_stu.password IS NOT NULL AND trim(v_stu.password) <> '' THEN v_stu.password
            ELSE v_stu.nisn
        END;

        IF v_effective_plain = p_password THEN
            v_matched := TRUE;
            UPDATE public.students
            SET password = crypt(p_password, gen_salt('bf', 10))
            WHERE public.students.id = v_stu.id;
        END IF;
    END IF;

    IF NOT v_matched THEN
        RETURN;
    END IF;

    SELECT c.nama_kelas INTO v_class_name
    FROM public.classes c
    WHERE c.id = v_stu.class_id
    LIMIT 1;

    RETURN QUERY
    SELECT
        v_stu.id::BIGINT,
        v_stu.class_id::BIGINT,
        v_stu.nisn::TEXT,
        v_stu.nama::TEXT,
        COALESCE(v_class_name, 'Kelas')::TEXT;
END;
$$;

-- 5. RPC Ganti Password Guru & Admin (Hash bcrypt)
CREATE OR REPLACE FUNCTION public.change_user_password(
    p_user_id BIGINT,
    p_old_password TEXT,
    p_new_password TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_user RECORD;
    v_matched BOOLEAN := FALSE;
BEGIN
    IF length(COALESCE(p_new_password, '')) < 4 THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Password baru minimal 4 karakter.');
    END IF;

    SELECT * INTO v_user FROM public.app_users WHERE id = p_user_id LIMIT 1;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Akun tidak ditemukan.');
    END IF;

    IF v_user.password IS NOT NULL AND v_user.password LIKE '$2%' THEN
        v_matched := (v_user.password = crypt(p_old_password, v_user.password));
    ELSE
        v_matched := (COALESCE(v_user.password, '') = p_old_password);
    END IF;

    IF NOT v_matched THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Password lama tidak sesuai!');
    END IF;

    UPDATE public.app_users
    SET password = crypt(p_new_password, gen_salt('bf', 10))
    WHERE id = p_user_id;

    RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- 6. RPC Ganti Password Siswa (Hash bcrypt)
CREATE OR REPLACE FUNCTION public.change_student_password(
    p_student_id BIGINT,
    p_old_password TEXT,
    p_new_password TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_stu RECORD;
    v_matched BOOLEAN := FALSE;
    v_effective_plain TEXT;
BEGIN
    IF length(COALESCE(p_new_password, '')) < 4 THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Password baru minimal 4 karakter.');
    END IF;

    SELECT * INTO v_stu FROM public.students WHERE id = p_student_id LIMIT 1;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Data siswa tidak ditemukan.');
    END IF;

    IF v_stu.password IS NOT NULL AND v_stu.password LIKE '$2%' THEN
        v_matched := (v_stu.password = crypt(p_old_password, v_stu.password));
    ELSE
        v_effective_plain := CASE
            WHEN v_stu.password IS NOT NULL AND trim(v_stu.password) <> '' THEN v_stu.password
            ELSE v_stu.nisn
        END;
        v_matched := (v_effective_plain = p_old_password);
    END IF;

    IF NOT v_matched THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Password lama tidak sesuai!');
    END IF;

    UPDATE public.students
    SET password = crypt(p_new_password, gen_salt('bf', 10))
    WHERE id = p_student_id;

    RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- 7. Izinkan klien web statis memanggil fungsi RPC verifikasi & ubah password
GRANT EXECUTE ON FUNCTION public.verify_user_login(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.verify_student_login(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.change_user_password(BIGINT, TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.change_student_password(BIGINT, TEXT, TEXT) TO anon, authenticated, service_role;
