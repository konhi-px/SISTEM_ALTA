<!-- ====================================================================== -->
<!-- KODE CLIENT 3-LAPIS UNTUK admin.html (SUDAH PAKAI URL WORKER ASLI)     -->
<!-- ====================================================================== -->
<div id="alta3faBox" style="max-width:420px;margin:20px auto;padding:18px;border:1px solid #f5c54255;border-radius:12px;background:#161008;color:#f3ecd8;font-family:sans-serif;">
  <h3 style="margin:0 0 12px;color:#f5c542;">🔐 Login Admin 3 Lapis</h3>

  <label style="display:block;font-size:13px;margin-bottom:4px;">1. Kode Kunci (Master Key)</label>
  <input id="alta3faKey" type="password" placeholder="Masukkan Kode Kunci"
    style="width:100%;padding:10px;margin-bottom:10px;border-radius:8px;border:1px solid #444;background:#090704;color:#fff;box-sizing:border-box;" />

  <label style="display:block;font-size:13px;margin-bottom:4px;">2. File Kunci (.alta-key / .json)</label>
  <input id="alta3faFile" type="file" accept=".alta-key,.json,.txt"
    style="width:100%;padding:8px;margin-bottom:10px;border-radius:8px;border:1px solid #444;background:#090704;color:#fff;box-sizing:border-box;" />

  <label style="display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:12px;">
    <input id="alta3faRemember" type="checkbox" checked /> Ingat login 30 hari (tanpa salin kunci lagi)
  </label>

  <button type="button" onclick="alta3faLogin()"
    style="width:100%;padding:12px;border:none;border-radius:8px;background:#f5c542;color:#090704;font-weight:bold;cursor:pointer;margin-bottom:8px;">
    👆 Verifikasi Sidik Jari & Masuk
  </button>

  <button type="button" onclick="alta3faSetup()"
    style="width:100%;padding:9px;border:1px solid #22d3ee;border-radius:8px;background:transparent;color:#22d3ee;font-size:12px;cursor:pointer;">
    ⚙️ Daftar Sidik Jari + Unduh File Kunci Baru
  </button>

  <div id="alta3faMsg" style="margin-top:10px;font-size:13px;color:#22d3ee;"></div>
</div>

<script>
const ALTA_WORKER_URL = 'https://alta-social-backend.opguwehmc.workers.dev';
const ALTA_TOKEN_KEY = 'alta_admin_master_token';
const ALTA_FP_CRED_KEY = 'alta_admin_fp_cred_id';

function b64urlEncode(buf) {
  return btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomBytes(len = 32) {
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return arr;
}

async function altaAdminFetch(path, options = {}) {
  const token = localStorage.getItem(ALTA_TOKEN_KEY) || '';
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers['X-Alta-Master-Token'] = token;
  const res = await fetch(`${ALTA_WORKER_URL}${path}`, {
    ...options,
    headers,
    credentials: 'include'
  });
  return res.json();
}

// Auto-cek saat halaman dibuka: kalau sesi 30 hari masih aktif, langsung masuk
async function altaAutoCheckSession() {
  const st = await altaAdminFetch('/admin/master/3fa/status', { method: 'GET' });
  if (st.ok && st.sessionValid) {
    document.getElementById('alta3faMsg').textContent = '✅ Sesi aktif! Login otomatis berhasil.';
    return true;
  }
  return false;
}

// Daftar Sidik Jari HP (WebAuthn) + buat & unduh file kunci (.alta-key)
async function alta3faSetup() {
  const msg = document.getElementById('alta3faMsg');
  try {
    if (!window.PublicKeyCredential) {
      msg.textContent = 'Browser ini tidak mendukung Sidik Jari WebAuthn.';
      return;
    }
    msg.textContent = 'Tempelkan sidik jari untuk mendaftarkan perangkat...';
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: randomBytes(32),
        rp: { name: 'SISTEM_ALTA Admin' },
        user: { id: randomBytes(16), name: 'ALTA-ADMIN', displayName: 'Admin ALTA' },
        pubKeyCredParams: [{ alg: -7, type: 'public-key' }, { alg: -257, type: 'public-key' }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
        timeout: 60000
      }
    });

    const fingerprintId = b64urlEncode(cred.rawId);
    const keyFileSecret = b64urlEncode(randomBytes(32));

    const res = await altaAdminFetch('/admin/master/3fa/setup', {
      method: 'POST',
      body: JSON.stringify({ keyFileSecret, fingerprintId })
    });

    if (!res.ok) {
      msg.textContent = 'Gagal setup: ' + (res.error || 'Unknown error');
      return;
    }

    localStorage.setItem(ALTA_FP_CRED_KEY, fingerprintId);

    // Unduh file kunci otomatis
    const fileData = JSON.stringify({ format: 'ALTA_ADMIN_KEY_FILE_V1', secret: keyFileSecret }, null, 2);
    const blob = new Blob([fileData], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ALTA_MASTER_FILE.alta-key';
    a.click();

    msg.textContent = '✅ Setup 3 Lapis selesai! File kunci sudah diunduh — simpan baik-baik.';
  } catch (err) {
    msg.textContent = 'Gagal daftar sidik jari: ' + (err.message || err);
  }
}

// Login 3 Lapis: Kode Kunci + File Kunci + Sidik Jari
async function alta3faLogin() {
  const msg = document.getElementById('alta3faMsg');
  try {
    const masterKey = document.getElementById('alta3faKey').value.trim();
    const fileInput = document.getElementById('alta3faFile');
    const rememberMe = document.getElementById('alta3faRemember').checked;

    if (!masterKey) { msg.textContent = 'Masukkan Kode Kunci dulu.'; return; }
    if (!fileInput.files || !fileInput.files[0]) { msg.textContent = 'Pilih File Kunci (.alta-key) dulu.'; return; }

    // Baca File Kunci
    const rawFile = await fileInput.files[0].text();
    let keyFileSecret = '';
    try {
      const parsed = JSON.parse(rawFile);
      keyFileSecret = String(parsed.secret || '').trim();
    } catch (_) {
      keyFileSecret = rawFile.trim();
    }

    // Minta Sidik Jari HP
    msg.textContent = 'Tempelkan sidik jari untuk verifikasi...';
    const savedCredId = localStorage.getItem(ALTA_FP_CRED_KEY) || '';
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        userVerification: 'required',
        timeout: 60000
      }
    });
    const fingerprintId = b64urlEncode(assertion.rawId) || savedCredId;

    const data = await altaAdminFetch('/admin/master/3fa/verify', {
      method: 'POST',
      body: JSON.stringify({ masterKey, keyFileSecret, fingerprintId, rememberMe })
    });

    if (!data.ok) {
      msg.textContent = '❌ ' + (data.error || 'Verifikasi 3 lapis gagal.');
      return;
    }

    localStorage.setItem(ALTA_TOKEN_KEY, data.masterSessionToken);
    localStorage.setItem(ALTA_FP_CRED_KEY, fingerprintId);
    msg.textContent = '✅ Login 3 Lapis BERHASIL! Aktif 30 hari.';
    // Panggil fungsi buka dashboard admin kamu di sini, misal: openAdminDashboard();
  } catch (err) {
    msg.textContent = '❌ Error verifikasi: ' + (err.message || err);
  }
}

altaAutoCheckSession();
</script>
