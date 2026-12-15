// Script สำหรับรันใน GitHub Actions (Node 22+) เพื่อกระตุ้นโปรเจกต์ Supabase ทั้ง Auth, PostgreSQL และ Storage
// ใช้ข้อมูลรูปแบบเดียวกับไฟล์ Export JSON จากหน้าเว็บ SupaPulse โดยเก็บไว้ใน GitHub Secret: SUPABASE_PROJECTS_JSON

const rawJson = process.env.SUPABASE_PROJECTS_JSON?.trim();

if (!rawJson) {
  console.log(
    'ℹ️ ยังไม่ได้ตั้งค่า Secret "SUPABASE_PROJECTS_JSON" ใน GitHub Repository — ข้ามการทำงานรอบนี้'
  );
  console.log(
    'วิธีตั้งค่า: กด Export JSON จากหน้าเว็บ SupaPulse แล้วนำไปใส่ใน Settings > Secrets and variables > Actions > SUPABASE_PROJECTS_JSON'
  );
  process.exit(0);
}

let parsed;
try {
  parsed = JSON.parse(rawJson);
} catch (err) {
  console.error('❌ SUPABASE_PROJECTS_JSON ไม่ใช่ JSON ที่ถูกต้อง:', err.message);
  process.exit(1);
}

const projects = Array.isArray(parsed)
  ? parsed
  : Array.isArray(parsed?.projects)
    ? parsed.projects
    : [];

if (projects.length === 0) {
  console.error('❌ ไม่พบรายการโปรเจกต์ใน SUPABASE_PROJECTS_JSON');
  process.exit(1);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

let hasFailure = false;

for (const project of projects) {
  const name = String(project.name || 'Unnamed Project');
  const supabaseUrl = String(project.supabaseUrl || '').trim().replace(/\/+$/, '');
  const apiKey = String(project.secretKey || project.publishableKey || '').trim();
  const jwksUrl =
    String(project.jwksUrl || '').trim() ||
    (supabaseUrl ? `${supabaseUrl}/auth/v1/.well-known/jwks.json` : '');

  console.log(`\n=== กำลังตรวจสอบ: ${name} ===`);

  // 1. Ping JWKS (Auth Keep-Alive)
  if (!jwksUrl) {
    console.error('  ❌ Auth/JWKS: ไม่มี SUPABASE_JWKS_URL');
    hasFailure = true;
  } else {
    const start = performance.now();
    try {
      const res = await fetchWithTimeout(jwksUrl, { method: 'GET', cache: 'no-store' });
      const latency = Math.round(performance.now() - start);
      if (res.ok) {
        console.log(`  ✅ Auth/JWKS: Online (${latency} ms)`);
      } else {
        console.error(`  ❌ Auth/JWKS: HTTP ${res.status} (${latency} ms)`);
        hasFailure = true;
      }
    } catch (err) {
      console.error(`  ❌ Auth/JWKS Error: ${err.message}`);
      hasFailure = true;
    }
  }

  if (!supabaseUrl || !apiKey) {
    console.error('  ❌ ขาด supabaseUrl หรือ API Key สำหรับเช็ค DB/Storage');
    hasFailure = true;
    continue;
  }

  const headers = {
    apikey: apiKey,
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };

  // 2. Wake PostgreSQL Database via RPC get_db_size_mb()
  try {
    const rpcRes = await fetchWithTimeout(`${supabaseUrl}/rest/v1/rpc/get_db_size_mb`, {
      method: 'POST',
      headers,
      body: '{}',
    });

    if (rpcRes.ok) {
      const dbSize = await rpcRes.json();
      console.log(`  ✅ PostgreSQL RPC (get_db_size_mb): ${dbSize} MB`);
    } else {
      const errText = await rpcRes.text();
      if (errText.includes('PGRST202') || errText.toLowerCase().includes('could not find')) {
        console.warn('  ⚠️ PostgreSQL RPC: ยังไม่ได้ติดตั้งฟังก์ชัน get_db_size_mb()');
      } else {
        console.error(`  ❌ PostgreSQL RPC HTTP ${rpcRes.status}: ${errText}`);
        hasFailure = true;
      }
    }
  } catch (err) {
    console.error(`  ❌ PostgreSQL RPC Error: ${err.message}`);
    hasFailure = true;
  }

  // 3. Check Storage Buckets
  try {
    const storageRes = await fetchWithTimeout(`${supabaseUrl}/storage/v1/bucket`, {
      method: 'GET',
      headers,
    });

    if (storageRes.ok) {
      const buckets = await storageRes.json();
      const count = Array.isArray(buckets) ? buckets.length : 0;
      console.log(`  ✅ Storage API: ปกติ (${count} Buckets)`);
    } else {
      const errText = await storageRes.text();
      console.error(`  ❌ Storage API HTTP ${storageRes.status}: ${errText}`);
      hasFailure = true;
    }
  } catch (err) {
    console.error(`  ❌ Storage API Error: ${err.message}`);
    hasFailure = true;
  }
}

if (hasFailure) {
  console.error('\n❌ พบข้อผิดพลาดในบางโปรเจกต์ กรุณาตรวจสอบ Log ด้านบน');
  process.exit(1);
}

console.log('\n🎉 กระตุ้นและตรวจสอบโปรเจกต์ทั้งหมดสำเร็จ');
