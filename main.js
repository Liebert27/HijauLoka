import "./style.css";
import { Map, View } from "ol";
import TileLayer from "ol/layer/Tile";
import OSM from "ol/source/OSM";
import XYZ from "ol/source/XYZ";
import VectorSource from "ol/source/Vector";
import VectorLayer from "ol/layer/Vector";
import Heatmap from "ol/layer/Heatmap";
import GeoJSON from "ol/format/GeoJSON";
import { fromLonLat } from "ol/proj";
import { Icon, Style, Circle as CircleStyle, Fill, Stroke } from "ol/style";
import Overlay from "ol/Overlay";
import { createEmpty, extend, isEmpty } from "ol/extent";

// =========================================================
// 1. BASEMAP (OSM & SATELIT ESRI)
// =========================================================
const osmLayer = new TileLayer({
  source: new OSM(),
  visible: true,
});

const satelliteLayer = new TileLayer({
  source: new XYZ({
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attributions: "Tiles © Esri",
  }),
  visible: false,
});

// =========================================================
// 2. LAYER 1: HASIL ANALISIS SPASIAL RTH (DataRTH.json)
// =========================================================
const analisisSource = new VectorSource({
  url: "data/DataRTH.json",
  format: new GeoJSON(),
});

function getAnalisisStyle(feature) {
  const status = feature.get("Status") || "";
  const kecamatan = feature.get("Kecamatan") || "";

  const activeStatuses = Array.from(
    document.querySelectorAll(".filter-status:checked"),
  ).map((cb) => cb.value);
  const selectedKec = document.getElementById("filter-kecamatan").value;

  const matchStatus = activeStatuses.includes(status);
  const matchKec = selectedKec === "ALL" || kecamatan === selectedKec;

  if (!matchStatus || !matchKec) {
    return null;
  }

  const isTerjangkau = status === "Terjangkau RTH";
  return new Style({
    fill: new Fill({
      color: isTerjangkau
        ? "rgba(46, 204, 113, 0.52)"
        : "rgba(231, 76, 60, 0.28)",
    }),
    stroke: new Stroke({
      color: isTerjangkau ? "#1e8449" : "#c0392b",
      width: isTerjangkau ? 1.8 : 1,
    }),
  });
}

const analisisLayer = new VectorLayer({
  source: analisisSource,
  style: getAnalisisStyle,
});

// =========================================================
// 3. LAYER 2: TITIK SURVEI POHON (PohonRTH.json)
// =========================================================
const pohonSource = new VectorSource({
  url: "data/PohonRTH.json",
  format: new GeoJSON(),
});

function getPohonStyle(feature) {
  const kondisi = (feature.get("Kondisi") || "Rindang").toString();
  const kenyamanan = (feature.get("Kenyamanan") || "Baik").toString();
  const selectedKondisi = document.getElementById("filter-kondisi").value;

  if (selectedKondisi !== "ALL" && kondisi !== selectedKondisi) {
    return null;
  }

  const kLower = kondisi.toLowerCase();
  const nyLower = kenyamanan.toLowerCase();
  const isKurangBaik =
    kLower.includes("tidak") ||
    kLower.includes("mati") ||
    kLower.includes("rusak") ||
    kLower.includes("buruk") ||
    nyLower.includes("tidak");

  // Pembedaan visualisasi: titik merah untuk pohon tidak rindang/kurang baik, ikon pohon untuk kondisi baik
  if (isKurangBaik) {
    return new Style({
      image: new CircleStyle({
        radius: 7,
        fill: new Fill({ color: "#dc3545" }),
        stroke: new Stroke({ color: "#ffffff", width: 2 }),
      }),
    });
  }

  return new Style({
    image: new Icon({
      anchor: [0.5, 1],
      src: "icon/pohon.png",
      width: 28,
      height: 28,
    }),
  });
}

const pohonLayer = new VectorLayer({
  source: pohonSource,
  style: getPohonStyle,
});

// =========================================================
// 4. LAYER 3: HEATMAP KEPADATAN POHON (DENSITY ANALYSIS)
// =========================================================
const heatmapLayer = new Heatmap({
  source: pohonSource,
  blur: 20,
  radius: 14,
  visible: false,
});

// =========================================================
// 5. LAYER 4 & 5 (OPSIONAL SIAP PAKAI: PEDESTRIAN & TAMAN)
// =========================================================
const pedestrianLayer = new VectorLayer({
  source: new VectorSource({
    url: "data/Pedestrian.json",
    format: new GeoJSON(),
  }),
  style: new Style({
    stroke: new Stroke({
      color: "#ff8c00",
      width: 4,
    }),
  }),
});

const tamanLayer = new VectorLayer({
  source: new VectorSource({
    url: "data/Taman.json",
    format: new GeoJSON(),
  }),
  style: new Style({
    fill: new Fill({ color: "rgba(13, 148, 136, 0.72)" }),
    stroke: new Stroke({ color: "#0f766e", width: 2.5 }),
  }),
});

// =========================================================
// 6. INISIALISASI POPUP & PETA OPENLAYERS
// =========================================================
const popupContainer = document.getElementById("popup");
const popupContent = document.getElementById("popup-content");
const popupCloser = document.getElementById("popup-closer");

const popupOverlay = new Overlay({
  element: popupContainer,
  autoPan: {
    animation: { duration: 250 },
  },
});

const map = new Map({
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
    center: fromLonLat([101.4478, 0.5071]), // Pusat Kota Pekanbaru
    zoom: 12,
  }),
});

// =========================================================
// 7. STATISTIK HALAMAN HOME & ISI LISTBOX OTOMATIS
// =========================================================
let isAnalisisLoaded = false;
analisisSource.on("change", () => {
  if (analisisSource.getState() === "ready" && !isAnalisisLoaded) {
    isAnalisisLoaded = true;
    const features = analisisSource.getFeatures();

    let luasTerjangkau = 0;
    let luasBlankSpot = 0;
    const kecSet = new Set();

    features.forEach((f) => {
      const status = f.get("Status");
      const luas = parseFloat(f.get("Luas_Ha")) || 0;
      const kec = f.get("Kecamatan");

      if (status === "Terjangkau RTH") luasTerjangkau += luas;
      else luasBlankSpot += luas;

      if (kec) kecSet.add(kec);
    });

    const totalLuas = luasTerjangkau + luasBlankSpot;
    const persenTerjangkau =
      totalLuas > 0 ? ((luasTerjangkau / totalLuas) * 100).toFixed(1) : "0";
    const persenBlankSpot =
      totalLuas > 0 ? ((luasBlankSpot / totalLuas) * 100).toFixed(1) : "0";

    // Update kartu statistik di Halaman Home
    document.getElementById("stat-terjangkau").textContent =
      `${luasTerjangkau.toFixed(1)} Ha`;
    document.getElementById("stat-terjangkau-persen").textContent =
      `${persenTerjangkau}% dari total wilayah`;

    document.getElementById("stat-blankspot").textContent =
      `${luasBlankSpot.toFixed(1)} Ha`;
    document.getElementById("stat-blankspot-persen").textContent =
      `${persenBlankSpot}% perlu penanaman`;

    document.getElementById("stat-zona").textContent = `${features.length} Zona`;

    // Isi dropdown Listbox Kecamatan otomatis
    const selectKec = document.getElementById("filter-kecamatan");
    Array.from(kecSet)
      .sort()
      .forEach((kec) => {
        const opt = document.createElement("option");
        opt.value = kec;
        opt.textContent = kec;
        selectKec.appendChild(opt);
      });
  }
});

let isPohonLoaded = false;
pohonSource.on("change", () => {
  if (pohonSource.getState() === "ready" && !isPohonLoaded) {
    isPohonLoaded = true;
    const features = pohonSource.getFeatures();
    document.getElementById("stat-pohon").textContent = `${features.length} Titik`;

    const kondisiSet = new Set();
    features.forEach((f) => {
      const k = f.get("Kondisi");
      if (k) kondisiSet.add(k);
    });

    const selectKondisi = document.getElementById("filter-kondisi");
    Array.from(kondisiSet)
      .sort()
      .forEach((k) => {
        const opt = document.createElement("option");
        opt.value = k;
        opt.textContent = k;
        selectKondisi.appendChild(opt);
      });
  }
});

// =========================================================
// 8. INTERAKSI KLIK (POPUP) & HOVER HIGHLIGHT
// =========================================================
map.on("singleclick", function (evt) {
  const hits = [];
  map.forEachFeatureAtPixel(evt.pixel, (feature, layer) => {
    if (layer && layer !== highlightOverlay) {
      hits.push({ feature, layer });
    }
  });

  if (hits.length === 0) {
    popupOverlay.setPosition(undefined);
    return;
  }

  // Prioritaskan klik pada Titik Pohon -> Pedestrian -> Taman -> Zona Analisis
  const selected =
    hits.find((h) => h.layer === pohonLayer) ||
    hits.find((h) => h.layer === pedestrianLayer) ||
    hits.find((h) => h.layer === tamanLayer) ||
    hits.find((h) => h.layer === analisisLayer);

  if (!selected) return;

  const { feature, layer } = selected;
  let html = "";

  if (layer === pohonLayer) {
    const nama = feature.get("Nama_Pohon") || feature.get("Name") || "Titik Pohon";
    const kondisi = feature.get("Kondisi") || "-";
    const kenyamanan = feature.get("Kenyamanan") || "-";
    const lat = feature.get("Latitude") || "-";
    const lon = feature.get("Longitude") || "-";

    html = `
      <h6 class="fw-bold text-success mb-2">🌳 ${nama}</h6>
      <div class="mb-1"><strong>Kondisi:</strong> ${kondisi}</div>
      <div class="mb-1"><strong>Kenyamanan:</strong> ${kenyamanan}</div>
      <div class="text-muted small">Koordinat: ${lat}, ${lon}</div>
    `;
  } else if (layer === analisisLayer) {
    const kelurahan = feature.get("name") || "-";
    const kecamatan = feature.get("Kecamatan") || "-";
    const status = feature.get("Status") || "-";
    const luas = parseFloat(feature.get("Luas_Ha") || 0).toFixed(2);
    const isTerjangkau = status === "Terjangkau RTH";

    const badgeClass = isTerjangkau ? "bg-success" : "bg-danger";
    const rekomendasi = isTerjangkau
      ? "Sudah dalam jangkauan layanan RTH. Fokus pada pemeliharaan vegetasi."
      : "Belum terjangkau radius RTH. Direkomendasikan sebagai prioritas penanaman baru.";

    html = `
      <h6 class="fw-bold mb-1">${kelurahan}</h6>
      <div class="text-muted small mb-2">${kecamatan}</div>
      <span class="badge ${badgeClass} mb-2">${status}</span>
      <div class="mb-1"><strong>Luas Zona:</strong> ${luas} Ha</div>
      <div class="small bg-light p-2 rounded border mt-2">
        <strong>Rekomendasi:</strong><br/>${rekomendasi}
      </div>
    `;
  } else if (layer === pedestrianLayer) {
    const nama = feature.get("Name") || feature.get("name") || "Jalur Pedestrian";
    html = `<h6 class="fw-bold text-warning mb-1">🚶 ${nama}</h6><div class="small">Layer Jalur Pedestrian Survei</div>`;
  } else if (layer === tamanLayer) {
    const nama = feature.get("Name") || feature.get("name") || "Area Taman RTH";
    html = `<h6 class="fw-bold text-success mb-1">🏞️ ${nama}</h6><div class="small">Layer Poligon Taman Survei</div>`;
  }

  popupContent.innerHTML = html;
  popupOverlay.setPosition(evt.coordinate);
});

popupCloser.onclick = function () {
  popupOverlay.setPosition(undefined);
  popupCloser.blur();
  return false;
};

// Hover Highlight
const highlightOverlay = new VectorLayer({
  source: new VectorSource(),
  map: map,
  style: new Style({
    stroke: new Stroke({ color: "#ffffff", width: 2.5 }),
    fill: new Fill({ color: "rgba(255, 255, 255, 0.15)" }),
  }),
});

let highlightedFeature = null;
map.on("pointermove", function (evt) {
  if (evt.dragging) return;

  const pixel = map.getEventPixel(evt.originalEvent);
  const hit = map.forEachFeatureAtPixel(pixel, (feature, layer) => {
    if (layer && layer !== highlightOverlay && layer !== heatmapLayer) {
      return { feature, layer };
    }
  });

  const infoEl = document.getElementById("info");
  if (hit) {
    map.getTargetElement().style.cursor = "pointer";
    if (hit.layer === analisisLayer) {
      if (hit.feature !== highlightedFeature) {
        if (highlightedFeature) {
          highlightOverlay.getSource().removeFeature(highlightedFeature);
        }
        highlightOverlay.getSource().addFeature(hit.feature);
        highlightedFeature = hit.feature;
      }
      infoEl.innerHTML = `<strong>${hit.feature.get("name")}</strong> (${hit.feature.get("Kecamatan")})<br/><span class="text-muted">${hit.feature.get("Status")}</span>`;
    } else if (hit.layer === pohonLayer) {
      infoEl.innerHTML = `🌳 <strong>${hit.feature.get("Nama_Pohon") || "Pohon RTH"}</strong> (${hit.feature.get("Kondisi") || "-"})`;
    } else if (hit.layer === pedestrianLayer) {
      infoEl.innerHTML = `🚶 <strong>${hit.feature.get("Name") || "Jalur Pedestrian"}</strong>`;
    } else if (hit.layer === tamanLayer) {
      infoEl.innerHTML = `🏞️ <strong>${hit.feature.get("Name") || "Area Taman"}</strong>`;
    }
  } else {
    map.getTargetElement().style.cursor = "";
    if (highlightedFeature) {
      highlightOverlay.getSource().removeFeature(highlightedFeature);
      highlightedFeature = null;
    }
    infoEl.textContent = "Arahkan kursor ke peta";
  }
});

// =========================================================
// 9. EVENT HANDLER CHECKBOX, LISTBOX & BASEMAP
// =========================================================
document.getElementById("basemap-select").addEventListener("change", (e) => {
  osmLayer.setVisible(e.target.value === "osm");
  satelliteLayer.setVisible(e.target.value === "satellite");
});

document.getElementById("chk-analisis").addEventListener("change", (e) => {
  analisisLayer.setVisible(e.target.checked);
});
document.getElementById("chk-pohon").addEventListener("change", (e) => {
  pohonLayer.setVisible(e.target.checked);
});
document.getElementById("chk-heatmap").addEventListener("change", (e) => {
  heatmapLayer.setVisible(e.target.checked);
});
document.getElementById("chk-pedestrian").addEventListener("change", (e) => {
  pedestrianLayer.setVisible(e.target.checked);
});
document.getElementById("chk-taman").addEventListener("change", (e) => {
  tamanLayer.setVisible(e.target.checked);
});

// Filter Status Checkbox
document.querySelectorAll(".filter-status").forEach((cb) => {
  cb.addEventListener("change", () => analisisLayer.changed());
});

// Filter Kecamatan Listbox + Auto Zoom ke Kecamatan Terpilih
document.getElementById("filter-kecamatan").addEventListener("change", (e) => {
  analisisLayer.changed();
  const selectedKec = e.target.value;

  const extent = createEmpty();
  analisisSource.getFeatures().forEach((f) => {
    if (selectedKec === "ALL" || f.get("Kecamatan") === selectedKec) {
      extend(extent, f.getGeometry().getExtent());
    }
  });

  if (!isEmpty(extent)) {
    map.getView().fit(extent, { padding: [50, 300, 50, 50], duration: 600 });
  }
});

// Filter Kondisi Pohon Listbox
document.getElementById("filter-kondisi").addEventListener("change", () => {
  pohonLayer.changed();
});

// =========================================================
// 10. NAVIGASI HALAMAN HOME <-> PETA INTERAKTIF
// =========================================================
const homePage = document.getElementById("home-page");
const mapPage = document.getElementById("map-page");
const navHome = document.getElementById("nav-home");
const navMap = document.getElementById("nav-map");

function showHome() {
  homePage.classList.remove("d-none");
  mapPage.classList.add("d-none");
  navHome.classList.replace("btn-outline-light", "btn-light");
  navMap.classList.replace("btn-light", "btn-outline-light");
}

function showMap() {
  homePage.classList.add("d-none");
  mapPage.classList.remove("d-none");
  navMap.classList.replace("btn-outline-light", "btn-light");
  navHome.classList.replace("btn-light", "btn-outline-light");
  setTimeout(() => map.updateSize(), 50);
}

navHome.addEventListener("click", showHome);
document.getElementById("brand-home").addEventListener("click", (e) => {
  e.preventDefault();
  showHome();
});
navMap.addEventListener("click", showMap);
document.getElementById("btn-buka-peta").addEventListener("click", showMap);
