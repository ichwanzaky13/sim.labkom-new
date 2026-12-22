// ==================== KONFIGURASI API BACKEND ====================
const API_URL = "https://script.google.com/macros/s/AKfycbyc2HhQduh1tVBb-2T0dM8O4aL3rU-pC6tI3E7F7XYskW0ltaZPOJVOzNDz88DSByLQWA/exec";

/**
 * Helper pemanggil API Google Apps Script (bebas CORS preflight)
 */
async function callApi(action, payload = {}, tokenOverride = null) {
  if (!API_URL || API_URL.includes("GANTI_DENGAN_ID_DEPLOY_ANDA")) {
    throw new Error("API_URL di file app.js belum diisi dengan URL Web App Apps Script.");
  }

  const token = tokenOverride !== null ? tokenOverride : AppState.auth.token;
  const response = await fetch(API_URL, {
    method: "POST",
    redirect: "follow",
    headers: {
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({
      action: action,
      payload: payload,
      token: token
    })
  });

  if (!response.ok) {
    throw new Error(`HTTP Error ${response.status}: Gagal menghubungi server.`);
  }

  const json = await response.json();
  if (!json.ok) {
    throw new Error(json.error || "Terjadi kesalahan pada server.");
  }

  return json.data;
}

// ==================== GLOBAL STATE ====================
const AppState = {
  currentRoute: 'dashboard',
  auth: {
    isAdmin: false,
    token: '',
    pendingRoute: null
  },
  komputer: [],
  laporan: [],
  inventaris: [],
  kegiatan: [],
  profil: {
    id: '1',
    nama_instansi: 'MAN 1 Jember',
    nama_lembaga: 'LABORATORIUM KOMPUTER BARU',
    logo_url: '',
    logo_base64: '',
    nama_petugas: 'Petugas Laboratorium'
  },
  tableState: {
    komputer: { page: 1, perPage: 20, sortCol: 'no_unit', sortDir: 'asc' },
    inventaris: { page: 1, perPage: 20, sortCol: 'id', sortDir: 'asc' },
    kegiatan: { page: 1, perPage: 20 }
  },
  riwayatState: {
    selectedYear: null,
    selectedMonthYear: null,
    docSortCol: 'no_unit',
    docSortDir: 'asc'
  },
  tempImages: {
    logo: '',
    kegiatan: ''
  },
  mediaCache: {},
  pendingSyncCount: 0,
  charts: {
    kondisi: null,
    merk: null
  }
};

const ADMIN_ONLY_ROUTES = ['lapor', 'profil'];

const NAMA_BULAN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

window.addEventListener('beforeunload', (e) => {
  if (AppState.pendingSyncCount > 0) {
    e.preventDefault();
    e.returnValue = 'Data masih dalam proses penyimpanan ke server. Yakin ingin menutup halaman?';
  }
});

// ==================== INITIALIZATION ====================
document.addEventListener('DOMContentLoaded', async () => {
  initTheme();
  startLiveClock();
  lucide.createIcons();

  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  document.getElementById('lapor-bulan').value = ym;
  document.getElementById('doc-custom-date').value = todayIso;

  const savedToken = sessionStorage.getItem('simlab_admin_token') || '';

  try {
    const data = await callApi('getAllDatabaseData', {}, savedToken);

    AppState.komputer = data.komputer || [];
    AppState.laporan = data.laporan || [];
    AppState.inventaris = data.inventaris || [];
    AppState.kegiatan = data.kegiatan || [];

    if (data.isAdmin && savedToken) {
      AppState.auth.isAdmin = true;
      AppState.auth.token = savedToken;
    } else {
      AppState.auth.isAdmin = false;
      AppState.auth.token = '';
      sessionStorage.removeItem('simlab_admin_token');
    }

    if (data.profil) {
      AppState.profil = {
        ...AppState.profil,
        ...data.profil,
        nama_instansi: data.profil.nama_instansi || 'MAN 1 Jember'
      };
    }

    applyProfilUI();
    updateAuthUI();
    navigate('dashboard');
  } catch (err) {
    showToast('Gagal memuat database: ' + (err.message || err), 'error');
    applyProfilUI();
    updateAuthUI();
    navigate('dashboard');
  } finally {
    const loader = document.getElementById('initial-loader');
    loader.classList.add('opacity-0');
    setTimeout(() => loader.classList.add('hidden'), 300);
  }
});

// ==================== AUTENTIKASI & MODE READ-ONLY ====================
function updateAuthUI() {
  const isAdmin = AppState.auth.isAdmin;

  const headerLoginBtn = document.getElementById('header-btn-login');
  const headerAdminBadge = document.getElementById('header-admin-badge');
  if (isAdmin) {
    headerLoginBtn.classList.add('hidden');
    headerAdminBadge.classList.remove('hidden');
    headerAdminBadge.classList.add('flex');
  } else {
    headerLoginBtn.classList.remove('hidden');
    headerAdminBadge.classList.add('hidden');
    headerAdminBadge.classList.remove('flex');
  }

  document.getElementById('sidebar-btn-login').classList.toggle('hidden', isAdmin);
  document.getElementById('sidebar-btn-logout').classList.toggle('hidden', !isAdmin);

  document.querySelectorAll('.admin-lock-icon').forEach(el => {
    el.classList.toggle('hidden', isAdmin);
  });

  document.querySelectorAll('.admin-only').forEach(el => {
    el.classList.toggle('hidden', !isAdmin);
  });

  if (AppState.currentRoute === 'komputer') renderKomputerTable();
  if (AppState.currentRoute === 'inventaris') renderInventarisTable();
  if (AppState.currentRoute === 'kegiatan') renderKegiatanCards();

  lucide.createIcons();
}

function openAdminLoginModal(customDesc = null) {
  const modal = document.getElementById('modal-admin-login');
  const input = document.getElementById('admin-password-input');
  const errEl = document.getElementById('admin-login-error');
  const descEl = document.getElementById('admin-login-desc');

  if (descEl) {
    descEl.textContent = customDesc || 'Masukkan password admin untuk mengaktifkan fitur tambah, edit, hapus, lapor kondisi, dan pengaturan profil.';
  }

  input.value = '';
  input.type = 'password';
  document.getElementById('admin-password-eye').setAttribute('data-lucide', 'eye');
  errEl.classList.add('hidden');
  errEl.textContent = '';

  modal.classList.remove('hidden');
  modal.classList.add('flex');
  lucide.createIcons();
  setTimeout(() => input.focus(), 80);
}

function closeAdminLoginModal() {
  AppState.auth.pendingRoute = null;
  closeModal('modal-admin-login');
}

function toggleAdminPasswordVisibility() {
  const input = document.getElementById('admin-password-input');
  const eye = document.getElementById('admin-password-eye');
  if (input.type === 'password') {
    input.type = 'text';
    eye.setAttribute('data-lucide', 'eye-off');
  } else {
    input.type = 'password';
    eye.setAttribute('data-lucide', 'eye');
  }
  lucide.createIcons();
}

async function submitAdminLogin(e) {
  e.preventDefault();
  const password = document.getElementById('admin-password-input').value;
  const errEl = document.getElementById('admin-login-error');
  errEl.classList.add('hidden');

  setButtonLoading('btn-submit-login', true, 'Memeriksa...');

  try {
    const res = await callApi('loginAdmin', { password });
    setButtonLoading('btn-submit-login', false);

    if (res && res.success) {
      AppState.auth.isAdmin = true;
      AppState.auth.token = res.token;
      sessionStorage.setItem('simlab_admin_token', res.token);

      const targetRoute = AppState.auth.pendingRoute;
      AppState.auth.pendingRoute = null;
      closeModal('modal-admin-login');
      updateAuthUI();
      showToast('Mode Admin aktif! Seluruh fitur kelola data terbuka.');

      if (targetRoute) {
        navigate(targetRoute);
      }
    } else {
      errEl.textContent = (res && res.message) || 'Password salah.';
      errEl.classList.remove('hidden');
      document.getElementById('admin-password-input').select();
    }
  } catch (err) {
    setButtonLoading('btn-submit-login', false);
    errEl.textContent = 'Terjadi kesalahan server: ' + (err.message || err);
    errEl.classList.remove('hidden');
  }
}

function logoutAdminSession() {
  const oldToken = AppState.auth.token;
  AppState.auth.isAdmin = false;
  AppState.auth.token = '';
  sessionStorage.removeItem('simlab_admin_token');

  if (oldToken) {
    callApi('logoutAdmin', {}, oldToken).catch(() => {});
  }

  updateAuthUI();
  showToast('Sesi admin dikunci. Aplikasi kembali ke mode lihat saja.');

  if (ADMIN_ONLY_ROUTES.includes(AppState.currentRoute)) {
    navigate('dashboard');
  }
}

function handleServerError(err, fallbackMsg) {
  const msg = String((err && err.message) || err || fallbackMsg);
  if (msg.includes('AUTH_REQUIRED')) {
    AppState.auth.isAdmin = false;
    AppState.auth.token = '';
    sessionStorage.removeItem('simlab_admin_token');
    updateAuthUI();
    showToast('Sesi admin telah berakhir. Silakan login kembali.', 'error');
    openAdminLoginModal('Sesi admin Anda sudah berakhir. Masukkan password untuk melanjutkan.');
    return;
  }
  showToast(`${fallbackMsg}: ${msg}`, 'error');
}

async function saveChangePasswordForm(e) {
  e.preventDefault();
  const oldPassword = document.getElementById('pwd-old').value;
  const newPassword = document.getElementById('pwd-new').value;
  const confirmPwd = document.getElementById('pwd-confirm').value;

  if (newPassword.length < 6) {
    return showToast('Password baru minimal 6 karakter.', 'error');
  }
  if (newPassword !== confirmPwd) {
    return showToast('Konfirmasi password baru tidak cocok!', 'error');
  }

  setButtonLoading('btn-change-password', true, 'Memperbarui...');

  try {
    const res = await callApi('changeAdminPassword', { oldPassword, newPassword });
    setButtonLoading('btn-change-password', false);
    document.getElementById('form-change-password').reset();
    showToast((res && res.message) || 'Password admin berhasil diperbarui!');
  } catch (err) {
    setButtonLoading('btn-change-password', false);
    handleServerError(err, 'Gagal mengubah password');
  }
}

// ==================== HELPER BUTTON LOADING & IMAGE FALLBACK ====================
function setButtonLoading(btnId, isLoading, loadingText = 'Menyimpan...') {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  if (isLoading) {
    btn.dataset.originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="inline-block w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin"></span> <span>${loadingText}</span>`;
  } else {
    btn.disabled = false;
    if (btn.dataset.originalHtml) {
      btn.innerHTML = btn.dataset.originalHtml;
    }
    lucide.createIcons();
  }
}

async function handleDriveImageFallback(imgEl, originalUrl) {
  if (!originalUrl || imgEl.dataset.fallbackTried === '1') return;
  imgEl.dataset.fallbackTried = '1';

  if (AppState.mediaCache[originalUrl]) {
    imgEl.src = AppState.mediaCache[originalUrl];
    return;
  }

  try {
    const base64 = await callApi('getDriveImageBase64', { urlOrId: originalUrl });
    if (base64) {
      AppState.mediaCache[originalUrl] = base64;
      imgEl.src = base64;
    }
  } catch (e) {}
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ==================== LIVE CLOCK & THEME ====================
function startLiveClock() {
  const hariArr = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const update = () => {
    const now = new Date();
    const dateStr = `${hariArr[now.getDay()]}, ${now.getDate()} ${NAMA_BULAN[now.getMonth()]} ${now.getFullYear()}`;
    const timeStr = now.toTimeString().split(' ')[0];

    document.getElementById('live-date').textContent = dateStr;
    document.getElementById('live-clock').textContent = timeStr;
    document.getElementById('live-date-mobile').textContent = dateStr;
    document.getElementById('live-clock-mobile').textContent = timeStr;
  };
  update();
  setInterval(update, 1000);
}

function initTheme() {
  if (localStorage.getItem('simlab_theme') === 'dark') {
    document.documentElement.classList.add('dark');
    document.getElementById('theme-icon').setAttribute('data-lucide', 'sun');
  }
}

function toggleDarkMode() {
  const html = document.documentElement;
  const isDark = html.classList.toggle('dark');
  localStorage.setItem('simlab_theme', isDark ? 'dark' : 'light');
  document.getElementById('theme-icon').setAttribute('data-lucide', isDark ? 'sun' : 'moon');
  lucide.createIcons();
  if (!document.getElementById('view-dashboard').classList.contains('hidden')) {
    renderDashboardCharts();
  }
}

function toggleSidebar() {
  const sb = document.getElementById('sidebar');
  const bd = document.getElementById('sidebar-backdrop');
  sb.classList.toggle('-translate-x-full');
  bd.classList.toggle('hidden');
}

// ==================== SPA ROUTING ====================
const PAGE_TITLES = {
  dashboard: 'Dashboard Ikhtisar',
  komputer: 'Data Komputer dan Laptop',
  lapor: 'Lapor Kondisi Perangkat',
  riwayat: 'Riwayat Laporan Bulanan',
  inventaris: 'Inventaris Barang Lab',
  kegiatan: 'Kegiatan Laboratorium',
  profil: 'Pengaturan Profil Lab'
};

function navigate(route) {
  if (ADMIN_ONLY_ROUTES.includes(route) && !AppState.auth.isAdmin) {
    AppState.auth.pendingRoute = route;
    const label = PAGE_TITLES[route] || 'menu ini';
    openAdminLoginModal(`Menu "${label}" hanya dapat diakses oleh petugas laboratorium. Masukkan password admin untuk melanjutkan.`);
    return;
  }

  AppState.currentRoute = route;

  document.querySelectorAll('.nav-item').forEach(btn => {
    const active = btn.dataset.nav === route;
    btn.className = active
      ? 'nav-item w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400 transition-all'
      : 'nav-item w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/60 transition-all';
  });

  document.querySelectorAll('.view-section').forEach(sec => sec.classList.add('hidden'));
  document.getElementById(`view-${route}`).classList.remove('hidden');
  document.getElementById('page-title').textContent = PAGE_TITLES[route] || 'LABKOM.NEW';

  if (window.innerWidth < 1024) {
    document.getElementById('sidebar').classList.add('-translate-x-full');
    document.getElementById('sidebar-backdrop').classList.add('hidden');
  }

  if (route === 'dashboard') renderDashboard();
  if (route === 'komputer') renderKomputerTable();
  if (route === 'lapor') renderLaporCards();
  if (route === 'riwayat') {
    AppState.riwayatState.selectedYear = null;
    AppState.riwayatState.selectedMonthYear = null;
    renderRiwayat();
  }
  if (route === 'inventaris') renderInventarisTable();
  if (route === 'kegiatan') renderKegiatanCards();
  if (route === 'profil') loadProfilForm();

  lucide.createIcons();
}

// ==================== TOAST HELPER ====================
function showToast(msg, type = 'success') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  const colors = type === 'error'
    ? 'bg-rose-600 text-white'
    : type === 'sync'
    ? 'bg-slate-800 text-slate-100 border border-slate-700'
    : 'bg-emerald-600 text-white';

  el.className = `${colors} px-4 py-2.5 rounded-xl shadow-lg text-xs font-semibold flex items-center gap-2 transition-all duration-300`;
  el.innerHTML = `<span>${escapeHtml(msg)}</span>`;
  container.appendChild(el);

  setTimeout(() => {
    el.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => el.remove(), 300);
  }, type === 'error' ? 4500 : 2800);
}

// ==================== IMAGE COMPRESSION ====================
function handleImageUpload(input, targetKey) {
  const file = input.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = e => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const MAX_WIDTH = targetKey === 'logo' ? 350 : 720;
      let width = img.width;
      let height = img.height;

      if (width > MAX_WIDTH) {
        height *= MAX_WIDTH / width;
        width = MAX_WIDTH;
      }
      canvas.width = Math.round(width);
      canvas.height = Math.round(height);
      const ctx = canvas.getContext('2d');

      let compressedBase64;
      if (targetKey === 'logo') {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        compressedBase64 = canvas.toDataURL('image/png');
      } else {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        compressedBase64 = canvas.toDataURL('image/jpeg', 0.72);
      }

      AppState.tempImages[targetKey] = compressedBase64;

      if (targetKey === 'logo') {
        document.getElementById('profil-logo-preview').innerHTML = `<img src="${compressedBase64}" class="w-full h-full object-contain">`;
      } else if (targetKey === 'kegiatan') {
        document.getElementById('keg-foto-preview').src = compressedBase64;
        document.getElementById('keg-foto-preview-box').classList.remove('hidden');
      }
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

// ==================== 1. DASHBOARD ====================
function renderDashboard() {
  const totalUnit = AppState.komputer.length;
  const laptopList = AppState.komputer.filter(k => k.no_unit.toUpperCase().startsWith('LP-'));
  const pcList = AppState.komputer.filter(k => !k.no_unit.toUpperCase().startsWith('LP-'));

  let latestPeriod = '';
  if (AppState.laporan.length > 0) {
    const periods = [...new Set(AppState.laporan.map(l => l.bulan_tahun))].sort().reverse();
    latestPeriod = periods[0];
  }

  const latestReports = latestPeriod
    ? AppState.laporan.filter(l => l.bulan_tahun === latestPeriod)
    : [];

  let baik = 0, ringan = 0, berat = 0;
  if (latestReports.length > 0) {
    latestReports.forEach(r => {
      if (r.kondisi === 'Baik') baik++;
      else if (r.kondisi === 'Rusak Ringan') ringan++;
      else if (r.kondisi === 'Rusak Berat') berat++;
    });
  } else {
    baik = totalUnit;
  }

  const pct = val => totalUnit > 0 ? Math.round((val / totalUnit) * 100) : 0;

  document.getElementById('kpi-total').textContent = totalUnit;
  document.getElementById('kpi-split-sub').textContent = `${laptopList.length} Laptop (LP) • ${pcList.length} Desktop (PC)`;
  document.getElementById('kpi-baik').textContent = baik;
  document.getElementById('kpi-baik-pct').textContent = `${pct(baik)}% dari total unit`;
  document.getElementById('kpi-ringan').textContent = ringan;
  document.getElementById('kpi-ringan-pct').textContent = `${pct(ringan)}% dari total unit`;
  document.getElementById('kpi-berat').textContent = berat;
  document.getElementById('kpi-berat-pct').textContent = `${pct(berat)}% dari total unit`;

  document.getElementById('chart-kondisi-period').textContent = latestPeriod
    ? `Periode Laporan: ${formatBulanTahun(latestPeriod)}`
    : 'Belum ada laporan bulanan (Default Baik)';

  const brandMap = {};
  AppState.komputer.forEach(k => {
    const tipe = k.no_unit.toUpperCase().startsWith('LP-') ? 'Laptop' : 'Desktop PC';
    const key = `${tipe} — ${k.merk}`;
    brandMap[key] = (brandMap[key] || 0) + 1;
  });

  const brandListEl = document.getElementById('dashboard-brand-list');
  const brandEntries = Object.entries(brandMap).sort((a, b) => b[1] - a[1]);
  if (brandEntries.length === 0) {
    brandListEl.innerHTML = `<p class="text-xs text-slate-400 py-4 text-center">Belum ada data perangkat.</p>`;
  } else {
    brandListEl.innerHTML = brandEntries.map(([label, count]) => {
      const isLaptop = label.startsWith('Laptop');
      return `
        <div class="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
          <div class="flex items-center gap-2.5">
            <span class="w-7 h-7 rounded-lg ${isLaptop ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400' : 'bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-400'} flex items-center justify-center">
              <i data-lucide="${isLaptop ? 'laptop' : 'monitor'}" class="w-3.5 h-3.5"></i>
            </span>
            <span class="text-xs font-semibold text-slate-700 dark:text-slate-200">${escapeHtml(label)}</span>
          </div>
          <span class="text-xs font-bold px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 tabular-nums">${count} Unit</span>
        </div>
      `;
    }).join('');
  }

  const recentKeg = [...AppState.kegiatan]
    .sort((a, b) => (b.tgl_mulai || '').localeCompare(a.tgl_mulai || ''))
    .slice(0, 5);

  const recentEl = document.getElementById('dashboard-recent-kegiatan');
  if (recentKeg.length === 0) {
    recentEl.innerHTML = `<p class="text-xs text-slate-400 py-8 text-center">Belum ada kegiatan laboratorium yang dicatat.</p>`;
  } else {
    recentEl.innerHTML = recentKeg.map(k => {
      const imgSrc = AppState.mediaCache[k.foto_url] || k.foto_preview_base64 || k.foto_url;
      return `
        <div onclick="openDetailKegiatan('${k.id}')" class="py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/40 px-2 rounded-xl transition-colors">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center">
              ${imgSrc
                ? `<img src="${imgSrc}" onerror="handleDriveImageFallback(this, '${escapeHtml(k.foto_url)}')" class="w-full h-full object-cover">`
                : `<i data-lucide="calendar-check" class="w-5 h-5 text-slate-400"></i>`}
            </div>
            <div class="min-w-0">
              <p class="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">${escapeHtml(k.nama_kegiatan)}</p>
              <p class="text-[11px] text-slate-400 mt-0.5">${formatTanggalIndo(k.tgl_mulai)} • ${escapeHtml(k.jam_mulai)} - ${escapeHtml(k.jam_selesai)} • PJ: ${escapeHtml(k.pj)}</p>
            </div>
          </div>
          <span class="shrink-0 text-[11px] font-medium px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
            ${escapeHtml(k.jumlah_peserta)} Peserta
          </span>
        </div>
      `;
    }).join('');
  }

  renderDashboardCharts(baik, ringan, berat);
  lucide.createIcons();
}

function renderDashboardCharts(baikVal, ringanVal, beratVal) {
  const isDark = document.documentElement.classList.contains('dark');
  const textColor = isDark ? '#94A3B8' : '#64748B';
  const gridColor = isDark ? 'rgba(51, 65, 85, 0.4)' : 'rgba(226, 232, 240, 0.7)';

  const ctxKondisi = document.getElementById('chartKondisi').getContext('2d');
  if (AppState.charts.kondisi) AppState.charts.kondisi.destroy();

  const b = baikVal !== undefined ? baikVal : parseInt(document.getElementById('kpi-baik').textContent || 0);
  const r = ringanVal !== undefined ? ringanVal : parseInt(document.getElementById('kpi-ringan').textContent || 0);
  const br = beratVal !== undefined ? beratVal : parseInt(document.getElementById('kpi-berat').textContent || 0);

  AppState.charts.kondisi = new Chart(ctxKondisi, {
    type: 'doughnut',
    data: {
      labels: ['Baik', 'Rusak Ringan', 'Rusak Berat'],
      datasets: [{
        data: [b, r, br],
        backgroundColor: ['#10B981', '#F59E0B', '#F43F5E'],
        borderWidth: 0,
        hoverOffset: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '68%',
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: textColor, usePointStyle: true, padding: 16, font: { size: 11, family: 'Plus Jakarta Sans' } }
        }
      }
    }
  });

  const merks = [...new Set(AppState.komputer.map(k => k.merk))];
  const laptopCounts = merks.map(m => AppState.komputer.filter(k => k.merk === m && k.no_unit.toUpperCase().startsWith('LP-')).length);
  const pcCounts = merks.map(m => AppState.komputer.filter(k => k.merk === m && !k.no_unit.toUpperCase().startsWith('LP-')).length);

  const ctxMerk = document.getElementById('chartMerk').getContext('2d');
  if (AppState.charts.merk) AppState.charts.merk.destroy();

  AppState.charts.merk = new Chart(ctxMerk, {
    type: 'bar',
    data: {
      labels: merks.length ? merks : ['Belum Ada Data'],
      datasets: [
        {
          label: 'Laptop (LP)',
          data: merks.length ? laptopCounts : [0],
          backgroundColor: '#6366F1',
          borderRadius: 6
        },
        {
          label: 'Desktop (PC)',
          data: merks.length ? pcCounts : [0],
          backgroundColor: '#14B8A6',
          borderRadius: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { grid: { display: false }, ticks: { color: textColor, font: { size: 11 } } },
        y: { beginAtZero: true, ticks: { stepSize: 1, color: textColor, font: { size: 11 } }, grid: { color: gridColor } }
      },
      plugins: {
        legend: {
          position: 'top',
          align: 'end',
          labels: { color: textColor, usePointStyle: true, font: { size: 11 } }
        }
      }
    }
  });
}

// ==================== 2. DATA KOMPUTER ====================
function sortTable(entity, col) {
  const st = AppState.tableState[entity];
  if (st.sortCol === col) {
    st.sortDir = st.sortDir === 'asc' ? 'desc' : 'asc';
  } else {
    st.sortCol = col;
    st.sortDir = 'asc';
  }
  if (entity === 'komputer') renderKomputerTable();
  if (entity === 'inventaris') renderInventarisTable();
}

function renderKomputerTable() {
  const q = document.getElementById('search-komputer').value.toLowerCase();
  const st = AppState.tableState.komputer;
  const isAdmin = AppState.auth.isAdmin;

  let filtered = AppState.komputer.filter(item =>
    item.no_unit.toLowerCase().includes(q) ||
    item.merk.toLowerCase().includes(q) ||
    item.spesifikasi.toLowerCase().includes(q) ||
    item.warna.toLowerCase().includes(q) ||
    item.tahun.includes(q)
  );

  filtered.sort((a, b) => {
    let valA = a[st.sortCol] || '';
    let valB = b[st.sortCol] || '';
    if (st.sortCol === 'id' || st.sortCol === 'tahun') {
      return st.sortDir === 'asc' ? Number(valA) - Number(valB) : Number(valB) - Number(valA);
    }
    return st.sortDir === 'asc'
      ? String(valA).localeCompare(String(valB), undefined, { numeric: true })
      : String(valB).localeCompare(String(valA), undefined, { numeric: true });
  });

  const totalItems = filtered.length;
  const isAll = st.perPage === 'all';
  const effectivePerPage = isAll ? Math.max(1, totalItems) : Number(st.perPage);
  const totalPages = isAll ? 1 : Math.max(1, Math.ceil(totalItems / effectivePerPage));
  if (st.page > totalPages) st.page = totalPages;

  const start = isAll ? 0 : (st.page - 1) * effectivePerPage;
  const paged = isAll ? filtered : filtered.slice(start, start + effectivePerPage);

  const tbody = document.getElementById('tbody-komputer');
  if (paged.length === 0) {
    tbody.innerHTML = `<tr><td colspan="${isAdmin ? 7 : 6}" class="py-10 text-center text-xs text-slate-400">Tidak ada data komputer ditemukan.</td></tr>`;
  } else {
    tbody.innerHTML = paged.map(k => {
      const isLP = k.no_unit.toUpperCase().startsWith('LP-');
      return `
        <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
          <td class="py-3 px-4 font-mono text-xs text-slate-400">#${escapeHtml(k.id)}</td>
          <td class="py-3 px-4">
            <span class="inline-flex items-center gap-1.5 font-mono text-xs font-bold px-2.5 py-1 rounded-lg ${isLP ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300' : 'bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300'}">
              <i data-lucide="${isLP ? 'laptop' : 'monitor'}" class="w-3.5 h-3.5"></i> ${escapeHtml(k.no_unit)}
            </span>
          </td>
          <td class="py-3 px-4 font-semibold text-slate-800 dark:text-slate-100">${escapeHtml(k.merk)}</td>
          <td class="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 max-w-xs truncate" title="${escapeHtml(k.spesifikasi)}">${escapeHtml(k.spesifikasi)}</td>
          <td class="py-3 px-4 text-xs text-slate-500">${escapeHtml(k.warna)}</td>
          <td class="py-3 px-4 text-xs font-mono text-slate-500">${escapeHtml(k.tahun)}</td>
          ${isAdmin ? `
            <td class="py-3 px-4 text-right space-x-1">
              <button onclick="openKomputerModal('${k.id}')" class="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-brand-50 dark:hover:bg-slate-800" title="Edit"><i data-lucide="pencil" class="w-4 h-4"></i></button>
              <button onclick="deleteEntity('Komputer', '${k.id}')" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-slate-800" title="Hapus"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
            </td>
          ` : ''}
        </tr>
      `;
    }).join('');
  }

  renderPaginationUI(
    'pagination-komputer',
    st,
    totalItems,
    totalPages,
    newPage => { st.page = newPage; renderKomputerTable(); },
    newPerPage => { st.perPage = newPerPage; st.page = 1; renderKomputerTable(); }
  );
  lucide.createIcons();
}

function openKomputerModal(id = null) {
  if (!AppState.auth.isAdmin) return openAdminLoginModal();
  const modal = document.getElementById('modal-komputer');
  if (id) {
    const item = AppState.komputer.find(k => String(k.id) === String(id));
    document.getElementById('modal-komputer-title').textContent = 'Edit Data Perangkat';
    document.getElementById('komp-id').value = item.id;
    document.getElementById('komp-unit').value = item.no_unit;
    document.getElementById('komp-merk').value = item.merk;
    document.getElementById('komp-spek').value = item.spesifikasi;
    document.getElementById('komp-warna').value = item.warna;
    document.getElementById('komp-tahun').value = item.tahun;
  } else {
    document.getElementById('modal-komputer-title').textContent = 'Tambah Perangkat Baru';
    document.getElementById('komp-id').value = '';
    document.getElementById('komp-unit').value = '';
    document.getElementById('komp-merk').value = '';
    document.getElementById('komp-spek').value = '';
    document.getElementById('komp-warna').value = '';
    document.getElementById('komp-tahun').value = new Date().getFullYear();
  }
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

async function saveKomputerForm(e) {
  e.preventDefault();
  const id = document.getElementById('komp-id').value;
  const record = {
    id: id || '',
    no_unit: document.getElementById('komp-unit').value.trim().toUpperCase(),
    merk: document.getElementById('komp-merk').value.trim(),
    spesifikasi: document.getElementById('komp-spek').value.trim(),
    warna: document.getElementById('komp-warna').value.trim(),
    tahun: document.getElementById('komp-tahun').value.trim()
  };

  setButtonLoading('btn-save-komputer', true, 'Menyimpan...');
  AppState.pendingSyncCount++;

  try {
    const saved = await callApi('saveRecord', { sheetName: 'Komputer', record });
    AppState.pendingSyncCount = Math.max(0, AppState.pendingSyncCount - 1);
    setButtonLoading('btn-save-komputer', false);

    if (id) {
      const idx = AppState.komputer.findIndex(k => String(k.id) === String(id));
      if (idx !== -1) AppState.komputer[idx] = saved;
    } else {
      AppState.komputer.push(saved);
    }

    closeModal('modal-komputer');
    renderKomputerTable();
    showToast('Data perangkat tersimpan permanen!');
  } catch (err) {
    AppState.pendingSyncCount = Math.max(0, AppState.pendingSyncCount - 1);
    setButtonLoading('btn-save-komputer', false);
    handleServerError(err, 'Gagal menyimpan perangkat');
  }
}

// ==================== 3. LAPOR KONDISI ====================
function renderLaporCards() {
  const sortBy = document.getElementById('lapor-sort').value;
  const filterTipe = document.getElementById('lapor-filter-tipe').value;
  const bulanTahun = document.getElementById('lapor-bulan').value;

  let list = [...AppState.komputer];
  if (filterTipe === 'LP') list = list.filter(k => k.no_unit.toUpperCase().startsWith('LP-'));
  if (filterTipe === 'PC') list = list.filter(k => !k.no_unit.toUpperCase().startsWith('LP-'));

  list.sort((a, b) => {
    if (sortBy === 'unit-asc') return a.no_unit.localeCompare(b.no_unit, undefined, { numeric: true });
    if (sortBy === 'unit-desc') return b.no_unit.localeCompare(a.no_unit, undefined, { numeric: true });
    if (sortBy === 'merk-asc') return a.merk.localeCompare(b.merk);
    if (sortBy === 'merk-desc') return b.merk.localeCompare(a.merk);
    return 0;
  });

  const existingReports = AppState.laporan.filter(l => l.bulan_tahun === bulanTahun);
  const grid = document.getElementById('lapor-cards-grid');
  document.getElementById('lapor-count-label').textContent = `${list.length} Unit`;

  if (list.length === 0) {
    grid.innerHTML = `<div class="col-span-full py-12 text-center text-sm text-slate-400">Tidak ada unit komputer terdaftar. Tambahkan unit di menu Data Komputer terlebih dahulu.</div>`;
    return;
  }

  grid.innerHTML = list.map(k => {
    const prev = existingReports.find(r => r.no_unit === k.no_unit);
    const currentKondisi = prev ? prev.kondisi : 'Baik';
    const currentKet = prev && prev.keterangan !== '-' ? prev.keterangan : '';
    const isLP = k.no_unit.toUpperCase().startsWith('LP-');

    return `
      <div data-lapor-unit="${escapeHtml(k.no_unit)}" data-lapor-merk="${escapeHtml(k.merk)}" class="lapor-card bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between gap-3.5 shadow-2xs">
        <div class="flex items-start justify-between">
          <div>
            <span class="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-md ${isLP ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300' : 'bg-teal-50 text-teal-600 dark:bg-teal-500/15 dark:text-teal-300'}">
              ${isLP ? 'Laptop' : 'Desktop PC'}
            </span>
            <h4 class="text-base font-bold font-mono text-slate-900 dark:text-white mt-1">${escapeHtml(k.no_unit)}</h4>
            <p class="text-xs text-slate-500 font-medium">${escapeHtml(k.merk)}</p>
          </div>
          <i data-lucide="${isLP ? 'laptop' : 'monitor'}" class="w-5 h-5 text-slate-300 dark:text-slate-600"></i>
        </div>

        <div class="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-[11px] font-semibold">
          <label class="cursor-pointer text-center">
            <input type="radio" name="kondisi_${escapeHtml(k.no_unit)}" value="Baik" ${currentKondisi === 'Baik' ? 'checked' : ''} class="peer sr-only">
            <span class="block py-1.5 rounded-lg text-slate-500 peer-checked:bg-emerald-600 peer-checked:text-white transition-all">Baik</span>
          </label>
          <label class="cursor-pointer text-center">
            <input type="radio" name="kondisi_${escapeHtml(k.no_unit)}" value="Rusak Ringan" ${currentKondisi === 'Rusak Ringan' ? 'checked' : ''} class="peer sr-only">
            <span class="block py-1.5 rounded-lg text-slate-500 peer-checked:bg-amber-500 peer-checked:text-white transition-all">R. Ringan</span>
          </label>
          <label class="cursor-pointer text-center">
            <input type="radio" name="kondisi_${escapeHtml(k.no_unit)}" value="Rusak Berat" ${currentKondisi === 'Rusak Berat' ? 'checked' : ''} class="peer sr-only">
            <span class="block py-1.5 rounded-lg text-slate-500 peer-checked:bg-rose-600 peer-checked:text-white transition-all">R. Berat</span>
          </label>
        </div>

        <input type="text" class="lapor-ket-input w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:border-brand-500" value="${escapeHtml(currentKet)}" placeholder="Keterangan (opsional)...">
      </div>
    `;
  }).join('');

  lucide.createIcons();
}

function setAllLaporKondisi(status) {
  document.querySelectorAll(`.lapor-card input[type="radio"][value="${status}"]`).forEach(r => r.checked = true);
  showToast(`Seluruh unit diatur ke kondisi "${status}"`);
}

async function submitMassalLaporan() {
  const bulanTahun = document.getElementById('lapor-bulan').value;
  if (!bulanTahun) return showToast('Pilih periode bulan laporan terlebih dahulu!', 'error');

  const cards = document.querySelectorAll('.lapor-card');
  if (cards.length === 0) return showToast('Tidak ada unit untuk dilaporkan.', 'error');

  const items = [];
  cards.forEach(card => {
    const noUnit = card.dataset.laporUnit;
    const merk = card.dataset.laporMerk;
    const checkedRadio = card.querySelector(`input[name="kondisi_${noUnit}"]:checked`);
    const kondisi = checkedRadio ? checkedRadio.value : 'Baik';
    const ket = card.querySelector('.lapor-ket-input').value.trim();

    items.push({
      no_unit: noUnit,
      merk: merk,
      kondisi: kondisi,
      keterangan: ket || '-'
    });
  });

  setButtonLoading('btn-submit-lapor', true, 'Menyimpan Laporan...');
  AppState.pendingSyncCount++;

  try {
    const savedRows = await callApi('submitBulkLaporan', { bulanTahun, items });
    AppState.pendingSyncCount = Math.max(0, AppState.pendingSyncCount - 1);
    setButtonLoading('btn-submit-lapor', false);
    AppState.laporan = AppState.laporan.filter(l => l.bulan_tahun !== bulanTahun).concat(savedRows);
    showToast(`Laporan ${formatBulanTahun(bulanTahun)} (${items.length} unit) tersimpan permanen!`);
  } catch (err) {
    AppState.pendingSyncCount = Math.max(0, AppState.pendingSyncCount - 1);
    setButtonLoading('btn-submit-lapor', false);
    handleServerError(err, 'Gagal menyimpan laporan');
  }
}

// ==================== 4. RIWAYAT LAPORAN & PDF ====================
function renderRiwayat() {
  const bcEl = document.getElementById('riwayat-breadcrumb');
  const foldersEl = document.getElementById('riwayat-folders-view');
  const docEl = document.getElementById('riwayat-document-view');
  const actionsEl = document.getElementById('riwayat-actions');

  const uniquePeriods = [...new Set(AppState.laporan.map(l => l.bulan_tahun))].sort().reverse();
  const uniqueYears = [...new Set(uniquePeriods.map(p => p.split('-')[0]))].sort().reverse();
  const hasMultipleYears = uniqueYears.length > 1;

  if (AppState.riwayatState.selectedMonthYear) {
    const my = AppState.riwayatState.selectedMonthYear;
    const yr = my.split('-')[0];

    bcEl.innerHTML = `
      <button onclick="resetRiwayatRoot()" class="text-slate-500 hover:text-brand-600 flex items-center gap-1"><i data-lucide="folder" class="w-4 h-4"></i> Arsip Laporan</button>
      ${hasMultipleYears ? `<span>/</span><button onclick="openRiwayatYear('${yr}')" class="text-slate-500 hover:text-brand-600">${yr}</button>` : ''}
      <span>/</span>
      <span class="text-slate-900 dark:text-white font-bold">${formatBulanTahun(my)}</span>
    `;

    foldersEl.classList.add('hidden');
    docEl.classList.remove('hidden');
    actionsEl.classList.remove('hidden');
    renderLaporanDocument(my);
    lucide.createIcons();
    return;
  }

  docEl.classList.add('hidden');
  actionsEl.classList.add('hidden');
  foldersEl.classList.remove('hidden');

  if (uniquePeriods.length === 0) {
    bcEl.innerHTML = `<span class="text-slate-800 dark:text-white font-bold">Arsip Laporan</span>`;
    foldersEl.innerHTML = `<div class="col-span-full py-12 text-center text-sm text-slate-400">Belum ada riwayat laporan tersimpan.</div>`;
    return;
  }

  if (hasMultipleYears && !AppState.riwayatState.selectedYear) {
    bcEl.innerHTML = `<span class="text-slate-800 dark:text-white font-bold flex items-center gap-1.5"><i data-lucide="folder" class="w-4 h-4 text-brand-600"></i> Arsip Laporan (Per Tahun)</span>`;
    foldersEl.innerHTML = uniqueYears.map(yr => {
      const countMonths = uniquePeriods.filter(p => p.startsWith(yr)).length;
      return `
        <div onclick="openRiwayatYear('${yr}')" class="group bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 hover:border-brand-500 cursor-pointer transition-all flex flex-col items-center text-center shadow-2xs">
          <div class="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-500/10 text-amber-500 flex items-center justify-center mb-3 group-hover:scale-105 transition-transform">
            <i data-lucide="folder" class="w-8 h-8 fill-amber-400/30"></i>
          </div>
          <h4 class="text-sm font-bold text-slate-900 dark:text-white">Tahun ${yr}</h4>
          <p class="text-[11px] text-slate-400 mt-0.5">${countMonths} Laporan Bulanan</p>
        </div>
      `;
    }).join('');
  } else {
    const targetYear = AppState.riwayatState.selectedYear;
    const periodsToShow = targetYear
      ? uniquePeriods.filter(p => p.startsWith(targetYear))
      : uniquePeriods;

    bcEl.innerHTML = targetYear
      ? `<button onclick="resetRiwayatRoot()" class="text-slate-500 hover:text-brand-600">Arsip Laporan</button> <span>/</span> <span class="text-slate-900 dark:text-white font-bold">Tahun ${targetYear}</span>`
      : `<span class="text-slate-800 dark:text-white font-bold flex items-center gap-1.5"><i data-lucide="folder" class="w-4 h-4 text-brand-600"></i> Arsip Laporan Bulanan</span>`;

    foldersEl.innerHTML = periodsToShow.map(my => {
      const totalUnits = AppState.laporan.filter(l => l.bulan_tahun === my).length;
      return `
        <div onclick="openRiwayatMonth('${my}')" class="group bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 hover:border-brand-500 cursor-pointer transition-all flex flex-col items-center text-center shadow-2xs">
          <div class="w-14 h-14 rounded-2xl bg-brand-50 dark:bg-brand-500/10 text-brand-600 dark:text-brand-400 flex items-center justify-center mb-3 group-hover:scale-105 transition-transform">
            <i data-lucide="folder-open" class="w-8 h-8"></i>
          </div>
          <h4 class="text-sm font-bold text-slate-900 dark:text-white">${formatBulanTahun(my)}</h4>
          <p class="text-[11px] text-slate-400 mt-0.5">${totalUnits} Unit Tercatat</p>
        </div>
      `;
    }).join('');
  }

  lucide.createIcons();
}

function resetRiwayatRoot() {
  AppState.riwayatState.selectedYear = null;
  AppState.riwayatState.selectedMonthYear = null;
  renderRiwayat();
}

function openRiwayatYear(yr) {
  AppState.riwayatState.selectedYear = yr;
  AppState.riwayatState.selectedMonthYear = null;
  renderRiwayat();
}

function openRiwayatMonth(my) {
  AppState.riwayatState.selectedMonthYear = my;
  renderRiwayat();
}

function sortLaporanDoc(col) {
  const st = AppState.riwayatState;
  if (st.docSortCol === col) {
    st.docSortDir = st.docSortDir === 'asc' ? 'desc' : 'asc';
  } else {
    st.docSortCol = col;
    st.docSortDir = 'asc';
  }
  renderLaporanDocument(st.selectedMonthYear);
}

function updateDocPrintDate() {
  const kota = document.getElementById('doc-custom-kota').value.trim() || 'Jember';
  const dateVal = document.getElementById('doc-custom-date').value;
  const formatted = dateVal ? formatTanggalIndo(dateVal) : formatTanggalIndo(new Date().toISOString().split('T')[0]);
  document.getElementById('doc-sign-date').textContent = `${kota}, ${formatted}`;
}

function renderLaporanDocument(bulanTahun) {
  const st = AppState.riwayatState;
  const rows = AppState.laporan.filter(l => l.bulan_tahun === bulanTahun);

  rows.sort((a, b) => {
    const valA = String(a[st.docSortCol] || '');
    const valB = String(b[st.docSortCol] || '');
    return st.docSortDir === 'asc'
      ? valA.localeCompare(valB, undefined, { numeric: true })
      : valB.localeCompare(valA, undefined, { numeric: true });
  });

  document.getElementById('doc-instansi-name').textContent = AppState.profil.nama_instansi || 'MAN 1 Jember';
  document.getElementById('doc-lab-name').textContent = AppState.profil.nama_lembaga || 'LABORATORIUM KOMPUTER BARU';
  document.getElementById('doc-periode-label').textContent = `Periode Laporan: ${formatBulanTahun(bulanTahun)}`;
  document.getElementById('doc-petugas-name').textContent = AppState.profil.nama_petugas || 'Petugas Laboratorium';

  const logoSrc = AppState.profil.logo_base64 || AppState.profil.logo_url;
  const logoWrap = document.getElementById('doc-logo-container');
  logoWrap.innerHTML = logoSrc
    ? `<img src="${logoSrc}" class="w-16 h-16 sm:w-18 sm:h-18 object-contain">`
    : `<div class="w-14 h-14 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-lg">LAB</div>`;

  updateDocPrintDate();

  const tbody = document.getElementById('doc-table-body');
  tbody.innerHTML = rows.map((r, idx) => {
    const kondisiCellClass = r.kondisi === 'Baik'
      ? 'bg-emerald-100 text-emerald-800 font-bold text-center'
      : r.kondisi === 'Rusak Ringan'
      ? 'bg-amber-100 text-amber-800 font-bold text-center'
      : 'bg-rose-100 text-rose-800 font-bold text-center';

    return `
      <tr>
        <td class="border border-slate-400 py-2 px-3 text-center">${idx + 1}</td>
        <td class="border border-slate-400 py-2 px-3 font-mono font-bold text-center text-slate-900">${escapeHtml(r.no_unit)}</td>
        <td class="border border-slate-400 py-2 px-3">${escapeHtml(r.merk)}</td>
        <td class="border border-slate-400 py-2 px-3 ${kondisiCellClass}">${escapeHtml(r.kondisi)}</td>
        <td class="border border-slate-400 py-2 px-3">${escapeHtml(r.keterangan || '-')}</td>
      </tr>
    `;
  }).join('');
}

function exportLaporanPDF() {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF('p', 'mm', 'a4');
  const bulanTahun = AppState.riwayatState.selectedMonthYear;
  const instansiName = AppState.profil.nama_instansi || 'MAN 1 Jember';
  const labName = AppState.profil.nama_lembaga || 'LABORATORIUM KOMPUTER BARU';
  const petugasName = AppState.profil.nama_petugas || 'Petugas Laboratorium';

  const logoData = AppState.profil.logo_base64 || (AppState.profil.logo_url && AppState.profil.logo_url.startsWith('data:image') ? AppState.profil.logo_url : '');
  if (logoData) {
    try {
      const props = doc.getImageProperties(logoData);
      const maxBox = 20;
      let drawW = maxBox;
      let drawH = maxBox;
      if (props.width && props.height) {
        const ratio = props.width / props.height;
        if (ratio > 1) {
          drawH = maxBox / ratio;
        } else {
          drawW = maxBox * ratio;
        }
      }
      const imgX = 16 + (maxBox - drawW) / 2;
      const imgY = 12 + (maxBox - drawH) / 2;
      const imgFormat = logoData.includes('image/png') ? 'PNG' : 'JPEG';
      doc.addImage(logoData, imgFormat, imgX, imgY, drawW, drawH);
    } catch (err) {
      console.warn('Logo tidak dapat dirender ke PDF:', err);
    }
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text(instansiName.toUpperCase(), 105, 16, { align: 'center' });

  doc.setFontSize(12);
  doc.text(labName.toUpperCase(), 105, 22, { align: 'center' });

  doc.setFontSize(10);
  doc.text('LAPORAN KONDISI PERANGKAT KOMPUTER DAN LAPTOP', 105, 27.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Periode: ${formatBulanTahun(bulanTahun)}`, 105, 32.5, { align: 'center' });

  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.8);
  doc.line(14, 36, 196, 36);
  doc.setLineWidth(0.25);
  doc.line(14, 37.2, 196, 37.2);

  const trs = document.querySelectorAll('#doc-table-body tr');
  const tableBody = Array.from(trs).map(tr =>
    Array.from(tr.querySelectorAll('td')).map(td => td.textContent.trim())
  );

  doc.autoTable({
    startY: 42,
    head: [['No.', 'No. Unit', 'Merk', 'Kondisi', 'Keterangan']],
    body: tableBody,
    theme: 'grid',
    headStyles: {
      fillColor: [215, 220, 226],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      halign: 'center',
      lineColor: [148, 163, 184],
      lineWidth: 0.25
    },
    styles: {
      fontSize: 9,
      cellPadding: 2.8,
      textColor: [15, 23, 42],
      lineColor: [180, 188, 198],
      lineWidth: 0.2,
      valign: 'middle'
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 13 },
      1: { halign: 'center', cellWidth: 27, fontStyle: 'bold' },
      2: { cellWidth: 34 },
      3: { halign: 'center', cellWidth: 34, fontStyle: 'bold' }
    },
    didParseCell: function(data) {
      if (data.section === 'body') {
        if (data.column.index === 1) {
          data.cell.styles.fontStyle = 'bold';
        }
        if (data.column.index === 3) {
          const val = String(data.cell.raw || '').trim();
          data.cell.styles.fontStyle = 'bold';
          if (val === 'Baik') {
            data.cell.styles.fillColor = [220, 252, 231];
            data.cell.styles.textColor = [21, 128, 61];
          } else if (val === 'Rusak Ringan') {
            data.cell.styles.fillColor = [254, 249, 195];
            data.cell.styles.textColor = [161, 98, 7];
          } else if (val === 'Rusak Berat') {
            data.cell.styles.fillColor = [254, 226, 226];
            data.cell.styles.textColor = [185, 28, 28];
          }
        }
      }
    }
  });

  let finalY = doc.lastAutoTable.finalY + 14;
  if (finalY > 255) {
    doc.addPage();
    finalY = 22;
  }

  const signCenterX = 160;
  const dateText = document.getElementById('doc-sign-date').textContent;

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(dateText, signCenterX, finalY, { align: 'center' });
  doc.text('Petugas Laboratorium,', signCenterX, finalY + 5, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.text(petugasName, signCenterX, finalY + 26, { align: 'center' });
  const textWidth = doc.getTextWidth(petugasName);
  doc.setLineWidth(0.3);
  doc.line(signCenterX - textWidth / 2, finalY + 27, signCenterX + textWidth / 2, finalY + 27);

  doc.save(`Laporan_Kondisi_${instansiName.replace(/\s+/g, '_')}_${bulanTahun}.pdf`);
  showToast('File PDF berhasil diunduh!');
}

// ==================== 5. INVENTARIS BARANG ====================
function renderInventarisTable() {
  const q = document.getElementById('search-inventaris').value.toLowerCase();
  const st = AppState.tableState.inventaris;
  const isAdmin = AppState.auth.isAdmin;

  let filtered = AppState.inventaris.filter(item =>
    item.nama_barang.toLowerCase().includes(q) ||
    item.kondisi.toLowerCase().includes(q) ||
    item.tahun.includes(q) ||
    item.keterangan.toLowerCase().includes(q)
  );

  filtered.sort((a, b) => {
    let valA = a[st.sortCol] || '';
    let valB = b[st.sortCol] || '';
    if (['id', 'jumlah', 'tahun'].includes(st.sortCol)) {
      return st.sortDir === 'asc' ? Number(valA) - Number(valB) : Number(valB) - Number(valA);
    }
    return st.sortDir === 'asc'
      ? String(valA).localeCompare(String(valB))
      : String(valB).localeCompare(String(valA));
  });

  const totalItems = filtered.length;
  const isAll = st.perPage === 'all';
  const effectivePerPage = isAll ? Math.max(1, totalItems) : Number(st.perPage);
  const totalPages = isAll ? 1 : Math.max(1, Math.ceil(totalItems / effectivePerPage));
  if (st.page > totalPages) st.page = totalPages;

  const start = isAll ? 0 : (st.page - 1) * effectivePerPage;
  const paged = isAll ? filtered : filtered.slice(start, start + effectivePerPage);

  const tbody = document.getElementById('tbody-inventaris');
  if (paged.length === 0) {
    tbody.innerHTML = `<tr><td colspan="${isAdmin ? 7 : 6}" class="py-10 text-center text-xs text-slate-400">Tidak ada barang inventaris ditemukan.</td></tr>`;
  } else {
    tbody.innerHTML = paged.map(item => `
      <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
        <td class="py-3 px-4 font-mono text-xs text-slate-400">#${escapeHtml(item.id)}</td>
        <td class="py-3 px-4 font-semibold text-slate-800 dark:text-slate-100">${escapeHtml(item.nama_barang)}</td>
        <td class="py-3 px-4 font-mono text-xs font-bold">${escapeHtml(item.jumlah)} Unit</td>
        <td class="py-3 px-4">${getStatusBadge(item.kondisi)}</td>
        <td class="py-3 px-4 font-mono text-xs text-slate-500">${escapeHtml(item.tahun)}</td>
        <td class="py-3 px-4 text-xs text-slate-500 max-w-xs truncate">${escapeHtml(item.keterangan || '-')}</td>
        ${isAdmin ? `
          <td class="py-3 px-4 text-right space-x-1">
            <button onclick="openInventarisModal('${item.id}')" class="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-brand-50 dark:hover:bg-slate-800"><i data-lucide="pencil" class="w-4 h-4"></i></button>
            <button onclick="deleteEntity('Inventaris', '${item.id}')" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-slate-800"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
          </td>
        ` : ''}
      </tr>
    `).join('');
  }

  renderPaginationUI(
    'pagination-inventaris',
    st,
    totalItems,
    totalPages,
    newPage => { st.page = newPage; renderInventarisTable(); },
    newPerPage => { st.perPage = newPerPage; st.page = 1; renderInventarisTable(); }
  );
  lucide.createIcons();
}

function openInventarisModal(id = null) {
  if (!AppState.auth.isAdmin) return openAdminLoginModal();
  const modal = document.getElementById('modal-inventaris');
  if (id) {
    const item = AppState.inventaris.find(i => String(i.id) === String(id));
    document.getElementById('modal-inventaris-title').textContent = 'Edit Barang Inventaris';
    document.getElementById('inv-id').value = item.id;
    document.getElementById('inv-nama').value = item.nama_barang;
    document.getElementById('inv-jumlah').value = item.jumlah;
    document.getElementById('inv-kondisi').value = item.kondisi;
    document.getElementById('inv-tahun').value = item.tahun;
    document.getElementById('inv-ket').value = item.keterangan;
  } else {
    document.getElementById('modal-inventaris-title').textContent = 'Tambah Barang Inventaris';
    document.getElementById('inv-id').value = '';
    document.getElementById('inv-nama').value = '';
    document.getElementById('inv-jumlah').value = 1;
    document.getElementById('inv-kondisi').value = 'Baik';
    document.getElementById('inv-tahun').value = new Date().getFullYear();
    document.getElementById('inv-ket').value = '';
  }
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

async function saveInventarisForm(e) {
  e.preventDefault();
  const id = document.getElementById('inv-id').value;
  const record = {
    id: id || '',
    nama_barang: document.getElementById('inv-nama').value.trim(),
    jumlah: document.getElementById('inv-jumlah').value,
    kondisi: document.getElementById('inv-kondisi').value,
    tahun: document.getElementById('inv-tahun').value,
    keterangan: document.getElementById('inv-ket').value.trim() || '-'
  };

  setButtonLoading('btn-save-inventaris', true, 'Menyimpan...');
  AppState.pendingSyncCount++;

  try {
    const saved = await callApi('saveRecord', { sheetName: 'Inventaris', record });
    AppState.pendingSyncCount = Math.max(0, AppState.pendingSyncCount - 1);
    setButtonLoading('btn-save-inventaris', false);

    if (id) {
      const idx = AppState.inventaris.findIndex(i => String(i.id) === String(id));
      if (idx !== -1) AppState.inventaris[idx] = saved;
    } else {
      AppState.inventaris.push(saved);
    }

    closeModal('modal-inventaris');
    renderInventarisTable();
    showToast('Barang inventaris tersimpan permanen!');
  } catch (err) {
    AppState.pendingSyncCount = Math.max(0, AppState.pendingSyncCount - 1);
    setButtonLoading('btn-save-inventaris', false);
    handleServerError(err, 'Gagal menyimpan barang');
  }
}

// ==================== 6. KEGIATAN LAB ====================
function renderKegiatanCards() {
  const q = document.getElementById('search-kegiatan').value.toLowerCase();
  const sortMode = document.getElementById('sort-kegiatan').value;
  const st = AppState.tableState.kegiatan;
  const isAdmin = AppState.auth.isAdmin;

  let filtered = AppState.kegiatan.filter(k =>
    k.nama_kegiatan.toLowerCase().includes(q) ||
    k.pj.toLowerCase().includes(q) ||
    (k.catatan || '').toLowerCase().includes(q)
  );

  filtered.sort((a, b) => {
    if (sortMode === 'newest') return (b.tgl_mulai || '').localeCompare(a.tgl_mulai || '');
    if (sortMode === 'oldest') return (a.tgl_mulai || '').localeCompare(b.tgl_mulai || '');
    if (sortMode === 'name-asc') return a.nama_kegiatan.localeCompare(b.nama_kegiatan);
    return 0;
  });

  const totalItems = filtered.length;
  const isAll = st.perPage === 'all';
  const effectivePerPage = isAll ? Math.max(1, totalItems) : Number(st.perPage);
  const totalPages = isAll ? 1 : Math.max(1, Math.ceil(totalItems / effectivePerPage));
  if (st.page > totalPages) st.page = totalPages;

  const start = isAll ? 0 : (st.page - 1) * effectivePerPage;
  const paged = isAll ? filtered : filtered.slice(start, start + effectivePerPage);

  const grid = document.getElementById('kegiatan-news-grid');
  if (paged.length === 0) {
    grid.innerHTML = `<div class="col-span-full py-16 text-center text-sm text-slate-400 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800">Belum ada kegiatan laboratorium yang sesuai pencarian.</div>`;
  } else {
    grid.innerHTML = paged.map(k => {
      const tglLabel = k.tgl_mulai === k.tgl_selesai
        ? formatTanggalIndo(k.tgl_mulai)
        : `${formatTanggalIndo(k.tgl_mulai)} - ${formatTanggalIndo(k.tgl_selesai)}`;
      const imgSrc = AppState.mediaCache[k.foto_url] || k.foto_preview_base64 || k.foto_url;

      return `
        <article class="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden flex flex-col justify-between shadow-2xs hover:shadow-md transition-all">
          <div>
            <div onclick="openDetailKegiatan('${k.id}')" class="relative aspect-video bg-slate-100 dark:bg-slate-800 overflow-hidden cursor-pointer">
              ${imgSrc
                ? `<img src="${imgSrc}" onerror="handleDriveImageFallback(this, '${escapeHtml(k.foto_url)}')" alt="${escapeHtml(k.nama_kegiatan)}" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300">`
                : `<div class="w-full h-full flex flex-col items-center justify-center text-slate-400">
                    <i data-lucide="image" class="w-8 h-8 mb-1 opacity-60"></i>
                    <span class="text-[11px]">Dokumentasi Kegiatan</span>
                  </div>`}
              <span class="absolute top-3 right-3 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-900/75 text-white backdrop-blur-xs">
                ${escapeHtml(k.jumlah_peserta)} Peserta
              </span>
            </div>

            <div class="p-5">
              <div class="flex items-center gap-2 text-[11px] font-medium text-brand-600 dark:text-brand-400 mb-2">
                <i data-lucide="calendar" class="w-3.5 h-3.5 shrink-0"></i>
                <span>${tglLabel}</span>
                <span>•</span>
                <span class="font-mono">${escapeHtml(k.jam_mulai)} - ${escapeHtml(k.jam_selesai)}</span>
              </div>

              <h3 onclick="openDetailKegiatan('${k.id}')" class="text-base font-bold text-slate-900 dark:text-white line-clamp-2 cursor-pointer group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
                ${escapeHtml(k.nama_kegiatan)}
              </h3>

              <p class="text-xs text-slate-500 dark:text-slate-400 mt-2 line-clamp-2">
                ${escapeHtml(k.catatan || 'Tidak ada catatan tambahan.')}
              </p>
            </div>
          </div>

          <div class="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
            <span class="text-slate-500 truncate max-w-[55%]" title="Penanggung Jawab">
              PJ: <strong class="text-slate-700 dark:text-slate-300">${escapeHtml(k.pj)}</strong>
            </span>
            <div class="flex items-center gap-1">
              <button onclick="openDetailKegiatan('${k.id}')" class="px-2.5 py-1 rounded-lg font-semibold text-brand-600 dark:text-brand-400 hover:bg-brand-50 dark:hover:bg-brand-500/10">Detail</button>
              ${isAdmin ? `
                <button onclick="openKegiatanModal('${k.id}')" class="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white" title="Edit"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                <button onclick="deleteEntity('Kegiatan', '${k.id}')" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600" title="Hapus"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
              ` : ''}
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  renderPaginationUI(
    'pagination-kegiatan',
    st,
    totalItems,
    totalPages,
    newPage => { st.page = newPage; renderKegiatanCards(); },
    newPerPage => { st.perPage = newPerPage; st.page = 1; renderKegiatanCards(); }
  );
  lucide.createIcons();
}

function openKegiatanModal(id = null) {
  if (!AppState.auth.isAdmin) return openAdminLoginModal();
  const modal = document.getElementById('modal-kegiatan');
  AppState.tempImages.kegiatan = '';
  document.getElementById('keg-foto-file').value = '';

  if (id) {
    const k = AppState.kegiatan.find(item => String(item.id) === String(id));
    document.getElementById('modal-kegiatan-title').textContent = 'Edit Kegiatan Lab';
    document.getElementById('keg-id').value = k.id;
    document.getElementById('keg-nama').value = k.nama_kegiatan;
    document.getElementById('keg-tgl-mulai').value = k.tgl_mulai;
    document.getElementById('keg-tgl-selesai').value = k.tgl_selesai;
    document.getElementById('keg-jam-mulai').value = k.jam_mulai;
    document.getElementById('keg-jam-selesai').value = k.jam_selesai;
    document.getElementById('keg-pj').value = k.pj;
    document.getElementById('keg-peserta').value = k.jumlah_peserta;
    document.getElementById('keg-catatan').value = k.catatan;

    const prevSrc = AppState.mediaCache[k.foto_url] || k.foto_preview_base64 || k.foto_url;
    if (prevSrc) {
      const previewImg = document.getElementById('keg-foto-preview');
      previewImg.dataset.fallbackTried = '0';
      previewImg.src = prevSrc;
      previewImg.onerror = () => handleDriveImageFallback(previewImg, k.foto_url);
      document.getElementById('keg-foto-preview-box').classList.remove('hidden');
    } else {
      document.getElementById('keg-foto-preview-box').classList.add('hidden');
    }
  } else {
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('modal-kegiatan-title').textContent = 'Tambah Kegiatan Lab';
    document.getElementById('keg-id').value = '';
    document.getElementById('keg-nama').value = '';
    document.getElementById('keg-tgl-mulai').value = today;
    document.getElementById('keg-tgl-selesai').value = today;
    document.getElementById('keg-jam-mulai').value = '08:00';
    document.getElementById('keg-jam-selesai').value = '12:00';
    document.getElementById('keg-pj').value = '';
    document.getElementById('keg-peserta').value = 30;
    document.getElementById('keg-catatan').value = '';
    document.getElementById('keg-foto-preview-box').classList.add('hidden');
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

async function saveKegiatanForm(e) {
  e.preventDefault();
  const id = document.getElementById('keg-id').value;
  const existing = id ? AppState.kegiatan.find(k => String(k.id) === String(id)) : null;
  const finalFoto = AppState.tempImages.kegiatan || (existing ? existing.foto_url : '');

  const record = {
    id: id || '',
    nama_kegiatan: document.getElementById('keg-nama').value.trim(),
    tgl_mulai: document.getElementById('keg-tgl-mulai').value,
    tgl_selesai: document.getElementById('keg-tgl-selesai').value,
    jam_mulai: document.getElementById('keg-jam-mulai').value,
    jam_selesai: document.getElementById('keg-jam-selesai').value,
    pj: document.getElementById('keg-pj').value.trim(),
    jumlah_peserta: document.getElementById('keg-peserta').value,
    catatan: document.getElementById('keg-catatan').value.trim(),
    foto_url: finalFoto
  };

  setButtonLoading('btn-save-kegiatan', true, 'Menyimpan ke Server...');
  AppState.pendingSyncCount++;

  try {
    const saved = await callApi('saveRecord', { sheetName: 'Kegiatan', record });
    AppState.pendingSyncCount = Math.max(0, AppState.pendingSyncCount - 1);
    setButtonLoading('btn-save-kegiatan', false);

    if (saved.foto_url && saved.foto_preview_base64) {
      AppState.mediaCache[saved.foto_url] = saved.foto_preview_base64;
    }

    if (id) {
      const idx = AppState.kegiatan.findIndex(k => String(k.id) === String(id));
      if (idx !== -1) AppState.kegiatan[idx] = saved;
    } else {
      AppState.kegiatan.unshift(saved);
    }

    AppState.tempImages.kegiatan = '';
    closeModal('modal-kegiatan');
    renderKegiatanCards();
    showToast('Kegiatan berhasil tersimpan permanen di database!');
  } catch (err) {
    AppState.pendingSyncCount = Math.max(0, AppState.pendingSyncCount - 1);
    setButtonLoading('btn-save-kegiatan', false);
    handleServerError(err, 'Gagal menyimpan kegiatan');
  }
}

function openDetailKegiatan(id) {
  const k = AppState.kegiatan.find(item => String(item.id) === String(id));
  if (!k) return;

  const imgEl = document.getElementById('detail-keg-img');
  const imgSrc = AppState.mediaCache[k.foto_url] || k.foto_preview_base64 || k.foto_url;
  imgEl.dataset.fallbackTried = '0';
  imgEl.src = imgSrc || 'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=900&q=80';
  imgEl.onerror = () => handleDriveImageFallback(imgEl, k.foto_url);

  document.getElementById('detail-keg-title').textContent = k.nama_kegiatan;
  document.getElementById('detail-keg-date').textContent = k.tgl_mulai === k.tgl_selesai
    ? formatTanggalIndo(k.tgl_mulai)
    : `${formatTanggalIndo(k.tgl_mulai)} s/d ${formatTanggalIndo(k.tgl_selesai)}`;
  document.getElementById('detail-keg-time').textContent = `${k.jam_mulai} - ${k.jam_selesai} WIB`;
  document.getElementById('detail-keg-peserta').textContent = `${k.jumlah_peserta} Peserta`;
  document.getElementById('detail-keg-pj').textContent = k.pj;
  document.getElementById('detail-keg-catatan').textContent = k.catatan || 'Tidak ada catatan tambahan untuk kegiatan ini.';

  const modal = document.getElementById('modal-detail-kegiatan');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  lucide.createIcons();
}

// ==================== 7. EDIT PROFIL ====================
function applyProfilUI() {
  const instansiName = AppState.profil.nama_instansi || 'MAN 1 Jember';
  const labName = AppState.profil.nama_lembaga || 'LABORATORIUM KOMPUTER BARU';
  document.getElementById('sidebar-lab-name').textContent = labName;
  document.getElementById('sidebar-instansi-name').textContent = instansiName;
  document.title = `LABKOM.NEW | ${labName} - ${instansiName}`;

  const logoWrap = document.getElementById('sidebar-logo-wrap');
  const logoSrc = AppState.profil.logo_base64 || AppState.profil.logo_url;
  if (logoSrc) {
    logoWrap.className = 'w-9 h-9 rounded-xl bg-transparent flex items-center justify-center shrink-0 overflow-hidden';
    logoWrap.innerHTML = `<img src="${logoSrc}" class="w-full h-full object-contain">`;
  }
}

function loadProfilForm() {
  AppState.tempImages.logo = '';
  document.getElementById('profil-logo-file').value = '';
  document.getElementById('profil-nama-instansi').value = AppState.profil.nama_instansi || 'MAN 1 Jember';
  document.getElementById('profil-nama-lembaga').value = AppState.profil.nama_lembaga || 'LABORATORIUM KOMPUTER BARU';
  document.getElementById('profil-nama-petugas').value = AppState.profil.nama_petugas || 'Petugas Laboratorium';

  const prevEl = document.getElementById('profil-logo-preview');
  const logoSrc = AppState.profil.logo_base64 || AppState.profil.logo_url;
  if (logoSrc) {
    prevEl.innerHTML = `<img src="${logoSrc}" class="w-full h-full object-contain">`;
  } else {
    prevEl.innerHTML = `<i data-lucide="image" class="w-6 h-6 text-slate-400"></i>`;
    lucide.createIcons();
  }
}

async function saveProfilForm(e) {
  e.preventDefault();
  const newLogoBase64 = AppState.tempImages.logo || '';
  const record = {
    id: '1',
    nama_instansi: document.getElementById('profil-nama-instansi').value.trim(),
    nama_lembaga: document.getElementById('profil-nama-lembaga').value.trim(),
    nama_petugas: document.getElementById('profil-nama-petugas').value.trim(),
    logo_url: newLogoBase64 || AppState.profil.logo_url || ''
  };

  setButtonLoading('btn-save-profil', true, 'Menyimpan Profil & Logo...');
  AppState.pendingSyncCount++;

  try {
    const saved = await callApi('saveRecord', { sheetName: 'Profil', record });
    AppState.pendingSyncCount = Math.max(0, AppState.pendingSyncCount - 1);
    setButtonLoading('btn-save-profil', false);

    AppState.profil = {
      ...AppState.profil,
      ...saved,
      logo_base64: saved.logo_base64 || newLogoBase64 || AppState.profil.logo_base64 || ''
    };
    AppState.tempImages.logo = '';
    applyProfilUI();
    showToast('Profil & logo berhasil tersimpan permanen!');
  } catch (err) {
    AppState.pendingSyncCount = Math.max(0, AppState.pendingSyncCount - 1);
    setButtonLoading('btn-save-profil', false);
    handleServerError(err, 'Gagal menyimpan profil');
  }
}

// ==================== SHARED UTILITIES ====================
async function deleteEntity(sheetName, id) {
  if (!AppState.auth.isAdmin) return openAdminLoginModal();
  if (!confirm('Yakin ingin menghapus data ini secara permanen?')) return;

  AppState.pendingSyncCount++;
  showToast('Menghapus data dari server...', 'sync');

  try {
    await callApi('deleteRecord', { sheetName, id });
    AppState.pendingSyncCount = Math.max(0, AppState.pendingSyncCount - 1);

    if (sheetName === 'Komputer') {
      AppState.komputer = AppState.komputer.filter(k => String(k.id) !== String(id));
      renderKomputerTable();
    } else if (sheetName === 'Inventaris') {
      AppState.inventaris = AppState.inventaris.filter(i => String(i.id) !== String(id));
      renderInventarisTable();
    } else if (sheetName === 'Kegiatan') {
      AppState.kegiatan = AppState.kegiatan.filter(k => String(k.id) !== String(id));
      renderKegiatanCards();
    }
    showToast('Data berhasil dihapus permanen.');
  } catch (err) {
    AppState.pendingSyncCount = Math.max(0, AppState.pendingSyncCount - 1);
    handleServerError(err, 'Gagal menghapus data');
  }
}

function closeModal(id) {
  const m = document.getElementById(id);
  m.classList.add('hidden');
  m.classList.remove('flex');
}

function getStatusBadge(kondisi) {
  if (kondisi === 'Baik') {
    return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20">Baik</span>`;
  }
  if (kondisi === 'Rusak Ringan') {
    return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/70 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20">Rusak Ringan</span>`;
  }
  return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/70 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20">Rusak Berat</span>`;
}

function formatBulanTahun(ym) {
  if (!ym || !ym.includes('-')) return ym;
  const [y, m] = ym.split('-');
  return `${NAMA_BULAN[parseInt(m, 10) - 1]} ${y}`;
}

function formatTanggalIndo(isoDate) {
  if (!isoDate || !isoDate.includes('-')) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${parseInt(d, 10)} ${NAMA_BULAN[parseInt(m, 10) - 1]} ${y}`;
}

function renderPaginationUI(containerId, st, totalItems, totalPages, onPageChange, onPerPageChange) {
  const container = document.getElementById(containerId);
  const isAll = st.perPage === 'all';
  const effectivePerPage = isAll ? totalItems : Number(st.perPage);
  const startItem = totalItems === 0 ? 0 : (isAll ? 1 : (st.page - 1) * effectivePerPage + 1);
  const endItem = isAll ? totalItems : Math.min(st.page * effectivePerPage, totalItems);

  container.innerHTML = `
    <div class="flex flex-wrap items-center gap-3">
      <div class="flex items-center gap-1.5">
        <span>Tampilkan</span>
        <select id="${containerId}-perpage" class="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-brand-500">
          <option value="20" ${String(st.perPage) === '20' ? 'selected' : ''}>20</option>
          <option value="50" ${String(st.perPage) === '50' ? 'selected' : ''}>50</option>
          <option value="100" ${String(st.perPage) === '100' ? 'selected' : ''}>100</option>
          <option value="all" ${String(st.perPage) === 'all' ? 'selected' : ''}>Semua</option>
        </select>
        <span>data</span>
      </div>
      <span class="hidden sm:inline text-slate-300 dark:text-slate-700">|</span>
      <div>Menampilkan <strong>${startItem}-${endItem}</strong> dari <strong>${totalItems}</strong> data</div>
    </div>
    <div class="flex items-center gap-1.5">
      <button ${st.page <= 1 || isAll ? 'disabled' : ''} id="${containerId}-prev" class="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium">Sebelumnya</button>
      <span class="px-2 font-semibold text-slate-700 dark:text-slate-300">Hal ${st.page} / ${totalPages}</span>
      <button ${st.page >= totalPages || isAll ? 'disabled' : ''} id="${containerId}-next" class="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium">Berikutnya</button>
    </div>
  `;

  const perPageSelect = document.getElementById(`${containerId}-perpage`);
  const prevBtn = document.getElementById(`${containerId}-prev`);
  const nextBtn = document.getElementById(`${containerId}-next`);
  if (perPageSelect && onPerPageChange) {
    perPageSelect.onchange = e => {
      const val = e.target.value === 'all' ? 'all' : Number(e.target.value);
      onPerPageChange(val);
    };
  }
  if (prevBtn) prevBtn.onclick = () => onPageChange(st.page - 1);
  if (nextBtn) nextBtn.onclick = () => onPageChange(st.page + 1);
}
