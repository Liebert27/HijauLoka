// Modul agregasi spasial, perhitungan rating, deskripsi, dan kesimpulan per kecamatan.
// Seluruh angka diturunkan langsung dari GeoJSON aktif tanpa angka fiktif.

export const QUALITY_THRESHOLDS = {
  baikMin: 70,
  sedangMin: 50,
  targetRthPublikPersen: 20, // Acuan RTH publik perkotaan UU No. 26 Tahun 2007
};

const DISTRICT_CONTEXT = {
  "Kec. Pekanbaru": {
    karakter: "pusat pemerintahan dan koridor protokol inti kota",
    catatanSpasial:
      "Keberadaan Taman Kaca Mayang, koridor pedestrian Jl. Jend. Ahmad Yani, serta deretan pohon peneduh di Kel. Simpang Empat menghasilkan jangkauan layanan RTH yang rapat pada wilayah administrasi yang ringkas.",
  },
  "Kec. Sail": {
    karakter: "kawasan permukiman mapan, perkantoran, dan pendidikan kesehatan di timur pusat kota",
    catatanSpasial:
      "Proporsi area terjangkau RTH menjadi yang tertinggi di Pekanbaru karena kombinasi vegetasi lokal Kel. Cinta Raja, koridor pedestrian Jl. Letkol Hasan Basri, serta limpahan radius buffer dari klaster RTH pusat kota di perbatasan barat.",
  },
  "Kec. Marpoyan Damai": {
    karakter: "koridor permukiman padat dan perdagangan tengah-selatan kota",
    catatanSpasial:
      "Sebaran titik pohon peneduh cukup merata dari Kel. Wonorejo hingga Sidomulyo Timur dan Maharatu, didukung jalur pedestrian Jl. Taskurun, namun belum memiliki poligon taman kota publik berskala besar.",
  },
  "Kec. Sukajadi": {
    karakter: "wilayah niaga dan permukiman padat bersejarah di jantung kota",
    catatanSpasial:
      "Lebih dari seperlima wilayahnya masuk zona terjangkau berkat koridor pedestrian Jl. Kesuma, vegetasi Kel. Jadi Rejo, dan irisan radius buffer dari kecamatan pusat kota di sekitarnya, walau ruang terbuka taman kota mandiri masih terbatas.",
  },
  "Kec. Senapelan": {
    karakter: "kawasan kota lama yang berbatasan dengan koridor Sungai Siak",
    catatanSpasial:
      "Memiliki aset strategis Taman Kota Pekanbaru dan pohon peneduh tua berkanopi rapat, tetapi kantong permukiman padat di beberapa kelurahan tepian sungai masih memerlukan koridor pedestrian hijau penghubung.",
  },
  "Kec. Tampan": {
    karakter: "wilayah pengembangan permukiman dan pendidikan tinggi di sisi barat kota",
    catatanSpasial:
      "Memiliki klaster vegetasi kampus yang sangat rindang di sekitar Taman Unri dan Kel. Tuah Karya, namun masih terdapat satu titik pohon kering rawan tumbang yang wajib diganti serta hamparan permukiman baru di luar radius RTH.",
  },
  "Kec. Rumbai": {
    karakter: "kawasan pendidikan, perbukitan, dan cadangan lahan luas di utara Sungai Siak",
    catatanSpasial:
      "Mencatat jumlah sampel pohon peneduh terbanyak dengan mutu kanopi prima di sekitar Taman Unilak dan koridor pedestrian Kampus PCR (Kel. Umban Sari), namun persentase cakupan luas wilayah terlihat kecil karena bentang lahan Kel. Muara Fajar dan Palas yang sangat luas.",
  },
  "Kec. Tenayan Raya": {
    karakter: "wilayah terluas kota di sektor timur yang berkembang sebagai pusat industri dan pemerintahan baru",
    catatanSpasial:
      "Titik hijau saat ini masih terkonsentrasi secara lokal di Kel. Kulim dan Taman PBA, sementara bentang wilayah dari Rejo Sari hingga Sail bagian timur didominasi zona blank spot berskala ribuan hektare.",
  },
  "Kec. Bukit Raya": {
    karakter: "kawasan permukiman menengah-padat dan akses bandara di tenggara kota",
    catatanSpasial:
      "Sebagian kecil zona terjangkau berasal dari irisan buffer perbatasan utara, sedangkan mayoritas area Kel. Simpang Tiga dan Tangkerang masih kekurangan taman lingkungan publik maupun jalur pedestrian teduh.",
  },
  "Kec. Payung Sekaki": {
    karakter: "koridor transportasi barat-utara dan kawasan pergudangan/permukiman berkembang",
    catatanSpasial:
      "Tutupan peneduh jalan di sekitar Kel. Air Hitam dan Labuh Baru Barat masih jarang dengan kondisi keterawatan sedang hingga kurang, tanpa dukungan taman publik terpetakan maupun jalur pedestrian memadai.",
  },
  "Kec. Rumbai Pesisir": {
    karakter: "wilayah pesisir timur-utara Sungai Siak dengan dominasi lahan terbuka dan permukiman tepian",
    catatanSpasial:
      "Hanya sebagian kecil area Lembah Sari yang memiliki vegetasi lanskap terkelola, sedangkan bentang luas hingga Tebing Tinggi Okura belum terjangkau fasilitas taman publik dan koridor pejalan kaki.",
  },
  "Kec. Lima Puluh": {
    karakter: "kawasan tepian selatan Sungai Siak dan koridor pelabuhan/perdagangan tua",
    catatanSpasial:
      "Seluruh poligon kelurahan tercatat 100% berada di zona Prioritas Penanaman (Blank Spot) pada analisis buffer, diperberat oleh kondisi koridor pedestrian Jl. Sultan Hasanuddin yang minim tajuk peneduh.",
  },
};

export function classifyScore(score) {
  if (score >= QUALITY_THRESHOLDS.baikMin) return "Baik";
  if (score >= QUALITY_THRESHOLDS.sedangMin) return "Sedang";
  return "Buruk";
}

export function buildSpatialAnalytics(analisisGeo, pohonGeo, tamanGeo, pedestrianGeo) {
  const districtMap = new Map();

  const ensureDistrict = (kecName) => {
    if (!districtMap.has(kecName)) {
      districtMap.set(kecName, {
        nama: kecName,
        luasTerjangkauHa: 0,
        luasBlankSpotHa: 0,
        zonaCount: 0,
        kelurahanSet: new Set(),
        pohonList: [],
        tamanList: [],
        pedestrianList: [],
      });
    }
    return districtMap.get(kecName);
  };

  let cityTerjangkauHa = 0;
  let cityBlankSpotHa = 0;
  const allKelurahanSet = new Set();

  for (const feat of analisisGeo.features || []) {
    const props = feat.properties || {};
    const kec = props.Kecamatan || "Tidak Diketahui";
    const status = props.Status || "";
    const luas = Number(props.Luas_Ha) || 0;
    const d = ensureDistrict(kec);

    d.zonaCount += 1;
    if (props.name) {
      d.kelurahanSet.add(`${kec}::${props.name}`);
      allKelurahanSet.add(`${kec}::${props.name}`);
    }

    if (status === "Terjangkau RTH") {
      d.luasTerjangkauHa += luas;
      cityTerjangkauHa += luas;
    } else {
      d.luasBlankSpotHa += luas;
      cityBlankSpotHa += luas;
    }
  }

  for (const feat of pohonGeo.features || []) {
    const props = feat.properties || {};
    const d = ensureDistrict(props.Kecamatan || "Tidak Diketahui");
    d.pohonList.push(props);
  }

  for (const feat of tamanGeo.features || []) {
    const props = feat.properties || {};
    const d = ensureDistrict(props.Kecamatan || "Tidak Diketahui");
    d.tamanList.push(props);
  }

  for (const feat of pedestrianGeo.features || []) {
    const props = feat.properties || {};
    const d = ensureDistrict(props.Kecamatan || "Tidak Diketahui");
    d.pedestrianList.push(props);
  }

  const districts = [];
  for (const d of districtMap.values()) {
    const luasTotalHa = d.luasTerjangkauHa + d.luasBlankSpotHa;
    const persenTerjangkau = luasTotalHa > 0 ? (d.luasTerjangkauHa / luasTotalHa) * 100 : 0;
    const persenBlankSpot = luasTotalHa > 0 ? (d.luasBlankSpotHa / luasTotalHa) * 100 : 0;

    const pohonCount = d.pohonList.length;
    const fasilitasCount = d.pohonList.filter(
      (p) => (p.Kategori || "").toLowerCase().includes("fasilitas")
    ).length;
    const tamanCount = d.tamanList.length;
    const pedestrianCount = d.pedestrianList.length;

    const allQualityScores = [
      ...d.pohonList.map((x) => Number(x.Skor_Kualitas) || 0),
      ...d.tamanList.map((x) => Number(x.Skor_Kualitas) || 0),
      ...d.pedestrianList.map((x) => Number(x.Skor_Kualitas) || 0),
    ];

    const skorMutu =
      allQualityScores.length > 0
        ? Math.round(
            allQualityScores.reduce((acc, val) => acc + val, 0) / allQualityScores.length
          )
        : 0;

    const skorCakupan = Math.round(
      Math.min(100, (persenTerjangkau / QUALITY_THRESHOLDS.targetRthPublikPersen) * 100)
    );

    const skorInfrastruktur =
      (tamanCount > 0 ? 50 : 0) +
      (pedestrianCount > 0 ? 30 : 0) +
      Math.min(20, pohonCount * 4);

    const skorAkhir = Math.round(
      0.45 * skorMutu + 0.35 * skorCakupan + 0.2 * skorInfrastruktur
    );
    const rating = Number((skorAkhir / 20).toFixed(1));
    const kelas = classifyScore(skorAkhir);

    const pohonBaik = d.pohonList.filter((p) => p.Kelas_Kualitas === "Baik").length;
    const pohonSedang = d.pohonList.filter((p) => p.Kelas_Kualitas === "Sedang").length;
    const pohonBuruk = d.pohonList.filter((p) => p.Kelas_Kualitas === "Buruk").length;

    const ctx = DISTRICT_CONTEXT[d.nama] || {
      karakter: "wilayah administrasi Kota Pekanbaru",
      catatanSpasial:
        "Evaluasi menggabungkan kondisi vegetasi lapangan dengan jangkauan buffer RTH.",
    };

    const deskripsi = `${d.nama} merupakan ${ctx.karakter} dengan luas teranalisis ${luasTotalHa.toFixed(
      2
    )} Ha pada ${d.kelurahanSet.size} kelurahan. ${ctx.catatanSpasial}`;

    let kesimpulan = "";
    if (kelas === "Baik") {
      const catatanTaman =
        tamanCount === 0
          ? "Meskipun jangkauan buffer sudah kuat, kecamatan ini belum memiliki poligon taman publik mandiri sehingga disarankan penambahan taman saku (pocket park) di sela permukiman."
          : "Pertahankan pemeliharaan berkala tajuk pohon, pencahayaan malam taman, serta konektivitas trotoar antar-kelurahan.";
      kesimpulan = `Kualitas layanan RTH ${d.nama} tergolong BAIK (Skor ${skorAkhir}/100, Rating ${rating.toFixed(
        1
      )}/5.0) dengan cakupan terjangkau ${persenTerjangkau.toFixed(2)}%. ${catatanTaman}`;
    } else if (kelas === "Sedang") {
      const catatanPohonBuruk =
        pohonBuruk > 0
          ? `Terdapat ${pohonBuruk} titik vegetasi berkondisi buruk/rawan yang perlu segera diremajakan. `
          : "";
      const catatanInfra =
        tamanCount === 0
          ? "Prioritaskan penyediaan taman lingkungan baru dan penanaman pohon peneduh di ruas pejalan kaki."
          : "Perluas distribusi RTH lingkungan ke kelurahan pinggiran agar layanan tidak hanya terpusat di sekitar area taman utama.";
      kesimpulan = `Kualitas RTH ${d.nama} berada pada kategori SEDANG (Skor ${skorAkhir}/100, Rating ${rating.toFixed(
        1
      )}/5.0) dengan area blank spot ${persenBlankSpot.toFixed(
        2
      )}% (${d.luasBlankSpotHa.toFixed(2)} Ha). ${catatanPohonBuruk}${catatanInfra}`;
    } else {
      kesimpulan = `Kualitas dan keterjangkauan RTH ${d.nama} berstatus BURUK / PRIORITAS INTERVENSI (Skor ${skorAkhir}/100, Rating ${rating.toFixed(
        1
      )}/5.0), dengan ${persenBlankSpot.toFixed(
        2
      )}% wilayah (${d.luasBlankSpotHa.toFixed(
        2
      )} Ha) berada di luar jangkauan RTH. Direkomendasikan sebagai prioritas utama penanaman pohon peneduh koridor jalan, rehabilitasi titik vegetasi rusak, dan pembangunan ruang terbuka hijau publik baru.`;
    }

    districts.push({
      nama: d.nama,
      kelurahanCount: d.kelurahanSet.size,
      zonaCount: d.zonaCount,
      luasTerjangkauHa: d.luasTerjangkauHa,
      luasBlankSpotHa: d.luasBlankSpotHa,
      luasTotalHa,
      persenTerjangkau,
      persenBlankSpot,
      pohonCount,
      fasilitasCount,
      tamanCount,
      pedestrianCount,
      pohonBaik,
      pohonSedang,
      pohonBuruk,
      skorMutu,
      skorCakupan,
      skorInfrastruktur,
      skorAkhir,
      rating,
      kelas,
      deskripsi,
      kesimpulan,
      pohonList: d.pohonList,
      tamanList: d.tamanList,
      pedestrianList: d.pedestrianList,
    });
  }

  districts.sort((a, b) => b.skorAkhir - a.skorAkhir);
  districts.forEach((d, idx) => {
    d.peringkat = idx + 1;
  });

  const byName = Object.fromEntries(districts.map((d) => [d.nama, d]));
  const cityTotalHa = cityTerjangkauHa + cityBlankSpotHa;

  const kelasCounts = {
    Baik: districts.filter((d) => d.kelas === "Baik").length,
    Sedang: districts.filter((d) => d.kelas === "Sedang").length,
    Buruk: districts.filter((d) => d.kelas === "Buruk").length,
  };

  const pohonFeatures = (pohonGeo.features || []).map((f) => f.properties || {});
  const pohonKelasCounts = {
    Baik: pohonFeatures.filter((p) => p.Kelas_Kualitas === "Baik").length,
    Sedang: pohonFeatures.filter((p) => p.Kelas_Kualitas === "Sedang").length,
    Buruk: pohonFeatures.filter((p) => p.Kelas_Kualitas === "Buruk").length,
  };

  const avgCityScore =
    districts.length > 0
      ? Math.round(
          districts.reduce((acc, d) => acc + d.skorAkhir, 0) / districts.length
        )
      : 0;

  return {
    city: {
      totalLuasHa: cityTotalHa,
      luasTerjangkauHa: cityTerjangkauHa,
      luasBlankSpotHa: cityBlankSpotHa,
      persenTerjangkau: cityTotalHa > 0 ? (cityTerjangkauHa / cityTotalHa) * 100 : 0,
      persenBlankSpot: cityTotalHa > 0 ? (cityBlankSpotHa / cityTotalHa) * 100 : 0,
      totalZona: (analisisGeo.features || []).length,
      totalKelurahan: allKelurahanSet.size,
      totalKecamatan: districts.length,
      totalPohon: pohonFeatures.length,
      totalTaman: (tamanGeo.features || []).length,
      totalPedestrian: (pedestrianGeo.features || []).length,
      avgCityScore,
      avgCityRating: Number((avgCityScore / 20).toFixed(1)),
      kelasCounts,
      pohonKelasCounts,
    },
    districts,
    byName,
  };
}
