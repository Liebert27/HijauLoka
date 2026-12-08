import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || "").trim();
const SUPABASE_KEY = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  ""
).trim();

const hasRealCredentials =
  Boolean(SUPABASE_URL) &&
  Boolean(SUPABASE_KEY) &&
  !SUPABASE_URL.includes("PROJECT_REF_ANDA") &&
  !SUPABASE_KEY.includes("KUNCI_PUBLIK_ANDA");

export const supabase = hasRealCredentials
  ? createClient(SUPABASE_URL, SUPABASE_KEY)
  : null;

export function isSupabaseConfigured() {
  return Boolean(supabase);
}

const SCORE_WEIGHTS = {
  kondisi: {
    Baik: 90,
    "Cukup Terawat": 68,
    "Kurang Terawat": 45,
    "Rusak / Mati": 18,
  },
  kebersihan: {
    Bersih: 90,
    "Cukup Bersih": 68,
    Kotor: 36,
  },
  keamanan: {
    Aman: 88,
    "Cukup Aman": 66,
    Rawan: 35,
  },
  kenyamanan: {
    "Sangat Nyaman": 94,
    Nyaman: 80,
    Cukup: 62,
    "Tidak Nyaman": 30,
  },
  vegetasi: {
    "Sangat Rindang": 94,
    Rindang: 80,
    Sedang: 62,
    "Tidak Rindang": 26,
  },
};

export function computeFeatureQuality({
  Kondisi,
  Kebersihan,
  Keamanan,
  Kenyamanan,
  Vegetasi,
}) {
  const sKondisi = SCORE_WEIGHTS.kondisi[Kondisi] ?? 65;
  const sBersih = SCORE_WEIGHTS.kebersihan[Kebersihan] ?? 65;
  const sAman = SCORE_WEIGHTS.keamanan[Keamanan] ?? 65;
  const sNyaman = SCORE_WEIGHTS.kenyamanan[Kenyamanan] ?? 65;
  const sVeg = SCORE_WEIGHTS.vegetasi[Vegetasi] ?? 65;

  const score = Math.round(
    sKondisi * 0.24 +
      sVeg * 0.24 +
      sNyaman * 0.2 +
      sBersih * 0.16 +
      sAman * 0.16
  );
  const kelas = score >= 75 ? "Baik" : score >= 55 ? "Sedang" : "Buruk";
  return { score, kelas };
}

function rowToPointFeature(row) {
  const lon = Number(row.longitude);
  const lat = Number(row.latitude);
  return {
    type: "Feature",
    id: row.id ?? row.kode,
    properties: {
      Kode: row.kode,
      Nama_Objek: row.nama_objek,
      Nama_Pohon: row.nama_objek,
      Kategori: row.kategori,
      Jenis: row.jenis,
      Kondisi: row.kondisi,
      Kebersihan: row.kebersihan,
      Keamanan: row.keamanan,
      Kenyamanan: row.kenyamanan,
      Vegetasi: row.vegetasi,
      Skor_Kualitas: Number(row.skor_kualitas),
      Kelas_Kualitas: row.kelas_kualitas,
      Kecamatan: row.kecamatan,
      Kelurahan: row.kelurahan,
      Latitude: lat,
      Longitude: lon,
      Sumber_Data: row.sumber_data,
    },
    geometry: {
      type: "Point",
      coordinates: [lon, lat],
    },
  };
}

function rowToParkFeature(row) {
  return {
    type: "Feature",
    id: row.id ?? row.kode,
    properties: {
      Kode: row.kode,
      Name: row.name,
      Jenis: row.jenis,
      Kondisi: row.kondisi,
      Kebersihan: row.kebersihan,
      Keamanan: row.keamanan,
      Kenyamanan: row.kenyamanan,
      Vegetasi: row.vegetasi,
      Fasilitas: row.fasilitas,
      Luas_m2: Number(row.luas_m2),
      Luas_Ha: Number(row.luas_ha),
      Skor_Kualitas: Number(row.skor_kualitas),
      Kelas_Kualitas: row.kelas_kualitas,
      Kecamatan: row.kecamatan,
      Kelurahan: row.kelurahan,
    },
    geometry: row.geojson,
  };
}

function rowToPedestrianFeature(row) {
  return {
    type: "Feature",
    id: row.id ?? row.kode,
    properties: {
      Kode: row.kode,
      Name: row.name,
      Jenis: row.jenis,
      Kondisi: row.kondisi,
      Kebersihan: row.kebersihan,
      Keamanan: row.keamanan,
      Kenyamanan: row.kenyamanan,
      Vegetasi: row.vegetasi,
      Panjang_m: Number(row.panjang_m),
      Skor_Kualitas: Number(row.skor_kualitas),
      Kelas_Kualitas: row.kelas_kualitas,
      Kecamatan: row.kecamatan,
      Kelurahan: row.kelurahan,
    },
    geometry: row.geojson,
  };
}

async function fetchLocalJson(path) {
  const res = await fetch(path);
  if (!res.ok) {
    throw new Error(`Gagal memuat berkas lokal ${path} (HTTP ${res.status}).`);
  }
  return res.json();
}

export async function fetchSpatialDatasetsHybrid() {
  // Poligon batas 212 zona kelurahan hasil ArcMap selalu dimuat dari lokal agar cepat & hemat bandwidth
  const analisisGeo = await fetchLocalJson("data/DataRTH.json");

  if (supabase) {
    try {
      const [resPoints, resParks, resPeds] = await Promise.all([
        supabase
          .from("rth_points")
          .select(
            "id, kode, nama_objek, kategori, jenis, kondisi, kebersihan, keamanan, kenyamanan, vegetasi, skor_kualitas, kelas_kualitas, kecamatan, kelurahan, latitude, longitude, sumber_data"
          )
          .order("id", { ascending: true }),
        supabase
          .from("rth_parks")
          .select(
            "id, kode, name, jenis, kondisi, kebersihan, keamanan, kenyamanan, vegetasi, fasilitas, luas_m2, luas_ha, skor_kualitas, kelas_kualitas, kecamatan, kelurahan, geojson"
          )
          .order("id", { ascending: true }),
        supabase
          .from("rth_pedestrians")
          .select(
            "id, kode, name, jenis, kondisi, kebersihan, keamanan, kenyamanan, vegetasi, panjang_m, skor_kualitas, kelas_kualitas, kecamatan, kelurahan, geojson"
          )
          .order("id", { ascending: true }),
      ]);

      const err = resPoints.error || resParks.error || resPeds.error;
      if (!err && (resPoints.data?.length || 0) > 0) {
        const fallbackTaman =
          (resParks.data?.length || 0) > 0
            ? {
                type: "FeatureCollection",
                features: resParks.data.map(rowToParkFeature),
              }
            : await fetchLocalJson("data/Taman.json");

        const fallbackPed =
          (resPeds.data?.length || 0) > 0
            ? {
                type: "FeatureCollection",
                features: resPeds.data.map(rowToPedestrianFeature),
              }
            : await fetchLocalJson("data/Pedestrian.json");

        return {
          analisisGeo,
          pohonGeo: {
            type: "FeatureCollection",
            features: resPoints.data.map(rowToPointFeature),
          },
          tamanGeo: fallbackTaman,
          pedestrianGeo: fallbackPed,
          mode: "supabase",
          note: "Supabase PostGIS Live",
        };
      }
    } catch {
      // Lanjutkan ke cadangan GeoJSON lokal apabila jaringan terganggu
    }
  }

  const [pohonGeo, tamanGeo, pedestrianGeo] = await Promise.all([
    fetchLocalJson("data/PohonRTH.json"),
    fetchLocalJson("data/Taman.json"),
    fetchLocalJson("data/Pedestrian.json"),
  ]);

  return {
    analisisGeo,
    pohonGeo,
    tamanGeo,
    pedestrianGeo,
    mode: "local",
    note: supabase
      ? "Cadangan GeoJSON Lokal (Supabase belum terisi/offline)"
      : "Mode Lokal GeoJSON (isi .env untuk Supabase Live)",
  };
}

export async function insertRthPoint(input) {
  const { score, kelas } = computeFeatureQuality(input);
  const kode =
    input.Kode ||
    `RTH-${String(Date.now()).slice(-5)}`;

  const record = {
    kode,
    nama_objek: input.Nama_Objek.trim(),
    kategori: input.Kategori,
    jenis: input.Jenis.trim(),
    kondisi: input.Kondisi,
    kebersihan: input.Kebersihan,
    keamanan: input.Keamanan,
    kenyamanan: input.Kenyamanan,
    vegetasi: input.Vegetasi,
    skor_kualitas: score,
    kelas_kualitas: kelas,
    kecamatan: input.Kecamatan,
    kelurahan: input.Kelurahan,
    latitude: Number(Number(input.Latitude).toFixed(6)),
    longitude: Number(Number(input.Longitude).toFixed(6)),
    sumber_data: "Input WebGIS HijauLoka",
  };

  if (supabase) {
    const { data, error } = await supabase
      .from("rth_points")
      .insert(record)
      .select(
        "id, kode, nama_objek, kategori, jenis, kondisi, kebersihan, keamanan, kenyamanan, vegetasi, skor_kualitas, kelas_kualitas, kecamatan, kelurahan, latitude, longitude, sumber_data"
      )
      .single();

    if (error) {
      throw new Error(`Supabase menolak penyimpanan: ${error.message}`);
    }
    return {
      persisted: "supabase",
      feature: rowToPointFeature(data),
    };
  }

  return {
    persisted: "session",
    feature: rowToPointFeature({ id: Date.now(), ...record }),
  };
}

export function subscribeRthPointsRealtime(onSyncNeeded) {
  if (!supabase) return () => {};

  const channel = supabase
    .channel("hijauloka-rth-points-live")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "rth_points" },
      () => {
        if (typeof onSyncNeeded === "function") {
          onSyncNeeded();
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
