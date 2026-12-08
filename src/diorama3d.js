// Mesin Diorama Topografi 3D Kota Pekanbaru (Proyeksi Perspektif-Isometrik).
// Mengekstrusi poligon asli 12 kecamatan DataRTH.json ke atas (+Z) lengkap dengan
// alas papan peta 3D, bayangan jatuh, pencahayaan dinding bergradasi, taman,
// koridor pedestrian, serta miniatur pohon kanopi 3D.

function simplifyRing(ring, tol = 0.00075) {
  if (ring.length <= 8) return ring;

  const sqTol = tol * tol;
  const keep = new Uint8Array(ring.length);
  keep[0] = 1;
  keep[ring.length - 1] = 1;

  function dp(first, last) {
    let maxDist = 0;
    let index = -1;
    const ax = ring[first][0];
    const ay = ring[first][1];
    const bx = ring[last][0];
    const by = ring[last][1];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;

    for (let i = first + 1; i < last; i++) {
      const px = ring[i][0] - ax;
      const py = ring[i][1] - ay;
      let distSq;
      if (lenSq > 0) {
        let t = (px * dx + py * dy) / lenSq;
        t = Math.max(0, Math.min(1, t));
        const projX = px - t * dx;
        const projY = py - t * dy;
        distSq = projX * projX + projY * projY;
      } else {
        distSq = px * px + py * py;
      }
      if (distSq > maxDist) {
        maxDist = distSq;
        index = i;
      }
    }

    if (maxDist > sqTol && index !== -1) {
      keep[index] = 1;
      dp(first, index);
      dp(index, last);
    }
  }

  dp(0, ring.length - 1);
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    if (keep[i]) out.push(ring[i]);
  }
  return out.length >= 4 ? out : ring.slice(0, 6);
}

// Pastikan arah putaran ring luar selalu berlawanan jarum jam (CCW) pada ruang (x, y)
// agar normal keluar setiap dinding sisi 3D selalu konsisten untuk backface culling.
function ensureCCW(pts) {
  let area2 = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    area2 += pts[i].x * pts[i + 1].y - pts[i + 1].x * pts[i].y;
  }
  if (area2 < 0) {
    return [...pts].reverse();
  }
  return pts;
}

function pointInPoly2D(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function shadeHex(hex, factor) {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  const r = Math.min(255, Math.max(0, Math.round(((num >> 16) & 255) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((num >> 8) & 255) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((num & 255) * factor)));
  return `rgb(${r}, ${g}, ${b})`;
}

export function createDiorama3D({ canvas, onSelectDistrict }) {
  const ctx = canvas.getContext("2d");
  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  // Sudut 3/4 kartografi yang natural (Utara mengarah ke atas-kanan, seluruh kota utuh di dalam alas)
  const defaultYaw = -0.28;
  const defaultPitch = 0.72;
  const defaultZoom = 1.0;

  let yaw = defaultYaw;
  let pitch = defaultPitch;
  let zoom = defaultZoom;

  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragMoved = 0;
  let autoRotate = false;
  let metric = "skorAkhir";

  let selectedKec = "Kec. Pekanbaru";
  let hoveredKec = null;

  let meshes = [];
  let parkMeshes = [];
  let pedLines = [];
  let treePins = [];
  let districtCenters = new Map();
  let currentHeights = new Map();
  let targetHeights = new Map();
  let analyticsByName = {};
  let projectedTopCaps = [];
  let animFrameId = null;

  function getPalette() {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    return isDark
      ? {
          bgTop: "#13211b",
          bgBot: "#0c1511",
          plinthTop: "#192b23",
          plinthSideA: "#0f1c16",
          plinthSideB: "#0a130f",
          plinthStroke: "#325040",
          plinthShadow: "rgba(0, 0, 0, 0.48)",
          cityShadow: "rgba(0, 0, 0, 0.34)",
          gridLine: "rgba(155, 177, 164, 0.12)",
          baik: "#2eb070",
          sedang: "#e0a534",
          buruk: "#d25438",
          innerSeam: "rgba(12, 22, 17, 0.32)",
          highlightStroke: "#f4f7f4",
          parkFill: "#47d996",
          pedLine: "#ffd078",
          labelBg: "rgba(13, 22, 18, 0.94)",
          labelBorder: "#56cc91",
          labelInk: "#edf2ee",
          labelSub: "#a7bcb0",
          compassInk: "#a4bab0",
          trunk: "#8b6b4d",
          canopyGood: "#5ae09a",
          canopyMid: "#f5c458",
          canopyBad: "#ff7c61",
          legendBg: "rgba(14, 23, 19, 0.86)",
          legendBorder: "rgba(60, 89, 73, 0.8)",
        }
      : {
          bgTop: "#faf8f2",
          bgBot: "#ebe5d7",
          plinthTop: "#efe9dc",
          plinthSideA: "#cfc5b1",
          plinthSideB: "#b7ac96",
          plinthStroke: "#b6ab96",
          plinthShadow: "rgba(20, 35, 26, 0.14)",
          cityShadow: "rgba(20, 35, 26, 0.18)",
          gridLine: "rgba(56, 75, 63, 0.11)",
          baik: "#268553",
          sedang: "#d99b26",
          buruk: "#c94d30",
          innerSeam: "rgba(248, 245, 238, 0.34)",
          highlightStroke: "#14231a",
          parkFill: "#129166",
          pedLine: "#d96b00",
          labelBg: "rgba(252, 251, 247, 0.96)",
          labelBorder: "#175e3b",
          labelInk: "#14231a",
          labelSub: "#3e5347",
          compassInk: "#43564a",
          trunk: "#694c33",
          canopyGood: "#166b3f",
          canopyMid: "#b57a0d",
          canopyBad: "#a82a12",
          legendBg: "rgba(252, 251, 247, 0.9)",
          legendBorder: "rgba(185, 176, 156, 0.85)",
        };
  }

  function computeTargetHeight(d) {
    if (!d) return 0.05;
    if (metric === "skorAkhir") {
      // Skala elevasi dramatis namun proporsional: 0.04 (terendah) hingga 0.34 (tertinggi)
      return 0.04 + (d.skorAkhir / 100) * 0.31;
    }
    if (metric === "persenTerjangkau") {
      return 0.035 + (Math.min(50, d.persenTerjangkau) / 50) * 0.32;
    }
    const totalObj = d.pohonCount + d.tamanCount + d.pedestrianCount;
    return 0.04 + (Math.min(14, totalObj) / 14) * 0.31;
  }

  function formatMetricLabel(d) {
    if (!d) return "";
    if (metric === "skorAkhir") {
      return `Skor ${d.skorAkhir}/100 · Rating ${d.rating.toFixed(1)}`;
    }
    if (metric === "persenTerjangkau") {
      return `${d.persenTerjangkau.toFixed(1)}% Terjangkau · ${d.pohonCount} Pohon`;
    }
    const totalObj = d.pohonCount + d.tamanCount + d.pedestrianCount;
    return `${totalObj} Objek (${d.pohonCount} Pohon, ${d.tamanCount} Taman, ${d.pedestrianCount} Ped.)`;
  }

  function getMetricAxisTitle() {
    if (metric === "skorAkhir") return "Tinggi = Skor Kualitas (0-100)";
    if (metric === "persenTerjangkau") return "Tinggi = % Area Terjangkau";
    return "Tinggi = Jumlah Objek Survei";
  }

  function setData({ analisisGeo, pohonGeo, tamanGeo, pedestrianGeo, analytics }) {
    analyticsByName = analytics.byName || {};

    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;

    const rawRings = [];
    for (const feat of analisisGeo.features || []) {
      const kec = feat.properties?.Kecamatan;
      const status = feat.properties?.Status;
      const geom = feat.geometry;
      if (!geom || !kec) continue;

      const polys =
        geom.type === "Polygon"
          ? [geom.coordinates]
          : geom.type === "MultiPolygon"
          ? geom.coordinates
          : [];

      for (const poly of polys) {
        const outer = simplifyRing(poly[0], 0.00075);
        if (outer.length < 4) continue;
        for (const pt of outer) {
          if (pt[0] < minLon) minLon = pt[0];
          if (pt[0] > maxLon) maxLon = pt[0];
          if (pt[1] < minLat) minLat = pt[1];
          if (pt[1] > maxLat) maxLat = pt[1];
        }
        rawRings.push({ kec, status, ring: outer });
      }
    }

    const centerLon = (minLon + maxLon) / 2;
    const centerLat = (minLat + maxLat) / 2;
    const span = Math.max(maxLon - minLon, maxLat - minLat) || 0.25;
    const norm = (lon, lat) => [
      ((lon - centerLon) / span) * 1.62,
      ((lat - centerLat) / span) * 1.62,
    ];

    const kecAccum = new Map();
    meshes = rawRings.map((item) => {
      let sx = 0;
      let sy = 0;
      const mapped = item.ring.map(([lon, lat]) => {
        const [nx, ny] = norm(lon, lat);
        sx += nx;
        sy += ny;
        return { x: nx, y: ny };
      });
      const pts = ensureCCW(mapped);
      const cx = sx / pts.length;
      const cy = sy / pts.length;

      if (!kecAccum.has(item.kec)) {
        kecAccum.set(item.kec, { sx: 0, sy: 0, w: 0 });
      }
      const acc = kecAccum.get(item.kec);
      const weight = pts.length;
      acc.sx += cx * weight;
      acc.sy += cy * weight;
      acc.w += weight;

      return {
        kec: item.kec,
        isTerjangkau: item.status === "Terjangkau RTH",
        pts,
        cx,
        cy,
      };
    });

    districtCenters.clear();
    for (const [kec, acc] of kecAccum.entries()) {
      districtCenters.set(kec, {
        x: acc.sx / (acc.w || 1),
        y: acc.sy / (acc.w || 1),
      });
      const d = analyticsByName[kec];
      const h = computeTargetHeight(d);
      currentHeights.set(kec, h);
      targetHeights.set(kec, h);
    }

    parkMeshes = (tamanGeo?.features || []).map((f) => {
      const ring = f.geometry?.coordinates?.[0] || [];
      const pts = ring.map(([lon, lat]) => {
        const [nx, ny] = norm(lon, lat);
        return { x: nx, y: ny };
      });
      return {
        kec: f.properties?.Kecamatan,
        pts,
      };
    });

    pedLines = (pedestrianGeo?.features || []).map((f) => {
      const line = f.geometry?.coordinates || [];
      const pts = line.map(([lon, lat]) => {
        const [nx, ny] = norm(lon, lat);
        return { x: nx, y: ny };
      });
      return {
        kec: f.properties?.Kecamatan,
        pts,
      };
    });

    treePins = (pohonGeo?.features || []).map((f) => {
      const [lon, lat] = f.geometry.coordinates;
      const [nx, ny] = norm(lon, lat);
      return {
        x: nx,
        y: ny,
        kec: f.properties?.Kecamatan,
        kelas: f.properties?.Kelas_Kualitas || "Baik",
      };
    });

    requestFrame();
  }

  function updateMetricTargets() {
    for (const kec of districtCenters.keys()) {
      const t = computeTargetHeight(analyticsByName[kec]);
      targetHeights.set(kec, t);
      if (reducedMotionQuery.matches) {
        currentHeights.set(kec, t);
      }
    }
    requestFrame();
  }

  // Proyeksi 3D benar: +x = Timur, +y = Utara (menjauh), +z = Elevasi KE ATAS!
  function project3D(x, y, z, width, height) {
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const rx = x * cosY - y * sinY;
    const ry = x * sinY + y * cosY;

    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    // Semakin ke Utara (+ry) atau semakin tinggi (+z), posisi semakin NAIK di layar (+up)
    const up = ry * sinP + z * cosP;
    // Semakin ke Utara (+ry), semakin JAUH (+depth); semakin tinggi (+z), semakin DEKAT (-depth)
    const depth = ry * cosP - z * sinP;

    const fov = 3.4;
    const persp = fov / (fov + depth * 0.52 + 1.35);
    const scale = Math.min(width, height) * 0.66 * zoom * persp;

    return {
      x: width * 0.5 + rx * scale,
      y: height * 0.57 - up * scale,
      depth,
      scale: persp,
    };
  }

  function drawBeveledPlinth(w, h, pal) {
    const pad = 0.96;
    const thick = 0.055;
    const corners = [
      { x: -pad, y: -pad },
      { x: pad, y: -pad },
      { x: pad, y: pad },
      { x: -pad, y: pad },
    ];

    // Bayangan jatuh alas di atas latar kanvas
    const shadowPts = corners.map((c) =>
      project3D(c.x + 0.04, c.y - 0.04, -thick - 0.012, w, h)
    );
    ctx.beginPath();
    shadowPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = pal.plinthShadow;
    ctx.fill();

    // Sisi tebal alas papan peta 3D (hanya sisi menghadap kamera)
    const topP = corners.map((c) => project3D(c.x, c.y, 0, w, h));
    const botP = corners.map((c) => project3D(c.x, c.y, -thick, w, h));
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    for (let i = 0; i < 4; i++) {
      const next = (i + 1) % 4;
      const ex = corners[next].x - corners[i].x;
      const ey = corners[next].y - corners[i].y;
      const len = Math.hypot(ex, ey) || 1;
      const nx = ey / len;
      const ny = -ex / len;
      const rny = nx * sinY + ny * cosY;
      if (rny >= 0.05) continue;

      ctx.beginPath();
      ctx.moveTo(topP[i].x, topP[i].y);
      ctx.lineTo(topP[next].x, topP[next].y);
      ctx.lineTo(botP[next].x, botP[next].y);
      ctx.lineTo(botP[i].x, botP[i].y);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? pal.plinthSideA : pal.plinthSideB;
      ctx.fill();
      ctx.strokeStyle = pal.plinthStroke;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // Permukaan atas papan alas
    ctx.beginPath();
    topP.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = pal.plinthTop;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = pal.plinthStroke;
    ctx.stroke();

    // Kisi koordinat kartografi halus di atas papan alas
    ctx.strokeStyle = pal.gridLine;
    ctx.lineWidth = 1;
    for (let g = -0.72; g <= 0.721; g += 0.36) {
      const a = project3D(g, -pad + 0.02, 0.001, w, h);
      const b = project3D(g, pad - 0.02, 0.001, w, h);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      const c = project3D(-pad + 0.02, g, 0.001, w, h);
      const d = project3D(pad - 0.02, g, 0.001, w, h);
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(d.x, d.y);
      ctx.stroke();
    }

    // Kompas penunjuk Utara ("U") kartografi di pojok alas
    const cOrig = project3D(0.76, 0.68, 0.004, w, h);
    const cNorth = project3D(0.76, 0.87, 0.004, w, h);
    const cEast = project3D(0.84, 0.68, 0.004, w, h);
    const cWest = project3D(0.68, 0.68, 0.004, w, h);

    ctx.strokeStyle = pal.compassInk;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cWest.x, cWest.y);
    ctx.lineTo(cEast.x, cEast.y);
    ctx.moveTo(cOrig.x, cOrig.y);
    ctx.lineTo(cNorth.x, cNorth.y);
    ctx.stroke();

    // Mata panah Utara
    const tipL = project3D(0.735, 0.82, 0.004, w, h);
    const tipR = project3D(0.785, 0.82, 0.004, w, h);
    ctx.fillStyle = pal.compassInk;
    ctx.beginPath();
    ctx.moveTo(cNorth.x, cNorth.y);
    ctx.lineTo(tipL.x, tipL.y);
    ctx.lineTo(tipR.x, tipR.y);
    ctx.closePath();
    ctx.fill();

    ctx.font = "700 11px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("U", cNorth.x, cNorth.y - 4);
  }

  function drawMiniatureTree(foot, head, kelas, isHighlighted, pal) {
    // Bayangan titik di atas atap prisma
    ctx.beginPath();
    ctx.ellipse(foot.x + 1.5, foot.y + 1, isHighlighted ? 4.4 : 3.2, isHighlighted ? 2.2 : 1.6, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.24)";
    ctx.fill();

    // Batang ramping
    ctx.strokeStyle = pal.trunk;
    ctx.lineWidth = isHighlighted ? 1.8 : 1.35;
    ctx.beginPath();
    ctx.moveTo(foot.x, foot.y);
    ctx.lineTo(head.x, head.y);
    ctx.stroke();

    // Tajuk dua lapis (gelap bawah + sorotan cahaya atas)
    const canopyColor =
      kelas === "Baik"
        ? pal.canopyGood
        : kelas === "Sedang"
        ? pal.canopyMid
        : pal.canopyBad;
    const rad = isHighlighted ? 4.8 : 3.4;

    ctx.beginPath();
    ctx.arc(head.x, head.y, rad, 0, Math.PI * 2);
    ctx.fillStyle = canopyColor;
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
    ctx.lineWidth = 0.85;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(head.x - rad * 0.28, head.y - rad * 0.28, rad * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
    ctx.fill();
  }

  function drawLegendOverlay(w, h, pal) {
    const padX = 10;
    const boxH = 26;
    const items = [
      { label: "Baik", color: pal.baik },
      { label: "Sedang", color: pal.sedang },
      { label: "Buruk", color: pal.buruk },
    ];
    const axisTitle = getMetricAxisTitle();

    ctx.font = "600 10.5px 'Segoe UI', sans-serif";
    const totalW =
      padX * 2 +
      items.reduce((acc, it) => acc + ctx.measureText(it.label).width + 24, 0) +
      ctx.measureText(axisTitle).width +
      18;

    const bx = 10;
    const by = h - boxH - 26;
    if (totalW > w - 20) return;

    ctx.fillStyle = pal.legendBg;
    ctx.strokeStyle = pal.legendBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, totalW, boxH, 4);
    ctx.fill();
    ctx.stroke();

    let cx = bx + padX;
    const cy = by + boxH / 2;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";

    for (const it of items) {
      ctx.fillStyle = it.color;
      ctx.fillRect(cx, cy - 4.5, 9, 9);
      cx += 13;
      ctx.fillStyle = pal.labelInk;
      ctx.fillText(it.label, cx, cy);
      cx += ctx.measureText(it.label).width + 11;
    }

    ctx.fillStyle = pal.labelSub;
    ctx.fillText("|  " + axisTitle, cx, cy);
  }

  function renderFrame() {
    animFrameId = null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let needsMoreFrames = false;

    if (autoRotate && !isDragging && !reducedMotionQuery.matches) {
      yaw += 0.004;
      needsMoreFrames = true;
    }

    for (const [kec, targetH] of targetHeights.entries()) {
      const curH = currentHeights.get(kec) ?? targetH;
      const diff = targetH - curH;
      if (Math.abs(diff) > 0.0015 && !reducedMotionQuery.matches) {
        currentHeights.set(kec, curH + diff * 0.16);
        needsMoreFrames = true;
      } else {
        currentHeights.set(kec, targetH);
      }
    }

    const pal = getPalette();

    // Latar belakang atmosfer halus
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, pal.bgTop);
    bgGrad.addColorStop(1, pal.bgBot);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // 1. Papan alas 3D + kisi kartografi + kompas Utara
    drawBeveledPlinth(w, h, pal);

    // 2. Bayangan kontak lembut seluruh siluet kota di permukaan papan alas (z = 0.002)
    ctx.fillStyle = pal.cityShadow;
    for (const m of meshes) {
      ctx.beginPath();
      m.pts.forEach((pt, idx) => {
        const sp = project3D(pt.x + 0.025, pt.y - 0.025, 0.002, w, h);
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      ctx.closePath();
      ctx.fill();
    }

    // 3. Urutkan poligon dari belakang ke depan (depth besar -> kecil)
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const sortedMeshes = meshes
      .map((m) => {
        const dInfo = analyticsByName[m.kec];
        const baseZ = currentHeights.get(m.kec) || 0.07;
        const isSel = m.kec === selectedKec;
        const isHov = m.kec === hoveredKec;
        const lift = isSel ? 0.028 : isHov ? 0.016 : 0;
        const topZ = baseZ + lift;
        const groundProj = project3D(m.cx, m.cy, 0, w, h);
        return { m, dInfo, topZ, isSel, isHov, depth: groundProj.depth };
      })
      .sort((a, b) => b.depth - a.depth);

    projectedTopCaps = [];

    for (const item of sortedMeshes) {
      const { m, dInfo, topZ, isSel, isHov } = item;
      const kelas = dInfo?.kelas || "Sedang";
      const baseColor =
        kelas === "Baik" ? pal.baik : kelas === "Sedang" ? pal.sedang : pal.buruk;

      const botPts = m.pts.map((pt) => project3D(pt.x, pt.y, 0.003, w, h));
      const topPts = m.pts.map((pt) => project3D(pt.x, pt.y, topZ, w, h));

      // Gambar hanya dinding sisi depan (backface culling berdasarkan normal kamera rny < 0.08)
      for (let i = 0; i < m.pts.length - 1; i++) {
        const ex = m.pts[i + 1].x - m.pts[i].x;
        const ey = m.pts[i + 1].y - m.pts[i].y;
        const len = Math.hypot(ex, ey) || 1;
        // Normal keluar untuk ring CCW
        const nx = ey / len;
        const ny = -ex / len;

        const rnx = nx * cosY - ny * sinY;
        const rny = nx * sinY + ny * cosY;
        if (rny >= 0.08) continue;

        const b1 = botPts[i];
        const b2 = botPts[i + 1];
        const t1 = topPts[i];
        const t2 = topPts[i + 1];

        // Pencahayaan matahari dari arah tenggara-atas untuk kedalaman 3D alami
        const sunDot = rnx * 0.55 - rny * 0.72;
        const shadeTop = Math.max(0.55, Math.min(0.95, 0.72 + sunDot * 0.22));
        const shadeBot = shadeTop * 0.66;

        const wallGrad = ctx.createLinearGradient(t1.x, t1.y, b1.x, b1.y);
        wallGrad.addColorStop(0, shadeHex(baseColor, shadeTop));
        wallGrad.addColorStop(1, shadeHex(baseColor, shadeBot));

        ctx.beginPath();
        ctx.moveTo(b1.x, b1.y);
        ctx.lineTo(b2.x, b2.y);
        ctx.lineTo(t2.x, t2.y);
        ctx.lineTo(t1.x, t1.y);
        ctx.closePath();
        ctx.fillStyle = wallGrad;
        ctx.fill();
      }

      // Tutup atas prisma kecamatan (bagian Terjangkau RTH sedikit lebih cerah)
      ctx.beginPath();
      topPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();

      const dimFactor = hoveredKec && !isHov && !isSel ? 0.91 : 1.0;
      const capFactor =
        (isSel ? 1.15 : isHov ? 1.08 : m.isTerjangkau ? 1.05 : 0.95) * dimFactor;
      ctx.fillStyle = shadeHex(baseColor, capFactor);
      ctx.fill();

      ctx.lineWidth = isSel ? 1.85 : isHov ? 1.35 : 0.6;
      ctx.strokeStyle = isSel || isHov ? pal.highlightStroke : pal.innerSeam;
      ctx.stroke();

      projectedTopCaps.push({ kec: m.kec, poly: topPts });
    }

    // 4. Jejak 5 Area Taman di atas atap prisma kecamatan
    for (const park of parkMeshes) {
      if (park.pts.length < 3) continue;
      const z = (currentHeights.get(park.kec) || 0.08) + (park.kec === selectedKec ? 0.028 : 0) + 0.004;
      ctx.beginPath();
      park.pts.forEach((pt, idx) => {
        const p = project3D(pt.x, pt.y, z, w, h);
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
      ctx.fillStyle = pal.parkFill;
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 5. Jejak 6 Koridor Pedestrian di atas atap prisma kecamatan
    ctx.lineCap = "round";
    for (const ped of pedLines) {
      if (ped.pts.length < 2) continue;
      const z = (currentHeights.get(ped.kec) || 0.08) + (ped.kec === selectedKec ? 0.028 : 0) + 0.006;
      ctx.beginPath();
      ped.pts.forEach((pt, idx) => {
        const p = project3D(pt.x, pt.y, z, w, h);
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = pal.pedLine;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // 6. Miniatur 38 pohon kanopi 3D duduk rapi di atas permukaan tiap kecamatan
    const sortedPins = treePins
      .map((pin) => {
        const lift = pin.kec === selectedKec ? 0.028 : pin.kec === hoveredKec ? 0.016 : 0;
        const baseZ = (currentHeights.get(pin.kec) || 0.08) + lift + 0.003;
        const foot = project3D(pin.x, pin.y, baseZ, w, h);
        const head = project3D(pin.x, pin.y, baseZ + 0.048, w, h);
        return { pin, foot, head };
      })
      .sort((a, b) => b.foot.depth - a.foot.depth);

    for (const { pin, foot, head } of sortedPins) {
      drawMiniatureTree(
        foot,
        head,
        pin.kelas,
        pin.kec === selectedKec || pin.kec === hoveredKec,
        pal
      );
    }

    // 7. Label penanda mengambang di atas puncak kecamatan terpilih & tersorot
    const focusList = [];
    if (selectedKec && districtCenters.has(selectedKec)) focusList.push(selectedKec);
    if (hoveredKec && hoveredKec !== selectedKec && districtCenters.has(hoveredKec)) {
      focusList.push(hoveredKec);
    }

    for (const kecName of focusList) {
      const c = districtCenters.get(kecName);
      const dInfo = analyticsByName[kecName];
      if (!c || !dInfo) continue;

      const lift = kecName === selectedKec ? 0.028 : 0.016;
      const peakZ = (currentHeights.get(kecName) || 0.1) + lift;
      const baseAnchor = project3D(c.x, c.y, peakZ + 0.005, w, h);
      const topAnchor = project3D(c.x, c.y, peakZ + 0.13, w, h);

      // Titik jangkar & garis penunjuk vertikal
      ctx.beginPath();
      ctx.arc(baseAnchor.x, baseAnchor.y, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = pal.labelBorder;
      ctx.fill();

      ctx.strokeStyle = pal.labelBorder;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(baseAnchor.x, baseAnchor.y);
      ctx.lineTo(topAnchor.x, topAnchor.y);
      ctx.stroke();

      const title = kecName;
      const sub = formatMetricLabel(dInfo);
      ctx.font = "700 12px Georgia, serif";
      const titleW = ctx.measureText(title).width;
      ctx.font = "600 10.5px Consolas, monospace";
      const subW = ctx.measureText(sub).width;

      const padX = 10;
      const boxW = Math.max(titleW, subW) + padX * 2;
      const boxH = 38;
      const bx = Math.max(10, Math.min(w - boxW - 10, topAnchor.x - boxW / 2));
      const by = Math.max(10, topAnchor.y - boxH - 4);

      ctx.fillStyle = pal.labelBg;
      ctx.strokeStyle = pal.labelBorder;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = pal.labelInk;
      ctx.font = "700 12px Georgia, serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(title, bx + padX, by + 6);

      ctx.fillStyle = pal.labelSub;
      ctx.font = "600 10.5px Consolas, monospace";
      ctx.fillText(sub, bx + padX, by + 22);
    }

    // 8. Legenda ringkas skala elevasi & kualitas di dalam kanvas 3D
    drawLegendOverlay(w, h, pal);

    if (needsMoreFrames) {
      requestFrame();
    }
  }

  function requestFrame() {
    if (animFrameId === null) {
      animFrameId = window.requestAnimationFrame(renderFrame);
    }
  }

  function hitTest(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    for (let i = projectedTopCaps.length - 1; i >= 0; i--) {
      if (pointInPoly2D(px, py, projectedTopCaps[i].poly)) {
        return projectedTopCaps[i].kec;
      }
    }
    return null;
  }

  canvas.addEventListener("pointerdown", (e) => {
    isDragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragMoved = 0;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener("pointermove", (e) => {
    if (isDragging) {
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      dragMoved += Math.hypot(dx, dy);
      dragStartX = e.clientX;
      dragStartY = e.clientY;

      yaw += dx * 0.008;
      pitch = Math.max(0.36, Math.min(1.22, pitch + dy * 0.0065));
      requestFrame();
      return;
    }

    const hit = hitTest(e.clientX, e.clientY);
    if (hit !== hoveredKec) {
      hoveredKec = hit;
      canvas.style.cursor = hit ? "pointer" : "grab";
      requestFrame();
    }
  });

  canvas.addEventListener("pointerup", (e) => {
    if (!isDragging) return;
    isDragging = false;
    canvas.releasePointerCapture(e.pointerId);

    if (dragMoved < 6) {
      const hit = hitTest(e.clientX, e.clientY);
      if (hit) {
        selectDistrict(hit, true);
      }
    }
  });

  canvas.addEventListener("pointerleave", () => {
    if (!isDragging && hoveredKec !== null) {
      hoveredKec = null;
      requestFrame();
    }
  });

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.08 : 0.08;
      zoom = Math.max(0.75, Math.min(1.55, zoom + delta));
      requestFrame();
    },
    { passive: false }
  );

  window.addEventListener("resize", requestFrame);

  function selectDistrict(kecName, notify = false) {
    if (!kecName) return;
    selectedKec = kecName;
    requestFrame();
    if (notify && typeof onSelectDistrict === "function") {
      onSelectDistrict(kecName);
    }
  }

  function setMetric(newMetric) {
    metric = newMetric;
    updateMetricTargets();
  }

  function toggleAutoRotate(forceState) {
    if (reducedMotionQuery.matches) {
      autoRotate = false;
      return false;
    }
    autoRotate = typeof forceState === "boolean" ? forceState : !autoRotate;
    if (autoRotate) requestFrame();
    return autoRotate;
  }

  function adjustZoom(delta) {
    zoom = Math.max(0.75, Math.min(1.55, zoom + delta));
    requestFrame();
  }

  function resetCamera() {
    yaw = defaultYaw;
    pitch = defaultPitch;
    zoom = defaultZoom;
    requestFrame();
  }

  return {
    setData,
    selectDistrict,
    setMetric,
    toggleAutoRotate,
    adjustZoom,
    resetCamera,
    refreshTheme: requestFrame,
    getSelectedDistrict: () => selectedKec,
  };
}
