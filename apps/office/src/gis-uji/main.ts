/* eslint-disable @typescript-eslint/no-explicit-any -- local trial page with untyped Leaflet from a script tag */
import "leaflet/dist/leaflet.css";
import dapilRaw from "./dapil.json";
import {
  CANVASSING_DISCLAIMER, CanvassingRuleError, allowedNext, canvassingLabel, summarize, transition,
  type CanvassingEvent, type CanvassingStatus as CvStatus, type CanvassingUnit,
} from "../gis-canvassing";

type MapView = "kampanye" | "quickcount";
type LayerMode = "keseluruhan" | "kegiatan" | "saksi" | "logistik" | "canvasing" | "qc_suara" | "qc_tps" | "dapil";
type CanvasingStatus = "belum" | "staf" | "siap_pimpinan" | "dikunjungi";

interface RwPoint {
  rw: string;
  status: CanvasingStatus;
  kkTerdata: number;
  lat: number;
  lng: number;
}

interface KelurahanItem {
  kode: string;
  nama: string;
  dpt: number;
  progres: number;
  saksiTerisi: number;
  saksiTotal: number;
  qcSuaraPct: number;
  lat: number;
  lng: number;
  rwList: RwPoint[];
}

interface DistrictProps {
  id: string;
  kodeWilayah: string;
  nama: string;
  dapil: number;
  dpt: number;
  targetSuara: number;
  realisasiSuara: number;
  agendaSelesai: number;
  agendaTarget: number;
  poraFinal: number;
  anggaranSerap: number;
  saksiTerisi: number;
  saksiTotal: number;
  korcam: string;
  apkCount: number;
  aspirasiCount: number;
  skorKeseluruhan: number;
  canvasingPct: number;
  tpsMasuk: number;
  suaraKita: number;
  suaraPesaing: number;
  suaraSah: number;
  status: "kuat" | "rawan" | "kosong";
  center: [number, number];
  kelurahan: KelurahanItem[];
}

interface FieldPoint {
  id: string;
  kecId: string;
  jenis: "kegiatan" | "apk" | "aspirasi";
  judul: string;
  lat: number;
  lng: number;
}

const KODE_KEC_JAKARTA: Record<string, string> = {
  "Gambir": "31.71.01", "Sawah Besar": "31.71.02", "Kemayoran": "31.71.03", "Senen": "31.71.04",
  "Cempaka Putih": "31.71.05", "Menteng": "31.71.06", "Tanah Abang": "31.71.07", "Johar Baru": "31.71.08",
  "Penjaringan": "31.72.01", "Tanjung Priok": "31.72.02", "Koja": "31.72.03", "Cilincing": "31.72.04",
  "Pademangan": "31.72.05", "Kelapa Gading": "31.72.06",
  "Cengkareng": "31.73.01", "Grogol Petamburan": "31.73.02", "Taman Sari": "31.73.03", "Tambora": "31.73.04",
  "Kebon Jeruk": "31.73.05", "Kalideres": "31.73.06", "Palmerah": "31.73.07", "Kembangan": "31.73.08",
  "Tebet": "31.74.01", "Setiabudi": "31.74.02", "Mampang Prapatan": "31.74.03", "Pasar Minggu": "31.74.04",
  "Kebayoran Lama": "31.74.05", "Cilandak": "31.74.06", "Kebayoran Baru": "31.74.07", "Pancoran": "31.74.08",
  "Jagakarsa": "31.74.09", "Pesanggrahan": "31.74.10",
  "Matraman": "31.75.01", "Pulo Gadung": "31.75.02", "Jatinegara": "31.75.03", "Kramat Jati": "31.75.04",
  "Pasar Rebo": "31.75.05", "Cakung": "31.75.06", "Duren Sawit": "31.75.07", "Makasar": "31.75.08",
  "Ciracas": "31.75.09", "Cipayung": "31.75.10"
};

const KELURAHAN_SAMPLE: Record<string, string[]> = {
  "Gambir": ["Gambir", "Kebon Kelapa", "Petojo Selatan", "Duri Pulo", "Cideng", "Petojo Utara"],
  "Tanah Abang": ["Bendungan Hilir", "Karet Tengsin", "Kebon Melati", "Kebon Kacang", "Kampung Bali", "Petamburan", "Gelora"],
  "Menteng": ["Menteng", "Pegangsaan", "Cikini", "Kebon Sirih", "Gondangdia"],
  "Senen": ["Senen", "Kwitang", "Kenari", "Paseban", "Kramat", "Bungur"],
  "Cempaka Putih": ["Cempaka Putih Timur", "Cempaka Putih Barat", "Rawasari"],
  "Johar Baru": ["Johar Baru", "Kampung Rawa", "Galur", "Tanah Tinggi"],
  "Kemayoran": ["Kemayoran", "Kebon Kosong", "Harapan Mulya", "Serdang", "Gunung Sahari Selatan", "Cempaka Baru", "Sumur Batu", "Utan Panjang"],
  "Sawah Besar": ["Pasar Baru", "Gunung Sahari Utara", "Mangga Dua Selatan", "Karang Anyar", "Kartini"],
  "Pasar Minggu": ["Pejaten Barat", "Pejaten Timur", "Pasar Minggu", "Kebagusan", "Jati Padang", "Ragunan", "Cilandak Timur"],
  "Jagakarsa": ["Tanjung Barat", "Lenteng Agung", "Jagakarsa", "Ciganjur", "Srengseng Sawah", "Cipedak"]
};

const CANVASING_COLOR: Record<CanvasingStatus, string> = {
  belum: "#9ca3af",
  staf: "#eab308",
  siap_pimpinan: "#f97316",
  dikunjungi: "#16a34a"
};
const CANVASING_LABEL: Record<CanvasingStatus, string> = {
  belum: "Belum Digarap",
  staf: "Canvasing Staf",
  siap_pimpinan: "Siap Kunjungan Pimpinan",
  dikunjungi: "Dikunjungi Pimpinan"
};

const getEl = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function computeCenter(geometry: any): [number, number] {
  const lats: number[] = [], lngs: number[] = [];
  function walk(arr: any) {
    if (!Array.isArray(arr) || arr.length === 0) return;
    if (typeof arr[0] === "number" && typeof arr[1] === "number") {
      lngs.push(arr[0]); lats.push(arr[1]);
    } else for (const item of arr) walk(item);
  }
  walk(geometry?.coordinates);
  if (!lats.length) return [-6.21, 106.84];
  return [(Math.min(...lats) + Math.max(...lats)) / 2, (Math.min(...lngs) + Math.max(...lngs)) / 2];
}

const korcamPool = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Korcam Contoh ${n}`);
const statuses: CanvasingStatus[] = ["belum", "staf", "siap_pimpinan", "dikunjungi"];

const rawData = dapilRaw as any;
const enrichedFeatures = (rawData.features || []).map((f: any, idx: number) => {
  const p = f.properties || {};
  const nama = p.nama || p.name || `Wilayah ${idx + 1}`;
  const dapilNum = Number(p.dapil ?? 1);
  const kodeWilayah = KODE_KEC_JAKARTA[nama] || `31.70.${String(idx + 1).padStart(2, "0")}`;
  const id = p.id || kodeWilayah;
  const h = hashStr(nama);
  const center = computeCenter(f.geometry);

  const dpt = 28000 + (h % 45000);
  const targetSuara = Math.round(dpt * (0.32 + (h % 12) / 100));
  const realisasiSuara = Math.round(targetSuara * (0.42 + (h % 48) / 100));
  const agendaTarget = 10 + (h % 10);
  const agendaSelesai = Math.min(agendaTarget, 3 + (h % agendaTarget));
  const saksiTotal = Math.round(dpt / 380);
  const saksiTerisi = Math.min(saksiTotal, Math.round(saksiTotal * (0.50 + (h % 49) / 100)));
  const apkCount = 6 + (h % 24);
  const aspirasiCount = 2 + (h % 15);

  const pctKantor = (agendaSelesai / Math.max(1, agendaTarget)) * 100;
  const pctSaksi = (saksiTerisi / Math.max(1, saksiTotal)) * 100;
  const pctApk = Math.min(100, (apkCount / 22) * 100);

  const tpsMasuk = Math.min(saksiTotal, Math.round(saksiTotal * (0.55 + (h % 45) / 100)));
  const suaraSah = Math.round((tpsMasuk / Math.max(1, saksiTotal)) * dpt * 0.72);
  const shareKita = 0.26 + (h % 28) / 100;
  const suaraKita = Math.round(suaraSah * shareKita);
  const suaraPesaing = Math.round(suaraSah * (0.28 + ((h * 3) % 24) / 100));

  const kelNames = KELURAHAN_SAMPLE[nama] || [
    `Kelurahan contoh 1 (${nama})`, `Kelurahan contoh 2 (${nama})`, `Kelurahan contoh 3 (${nama})`, `Kelurahan contoh 4 (${nama})`
  ];
  let totalRw = 0, doneRw = 0;
  const kelurahan: KelurahanItem[] = kelNames.map((kName, kIdx) => {
    const kh = hashStr(kName + nama);
    const kDpt = Math.round(dpt / kelNames.length);
    const kSaksiTotal = Math.max(5, Math.round(saksiTotal / kelNames.length));
    const kSaksiTerisi = Math.min(kSaksiTotal, Math.round(kSaksiTotal * (0.45 + (kh % 54) / 100)));
    const angle = (kIdx / kelNames.length) * Math.PI * 2;
    const kLat = center[0] + Math.sin(angle) * 0.0085;
    const kLng = center[1] + Math.cos(angle) * 0.0085;

    const rwList: RwPoint[] = [];
    for (let r = 1; r <= 4; r++) {
      const rh = hashStr(kName + r);
      const st = statuses[rh % statuses.length]!;
      totalRw++;
      if (st === "dikunjungi" || st === "siap_pimpinan" || st === "staf") doneRw++;
      const rAngle = (r / 4) * Math.PI * 2 + 0.4;
      rwList.push({
        rw: `RW 0${r}`,
        status: st,
        kkTerdata: st === "belum" ? 0 : 18 + (rh % 45),
        lat: kLat + Math.sin(rAngle) * 0.0028,
        lng: kLng + Math.cos(rAngle) * 0.0028
      });
    }

    return {
      kode: `${kodeWilayah}.10${String(kIdx + 1).padStart(2, "0")}`,
      nama: kName, dpt: kDpt, progres: 45 + (kh % 48),
      saksiTerisi: kSaksiTerisi, saksiTotal: kSaksiTotal,
      qcSuaraPct: 28 + (kh % 26), lat: kLat, lng: kLng, rwList
    };
  });

  const canvasingPct = Math.round((doneRw / Math.max(1, totalRw)) * 100);
  // Operational readiness only. Electoral measures are never mixed into this index.
  const skorKeseluruhan = Math.round(pctKantor * 0.30 + pctSaksi * 0.25 + canvasingPct * 0.25 + pctApk * 0.20);
  const status: "kuat" | "rawan" | "kosong" = skorKeseluruhan >= 75 ? "kuat" : skorKeseluruhan >= 50 ? "rawan" : "kosong";

  return {
    ...f,
    properties: {
      id, kodeWilayah, nama, dapil: dapilNum, dpt, targetSuara, realisasiSuara,
      agendaSelesai, agendaTarget, poraFinal: 1 + (h % 7), anggaranSerap: 35 + (h % 55),
      saksiTerisi, saksiTotal, korcam: korcamPool[h % korcamPool.length],
      apkCount, aspirasiCount, skorKeseluruhan, canvasingPct,
      tpsMasuk, suaraKita, suaraPesaing, suaraSah, status, center, kelurahan
    } as DistrictProps
  };
});

const dapil = { ...rawData, features: enrichedFeatures };
let mapView: MapView = "kampanye";
let currentLayer: LayerMode = "keseluruhan";
let selectedId: string | null = null;
let selectedKelKode: string | null = null;
const POINTS_KEY = "ayn-gis-titik";
const COUNTER = { kegiatan: "agendaSelesai", apk: "apkCount", aspirasi: "aspirasiCount" } as const;
const customPoints: FieldPoint[] = [];

function applyPoint(pt: FieldPoint, step: 1 | -1) {
  const p = dapil.features.find((f: any) => f.properties.id === pt.kecId)?.properties;
  if (!p) return;
  p[COUNTER[pt.jenis]] += step;
  p.skorKeseluruhan = totalScore(p);
  p.status = statusOf(p.skorKeseluruhan);
}
function savePoints() {
  try { localStorage.setItem(POINTS_KEY, JSON.stringify(customPoints)); } catch { /* kept in memory only */ }
}
try {
  for (const pt of JSON.parse(localStorage.getItem(POINTS_KEY) ?? "[]") as FieldPoint[]) {
    customPoints.push(pt);
    applyPoint(pt, 1);
  }
} catch { /* unreadable trial data is ignored */ }

// ---- Canvassing work management (trial: this device only, aggregate units, no personal data) ----
const CANVASING_KEY = "ayn-gis-canvasing-kelola";
interface CanvassingStore { overrides: Record<string, { status: CvStatus; households: number }>; log: CanvassingEvent[] }
const cvStore: CanvassingStore = { overrides: {}, log: [] };
const toUnit = (areaCode: string, r: RwPoint): CanvassingUnit => ({ areaCode, unit: r.rw, status: r.status, households: r.kkTerdata });
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const CV_ERRORS: Record<string, string> = {
  same_status: "Status sudah sama.", skips_step: "Status hanya boleh maju atau mundur satu langkah.",
  note_required_for_rollback: "Mundur status wajib disertai catatan.", note_too_long: "Catatan maksimal 120 karakter.",
  households_invalid: "Jumlah KK harus bilangan bulat 0 sampai 100.000.", households_required: "Isi jumlah KK terdata (minimal 1).",
  households_must_be_zero: "Jumlah KK harus 0.", invalid_timestamp: "Waktu tidak valid.",
};
function recomputeDistrict(p: DistrictProps) {
  p.canvasingPct = summarize(p.kelurahan.flatMap((k) => k.rwList.map((r) => toUnit(k.kode, r)))).startedPct;
  p.skorKeseluruhan = totalScore(p);
  p.status = statusOf(p.skorKeseluruhan);
}
function saveCanvassing() {
  try { localStorage.setItem(CANVASING_KEY, JSON.stringify(cvStore)); } catch { /* kept in memory only */ }
}
try {
  const raw = JSON.parse(localStorage.getItem(CANVASING_KEY) ?? "null") as CanvassingStore | null;
  if (raw && typeof raw === "object") {
    cvStore.log = Array.isArray(raw.log) ? raw.log.slice(-200) : [];
    for (const [key, ov] of Object.entries(raw.overrides ?? {})) {
      const [kode, rw] = key.split("|");
      for (const f of dapil.features) {
        const kel = (f.properties as DistrictProps).kelurahan.find((k) => k.kode === kode);
        const r = kel?.rwList.find((x) => x.rw === rw);
        if (r && ["belum", "staf", "siap_pimpinan", "dikunjungi"].includes(ov.status)) {
          r.status = ov.status as CanvasingStatus; r.kkTerdata = Number.isInteger(ov.households) ? ov.households : 0;
          cvStore.overrides[key] = ov; recomputeDistrict(f.properties as DistrictProps);
        }
      }
    }
  }
} catch { /* unreadable trial data is ignored */ }

function changeRw(p: DistrictProps, kel: KelurahanItem, r: RwPoint, to: CvStatus) {
  let households: number | undefined;
  if (r.status === "belum") {
    const answer = window.prompt("Jumlah KK terdata di " + r.rw + " (angka agregat saja; jangan isi nama atau kontak warga)", "");
    if (answer === null) return;
    households = Number(answer);
  }
  let note: string | undefined;
  if (to === "belum" || canvassingLabelIndex(to) < canvassingLabelIndex(r.status)) {
    const answer = window.prompt("Catatan alasan mundur status (wajib, maks 120 karakter; tanpa data pribadi)", "");
    if (answer === null) return;
    note = answer;
  }
  try {
    const out = transition(toUnit(kel.kode, r), { to, at: new Date().toISOString(), ...(note ? { note } : {}), ...(households !== undefined ? { households } : {}) });
    r.status = out.unit.status; r.kkTerdata = out.unit.households;
    cvStore.overrides[kel.kode + "|" + r.rw] = { status: r.status, households: r.kkTerdata };
    cvStore.log = [...cvStore.log, out.event].slice(-200);
    recomputeDistrict(p); saveCanvassing();
    window.dispatchEvent(new CustomEvent("gis-uji-refresh"));
    showDetail(p);
  } catch (e) {
    window.alert(e instanceof CanvassingRuleError ? (CV_ERRORS[e.code] ?? e.code) : "Perubahan ditolak.");
  }
}
const canvassingLabelIndex = (s: CvStatus) => ["belum", "staf", "siap_pimpinan", "dikunjungi"].indexOf(s);

function pointPopup(pt: FieldPoint) {
  const box = document.createElement("div");
  const title = document.createElement("b");
  const note = document.createElement("p");
  const remove = document.createElement("button");
  title.textContent = pt.jenis.toUpperCase();
  note.textContent = pt.judul;
  remove.textContent = "Hapus titik";
  remove.addEventListener("click", () => {
    customPoints.splice(customPoints.indexOf(pt), 1);
    applyPoint(pt, -1);
    savePoints();
    location.reload();
  });
  box.append(title, note, remove);
  return box;
}

// The staging CSP blocks style="" in markup, so markup carries data-s and it is applied through CSSOM.
function applyStyles() {
  document.querySelectorAll<HTMLElement>("[data-s]").forEach((el) => {
    el.style.cssText = el.dataset.s ?? "";
    el.removeAttribute("data-s");
  });
}
new MutationObserver(applyStyles).observe(document.body, { childList: true, subtree: true });
applyStyles();

// Leaflet is bundled from npm (no third-party script host; CSP script-src stays 'self').
async function loadLeaflet(): Promise<any> {
  const mod: any = await import("leaflet");
  return mod.default ?? mod;
}

const MERAH = "#dc2626", KUNING = "#eab308", HIJAU = "#16a34a";
const tone = (pct: number) => pct >= 75 ? HIJAU : pct >= 50 ? KUNING : MERAH;
const ratio = (have: number, goal: number) => Math.min(100, (have / Math.max(1, goal)) * 100);
// Weights match the formula behind skorKeseluruhan (operational readiness; no electoral input).
const scoreParts = (p: DistrictProps) => [
  { label: "Agenda kantor", pct: ratio(p.agendaSelesai, p.agendaTarget), weight: 30 },
  { label: "Saksi TPS", pct: ratio(p.saksiTerisi, p.saksiTotal), weight: 25 },
  { label: "Canvasing RW", pct: p.canvasingPct, weight: 25 },
  { label: "APK", pct: ratio(p.apkCount, 22), weight: 20 },
];
const totalScore = (p: DistrictProps) => Math.round(scoreParts(p).reduce((sum, x) => sum + (x.pct * x.weight) / 100, 0));
const statusOf = (score: number): "kuat" | "rawan" | "kosong" => score >= 75 ? "kuat" : score >= 50 ? "rawan" : "kosong";

// Categorical palette (no good/bad meaning). Dapil numbers come from an unsourced sample file.
const DAPIL_COLORS = ["#4e79a7", "#f28e2b", "#59a14f", "#b07aa1", "#9c755f", "#76b7b2", "#edc948", "#e15759", "#8cd17d", "#bab0ac"];
const DAPIL_NOTE = "Dapil (contoh): pewarnaan per nomor, belum terverifikasi KPU, bukan batas resmi.";
const dapilColor = (n: number) => DAPIL_COLORS[(Math.max(1, n) - 1) % DAPIL_COLORS.length]!;

function getColorByLayer(p: DistrictProps, layer: LayerMode): string {
  if (layer === "dapil") return dapilColor(p.dapil);
  if (layer === "keseluruhan") return tone(p.skorKeseluruhan);
  if (layer === "canvasing") return tone(p.canvasingPct);
  if (layer === "kegiatan") return tone(ratio(p.agendaSelesai, p.agendaTarget));
  if (layer === "saksi") return tone(ratio(p.saksiTerisi, p.saksiTotal));
  if (layer === "logistik") return tone(ratio(p.apkCount, 22));
  if (layer === "qc_suara") {
    const diff = p.suaraKita - p.suaraPesaing;
    return diff > p.suaraSah * 0.03 ? HIJAU : diff >= -p.suaraSah * 0.03 ? KUNING : MERAH;
  }
  return tone(ratio(p.tpsMasuk, p.saksiTotal));
}

function getMetricText(p: DistrictProps, layer: LayerMode): string {
  if (layer === "dapil") return `Dapil ${p.dapil} (contoh)`;
  if (layer === "keseluruhan") return `${p.skorKeseluruhan}% kesiapan`;
  if (layer === "canvasing") return `${p.canvasingPct}% RW`;
  if (layer === "kegiatan") return `${p.agendaSelesai}/${p.agendaTarget} agenda`;
  if (layer === "saksi") return `${p.saksiTerisi}/${p.saksiTotal} saksi`;
  if (layer === "logistik") return `${p.apkCount} APK · ${p.aspirasiCount} isu`;
  if (layer === "qc_suara") return `${Math.round((p.suaraKita / Math.max(1, p.suaraSah)) * 100)}% suara`;
  return `${Math.round((p.tpsMasuk / Math.max(1, p.saksiTotal)) * 100)}% TPS masuk`;
}

function renderLayerTabs() {
  const container = getEl("layer-tabs");
  if (mapView === "kampanye") {
    container.innerHTML = `
      <button class="layer-btn full-width ${currentLayer === "keseluruhan" ? "active" : ""}" data-layer="keseluruhan">★ Indeks Kesiapan Operasional</button>
      <button class="layer-btn ${currentLayer === "canvasing" ? "active" : ""}" data-layer="canvasing">Canvasing RW/RT</button>
      <button class="layer-btn ${currentLayer === "kegiatan" ? "active" : ""}" data-layer="kegiatan">Progres Kantor</button>
      <button class="layer-btn ${currentLayer === "saksi" ? "active" : ""}" data-layer="saksi">Kesiapan Saksi</button>
      <button class="layer-btn full-width ${currentLayer === "logistik" ? "active" : ""}" data-layer="logistik">APK & Aspirasi</button>
      <button class="layer-btn ${currentLayer === "dapil" ? "active" : ""}" data-layer="dapil">Dapil (contoh)</button>
    `;
  } else {
    container.innerHTML = `
      <button class="layer-btn ${currentLayer === "qc_suara" ? "active" : ""}" data-layer="qc_suara">Perolehan Suara</button>
      <button class="layer-btn ${currentLayer === "qc_tps" ? "active" : ""}" data-layer="qc_tps">TPS Masuk</button>
      <button class="layer-btn ${currentLayer === "dapil" ? "active" : ""}" data-layer="dapil">Dapil (contoh)</button>
    `;
  }
}

function renderLegend(layer: LayerMode) {
  const el = getEl("map-legend");
  if (layer === "dapil") {
    const nums: number[] = Array.from(new Set<number>(dapil.features.map((f: any) => Number(f.properties.dapil)))).sort((a, b) => a - b);
    el.innerHTML = nums.map((n) => `<span class="legend-item"><i class="dot" data-s="background:${dapilColor(n)}"></i> Dapil ${n}</span>`).join("")
      + `<span class="legend-item muted">${DAPIL_NOTE}</span>`;
    return;
  }
  const names = layer === "qc_suara" ? ["Unggul (>+3%)", "Ketat (±3%)", "Tertinggal"]
    : ["Hijau ≥75%", "Kuning 50–74%", "Merah <50%"];
  el.innerHTML = [HIJAU, KUNING, MERAH].map((c, i) =>
    `<span class="legend-item"><i class="dot" data-s="background:${c}"></i> ${names[i]!.replace(/</g, "&lt;")}</span>`).join("")
    + (layer === "canvasing" ? `<span class="legend-item muted">${CANVASSING_DISCLAIMER}</span>` : "");
}

function updateKPI() {
  const dp = (getEl<HTMLSelectElement>("dapil-filter")?.value) || "all";
  const feats = dapil.features.filter((f: any) => dp === "all" || String(f.properties.dapil) === dp);
  const grid = getEl("kpi-grid");

  if (mapView === "kampanye") {
    const totalDpt = feats.reduce((s: number, f: any) => s + f.properties.dpt, 0);
    const cv = summarize(feats.flatMap((f: any) => f.properties.kelurahan.flatMap((k: any) => k.rwList.map((r: RwPoint) => toUnit(k.kode, r)))));
    const avgSkor = Math.round(feats.reduce((s: number, f: any) => s + f.properties.skorKeseluruhan, 0) / Math.max(1, feats.length));
    const totalSaksi = feats.reduce((s: number, f: any) => s + f.properties.saksiTerisi, 0);
    const totalSaksiMax = feats.reduce((s: number, f: any) => s + f.properties.saksiTotal, 0);
    grid.innerHTML = `
      <div class="kpi-item"><span class="kpi-label">Total DPT</span><strong>${totalDpt.toLocaleString("id-ID")}</strong></div>
      <div class="kpi-item"><span class="kpi-label">Kesiapan Operasional</span><strong class="text-green">${avgSkor}%</strong></div>
      <div class="kpi-item"><span class="kpi-label">Canvasing digarap</span><strong>${cv.startedPct}%</strong></div>
      <div class="kpi-item"><span class="kpi-label">Saksi Terisi</span><strong>${Math.round((totalSaksi / Math.max(1, totalSaksiMax)) * 100)}%</strong></div>
    `;
  } else {
    const tpsMasuk = feats.reduce((s: number, f: any) => s + f.properties.tpsMasuk, 0);
    const tpsTotal = feats.reduce((s: number, f: any) => s + f.properties.saksiTotal, 0);
    const suaraKita = feats.reduce((s: number, f: any) => s + f.properties.suaraKita, 0);
    const suaraPesaing = feats.reduce((s: number, f: any) => s + f.properties.suaraPesaing, 0);
    const suaraSah = feats.reduce((s: number, f: any) => s + f.properties.suaraSah, 0);
    const pctKita = Math.round((suaraKita / Math.max(1, suaraSah)) * 100);
    const margin = Math.round(((suaraKita - suaraPesaing) / Math.max(1, suaraSah)) * 100);
    grid.innerHTML = `
      <div class="kpi-item"><span class="kpi-label">TPS Masuk</span><strong>${Math.round((tpsMasuk / Math.max(1, tpsTotal)) * 100)}%</strong></div>
      <div class="kpi-item"><span class="kpi-label">Suara Kita</span><strong class="text-green">${pctKita}%</strong></div>
      <div class="kpi-item"><span class="kpi-label">Total Suara Sah</span><strong>${suaraSah.toLocaleString("id-ID")}</strong></div>
      <div class="kpi-item"><span class="kpi-label">Margin Pesaing</span><strong>${margin >= 0 ? "+" : ""}${margin}%</strong></div>
    `;
  }
}

function buildTpsList(k: KelurahanItem) {
  const count = Math.min(6, Math.max(4, k.saksiTotal));
  const saksiNames = [1, 2, 3, 4, 5, 6].map((n) => `Saksi Contoh ${n}`);
  const list = [];
  for (let i = 1; i <= count; i++) {
    const kh = hashStr(k.kode + i);
    const terisi = i <= Math.round((k.saksiTerisi / Math.max(1, k.saksiTotal)) * count);
    const dptTps = Math.round(k.dpt / count);
    const suaraSah = Math.round(dptTps * 0.75);
    list.push({
      no: String(i).padStart(3, "0"),
      kode: `${k.kode}.TPS${String(i).padStart(3, "0")}`,
      saksi: terisi ? saksiNames[(kh + i) % saksiNames.length] : "Belum ada",
      terisi, dpt: dptTps,
      suaraKita: Math.round(suaraSah * (k.qcSuaraPct / 100)),
      suaraPesaing: Math.max(0, Math.round(suaraSah * (0.32 + (kh % 18) / 100)))
    });
  }
  return list;
}

function showDetail(p: DistrictProps) {
  selectedId = p.id;
  const card = getEl("detail-card");

  if (selectedKelKode) {
    const kel = p.kelurahan.find((k) => k.kode === selectedKelKode);
    if (kel) {
      const rwHtml = kel.rwList.map((r, i) => {
        const nx = allowedNext(r.status);
        return `
        <div data-s="display:flex; justify-content:space-between; align-items:center; gap:6px; padding:5px 8px; border-bottom:1px solid #f3f4f6; font-size:11px;">
          <div><i class="dot" data-s="background:${CANVASING_COLOR[r.status]}; margin-right:6px;"></i><strong>${esc(r.rw)}</strong> <span data-s="color:#6b7280; font-size:10px;">(${r.kkTerdata} KK)</span>
            <div data-s="font-size:10px; font-weight:600; color:${CANVASING_COLOR[r.status]};">${canvassingLabel[r.status]}</div></div>
          <div data-s="display:flex; gap:4px;">
            ${nx.back ? `<button type="button" class="btn-secondary" data-rw="${i}" data-to="${nx.back}" title="Mundur: ${canvassingLabel[nx.back]}" data-s="padding:2px 6px; font-size:10px;">◀</button>` : ""}
            ${nx.forward ? `<button type="button" class="btn-primary" data-rw="${i}" data-to="${nx.forward}" title="Maju: ${canvassingLabel[nx.forward]}" data-s="padding:2px 6px; font-size:10px;">▶ ${canvassingLabel[nx.forward]}</button>` : ""}
          </div>
        </div>`;
      }).join("");
      const history = cvStore.log.filter((e) => e.areaCode === kel.kode).slice(-5).reverse().map((e) =>
        `<div data-s="font-size:10px; color:#4b5563; padding:2px 8px;">${esc(new Date(e.at).toLocaleString("id-ID"))} · ${esc(e.unit)}: ${canvassingLabel[e.from]} → ${canvassingLabel[e.to]}${e.note ? " · " + esc(e.note) : ""}</div>`).join("");

      const tpsList = buildTpsList(kel);
      const tpsHtml = tpsList.map((t) => `
        <div data-s="padding:5px 8px; border-bottom:1px solid #f3f4f6; font-size:11px; display:flex; justify-content:space-between; align-items:center;">
          <div><strong>TPS ${t.no}</strong> <span data-s="font-size:10px; color:#6b7280;">· ${t.saksi}</span></div>
          <div>${mapView === "kampanye" ? `<span data-s="font-size:10px; color:${t.terisi ? "#15803d" : "#dc2626"}; font-weight:700;">${t.terisi ? "Siap" : "Kosong"}</span>` : `<strong data-s="color:#15803d;">${t.suaraKita}</strong> vs ${t.suaraPesaing}`}</div>
        </div>
      `).join("");

      getEl("detail-content").innerHTML = `
        <button id="btn-back-kel" data-s="background:none; border:none; color:#b91c1c; font-size:11px; font-weight:700; cursor:pointer; padding:0; margin-bottom:6px;">← Kembali ke ${p.nama}</button>
        <div class="detail-title">Kel. ${kel.nama}</div>
        <div class="muted">Kode: <strong>${kel.kode}</strong> · DPT ${kel.dpt.toLocaleString("id-ID")}</div>
        <div data-s="margin-top:8px;">
          <div data-s="font-size:11px; font-weight:700; color:#374151; margin-bottom:4px;">Progres Canvasing RW (lihat titik di peta)</div>
          <div data-s="border:1px solid #e5e7eb; border-radius:6px; background:#fff; margin-bottom:4px;">${rwHtml}</div>
          <div data-s="font-size:10px; color:#6b7280; margin-bottom:4px;">${CANVASSING_DISCLAIMER} Data contoh; tersimpan di perangkat ini saja.</div>
          ${history ? `<div data-s="font-size:11px; font-weight:700; color:#374151; margin:4px 0 2px;">Riwayat perubahan (perangkat ini)</div><div data-s="border:1px solid #e5e7eb; border-radius:6px; background:#fff; margin-bottom:8px;">${history}</div>` : ""}
          <div data-s="font-size:11px; font-weight:700; color:#374151; margin-bottom:4px;">Daftar TPS (Sampel)</div>
          <div data-s="max-height:110px; overflow-y:auto; border:1px solid #e5e7eb; border-radius:6px; background:#fff;">${tpsHtml}</div>
        </div>
      `;
      getEl("btn-back-kel").addEventListener("click", () => { selectedKelKode = null; showDetail(p); });
      getEl("detail-content").querySelectorAll<HTMLButtonElement>("button[data-rw]").forEach((b) => {
        b.addEventListener("click", () => {
          const r = kel.rwList[Number(b.dataset.rw)];
          if (r) changeRw(p, kel, r, b.dataset.to as CvStatus);
        });
      });
      card.classList.remove("hidden");
      return;
    }
  }

  const kelHtml = p.kelurahan.map((k) => `
    <div class="kel-row" data-kode="${k.kode}" data-s="display:flex; justify-content:space-between; align-items:center; padding:6px 8px; border-bottom:1px solid #f3f4f6; font-size:11px; cursor:pointer;">
      <div>
        <strong>${k.nama}</strong> <span data-s="font-size:10px; color:#b91c1c;">› RW & TPS</span>
        <div data-s="font-size:10px; color:#6b7280;">Kode: ${k.kode} · DPT ${k.dpt.toLocaleString("id-ID")}</div>
      </div>
      <div data-s="text-align:right; font-weight:600; color:${mapView === "kampanye" ? (k.progres >= 70 ? "#0f766e" : "#b45309") : "#15803d"};">
        ${mapView === "kampanye" ? `${k.progres}%` : `${k.qcSuaraPct}%`}
      </div>
    </div>
  `).join("");

  getEl("detail-content").innerHTML = `
    <div class="detail-title">${p.nama}</div>
    <div class="muted">Kode: <strong>${p.kodeWilayah}</strong> · Dapil ${p.dapil} · Korcam: ${p.korcam}</div>
    <div class="detail-grid">
      <div class="detail-box">Kesiapan Operasional<strong>${p.skorKeseluruhan}%</strong></div>
      <div class="detail-box">Canvasing RW<strong>${p.canvasingPct}%</strong></div>
      <div class="detail-box">Saksi TPS<strong>${p.saksiTerisi}/${p.saksiTotal}</strong></div>
      <div class="detail-box">APK / Aspirasi<strong>${p.apkCount} / ${p.aspirasiCount}</strong></div>
    </div>
    <div class="score-parts">${scoreParts(p).map((x) => `
      <div><span>${x.label} · <b>${Math.round(x.pct)}%</b></span><span class="muted">${Math.round((x.pct * x.weight) / 100)} dari ${x.weight} poin</span>
      <i data-s="width:${x.pct}%; background:${tone(x.pct)}"></i></div>`).join("")}</div>
    <div data-s="margin-top:10px;">
      <div data-s="font-size:11px; font-weight:700; color:#374151; margin-bottom:4px;">Klik Kelurahan untuk lihat titik RW & TPS</div>
      <div data-s="max-height:135px; overflow-y:auto; border:1px solid #e5e7eb; border-radius:6px; background:#fff;">${kelHtml}</div>
    </div>
  `;
  getEl("detail-content").querySelectorAll(".kel-row").forEach((el) => {
    el.addEventListener("click", () => { selectedKelKode = el.getAttribute("data-kode"); showDetail(p); });
  });
  card.classList.remove("hidden");
}

async function init() {
  const L = await loadLeaflet();
  const map = L.map("map").setView([-6.21, 106.84], 11);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap", referrerPolicy: "strict-origin-when-cross-origin" }).addTo(map);

  const markerLayer = L.layerGroup().addTo(map);
  const kelLayer = L.layerGroup().addTo(map);
  let geoLayer: any = null;

  // Event Accordion (tutup/naikkan kategori panel kiri)
  document.querySelectorAll(".collapse-header").forEach((hdr) => {
    hdr.addEventListener("click", () => {
      const targetId = hdr.getAttribute("data-target");
      if (!targetId) return;
      const body = getEl(targetId);
      const isClosed = body.classList.toggle("hidden");
      hdr.classList.toggle("closed", isClosed);
    });
  });

  function renderMap() {
    if (geoLayer) map.removeLayer(geoLayer);
    const dp = (getEl<HTMLSelectElement>("dapil-filter")?.value) || "all";
    geoLayer = L.geoJSON(dapil, {
      style: (feature: any) => {
        const inDapil = dp === "all" || String(feature.properties.dapil) === dp;
        return {
          fillColor: getColorByLayer(feature.properties, currentLayer),
          weight: feature.properties.id === selectedId ? 2.5 : 1.5,
          opacity: inDapil ? 1 : 0.25,
          color: feature.properties.id === selectedId ? "#1f2937" : "#ffffff",
          fillOpacity: inDapil ? 0.62 : 0.08
        };
      },
      onEachFeature: (feature: any, layer: any) => {
        const p: DistrictProps = feature.properties;
        if (p.id === selectedId) setTimeout(() => layer.bringToFront(), 0);
        const oneDapil = getEl<HTMLSelectElement>("dapil-filter").value === String(p.dapil); // label only the chosen dapil
        layer.bindTooltip(`<b>${p.nama}</b><br/>${getMetricText(p, currentLayer)}`, { permanent: oneDapil, direction: "center" });
        layer.on("click", () => { selectedKelKode = null; showDetail(p); renderMap(); renderList(); });
      }
    }).addTo(map);

    // Titik Kelurahan & RW berwarna saat kecamatan dipilih
    kelLayer.clearLayers();
    if (selectedId) {
      const feat = dapil.features.find((f: any) => f.properties.id === selectedId);
      if (feat) {
        feat.properties.kelurahan.forEach((k: KelurahanItem) => {
          L.circleMarker([k.lat, k.lng], { radius: 6, fillColor: "#ffffff", color: "#111827", weight: 2, fillOpacity: 1 })
            .bindTooltip(`<b>${k.nama}</b><br/>Klik untuk lihat RW/TPS`)
            .on("click", () => { selectedKelKode = k.kode; showDetail(feat.properties); renderMap(); })
            .addTo(kelLayer);

          k.rwList.forEach((r: RwPoint) => {
            L.circleMarker([r.lat, r.lng], {
              radius: 4.5, fillColor: CANVASING_COLOR[r.status], color: "#ffffff", weight: 1.2, fillOpacity: 0.95
            }).bindTooltip(`<b>${k.nama} · ${r.rw}</b><br/>Status: ${CANVASING_LABEL[r.status]} (${r.kkTerdata} KK)`).addTo(kelLayer);
          });
        });
      }
    }

    markerLayer.clearLayers();
    if (mapView === "kampanye") {
      customPoints.forEach((pt) => {
        const color = pt.jenis === "kegiatan" ? "#2563eb" : pt.jenis === "apk" ? "#7c3aed" : "#ea580c";
        L.circleMarker([pt.lat, pt.lng], { radius: 7, fillColor: color, color: "#fff", weight: 2, fillOpacity: 0.95 })
          .bindPopup(pointPopup(pt)).addTo(markerLayer);
      });
    }
  }

  function renderList() {
    const q = (getEl<HTMLInputElement>("search-input").value || "").toLowerCase();
    const st = getEl<HTMLSelectElement>("status-filter").value;
    const dp = getEl<HTMLSelectElement>("dapil-filter").value;
    const filtered = dapil.features.filter((f: any) => {
      const p: DistrictProps = f.properties;
      return (p.nama.toLowerCase().includes(q) || p.kodeWilayah.includes(q)) &&
        (dp === "all" || String(p.dapil) === dp) && (st === "all" || p.status === st);
    });
    getEl("list-count").textContent = `${filtered.length} wilayah`;
    getEl("district-list").innerHTML = filtered.map((f: any) => {
      const p: DistrictProps = f.properties;
      return `
        <div class="district-item ${p.id === selectedId ? "active" : ""}" data-id="${p.id}">
          <div class="district-top">
            <span><i class="dot" data-s="background:${getColorByLayer(p, currentLayer)}; margin-right:6px;"></i>${p.nama}</span>
            <span>${getMetricText(p, currentLayer)}</span>
          </div>
          <div class="district-meta"><span>${p.kodeWilayah} · Dapil ${p.dapil}</span><span>${p.canvasingPct}% RW</span></div>
        </div>`;
    }).join("");

    getEl("district-list").querySelectorAll(".district-item").forEach((el) => {
      el.addEventListener("click", () => {
        const feat = dapil.features.find((f: any) => f.properties.id === el.getAttribute("data-id"));
        if (feat) { selectedKelKode = null; showDetail(feat.properties); map.setView(feat.properties.center, 13); renderMap(); renderList(); }
      });
    });
  }

  function bindLayerEvents() {
    getEl("layer-tabs").querySelectorAll(".layer-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        getEl("layer-tabs").querySelectorAll(".layer-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        currentLayer = btn.getAttribute("data-layer") as LayerMode;
        renderLegend(currentLayer); renderMap(); renderList();
      });
    });
  }

  document.querySelectorAll(".switch-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".switch-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      mapView = btn.getAttribute("data-map") as MapView;
      currentLayer = mapView === "kampanye" ? "keseluruhan" : "qc_suara";
      getEl("mode-badge").textContent = mapView === "kampanye" ? "Peta 1 · Pra-Pemilihan" : "Peta 2 · Quick Count (SIMULASI)";
      getEl("btn-add-point").style.display = mapView === "kampanye" ? "inline-block" : "none";
      renderLayerTabs(); bindLayerEvents(); renderLegend(currentLayer); updateKPI();
      if (selectedId) {
        const feat = dapil.features.find((f: any) => f.properties.id === selectedId);
        if (feat) showDetail(feat.properties);
      }
      renderMap(); renderList();
    });
  });

  const dapilSelect = getEl<HTMLSelectElement>("dapil-filter");
  const dapilNums = Array.from(new Set(dapil.features.map((f: any) => f.properties.dapil))).sort((a: any, b: any) => a - b);
  dapilSelect.innerHTML = `<option value="all">Semua Dapil</option>` + dapilNums.map((n: any) => `<option value="${n}">Dapil ${n}</option>`).join("");
  dapilSelect.addEventListener("change", () => {
    updateKPI(); renderList(); renderMap();
    const dp = dapilSelect.value;
    if (geoLayer) {
      const bounds: any[] = [];
      geoLayer.eachLayer((layer: any) => {
        if ((dp === "all" || String(layer.feature.properties.dapil) === dp) && layer.getBounds) bounds.push(layer.getBounds());
      });
      if (bounds.length) {
        let comb = bounds[0];
        for (let i = 1; i < bounds.length; i++) comb = comb.extend(bounds[i]);
        map.fitBounds(comb, { padding: [30, 30] });
      }
    }
  });

  getEl("search-input").addEventListener("input", renderList);
  getEl("status-filter").addEventListener("change", renderList);
  getEl("btn-close-detail").addEventListener("click", () => { getEl("detail-card").classList.add("hidden"); selectedId = null; selectedKelKode = null; renderMap(); renderList(); });

  const selKec = getEl<HTMLSelectElement>("input-kecamatan");
  selKec.innerHTML = dapil.features.map((f: any) => `<option value="${f.properties.id}">${f.properties.nama}</option>`).join("");
  const modal = getEl("modal-input");
  const toggleModal = (s: boolean) => modal.classList.toggle("hidden", !s);
  getEl("btn-add-point").addEventListener("click", () => toggleModal(true));
  getEl("btn-close-modal").addEventListener("click", () => toggleModal(false));
  getEl("btn-cancel-modal").addEventListener("click", () => toggleModal(false));
  getEl<HTMLFormElement>("form-point").addEventListener("submit", (e) => {
    e.preventDefault();
    const feat = dapil.features.find((f: any) => f.properties.id === selKec.value);
    const jenis = getEl<HTMLSelectElement>("input-jenis").value as FieldPoint["jenis"];
    const judul = getEl<HTMLInputElement>("input-judul").value.trim();
    if (!feat || !judul) return;
    customPoints.push({ id: String(Date.now()), kecId: selKec.value, jenis, judul, lat: feat.properties.center[0] + (Math.random() - 0.5) * 0.015, lng: feat.properties.center[1] + (Math.random() - 0.5) * 0.015 });
    applyPoint(customPoints[customPoints.length - 1]!, 1);
    savePoints();
    getEl<HTMLInputElement>("input-judul").value = "";
    toggleModal(false); updateKPI(); showDetail(feat.properties); renderMap(); renderList();
  });

  window.addEventListener("gis-uji-refresh", () => { updateKPI(); renderMap(); renderList(); });

  renderLayerTabs(); bindLayerEvents(); renderLegend(currentLayer); updateKPI(); renderMap(); renderList();
  if (geoLayer) map.fitBounds(geoLayer.getBounds(), { padding: [20, 20] });
}

init();
