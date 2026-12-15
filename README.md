# SupaPulse — Multi-Project Supabase Monitor & Keep-Alive

แดชบอร์ดสำหรับตรวจสอบสถานะ กระตุ้นโปรเจกต์ (Keep-Alive) และติดตามโควตา Database / Storage ของโปรเจกต์ Supabase หลายโปรเจกต์พร้อมกัน

## ฟีเจอร์หลัก

- **จัดการหลายโปรเจกต์ใน `LocalStorage`**: เพิ่มโปรเจกต์ได้ง่ายด้วยรูปแบบ `.env` (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWKS_URL`) พร้อมกำหนดโควตา Database / Storage และ Export / Import ไฟล์ JSON เพื่อสำรองข้อมูล
- **กระตุ้นครบทั้ง Auth, Database และ Storage**:
  - ยิง `fetch()` ไปยัง `SUPABASE_JWKS_URL` เพื่อเช็ค Auth Service และวัด Latency (ms)
  - เรียก `supabase.rpc('get_db_size_mb')` เพื่อกระตุ้น PostgreSQL จริงและอ่านขนาด Database (MB)
  - อ่านทุก Bucket ผ่าน `supabase.storage.listBuckets()` เพื่อคำนวณพื้นที่ใช้งานรวม (MB)
- **Server Proxy + Static Fallback**: รองรับการทำงานผ่าน Express Server (`/api/check-supabase`) เพื่อหลีกเลี่ยงการบล็อก `sb_secret_...` จากเบราว์เซอร์ และสลับใช้ `SUPABASE_PUBLISHABLE_KEY` อัตโนมัติเมื่อรันบน Static Hosting
- **Auto-Ping Timer & Activity Log**: ตั้งเวลากระตุ้นอัตโนมัติระหว่างเปิดหน้าเว็บ พร้อมบันทึกประวัติการทำงานล่าสุด

---

## 1. ติดตั้งฟังก์ชัน SQL บน Supabase (ทำครั้งเดียวต่อโปรเจกต์)

เข้าไปที่ **Supabase Dashboard → SQL Editor** แล้วรันคำสั่งด้านล่าง เพื่อให้หน้าเว็บ (รวมถึง GitHub Pages) สามารถอ่านขนาด Database และ Storage (Bucket / จำนวนไฟล์ / ขนาด MB) ได้อย่างถูกต้อง:

```sql
-- 1. อ่านขนาด Database (หน่วย MB)
CREATE OR REPLACE FUNCTION public.get_db_size_mb()
RETURNS numeric
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT round((pg_database_size(current_database())::numeric / 1048576.0), 2);
$$;

GRANT EXECUTE ON FUNCTION public.get_db_size_mb() TO anon, authenticated, service_role;

-- 2. อ่านขนาด Storage, จำนวน Bucket และจำนวนไฟล์ (รองรับ GitHub Pages / Static Hosting)
CREATE OR REPLACE FUNCTION public.get_storage_usage()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH bucket_stats AS (
    SELECT
      b.name,
      COALESCE(b.public, false) AS is_public,
      COUNT(o.id) FILTER (
        WHERE o.id IS NOT NULL
          AND COALESCE(o.name, '') <> ''
          AND o.name <> '.emptyFolderPlaceholder'
          AND o.name NOT LIKE '%/.emptyFolderPlaceholder'
          AND o.metadata IS NOT NULL
      )::int AS file_count,
      COALESCE(
        SUM(
          CASE
            WHEN o.id IS NOT NULL
              AND COALESCE(o.name, '') <> ''
              AND o.name <> '.emptyFolderPlaceholder'
              AND o.name NOT LIKE '%/.emptyFolderPlaceholder'
              AND (o.metadata->>'size') ~ '^\d+$'
            THEN (o.metadata->>'size')::bigint
            ELSE 0
          END
        ),
        0
      )::bigint AS size_bytes
    FROM storage.buckets b
    LEFT JOIN storage.objects o ON o.bucket_id = b.id
    GROUP BY b.id, b.name, b.public
  )
  SELECT jsonb_build_object(
    'bucketCount', (SELECT COUNT(*)::int FROM bucket_stats),
    'fileCount', COALESCE((SELECT SUM(file_count)::int FROM bucket_stats), 0),
    'sizeBytes', COALESCE((SELECT SUM(size_bytes)::bigint FROM bucket_stats), 0),
    'buckets', COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'name', name,
            'isPublic', is_public,
            'fileCount', file_count,
            'sizeBytes', size_bytes,
            'sizeMb', ROUND((size_bytes::numeric / 1048576.0), 2)
          )
          ORDER BY name ASC
        )
        FROM bucket_stats
      ),
      '[]'::jsonb
    )
  );
$$;

GRANT EXECUTE ON FUNCTION public.get_storage_usage() TO anon, authenticated, service_role;
```

---

## 2. การรันบนเครื่อง (Local Development)

```bash
npm install
npm run dev
```

เปิดเบราว์เซอร์ไปที่ `http://localhost:3000`

---

## 3. การนำขึ้น GitHub และใช้งาน GitHub Actions

### Push โค้ดขึ้น GitHub

> ⚠️ **คำเตือน:** ห้ามนำไฟล์สำรองข้อมูล `supapulse-projects-*.json` ไป commit ขึ้น Public Repository เพราะมี `SUPABASE_SECRET_KEY` อยู่ (ไฟล์ `.gitignore` ได้ตั้งค่าป้องกันไว้ให้แล้ว)

```bash
git init
git add .
git commit -m "Initial commit: SupaPulse Supabase Monitor"
git branch -M main
git remote add origin https://github.com/<USERNAME>/<REPO_NAME>.git
git push -u origin main
```

### Workflow ที่เตรียมไว้ให้ใน `.github/workflows/`

1. **`ci-deploy.yml` (Build & Deploy GitHub Pages)**
   - ทำงานอัตโนมัติเมื่อ push ไปที่ branch `main` หรือ `master` (หรือกดสั่งรันเองผ่าน `workflow_dispatch`)
   - รัน `npm run lint` และ `npm run build` พร้อมกำหนด `VITE_BASE_PATH` จาก GitHub Pages อัตโนมัติ แล้ว Deploy ขึ้น **GitHub Pages**
   - **วิธีเปิดใช้งานและเข้าถึงหน้า Page:**
     1. ไปที่ GitHub Repository → **Settings → Pages**
     2. ในหัวข้อ **Build and deployment → Source** เลือก **GitHub Actions**
     3. ไปที่แท็บ **Actions → CI & Deploy to GitHub Pages** (หากยังไม่รัน กด **Run workflow**)
     4. เมื่อ deploy สำเร็จ จะได้ลิงก์เข้าใช้งานที่ `https://<USERNAME>.github.io/<REPO_NAME>/` (ดูลิงก์ได้จากหน้า Settings → Pages หรือในขั้นตอน Deploy ของ Action)

2. **`supabase-keepalive.yml` (กระตุ้น Supabase อัตโนมัติ 24 ชม. ทุก 6 ชั่วโมง)**
   - รันสคริปต์ `scripts/keepalive-cron.mjs` บน GitHub Actions เพื่อกระตุ้นทั้ง Auth (JWKS), PostgreSQL (`get_db_size_mb`) และ Storage โดยไม่ต้องเปิดคอมพิวเตอร์ทิ้งไว้
   - **การเปิดใช้งาน:**
     1. กด **Export JSON** จากแถบเมนูในหน้าเว็บ SupaPulse
     2. คัดลอกเนื้อหา JSON ทั้งหมด
     3. ไปที่ GitHub Repository → **Settings → Secrets and variables → Actions → New repository secret**
     4. ตั้งชื่อ Secret ว่า `SUPABASE_PROJECTS_JSON` แล้ววาง JSON ลงไป
     5. สามารถทดสอบกดรันได้ทันทีที่แท็บ **Actions → Supabase 24/7 Keep-Alive → Run workflow**
