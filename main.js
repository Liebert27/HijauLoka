import "./style.css";
import { Map as OLMap, View } from "ol";
import TileLayer from "ol/layer/Tile";
import VectorLayer from "ol/layer/Vector";
import Heatmap from "ol/layer/Heatmap";
import OSM from "ol/source/OSM";
import XYZ from "ol/source/XYZ";
import VectorSource from "ol/source/Vector";
import GeoJSON from "ol/format/GeoJSON";
import Overlay from "ol/Overlay";
import { fromLonLat, toLonLat } from "ol/proj";
import { Style, Fill, Stroke, Circle as CircleStyle, RegularShape, Icon } from "ol/style";
import { createEmpty, extend, isEmpty } from "ol/extent";

import { buildSpatialAnalytics } from "./src/scoring.js";
import { createDiorama3D } from "./src/diorama3d.js";
import {
  fetchSpatialDatasetsHybrid,
  insertRthPoint,
  computeFeatureQuality,
  subscribeRthPointsRealtime,
} from "./src/supabaseClient.js";

// ============================================================================
// 1. UTILITAS FORMAT & SANITASI TEKS
// ============================================================================

const idNumber = new Intl.NumberFormat("id-ID", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function fmtHa(val) {
  return idNumber.format(Number(val) || 0);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function badgeClassFor(kelas) {
  if (kelas === "Baik") return "quality-badge is-baik";
  if (kelas === "Sedang") return "quality-badge is-sedang";
  return "quality-badge is-buruk";
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// ============================================================================
// 2. PENGELOLA TEMA TERANG / GELAP (R-21, R-34)
// ============================================================================

const htmlRoot = document.documentElement;
const themeToggleBtn = document.getElementById("theme-toggle");
const themeLabelEl = document.getElementById("theme-label");

function applyTheme(theme) {
  const clean = theme === "dark" ? "dark" : "light";
  htmlRoot.setAttribute("data-theme", clean);
  const isDark = clean === "dark";
  themeToggleBtn.setAttribute("aria-pressed", String(isDark));
  themeLabelEl.textContent = isDark ? "Mode Terang" : "Mode Gelap";
  try {
    localStorage.setItem("hijauloka-theme", clean);
  } catch {
    // Abaikan jika penyimpanan lokal dibatasi peramban
  }
}

const savedTheme = (() => {
  try {
    return localStorage.getItem("hijauloka-theme");
  } catch {
    return null;
  }
})();
applyTheme(savedTheme || "light");

// ============================================================================
// 3. STATE APLIKASI & ELEMEN DOM UTAMA
// ============================================================================

const state = {
  activeView: "overview",
  thematicMode: "quality", // "quality" | "coverage"
  selectedDistrict: null,
  analytics: null,
  rawGeo: null,
  isPickingLocation: false,
  dataMode: "local",
  unsubscribeRealtime: null,
};

const views = {
  overview: document.getElementById("view-overview"),
  map: document.getElementById("view-map"),
  matrix: document.getElementById("view-matrix"),
};

const navTabs = Array.from(document.querySelectorAll(".nav-tab"));
const statusBanner = document.getElementById("app-status-banner");
const statusText = document.getElementById("app-status-text");
const retryLoadBtn = document.getElementById("btn-retry-load");

// ============================================================================
// 4. INISIALISASI DIORAMA 3D KOTA PEKANBARU
// ============================================================================

const diorama = createDiorama3D({
  canvas: document.getElementById("diorama-canvas"),
  onSelectDistrict: (kecName) => {
    updateDioramaReadout(kecName);
  },
});

function updateDioramaReadout(kecName) {
  if (!state.analytics) return;
  const d = state.analytics.byName[kecName];
  if (!d) return;

  diorama.selectDistrict(kecName, false);

  document.getElementById("diorama-kec-name").textContent = d.nama;
  const badge = document.getElementById("diorama-kec-badge");
  badge.className = badgeClassFor(d.kelas);
  badge.textContent = `Kualitas ${d.kelas}`;

  document.getElementById("diorama-kec-rating").textContent =
    `Rating ${d.rating.toFixed(1)} / 5.0 · Skor ${d.skorAkhir}`;
  document.getElementById("diorama-kec-summary").textContent = d.kesimpulan;
  document.getElementById("diorama-kec-counts").innerHTML = `
    <span>Pohon: ${d.pohonCount}</span>
    <span>Taman: ${d.tamanCount}</span>
    <span>Pedestrian: ${d.pedestrianCount}</span>
  `;

  document.querySelectorAll(".kec-chip-btn").forEach((btn) => {
    const active = btn.dataset.kec === kecName;
    btn.classList.toggle("is-selected", active);
    btn.setAttribute("aria-pressed", String(active));
  });
}

// Kontrol Diorama 3D
const autoRotateBtn = document.getElementById("btn-3d-autorotate");
autoRotateBtn.addEventListener("click", () => {
  const running = diorama.toggleAutoRotate();
  autoRotateBtn.setAttribute("aria-pressed", String(running));
  autoRotateBtn.textContent = running ? "Jeda Putaran" : "Putar Otomatis";
});

document.getElementById("btn-3d-zoom-in").addEventListener("click", () => {
  diorama.adjustZoom(0.14);
});

document.getElementById("btn-3d-zoom-out").addEventListener("click", () => {
  diorama.adjustZoom(-0.14);
});

document.getElementById("btn-3d-reset").addEventListener("click", () => {
  diorama.resetCamera();
});

document.querySelectorAll(".metric-pill").forEach((pill) => {
  pill.addEventListener("click", () => {
    document.querySelectorAll(".metric-pill").forEach((p) => {
      const isTarget = p === pill;
      p.classList.toggle("is-active", isTarget);
      p.setAttribute("aria-pressed", String(isTarget));
    });
    diorama.setMetric(pill.dataset.metric);
  });
});

document.getElementById("btn-3d-inspect-map").addEventListener("click", () => {
  const targetKec = diorama.getSelectedDistrict();
  switchView("map");
  if (targetKec) {
    focusDistrictOnMap(targetKec, true);
  }
});

// ============================================================================
// 5. KONFIGURASI PETA OPENLAYERS & GAYA SIMBOLISASI DUA MODE TEMATIK
// ============================================================================

const geoJsonFormat = new GeoJSON();

const analisisSource = new VectorSource();
const tamanSource = new VectorSource();
const pedestrianSource = new VectorSource();
const pohonSource = new VectorSource();

const osmLayer = new TileLayer({
  source: new OSM(),
  visible: true,
});

const satelliteLayer = new TileLayer({
  source: new XYZ({
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attributions: "Citra Satelit © Esri",
  }),
  visible: false,
});

function getActiveFilterValues() {
  const kec = document.getElementById("filter-kecamatan").value;
  const kelas = document.getElementById("filter-kelas").value;
  const veg = document.getElementById("filter-vegetasi").value;
  const statuses = Array.from(
    document.querySelectorAll(".filter-status:checked")
  ).map((cb) => cb.value);
  return { kec, kelas, veg, statuses };
}

function getColorsByClass(kelas) {
  if (kelas === "Baik") {
    return {
      fillStrong: "rgba(27, 122, 75, 0.56)",
      fillSoft: "rgba(27, 122, 75, 0.28)",
      stroke: "#115231",
      point: "#176b41",
    };
  }
  if (kelas === "Sedang") {
    return {
      fillStrong: "rgba(212, 148, 30, 0.54)",
      fillSoft: "rgba(212, 148, 30, 0.26)",
      stroke: "#8a5a00",
      point: "#c78812",
    };
  }
  return {
    fillStrong: "rgba(194, 65, 36, 0.52)",
    fillSoft: "rgba(194, 65, 36, 0.25)",
    stroke: "#87240e",
    point: "#bf3619",
  };
}

function matchesAnalisisFilter(feature, filters) {
  const status = feature.get("Status") || "";
  const kec = feature.get("Kecamatan") || "";
  const dInfo = state.analytics?.byName?.[kec];
  const kecKelas = dInfo?.kelas || "Sedang";

  if (!filters.statuses.includes(status)) return false;
  if (filters.kec !== "ALL" && kec !== filters.kec) return false;
  if (filters.kelas !== "ALL" && kecKelas !== filters.kelas) return false;
  return true;
}

function matchesTamanFilter(feature, filters) {
  const kec = feature.get("Kecamatan") || "";
  const kelas = feature.get("Kelas_Kualitas") || "Baik";
  if (filters.kec !== "ALL" && kec !== filters.kec) return false;
  if (filters.kelas !== "ALL" && kelas !== filters.kelas) return false;
  return true;
}

function matchesPedestrianFilter(feature, filters) {
  const kec = feature.get("Kecamatan") || "";
  const kelas = feature.get("Kelas_Kualitas") || "Sedang";
  if (filters.kec !== "ALL" && kec !== filters.kec) return false;
  if (filters.kelas !== "ALL" && kelas !== filters.kelas) return false;
  return true;
}

function matchesPohonFilter(feature, filters) {
  const kec = feature.get("Kecamatan") || "";
  const kelas = feature.get("Kelas_Kualitas") || "Baik";
  const veg = feature.get("Vegetasi") || "";
  if (filters.kec !== "ALL" && kec !== filters.kec) return false;
  if (filters.kelas !== "ALL" && kelas !== filters.kelas) return false;
  if (filters.veg !== "ALL" && veg !== filters.veg) return false;
  return true;
}

const analisisLayer = new VectorLayer({
  source: analisisSource,
  style: (feature) => {
    const filters = getActiveFilterValues();
    if (!matchesAnalisisFilter(feature, filters)) return null;

    const status = feature.get("Status") || "";
    const isTerjangkau = status === "Terjangkau RTH";
    const kec = feature.get("Kecamatan") || "";
    const isSelectedKec = state.selectedDistrict && state.selectedDistrict === kec;

    if (state.thematicMode === "coverage") {
      return new Style({
        fill: new Fill({
          color: isTerjangkau
            ? "rgba(27, 122, 75, 0.54)"
            : "rgba(194, 65, 36, 0.25)",
        }),
        stroke: new Stroke({
          color: isSelectedKec
            ? "#14231a"
            : isTerjangkau
            ? "#115231"
            : "#8f2b14",
          width: isSelectedKec ? 2.2 : isTerjangkau ? 1.5 : 0.9,
        }),
      });
    }

    const kecKelas = state.analytics?.byName?.[kec]?.kelas || "Sedang";
    const col = getColorsByClass(kecKelas);

    return new Style({
      fill: new Fill({
        color: isTerjangkau ? col.fillStrong : col.fillSoft,
      }),
      stroke: new Stroke({
        color: isSelectedKec ? "#14231a" : col.stroke,
        width: isSelectedKec ? 2.2 : 1.15,
      }),
    });
  },
});

const tamanLayer = new VectorLayer({
  source: tamanSource,
  style: (feature) => {
    const filters = getActiveFilterValues();
    if (!matchesTamanFilter(feature, filters)) return null;

    if (state.thematicMode === "coverage") {
      return new Style({
        fill: new Fill({ color: "rgba(13, 130, 118, 0.72)" }),
        stroke: new Stroke({ color: "#09544c", width: 2.5 }),
      });
    }

    const kelas = feature.get("Kelas_Kualitas") || "Baik";
    const col = getColorsByClass(kelas);
    return new Style({
      fill: new Fill({ color: col.fillStrong }),
      stroke: new Stroke({ color: "#0d291b", width: 2.6 }),
    });
  },
});

const pedestrianLayer = new VectorLayer({
  source: pedestrianSource,
  style: (feature) => {
    const filters = getActiveFilterValues();
    if (!matchesPedestrianFilter(feature, filters)) return null;

    const kelas = feature.get("Kelas_Kualitas") || "Sedang";
    const innerColor =
      state.thematicMode === "coverage"
        ? "#e07a00"
        : getColorsByClass(kelas).point;

    return [
      new Style({
        stroke: new Stroke({ color: "#ffffff", width: 6.5 }),
      }),
      new Style({
        stroke: new Stroke({
          color: innerColor,
          width: 4,
          lineDash: [10, 5],
        }),
      }),
    ];
  },
});

const pohonLayer = new VectorLayer({
  source: pohonSource,
  style: (feature) => {
    const filters = getActiveFilterValues();
    if (!matchesPohonFilter(feature, filters)) return null;

    const kelas = feature.get("Kelas_Kualitas") || "Baik";

    if (state.thematicMode === "coverage" && kelas !== "Buruk") {
      return new Style({
        image: new Icon({
          anchor: [0.5, 1],
          src: "icon/pohon.png",
          width: 26,
          height: 26,
        }),
      });
    }

    if (kelas === "Baik") {
      return new Style({
        image: new CircleStyle({
          radius: 7.5,
          fill: new Fill({ color: "#176b41" }),
          stroke: new Stroke({ color: "#ffffff", width: 2.2 }),
        }),
      });
    }

    if (kelas === "Sedang") {
      return new Style({
        image: new RegularShape({
          points: 4,
          radius: 8.5,
          angle: Math.PI / 4,
          fill: new Fill({ color: "#cf8d15" }),
          stroke: new Stroke({ color: "#ffffff", width: 2 }),
        }),
      });
    }

    return new Style({
      image: new RegularShape({
        points: 3,
        radius: 9,
        angle: 0,
        fill: new Fill({ color: "#bf3619" }),
        stroke: new Stroke({ color: "#ffffff", width: 2 }),
      }),
    });
  },
});

const heatmapLayer = new Heatmap({
  source: pohonSource,
  blur: 20,
  radius: 14,
  visible: false,
});

const popupContainer = document.getElementById("popup");
const popupContent = document.getElementById("popup-content");
const popupCloser = document.getElementById("popup-closer");

const popupOverlay = new Overlay({
  element: popupContainer,
  autoPan: {
    animation: { duration: 220 },
  },
});

const map = new OLMap({
  target: "map",
  layers: [
    osmLayer,
    satelliteLayer,
    analisisLayer,
    tamanLayer,
    pedestrianLayer,
    heatmapLayer,
    pohonLayer,
  ],
  overlays: [popupOverlay],
  view: new View({
    center: fromLonLat([101.4478, 0.525]),
    zoom: 11.8,
  }),
});

// Layer sorotan hover
const highlightLayer = new VectorLayer({
  source: new VectorSource(),
  map,
  style: new Style({
    stroke: new Stroke({ color: "#14231a", width: 2.4 }),
    fill: new Fill({ color: "rgba(255, 255, 255, 0.14)" }),
  }),
});

// ============================================================================
// 6. LEGENDA DINAMIS & BISA DI-MINIMIZE (REVISI #1)
// ============================================================================

function renderLegend() {
  const legendHeading = document.getElementById("legend-heading");
  const legendBody = document.getElementById("legend-body");

  if (state.thematicMode === "quality") {
    legendHeading.textContent = "Legenda Klasifikasi Kualitas RTH";
    legendBody.innerHTML = `
      <div class="legend-item">
        <span class="swatch-poly" style="background: rgba(27,122,75,0.56); border: 1.5px solid #115231"></span>
        <span>Wilayah / Taman Kualitas <strong>Baik</strong> (&ge; 70)</span>
      </div>
      <div class="legend-item">
        <span class="swatch-poly" style="background: rgba(212,148,30,0.54); border: 1.5px solid #8a5a00"></span>
        <span>Wilayah / Taman Kualitas <strong>Sedang</strong> (50 - 69)</span>
      </div>
      <div class="legend-item">
        <span class="swatch-poly" style="background: rgba(194,65,36,0.52); border: 1.5px solid #87240e"></span>
        <span>Wilayah Kualitas <strong>Buruk / Prioritas</strong> (&lt; 50)</span>
      </div>
      <div class="legend-item">
        <span class="swatch-point" style="background: #176b41; border: 2px solid #fff; box-shadow: 0 0 0 1px #176b41"></span>
        <span>Titik Pohon / Fasilitas: <strong>Baik</strong></span>
      </div>
      <div class="legend-item">
        <span class="swatch-poly" style="width:12px; height:12px; background: #cf8d15; border: 1.5px solid #8a5a00"></span>
        <span>Titik Pohon / Fasilitas: <strong>Sedang</strong></span>
      </div>
      <div class="legend-item">
        <span class="swatch-point" style="border-radius: 2px; background: #bf3619; border: 1.5px solid #87240e"></span>
        <span>Titik Pohon / Fasilitas: <strong>Buruk / Rawan</strong></span>
      </div>
      <div class="legend-item">
        <span class="swatch-line" style="background: repeating-linear-gradient(90deg, #176b41 0 7px, transparent 7px 10px)"></span>
        <span>Koridor Pedestrian (Warna Mengikuti Kelas)</span>
      </div>
    `;
  } else {
    legendHeading.textContent = "Legenda Jangkauan Buffer RTH";
    legendBody.innerHTML = `
      <div class="legend-item">
        <span class="swatch-poly" style="background: rgba(27,122,75,0.54); border: 1.5px solid #115231"></span>
        <span>Zona <strong>Terjangkau RTH</strong> (Buffer)</span>
      </div>
      <div class="legend-item">
        <span class="swatch-poly" style="background: rgba(194,65,36,0.28); border: 1.5px solid #8f2b14"></span>
        <span><strong>Blank Spot</strong> (Prioritas Penanaman)</span>
      </div>
      <div class="legend-item">
        <span class="swatch-poly" style="background: rgba(13,130,118,0.72); border: 2px solid #09544c"></span>
        <span>Poligon Area Taman RTH (5 Lokasi)</span>
      </div>
      <div class="legend-item">
        <span class="swatch-line" style="background: #e07a00"></span>
        <span>Koridor Jalur Pedestrian (6 Ruas)</span>
      </div>
      <div class="legend-item">
        <span class="swatch-point" style="background: #176b41"></span>
        <span>Titik Pohon / Fasilitas RTH Terawat</span>
      </div>
      <div class="legend-item">
        <span class="swatch-point" style="background: #bf3619"></span>
        <span>Titik Pohon Rusak / Rawan (Perlu Ganti)</span>
      </div>
    `;
  }
}

function setupCollapsiblePanel(btnId, bodyId, containerId, openLabel, closedLabel) {
  const btn = document.getElementById(btnId);
  const body = document.getElementById(bodyId);
  const container = document.getElementById(containerId);

  btn.addEventListener("click", () => {
    const isExpanded = btn.getAttribute("aria-expanded") === "true";
    const nextState = !isExpanded;
    btn.setAttribute("aria-expanded", String(nextState));
    btn.textContent = nextState ? openLabel : closedLabel;
    body.hidden = !nextState;
    container.classList.toggle("is-minimized", !nextState);
  });

  return {
    expand: () => {
      btn.setAttribute("aria-expanded", "true");
      btn.textContent = openLabel;
      body.hidden = false;
      container.classList.remove("is-minimized");
    },
  };
}

setupCollapsiblePanel(
  "btn-toggle-legend",
  "legend-body",
  "legend-dock",
  "Kecilkan",
  "Buka Legenda"
);
setupCollapsiblePanel(
  "btn-toggle-controls",
  "controls-dock-body",
  "map-controls-dock",
  "Lipat",
  "Buka Filter"
);
const drawerCollapseCtrl = setupCollapsiblePanel(
  "btn-toggle-drawer",
  "drawer-body",
  "district-drawer",
  "Kecilkan",
  "Buka Panel"
);

// ============================================================================
// 7. PANEL SINTESIS PER KECAMATAN SAAT DIKLIK (REVISI #2 & #3)
// ============================================================================

function openDistrictSynthesis(kecName, contextLabel = "") {
  if (!state.analytics) return;
  const d = state.analytics.byName[kecName];
  if (!d) return;

  state.selectedDistrict = kecName;
  drawerCollapseCtrl.expand();

  document.getElementById("drawer-empty").hidden = true;
  document.getElementById("drawer-content").hidden = false;
  document.getElementById("drawer-title").textContent = d.nama;
  document.getElementById("drawer-district-select").value = d.nama;

  const badge = document.getElementById("drawer-badge");
  badge.className = badgeClassFor(d.kelas);
  badge.textContent = `Kualitas ${d.kelas}`;

  document.getElementById("drawer-rank").textContent =
    `Peringkat #${d.peringkat} dari ${state.analytics.city.totalKecamatan}`;
  document.getElementById("drawer-clicked-zone").textContent = contextLabel
    ? `· Fokus: ${contextLabel}`
    : "";

  document.getElementById("drawer-rating-num").textContent = d.rating.toFixed(1);
  document.getElementById("drawer-score-num").textContent =
    `Indeks ${d.skorAkhir} / 100`;

  const filledBars = Math.round(d.rating);
  const barsContainer = document.getElementById("drawer-rating-bars");
  barsContainer.innerHTML = Array.from({ length: 5 }, (_, idx) => {
    const cls = idx < filledBars ? "rating-pip is-filled" : "rating-pip";
    return `<span class="${cls}"></span>`;
  }).join("");

  document.getElementById("drawer-sub-mutu").textContent = `${d.skorMutu}/100`;
  document.getElementById("drawer-sub-cakupan").textContent = `${d.skorCakupan}/100`;
  document.getElementById("drawer-sub-infra").textContent = `${d.skorInfrastruktur}/100`;

  // Jumlah pohon, taman, dan pedestrian pada kecamatan tersebut
  document.getElementById("drawer-count-pohon").textContent = String(d.pohonCount);
  document.getElementById("drawer-sub-pohon").textContent =
    `${d.pohonBaik} Baik · ${d.pohonSedang} Sdg · ${d.pohonBuruk} Brk`;

  document.getElementById("drawer-count-taman").textContent = String(d.tamanCount);
  document.getElementById("drawer-sub-taman").textContent =
    d.tamanCount > 0
      ? d.tamanList.map((t) => t.Name.replace("Taman ", "")).join(", ")
      : "Belum ada taman kota";

  document.getElementById("drawer-count-pedestrian").textContent = String(
    d.pedestrianCount
  );
  document.getElementById("drawer-sub-pedestrian").textContent =
    d.pedestrianCount > 0
      ? `${d.pedestrianList.reduce((a, p) => a + (Number(p.Panjang_m) || 0), 0)} m terpetakan`
      : "Belum ada koridor";

  document.getElementById("drawer-luas-terj").textContent =
    `${fmtHa(d.luasTerjangkauHa)} Ha (${d.persenTerjangkau.toFixed(2)}%)`;
  document.getElementById("drawer-luas-blank").textContent =
    `${fmtHa(d.luasBlankSpotHa)} Ha (${d.persenBlankSpot.toFixed(2)}%)`;
  document.getElementById("drawer-coverage-fill").style.width =
    `${Math.min(100, Math.max(2, d.persenTerjangkau))}%`;
  document.getElementById("drawer-kelurahan-meta").textContent =
    `${d.kelurahanCount} kelurahan (${d.zonaCount} poligon zona) · Luas total ${fmtHa(d.luasTotalHa)} Ha`;

  document.getElementById("drawer-description").textContent = d.deskripsi;
  document.getElementById("drawer-conclusion").textContent = d.kesimpulan;

  // Daftar objek interaktif di kecamatan ini
  const listEl = document.getElementById("drawer-feature-list");
  const itemsHtml = [];

  for (const t of d.tamanList) {
    itemsHtml.push(`
      <li>
        <button type="button" class="inventory-btn" data-kind="taman" data-code="${escapeHtml(t.Kode)}">
          <span>
            <strong>[Taman] ${escapeHtml(t.Name)}</strong>
            <span class="inv-meta">${escapeHtml(t.Kelurahan)} · ${fmtHa(t.Luas_Ha)} Ha · Skor ${t.Skor_Kualitas}</span>
          </span>
          <span class="${badgeClassFor(t.Kelas_Kualitas)}">${escapeHtml(t.Kelas_Kualitas)}</span>
        </button>
      </li>
    `);
  }

  for (const ped of d.pedestrianList) {
    itemsHtml.push(`
      <li>
        <button type="button" class="inventory-btn" data-kind="pedestrian" data-code="${escapeHtml(ped.Kode)}">
          <span>
            <strong>[Pedestrian] ${escapeHtml(ped.Name)}</strong>
            <span class="inv-meta">${escapeHtml(ped.Kelurahan)} · ${ped.Panjang_m} m · Skor ${ped.Skor_Kualitas}</span>
          </span>
          <span class="${badgeClassFor(ped.Kelas_Kualitas)}">${escapeHtml(ped.Kelas_Kualitas)}</span>
        </button>
      </li>
    `);
  }

  for (const p of d.pohonList) {
    itemsHtml.push(`
      <li>
        <button type="button" class="inventory-btn" data-kind="pohon" data-code="${escapeHtml(p.Kode)}">
          <span>
            <strong>[${escapeHtml(p.Kode)}] ${escapeHtml(p.Nama_Objek)}</strong>
            <span class="inv-meta">${escapeHtml(p.Kelurahan)} · Tajuk ${escapeHtml(p.Vegetasi)} · Skor ${p.Skor_Kualitas}</span>
          </span>
          <span class="${badgeClassFor(p.Kelas_Kualitas)}">${escapeHtml(p.Kelas_Kualitas)}</span>
        </button>
      </li>
    `);
  }

  listEl.innerHTML = itemsHtml.join("");

  listEl.querySelectorAll(".inventory-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      zoomToFeatureByCode(btn.dataset.kind, btn.dataset.code);
    });
  });

  analisisLayer.changed();
}

function zoomToFeatureByCode(kind, code) {
  let source = pohonSource;
  let layer = pohonLayer;
  if (kind === "taman") {
    source = tamanSource;
    layer = tamanLayer;
  } else if (kind === "pedestrian") {
    source = pedestrianSource;
    layer = pedestrianLayer;
  }

  const target = source.getFeatures().find((f) => f.get("Kode") === code);
  if (!target) return;

  const extent = target.getGeometry().getExtent();
  map.getView().fit(extent, {
    maxZoom: 16.5,
    padding: [80, 400, 80, 320],
    duration: prefersReducedMotion() ? 0 : 450,
  });

  const centerCoord = [
    (extent[0] + extent[2]) / 2,
    (extent[1] + extent[3]) / 2,
  ];
  showFeaturePopup(target, layer, centerCoord);
}

// ============================================================================
// 8. POPUP KLIK FITUR & INTERAKSI HOVER PETA
// ============================================================================

function showFeaturePopup(feature, layer, coordinate) {
  let html = "";

  if (layer === pohonLayer) {
    const nama = feature.get("Nama_Objek") || feature.get("Nama_Pohon");
    const kode = feature.get("Kode") || "-";
    const kelas = feature.get("Kelas_Kualitas") || "Baik";
    const skor = feature.get("Skor_Kualitas") ?? "-";
    const kec = feature.get("Kecamatan") || "-";
    const kel = feature.get("Kelurahan") || "-";
    const kecPohonTotal = state.analytics?.byName?.[kec]?.pohonCount ?? "-";

    html = `
      <h3 class="popup-title">${escapeHtml(nama)}</h3>
      <div>
        <span class="${badgeClassFor(kelas)}">Kualitas ${escapeHtml(kelas)} (${skor}/100)</span>
        <span class="rank-label">${escapeHtml(kode)}</span>
      </div>
      <dl class="popup-dl">
        <dt>Jenis</dt><dd>${escapeHtml(feature.get("Jenis"))}</dd>
        <dt>Kondisi</dt><dd>${escapeHtml(feature.get("Kondisi"))}</dd>
        <dt>Vegetasi</dt><dd>${escapeHtml(feature.get("Vegetasi"))}</dd>
        <dt>Kebersihan</dt><dd>${escapeHtml(feature.get("Kebersihan"))}</dd>
        <dt>Keamanan</dt><dd>${escapeHtml(feature.get("Keamanan"))}</dd>
        <dt>Kenyamanan</dt><dd>${escapeHtml(feature.get("Kenyamanan"))}</dd>
        <dt>Lokasi</dt><dd>${escapeHtml(kel)}, ${escapeHtml(kec)}</dd>
        <dt>Pohon Kec.</dt><dd><strong>${kecPohonTotal} titik</strong> di ${escapeHtml(kec)}</dd>
      </dl>
    `;
    openDistrictSynthesis(kec, `${kode} (${nama})`);
  } else if (layer === tamanLayer) {
    const nama = feature.get("Name");
    const kelas = feature.get("Kelas_Kualitas") || "Baik";
    const skor = feature.get("Skor_Kualitas") ?? "-";
    const kec = feature.get("Kecamatan") || "-";
    const kel = feature.get("Kelurahan") || "-";
    const kecPohonTotal = state.analytics?.byName?.[kec]?.pohonCount ?? "-";

    html = `
      <h3 class="popup-title">${escapeHtml(nama)}</h3>
      <div>
        <span class="${badgeClassFor(kelas)}">Kualitas ${escapeHtml(kelas)} (${skor}/100)</span>
      </div>
      <dl class="popup-dl">
        <dt>Jenis RTH</dt><dd>${escapeHtml(feature.get("Jenis"))}</dd>
        <dt>Luas Area</dt><dd>${fmtHa(feature.get("Luas_Ha"))} Ha (${Number(feature.get("Luas_m2") || 0).toLocaleString("id-ID")} m²)</dd>
        <dt>Kondisi</dt><dd>${escapeHtml(feature.get("Kondisi"))} · Vegetasi ${escapeHtml(feature.get("Vegetasi"))}</dd>
        <dt>Kebersihan</dt><dd>${escapeHtml(feature.get("Kebersihan"))} · ${escapeHtml(feature.get("Keamanan"))}</dd>
        <dt>Fasilitas</dt><dd>${escapeHtml(feature.get("Fasilitas"))}</dd>
        <dt>Wilayah</dt><dd>${escapeHtml(kel)}, ${escapeHtml(kec)} (${kecPohonTotal} titik pohon kec.)</dd>
      </dl>
    `;
    openDistrictSynthesis(kec, nama);
  } else if (layer === pedestrianLayer) {
    const nama = feature.get("Name");
    const kelas = feature.get("Kelas_Kualitas") || "Sedang";
    const skor = feature.get("Skor_Kualitas") ?? "-";
    const kec = feature.get("Kecamatan") || "-";
    const kel = feature.get("Kelurahan") || "-";
    const kecPohonTotal = state.analytics?.byName?.[kec]?.pohonCount ?? "-";

    html = `
      <h3 class="popup-title">${escapeHtml(nama)}</h3>
      <div>
        <span class="${badgeClassFor(kelas)}">Kualitas ${escapeHtml(kelas)} (${skor}/100)</span>
      </div>
      <dl class="popup-dl">
        <dt>Tipe</dt><dd>${escapeHtml(feature.get("Jenis"))}</dd>
        <dt>Panjang</dt><dd>${feature.get("Panjang_m")} meter</dd>
        <dt>Kondisi</dt><dd>${escapeHtml(feature.get("Kondisi"))} · Tajuk ${escapeHtml(feature.get("Vegetasi"))}</dd>
        <dt>Kebersihan</dt><dd>${escapeHtml(feature.get("Kebersihan"))} · ${escapeHtml(feature.get("Keamanan"))}</dd>
        <dt>Kenyamanan</dt><dd>${escapeHtml(feature.get("Kenyamanan"))}</dd>
        <dt>Wilayah</dt><dd>${escapeHtml(kel)}, ${escapeHtml(kec)} (${kecPohonTotal} titik pohon kec.)</dd>
      </dl>
    `;
    openDistrictSynthesis(kec, nama);
  } else if (layer === analisisLayer) {
    const kel = feature.get("name") || "-";
    const kec = feature.get("Kecamatan") || "-";
    const status = feature.get("Status") || "-";
    const luas = fmtHa(feature.get("Luas_Ha"));
    const d = state.analytics?.byName?.[kec];

    html = `
      <h3 class="popup-title">${escapeHtml(kel)}</h3>
      <div>
        <span class="${badgeClassFor(d?.kelas || "Sedang")}">
          ${escapeHtml(kec)}: ${escapeHtml(d?.kelas || "-")} (Rating ${d ? d.rating.toFixed(1) : "-"}/5.0)
        </span>
      </div>
      <dl class="popup-dl">
        <dt>Status Zona</dt><dd>${escapeHtml(status)}</dd>
        <dt>Luas Zona</dt><dd>${luas} Ha</dd>
        <dt>Data Kec.</dt><dd><strong>${d?.pohonCount ?? 0} Pohon</strong> · <strong>${d?.tamanCount ?? 0} Taman</strong> · <strong>${d?.pedestrianCount ?? 0} Pedestrian</strong></dd>
      </dl>
    `;
    openDistrictSynthesis(kec, kel);
  }

  popupContent.innerHTML = html;
  popupOverlay.setPosition(coordinate);
}

map.on("singleclick", (evt) => {
  if (state.isPickingLocation) {
    const [lon, lat] = toLonLat(evt.coordinate);
    let detectedKec = state.selectedDistrict || "Kec. Pekanbaru";
    let detectedKel = "";

    map.forEachFeatureAtPixel(evt.pixel, (feature, layer) => {
      if (layer === analisisLayer && !detectedKel) {
        detectedKec = feature.get("Kecamatan") || detectedKec;
        detectedKel = feature.get("name") || "";
      }
    });

    setPickLocationMode(false);
    openAddPointModal({
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
      kecamatan: detectedKec,
      kelurahan: detectedKel,
    });
    return;
  }

  const hits = [];
  map.forEachFeatureAtPixel(evt.pixel, (feature, layer) => {
    if (layer && layer !== highlightLayer && layer !== heatmapLayer) {
      hits.push({ feature, layer });
    }
  });

  if (hits.length === 0) {
    popupOverlay.setPosition(undefined);
    return;
  }

  const chosen =
    hits.find((h) => h.layer === pohonLayer) ||
    hits.find((h) => h.layer === pedestrianLayer) ||
    hits.find((h) => h.layer === tamanLayer) ||
    hits.find((h) => h.layer === analisisLayer);

  if (!chosen) return;
  showFeaturePopup(chosen.feature, chosen.layer, evt.coordinate);
});

popupCloser.addEventListener("click", () => {
  popupOverlay.setPosition(undefined);
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (state.isPickingLocation) {
      setPickLocationMode(false);
    }
    if (popupOverlay.getPosition() !== undefined) {
      popupOverlay.setPosition(undefined);
    }
  }
});

let hoveredFeature = null;
map.on("pointermove", (evt) => {
  if (evt.dragging) return;
  const hit = map.forEachFeatureAtPixel(evt.pixel, (feature, layer) => {
    if (layer && layer !== highlightLayer && layer !== heatmapLayer) {
      return { feature, layer };
    }
    return undefined;
  });

  const hoverEl = document.getElementById("hover-info");
  const targetEl = map.getTargetElement();

  if (hit) {
    targetEl.style.cursor = "pointer";
    if (hit.layer === analisisLayer) {
      if (hoveredFeature !== hit.feature) {
        highlightLayer.getSource().clear();
        highlightLayer.getSource().addFeature(hit.feature);
        hoveredFeature = hit.feature;
      }
      const kec = hit.feature.get("Kecamatan");
      const d = state.analytics?.byName?.[kec];
      hoverEl.textContent = `${hit.feature.get("name")} (${kec}) · ${d?.pohonCount ?? 0} pohon kec. · Kualitas ${d?.kelas ?? "-"}`;
    } else if (hit.layer === pohonLayer) {
      hoverEl.textContent = `[${hit.feature.get("Kode")}] ${hit.feature.get("Nama_Objek")} · Kualitas ${hit.feature.get("Kelas_Kualitas")}`;
    } else if (hit.layer === tamanLayer) {
      hoverEl.textContent = `${hit.feature.get("Name")} (${hit.feature.get("Kecamatan")}) · Kualitas ${hit.feature.get("Kelas_Kualitas")}`;
    } else if (hit.layer === pedestrianLayer) {
      hoverEl.textContent = `${hit.feature.get("Name")} (${hit.feature.get("Panjang_m")} m) · Kualitas ${hit.feature.get("Kelas_Kualitas")}`;
    }
  } else {
    targetEl.style.cursor = "";
    if (hoveredFeature) {
      highlightLayer.getSource().clear();
      hoveredFeature = null;
    }
    hoverEl.textContent = "Arahkan kursor pada objek di peta";
  }
});

// ============================================================================
// 9. FILTER PETA, DETEKSI EMPTY STATE, & AUTO-ZOOM KECAMATAN
// ============================================================================

function refreshMapFilters() {
  analisisLayer.changed();
  tamanLayer.changed();
  pedestrianLayer.changed();
  pohonLayer.changed();

  const filters = getActiveFilterValues();
  let visibleCount = 0;

  if (analisisLayer.getVisible()) {
    visibleCount += analisisSource
      .getFeatures()
      .filter((f) => matchesAnalisisFilter(f, filters)).length;
  }
  if (tamanLayer.getVisible()) {
    visibleCount += tamanSource
      .getFeatures()
      .filter((f) => matchesTamanFilter(f, filters)).length;
  }
  if (pedestrianLayer.getVisible()) {
    visibleCount += pedestrianSource
      .getFeatures()
      .filter((f) => matchesPedestrianFilter(f, filters)).length;
  }
  if (pohonLayer.getVisible()) {
    visibleCount += pohonSource
      .getFeatures()
      .filter((f) => matchesPohonFilter(f, filters)).length;
  }

  const hasDataLoaded = analisisSource.getFeatures().length > 0;
  document.getElementById("map-empty-state").hidden =
    !hasDataLoaded || visibleCount > 0;
}

function focusDistrictOnMap(kecName, syncDropdown = true) {
  if (syncDropdown) {
    document.getElementById("filter-kecamatan").value = kecName || "ALL";
  }

  refreshMapFilters();

  const extent = createEmpty();
  analisisSource.getFeatures().forEach((f) => {
    if (!kecName || kecName === "ALL" || f.get("Kecamatan") === kecName) {
      extend(extent, f.getGeometry().getExtent());
    }
  });

  if (!isEmpty(extent)) {
    const isMobile = window.innerWidth <= 820;
    map.getView().fit(extent, {
      padding: isMobile ? [30, 30, 30, 30] : [50, 400, 50, 320],
      duration: prefersReducedMotion() ? 0 : 520,
      maxZoom: 15,
    });
  }

  if (kecName && kecName !== "ALL") {
    openDistrictSynthesis(kecName);
  }
}

function resetAllMapFilters() {
  document.getElementById("filter-kecamatan").value = "ALL";
  document.getElementById("filter-kelas").value = "ALL";
  document.getElementById("filter-vegetasi").value = "ALL";
  document.querySelectorAll(".filter-status").forEach((cb) => {
    cb.checked = true;
  });
  document.getElementById("chk-analisis").checked = true;
  document.getElementById("chk-taman").checked = true;
  document.getElementById("chk-pedestrian").checked = true;
  document.getElementById("chk-pohon").checked = true;

  analisisLayer.setVisible(true);
  tamanLayer.setVisible(true);
  pedestrianLayer.setVisible(true);
  pohonLayer.setVisible(true);

  popupOverlay.setPosition(undefined);
  focusDistrictOnMap("ALL", false);
}

// Event Listeners Kontrol Peta
document.getElementById("thematic-mode").addEventListener("change", (e) => {
  state.thematicMode = e.target.value;
  renderLegend();
  refreshMapFilters();
});

document.getElementById("basemap-select").addEventListener("change", (e) => {
  osmLayer.setVisible(e.target.value === "osm");
  satelliteLayer.setVisible(e.target.value === "satellite");
});

document.getElementById("chk-analisis").addEventListener("change", (e) => {
  analisisLayer.setVisible(e.target.checked);
  refreshMapFilters();
});
document.getElementById("chk-taman").addEventListener("change", (e) => {
  tamanLayer.setVisible(e.target.checked);
  refreshMapFilters();
});
document.getElementById("chk-pedestrian").addEventListener("change", (e) => {
  pedestrianLayer.setVisible(e.target.checked);
  refreshMapFilters();
});
document.getElementById("chk-pohon").addEventListener("change", (e) => {
  pohonLayer.setVisible(e.target.checked);
  refreshMapFilters();
});
document.getElementById("chk-heatmap").addEventListener("change", (e) => {
  heatmapLayer.setVisible(e.target.checked);
});

document.getElementById("filter-kecamatan").addEventListener("change", (e) => {
  focusDistrictOnMap(e.target.value, false);
});

document.getElementById("drawer-district-select").addEventListener("change", (e) => {
  if (e.target.value) {
    focusDistrictOnMap(e.target.value, true);
  }
});

document.getElementById("filter-kelas").addEventListener("change", refreshMapFilters);
document.getElementById("filter-vegetasi").addEventListener("change", refreshMapFilters);
document.querySelectorAll(".filter-status").forEach((cb) => {
  cb.addEventListener("change", refreshMapFilters);
});

document
  .getElementById("btn-reset-filters")
  .addEventListener("click", resetAllMapFilters);
document
  .getElementById("btn-empty-reset")
  .addEventListener("click", resetAllMapFilters);

// ============================================================================
// 10. MATRIKS PERBANDINGAN 12 KECAMATAN (VIEW 3)
// ============================================================================

function renderMatrixTable() {
  if (!state.analytics) return;

  const query = document
    .getElementById("matrix-search")
    .value.trim()
    .toLowerCase();
  const kelasFilter = document.getElementById("matrix-filter-kelas").value;
  const sortMode = document.getElementById("matrix-sort").value;

  let list = state.analytics.districts.filter((d) => {
    if (kelasFilter !== "ALL" && d.kelas !== kelasFilter) return false;
    if (query && !d.nama.toLowerCase().includes(query)) return false;
    return true;
  });

  list = [...list].sort((a, b) => {
    if (sortMode === "skor_asc") return a.skorAkhir - b.skorAkhir;
    if (sortMode === "pohon_desc") return b.pohonCount - a.pohonCount;
    if (sortMode === "terj_desc") return b.persenTerjangkau - a.persenTerjangkau;
    if (sortMode === "blank_desc") return b.luasBlankSpotHa - a.luasBlankSpotHa;
    return b.skorAkhir - a.skorAkhir;
  });

  const tbody = document.getElementById("matrix-tbody");
  const emptyBox = document.getElementById("matrix-empty-state");

  if (list.length === 0) {
    tbody.innerHTML = "";
    emptyBox.hidden = false;
    return;
  }

  emptyBox.hidden = true;
  tbody.innerHTML = list
    .map(
      (d) => `
      <tr>
        <td class="num-col">#${d.peringkat}</td>
        <td><strong>${escapeHtml(d.nama)}</strong></td>
        <td class="num-col">${d.kelurahanCount}</td>
        <td class="num-col"><strong>${d.pohonCount}</strong></td>
        <td class="num-col">${d.tamanCount}</td>
        <td class="num-col">${d.pedestrianCount}</td>
        <td class="num-col">${fmtHa(d.luasTerjangkauHa)} Ha (${d.persenTerjangkau.toFixed(2)}%)</td>
        <td class="num-col">${fmtHa(d.luasBlankSpotHa)} Ha</td>
        <td class="num-col"><strong>${d.rating.toFixed(1)}</strong> / 5.0 (${d.skorAkhir})</td>
        <td><span class="${badgeClassFor(d.kelas)}">${escapeHtml(d.kelas)}</span></td>
        <td>
          <button
            type="button"
            class="btn-secondary btn-compact matrix-inspect-btn"
            data-kec="${escapeHtml(d.nama)}"
          >
            Buka di Peta
          </button>
        </td>
      </tr>
    `
    )
    .join("");

  tbody.querySelectorAll(".matrix-inspect-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kec = btn.dataset.kec;
      switchView("map");
      focusDistrictOnMap(kec, true);
    });
  });
}

document
  .getElementById("matrix-search")
  .addEventListener("input", renderMatrixTable);
document
  .getElementById("matrix-filter-kelas")
  .addEventListener("change", renderMatrixTable);
document
  .getElementById("matrix-sort")
  .addEventListener("change", renderMatrixTable);
document.getElementById("btn-matrix-reset").addEventListener("click", () => {
  document.getElementById("matrix-search").value = "";
  document.getElementById("matrix-filter-kelas").value = "ALL";
  document.getElementById("matrix-sort").value = "skor_desc";
  renderMatrixTable();
});

// ============================================================================
// 11. NAVIGASI ANTAR TAMPILAN & SINKRONISASI TEMA
// ============================================================================

function switchView(target) {
  if (!views[target]) return;
  state.activeView = target;

  for (const [key, el] of Object.entries(views)) {
    const isMatch = key === target;
    el.hidden = !isMatch;
    el.classList.toggle("is-visible", isMatch);
  }

  navTabs.forEach((tab) => {
    const isMatch = tab.dataset.viewTarget === target;
    tab.classList.toggle("is-active", isMatch);
    if (isMatch) {
      tab.setAttribute("aria-current", "page");
    } else {
      tab.removeAttribute("aria-current");
    }
  });

  if (target === "map") {
    setTimeout(() => {
      map.updateSize();
    }, 30);
  } else if (target === "overview") {
    setTimeout(() => {
      diorama.refreshTheme();
    }, 30);
  }
}

document.querySelectorAll("[data-view-target]").forEach((btn) => {
  btn.addEventListener("click", () => {
    switchView(btn.dataset.viewTarget);
  });
});

document.getElementById("brand-link").addEventListener("click", (e) => {
  e.preventDefault();
  switchView("overview");
});

document.getElementById("cta-open-map").addEventListener("click", () => {
  switchView("map");
});

document.getElementById("cta-open-matrix").addEventListener("click", () => {
  switchView("matrix");
});

themeToggleBtn.addEventListener("click", () => {
  const cur = htmlRoot.getAttribute("data-theme");
  applyTheme(cur === "dark" ? "light" : "dark");
  diorama.refreshTheme();
  analisisLayer.changed();
  tamanLayer.changed();
  pedestrianLayer.changed();
  pohonLayer.changed();
});

// ============================================================================
// 12. PEMUATAN DATA SPASIAL & POPULASI ANTARMUKA AWAL
// ============================================================================

function renderOverviewProportions(analytics, tamanGeo, pedestrianGeo) {
  const { city } = analytics;
  const infraFeatures = [
    ...(tamanGeo.features || []).map((f) => f.properties || {}),
    ...(pedestrianGeo.features || []).map((f) => f.properties || {}),
  ];
  const infraCounts = {
    Baik: infraFeatures.filter((x) => x.Kelas_Kualitas === "Baik").length,
    Sedang: infraFeatures.filter((x) => x.Kelas_Kualitas === "Sedang").length,
    Buruk: infraFeatures.filter((x) => x.Kelas_Kualitas === "Buruk").length,
  };

  const groups = [
    {
      title: "Klasifikasi 12 Kecamatan Kota Pekanbaru",
      total: city.totalKecamatan,
      counts: city.kelasCounts,
    },
    {
      title: "Klasifikasi 38 Titik Pohon & Fasilitas RTH",
      total: city.totalPohon,
      counts: city.pohonKelasCounts,
    },
    {
      title: "Klasifikasi 5 Area Taman & 6 Koridor Pedestrian",
      total: infraFeatures.length,
      counts: infraCounts,
    },
  ];

  const container = document.getElementById("overview-proportion-bars");
  container.innerHTML = groups
    .map((g) => {
      const segs = ["Baik", "Sedang", "Buruk"]
        .filter((k) => g.counts[k] > 0)
        .map((k) => {
          const count = g.counts[k];
          const flexGrow = Math.max(1, count);
          const cls = `prop-seg-btn seg-${k.toLowerCase()}`;
          return `
            <button
              type="button"
              class="${cls}"
              style="flex: ${flexGrow} 1 0%"
              data-jump-kelas="${k}"
              aria-label="Filter peta untuk kelas ${k} (${count} dari ${g.total})"
            >
              ${k}: ${count}
            </button>
          `;
        })
        .join("");

      return `
        <div>
          <div class="prop-item-head">
            <span>${escapeHtml(g.title)}</span>
            <span>Total ${g.total}</span>
          </div>
          <div class="prop-bar-row">${segs}</div>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll("[data-jump-kelas]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const k = btn.dataset.jumpKelas;
      document.getElementById("thematic-mode").value = "quality";
      state.thematicMode = "quality";
      renderLegend();
      document.getElementById("filter-kelas").value = k;
      switchView("map");
      refreshMapFilters();
    });
  });
}

function hydrateUIWithDatasets(analisisGeo, pohonGeo, tamanGeo, pedestrianGeo) {
  state.rawGeo = { analisisGeo, pohonGeo, tamanGeo, pedestrianGeo };
  const analytics = buildSpatialAnalytics(
    analisisGeo,
    pohonGeo,
    tamanGeo,
    pedestrianGeo
  );
  state.analytics = analytics;

  const projOpts = {
    dataProjection: "EPSG:4326",
    featureProjection: "EPSG:3857",
  };

  analisisSource.clear();
  analisisSource.addFeatures(geoJsonFormat.readFeatures(analisisGeo, projOpts));

  pohonSource.clear();
  pohonSource.addFeatures(geoJsonFormat.readFeatures(pohonGeo, projOpts));

  tamanSource.clear();
  tamanSource.addFeatures(geoJsonFormat.readFeatures(tamanGeo, projOpts));

  pedestrianSource.clear();
  pedestrianSource.addFeatures(
    geoJsonFormat.readFeatures(pedestrianGeo, projOpts)
  );

  // Isi indikator buku besar Ikhtisar
  const { city } = analytics;
  document.getElementById("stat-city-score").textContent =
    `${city.avgCityScore} / 100`;
  document.getElementById("stat-city-classes").textContent =
    `${city.kelasCounts.Baik} Baik · ${city.kelasCounts.Sedang} Sedang · ${city.kelasCounts.Buruk} Buruk (Rating ${city.avgCityRating.toFixed(1)}/5.0)`;

  document.getElementById("stat-terjangkau").textContent =
    `${fmtHa(city.luasTerjangkauHa)} Ha`;
  document.getElementById("stat-terjangkau-persen").textContent =
    `${city.persenTerjangkau.toFixed(2)}% dari ${fmtHa(city.totalLuasHa)} Ha`;

  document.getElementById("stat-blankspot").textContent =
    `${fmtHa(city.luasBlankSpotHa)} Ha`;
  document.getElementById("stat-blankspot-persen").textContent =
    `${city.persenBlankSpot.toFixed(2)}% pada ${city.totalKelurahan} kelurahan`;

  document.getElementById("stat-survey-total").textContent =
    `${city.totalPohon + city.totalTaman + city.totalPedestrian} Objek`;
  document.getElementById("stat-survey-detail").textContent =
    `${city.totalPohon} Pohon/Fasilitas · ${city.totalTaman} Taman · ${city.totalPedestrian} Pedestrian`;

  // Perbarui label jumlah titik pohon pada checkbox lapisan
  const chkPohonSpan = document.querySelector('label[for="chk-pohon"] span');
  if (chkPohonSpan) {
    chkPohonSpan.textContent = `Titik Pohon & Fasilitas (${city.totalPohon})`;
  }

  // Isi dropdown kecamatan (pertahankan pilihan lama bila masih ada)
  const kecNamesSorted = [...analytics.districts]
    .map((d) => d.nama)
    .sort((a, b) => a.localeCompare(b, "id"));

  const selectKec = document.getElementById("filter-kecamatan");
  const prevFilterKec = selectKec.value || "ALL";
  const drawerSelect = document.getElementById("drawer-district-select");
  const modalKecSelect = document.getElementById("input-kecamatan");

  selectKec.innerHTML = `<option value="ALL">Semua Kecamatan (${kecNamesSorted.length})</option>`;
  drawerSelect.innerHTML = `<option value="">Klik wilayah di peta atau pilih dari daftar...</option>`;
  modalKecSelect.innerHTML = "";

  kecNamesSorted.forEach((kec) => {
    const d = analytics.byName[kec];
    const opt1 = document.createElement("option");
    opt1.value = kec;
    opt1.textContent = `${kec} (${d.kelas} · ${d.pohonCount} pohon)`;
    selectKec.appendChild(opt1);

    const opt2 = document.createElement("option");
    opt2.value = kec;
    opt2.textContent = `${kec} (Rating ${d.rating.toFixed(1)} · ${d.pohonCount} pohon)`;
    drawerSelect.appendChild(opt2);

    const opt3 = document.createElement("option");
    opt3.value = kec;
    opt3.textContent = kec;
    modalKecSelect.appendChild(opt3);
  });

  selectKec.value = prevFilterKec;

  const vegSet = new Set(
    (pohonGeo.features || [])
      .map((f) => f.properties?.Vegetasi)
      .filter(Boolean)
  );
  const selectVeg = document.getElementById("filter-vegetasi");
  const prevVeg = selectVeg.value || "ALL";
  selectVeg.innerHTML = `<option value="ALL">Semua Tingkat Kerindangan</option>`;
  Array.from(vegSet)
    .sort()
    .forEach((v) => {
      const opt = document.createElement("option");
      opt.value = v;
      opt.textContent = v;
      selectVeg.appendChild(opt);
    });
  selectVeg.value = prevVeg;

  // Isi tombol kecamatan aksesibel keyboard pada Diorama 3D
  const chipStrip = document.getElementById("diorama-district-chips");
  chipStrip.innerHTML = analytics.districts
    .map(
      (d) => `
      <button
        type="button"
        class="kec-chip-btn"
        data-kec="${escapeHtml(d.nama)}"
        aria-pressed="false"
      >
        ${escapeHtml(d.nama.replace("Kec. ", ""))} (${d.skorAkhir})
      </button>
    `
    )
    .join("");

  chipStrip.querySelectorAll(".kec-chip-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      updateDioramaReadout(btn.dataset.kec);
    });
  });

  // Inisialisasi ulang Diorama 3D, Bar Proporsi, Legenda, Matriks, dan Drawer
  diorama.setData({ analisisGeo, pohonGeo, tamanGeo, pedestrianGeo, analytics });
  const active3dKec =
    (diorama.getSelectedDistrict() &&
      analytics.byName[diorama.getSelectedDistrict()] &&
      diorama.getSelectedDistrict()) ||
    analytics.districts[0]?.nama ||
    "Kec. Pekanbaru";
  updateDioramaReadout(active3dKec);

  renderOverviewProportions(analytics, tamanGeo, pedestrianGeo);
  renderLegend();
  renderMatrixTable();
  refreshMapFilters();

  if (state.selectedDistrict && analytics.byName[state.selectedDistrict]) {
    openDistrictSynthesis(state.selectedDistrict);
  }
}

// ============================================================================
// 13. ALUR INPUT TITIK RTH DARI PETA (SUPABASE LIVE / SESI LOKAL)
// ============================================================================

const modalAddPoint = document.getElementById("modal-add-point");
const formAddPoint = document.getElementById("form-add-point");
const formFeedback = document.getElementById("form-feedback");
const pickModeBanner = document.getElementById("pick-mode-banner");

function setPickLocationMode(active) {
  state.isPickingLocation = Boolean(active);
  pickModeBanner.hidden = !state.isPickingLocation;
  map.getTargetElement().style.cursor = state.isPickingLocation ? "crosshair" : "";
}

function updateModalScorePreview() {
  const { score, kelas } = computeFeatureQuality({
    Kondisi: document.getElementById("input-kondisi").value,
    Kebersihan: document.getElementById("input-kebersihan").value,
    Keamanan: document.getElementById("input-keamanan").value,
    Kenyamanan: document.getElementById("input-kenyamanan").value,
    Vegetasi: document.getElementById("input-vegetasi").value,
  });
  document.getElementById("form-score-text").textContent = `Skor ${score} / 100`;
  const badge = document.getElementById("form-score-badge");
  badge.className = badgeClassFor(kelas);
  badge.textContent = kelas;
}

function openAddPointModal({ lat = 0.5145, lon = 101.448, kecamatan = "Kec. Pekanbaru", kelurahan = "" } = {}) {
  formFeedback.hidden = true;
  formFeedback.classList.remove("is-error");
  document.getElementById("input-lat").value = lat;
  document.getElementById("input-lon").value = lon;
  const kecSel = document.getElementById("input-kecamatan");
  if (kecamatan && Array.from(kecSel.options).some((o) => o.value === kecamatan)) {
    kecSel.value = kecamatan;
  }
  document.getElementById("input-kelurahan").value = kelurahan || "";
  updateModalScorePreview();
  if (typeof modalAddPoint.showModal === "function") {
    modalAddPoint.showModal();
  } else {
    modalAddPoint.setAttribute("open", "");
  }
  document.getElementById("input-nama-objek").focus();
}

function closeAddPointModal() {
  if (typeof modalAddPoint.close === "function") {
    modalAddPoint.close();
  } else {
    modalAddPoint.removeAttribute("open");
  }
}

document.getElementById("btn-start-pick-point").addEventListener("click", () => {
  setPickLocationMode(true);
});

document.getElementById("btn-open-modal-manual").addEventListener("click", () => {
  setPickLocationMode(false);
  openAddPointModal();
});

document.getElementById("btn-cancel-pick").addEventListener("click", () => {
  setPickLocationMode(false);
});

document.getElementById("btn-close-modal").addEventListener("click", closeAddPointModal);
document.getElementById("btn-cancel-modal").addEventListener("click", closeAddPointModal);

[
  "input-kondisi",
  "input-vegetasi",
  "input-kenyamanan",
  "input-kebersihan",
  "input-keamanan",
].forEach((id) => {
  document.getElementById(id).addEventListener("change", updateModalScorePreview);
});

formAddPoint.addEventListener("submit", async (e) => {
  e.preventDefault();
  const submitBtn = document.getElementById("btn-submit-point");
  const nama = document.getElementById("input-nama-objek").value.trim();
  const jenis = document.getElementById("input-jenis").value.trim();
  const kel = document.getElementById("input-kelurahan").value.trim();
  const kec = document.getElementById("input-kecamatan").value;
  const lat = Number(document.getElementById("input-lat").value);
  const lon = Number(document.getElementById("input-lon").value);

  if (nama.length < 3 || jenis.length < 3 || kel.length < 2) {
    formFeedback.hidden = false;
    formFeedback.classList.add("is-error");
    formFeedback.textContent = "Lengkapi Nama Objek, Jenis, dan Kelurahan terlebih dahulu.";
    return;
  }

  if (Number.isNaN(lat) || Number.isNaN(lon) || lat < 0.35 || lat > 0.72 || lon < 101.25 || lon > 101.65) {
    formFeedback.hidden = false;
    formFeedback.classList.add("is-error");
    formFeedback.textContent =
      "Koordinat harus berada di dalam rentang Kota Pekanbaru (Latitude 0.35 - 0.72, Longitude 101.25 - 101.65).";
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = "Menyimpan...";
  formFeedback.hidden = true;

  try {
    const result = await insertRthPoint({
      Nama_Objek: nama,
      Kategori: document.getElementById("input-kategori").value,
      Jenis: jenis,
      Kondisi: document.getElementById("input-kondisi").value,
      Kebersihan: document.getElementById("input-kebersihan").value,
      Keamanan: document.getElementById("input-keamanan").value,
      Kenyamanan: document.getElementById("input-kenyamanan").value,
      Vegetasi: document.getElementById("input-vegetasi").value,
      Kecamatan: kec,
      Kelurahan: kel,
      Latitude: lat,
      Longitude: lon,
    });

    if (state.rawGeo) {
      const updatedPohon = {
        type: "FeatureCollection",
        features: [...state.rawGeo.pohonGeo.features, result.feature],
      };
      hydrateUIWithDatasets(
        state.rawGeo.analisisGeo,
        updatedPohon,
        state.rawGeo.tamanGeo,
        state.rawGeo.pedestrianGeo
      );
      openDistrictSynthesis(kec, `${result.feature.properties.Kode} (${nama})`);
    }

    formFeedback.hidden = false;
    formFeedback.classList.remove("is-error");
    formFeedback.textContent =
      result.persisted === "supabase"
        ? `Titik ${result.feature.properties.Kode} berhasil disimpan ke Supabase PostGIS dan peta diperbarui.`
        : `Titik ${result.feature.properties.Kode} ditambahkan pada sesi lokal (isi .env Supabase untuk simpan permanen).`;

    formAddPoint.reset();
    updateModalScorePreview();
    setTimeout(() => {
      closeAddPointModal();
    }, 1100);
  } catch (err) {
    formFeedback.hidden = false;
    formFeedback.classList.add("is-error");
    formFeedback.textContent =
      err instanceof Error ? err.message : "Gagal menyimpan titik baru.";
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Simpan Titik RTH";
  }
});

async function loadAllSpatialData() {
  statusBanner.hidden = false;
  statusBanner.classList.remove("is-error");
  retryLoadBtn.hidden = true;
  statusText.textContent = "Memuat lapisan spasial Kota Pekanbaru...";

  try {
    const { analisisGeo, pohonGeo, tamanGeo, pedestrianGeo, mode, note } =
      await fetchSpatialDatasetsHybrid();

    state.dataMode = mode;
    const sourceStrip = document.getElementById("data-source-strip");
    sourceStrip.classList.toggle("is-live", mode === "supabase");
    document.getElementById("data-source-label").textContent = note;

    hydrateUIWithDatasets(analisisGeo, pohonGeo, tamanGeo, pedestrianGeo);

    if (mode === "supabase" && !state.unsubscribeRealtime) {
      state.unsubscribeRealtime = subscribeRthPointsRealtime(() => {
        loadAllSpatialData();
      });
    }

    statusBanner.hidden = true;
  } catch (err) {
    statusBanner.hidden = false;
    statusBanner.classList.add("is-error");
    statusText.textContent =
      `Gagal memuat data spasial: ${err instanceof Error ? err.message : "Kesalahan jaringan"}`;
    retryLoadBtn.hidden = false;
  }
}

retryLoadBtn.addEventListener("click", loadAllSpatialData);

renderLegend();
loadAllSpatialData();
