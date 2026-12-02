/* GeoTrack Motor - logika bersama untuk semua halaman.
   VERSI FIREBASE: data alat diambil dari Firebase Realtime Database
   (dikirim oleh ESP32 lewat internet), jadi dashboard bisa dibuka lewat HTTPS
   dan lokasi HP terbaca di iPhone maupun Android.
   Kalau Firebase tidak bisa dihubungi, dipakai data simulasi. */

var PUSAT_DEFAULT = { lat: 3.5952, lng: 98.6722 }; // Medan
var USER_LOGIN = { username: "admin", password: "admin123" };
var FIREBASE_URL = "https://geotrack-5358e-default-rtdb.asia-southeast1.firebasedatabase.app";

/* ---------- penyimpanan ---------- */
function ambil(key, awal) {
  try {
    var v = localStorage.getItem(key);
    return v ? JSON.parse(v) : awal;
  } catch (e) { return awal; }
}
function simpan(key, val) { localStorage.setItem(key, JSON.stringify(val)); }

function getSettings() { return ambil("gt_settings", { ip: "", interval: 3 }); }
function getGeofences() {
  return ambil("gt_geofences", [
    { id: 1, nama: "Rumah", lat: PUSAT_DEFAULT.lat, lng: PUSAT_DEFAULT.lng, radius: 500 }
  ]);
}
function getHistory() { return ambil("gt_history", []); }

/* ---------- login ---------- */
function cekLogin() {
  if (sessionStorage.getItem("gt_login") !== "1") location.href = "login.html";
}
function logout() {
  sessionStorage.removeItem("gt_login");
  location.href = "login.html";
}

/* ---------- navigasi bawah ---------- */
function buatTabbar(aktif) {
  var el = document.getElementById("tabbar");
  if (!el) return;
  var menu = [
    ["dashboard.html", "Dashboard", "&#128205;", "dashboard"],
    ["geofence.html", "Geofence", "&#11093;", "geofence"],
    ["pengaturan.html", "Pengaturan", "&#9881;", "pengaturan"],
    ["public.html", "Public", "&#128202;", "public"]
  ];
  el.innerHTML = menu.map(function (m) {
    return '<a href="' + m[0] + '" class="' + (m[3] === aktif ? "active" : "") +
      '"><b>' + m[2] + "</b>" + m[1] + "</a>";
  }).join("");
}

/* ---------- hitung jarak (Haversine, meter) ---------- */
function jarakMeter(lat1, lng1, lat2, lng2) {
  var R = 6371000, rad = Math.PI / 180;
  var dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/* cek posisi berada di dalam salah satu geofence atau tidak */
function cekGeofence(lat, lng) {
  var list = getGeofences();
  for (var i = 0; i < list.length; i++) {
    if (jarakMeter(lat, lng, list[i].lat, list[i].lng) <= list[i].radius) {
      return { dalam: true, nama: list[i].nama };
    }
  }
  return { dalam: false, nama: "" };
}

/* ---------- ambil data dari Firebase / simulasi ---------- */
var posisiSim = null;
function dataSimulasi() {
  if (!posisiSim) {
    var g = getGeofences()[0];
    posisiSim = g ? { lat: g.lat, lng: g.lng } : { lat: PUSAT_DEFAULT.lat, lng: PUSAT_DEFAULT.lng };
  }
  posisiSim.lat += (Math.random() - 0.5) * 0.0012;
  posisiSim.lng += (Math.random() - 0.5) * 0.0012;
  return {
    lat: posisiSim.lat,
    lng: posisiSim.lng,
    speed: Math.round(20 + Math.random() * 40),
    battery: 85,
    gps: "SIM",
    satelit: 0,
    sumber: "Simulasi"
  };
}

/* Deteksi alat offline: angka "up" dari ESP32 harus terus berubah.
   Kalau tidak berubah lebih dari 20 detik, alat dianggap tidak mengirim data. */
var upTerakhir = null;
var waktuUpBerubah = 0;

/* ESP32 menulis JSON ke Firebase di /device.json:
   {"lat":3.59,"lng":98.67,"speed":40,"battery":85,"satelit":6,"gps":"OK","status":"OFF","up":123} */
function ambilData(callback) {
  var ctrl = new AbortController();
  var t = setTimeout(function () { ctrl.abort(); }, 4000);
  fetch(FIREBASE_URL + "/device.json", { signal: ctrl.signal, cache: "no-store" })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      clearTimeout(t);
      if (!d) {
        var s0 = dataSimulasi();
        s0.sumber = "Simulasi (Firebase masih kosong)";
        callback(s0);
        return;
      }
      var up = +d.up;
      if (up !== upTerakhir) { upTerakhir = up; waktuUpBerubah = Date.now(); }
      var basi = (Date.now() - waktuUpBerubah) > 20000;
      callback({
        lat: +d.lat, lng: +d.lng, speed: +d.speed || 0, battery: +d.battery || 0,
        gps: d.gps || "OK", satelit: +d.satelit || 0,
        sumber: "Firebase" + (basi ? " (alat tidak mengirim data, cek alat/hotspot)" : "")
      });
    })
    .catch(function () {
      clearTimeout(t);
      var s = dataSimulasi();
      s.sumber = "Simulasi (Firebase tidak terhubung)";
      callback(s);
    });
}

/* simpan satu pembacaan ke riwayat (maks 200) */
function catatRiwayat(d, status) {
  var h = getHistory();
  h.push({
    waktu: new Date().toISOString(),
    lat: d.lat, lng: d.lng, speed: d.speed,
    status: status.dalam ? "Masuk" : "Keluar"
  });
  if (h.length > 200) h = h.slice(h.length - 200);
  simpan("gt_history", h);
}

function fmtJam(iso) {
  var d = new Date(iso);
  return d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
function fmtTanggal(iso) {
  return new Date(iso).toLocaleString("id-ID");
}

/* ---------- LOGIN ---------- */
function initLogin() {
  document.getElementById("formLogin").addEventListener("submit", function (e) {
    e.preventDefault();
    var u = document.getElementById("username").value.trim();
    var p = document.getElementById("password").value;
    if (u === USER_LOGIN.username && p === USER_LOGIN.password) {
      sessionStorage.setItem("gt_login", "1");
      location.href = "pengaturan.html";
    } else {
      document.getElementById("pesan").textContent = "Username atau password salah.";
    }
  });
}

/* ---------- PENGATURAN ---------- */
function initPengaturan() {
  cekLogin();
  buatTabbar("pengaturan");
  var s = getSettings();
  document.getElementById("ip").value = s.ip;
  document.getElementById("interval").value = s.interval;
  var status = document.getElementById("statusEsp");

  function tampilStatus(teks, kelas) {
    status.textContent = teks;
    status.className = "badge " + kelas;
  }
  tampilStatus("Mode Firebase (IP ESP tidak dipakai)", "ok");

  document.getElementById("formPengaturan").addEventListener("submit", function (e) {
    e.preventDefault();
    var ip = document.getElementById("ip").value.trim();
    var interval = parseInt(document.getElementById("interval").value, 10) || 3;
    simpan("gt_settings", { ip: ip, interval: interval });
    tampilStatus("Tersimpan (interval " + interval + " detik)", "ok");
  });

  document.getElementById("btnTes").addEventListener("click", function () {
    tampilStatus("Menghubungi Firebase...", "warn");
    var ctrl = new AbortController();
    var t = setTimeout(function () { ctrl.abort(); }, 4000);
    fetch(FIREBASE_URL + "/device.json", { signal: ctrl.signal, cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        clearTimeout(t);
        tampilStatus(d ? "Firebase terhubung, data alat ada" : "Firebase terhubung, data alat kosong", d ? "ok" : "warn");
      })
      .catch(function () { clearTimeout(t); tampilStatus("Firebase tidak terhubung", "bad"); });
  });

  document.getElementById("btnLogout").addEventListener("click", logout);
}

/* ---------- BUNYI ALARM ---------- */
var audioCtx = null;
function bunyiAlarm() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    var o = audioCtx.createOscillator();
    o.frequency.value = 880;
    o.connect(audioCtx.destination);
    o.start();
    setTimeout(function () { o.stop(); }, 300);
  } catch (e) {}
}

/* ---------- DASHBOARD ---------- */
function initDashboard() {
  cekLogin();
  buatTabbar("dashboard");

  var map = L.map("map").setView([PUSAT_DEFAULT.lat, PUSAT_DEFAULT.lng], 15);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap"
  }).addTo(map);

  var marker = L.marker([PUSAT_DEFAULT.lat, PUSAT_DEFAULT.lng]).addTo(map);
  var lingkaran = [];
  function gambarGeofence() {
    lingkaran.forEach(function (c) { map.removeLayer(c); });
    lingkaran = getGeofences().map(function (g) {
      return L.circle([g.lat, g.lng], { radius: g.radius, color: "#2563eb", fillOpacity: 0.12 })
        .addTo(map).bindTooltip(g.nama + " (" + g.radius + " m)");
    });
  }
  gambarGeofence();

  var posTerakhir = null;
  var jejak = L.polyline([], { color: "#2563eb", weight: 3 }).addTo(map);
  var titik = [];

  /* ===== Jarak HP ke Kendaraan =====
     - Koordinat HP  : GPS HP lewat browser (navigator.geolocation)
     - Koordinat alat: dari GPS NEO-6M lewat ESP32 -> Firebase (ambilData)
     Koordinat HP TIDAK dipakai untuk menggantikan koordinat kendaraan. */
  var hp = null;     // { lat, lng, acc }
  var kend = null;   // { lat, lng, sim } posisi kendaraan terakhir yang valid
  var elJarakHP = document.getElementById("jarakHP");
  var elStatusHP = document.getElementById("statusHP");

  // kalau kartu belum ada di dashboard.html, buat otomatis di bawah kartu peta
  if (!elJarakHP) {
    var kartuPeta = document.getElementById("jarakZona").parentNode;
    var kartu = document.createElement("div");
    kartu.className = "card";
    kartu.innerHTML = '<div class="label">Jarak HP ke Kendaraan</div>' +
      '<div class="value" id="jarakHP">-</div>' +
      '<p class="hint" id="statusHP">Menunggu lokasi HP...</p>';
    kartuPeta.parentNode.insertBefore(kartu, kartuPeta.nextSibling);
    elJarakHP = document.getElementById("jarakHP");
    elStatusHP = document.getElementById("statusHP");
  }

  function tampilJarakHP() {
    if (!elJarakHP) return;
    if (!hp) { elJarakHP.textContent = "-"; return; } // pesan status diatur oleh watcher lokasi
    if (!kend) {
      elJarakHP.textContent = "-";
      elStatusHP.textContent = "Menunggu GPS kendaraan (belum dapat satelit)";
      return;
    }
    var m = jarakMeter(hp.lat, hp.lng, kend.lat, kend.lng);
    elJarakHP.textContent = m >= 1000 ? (m / 1000).toFixed(2) + " km" : Math.round(m) + " m";
    elStatusHP.textContent = "Akurasi GPS HP ±" + Math.round(hp.acc) + " m" +
      (kend.sim ? " | posisi kendaraan: simulasi" : "");
  }

  function mulaiLokasiHP() {
    if (!navigator.geolocation) {
      elStatusHP.textContent = "Browser tidak mendukung GPS.";
      return;
    }
    if (!window.isSecureContext) {
      elStatusHP.textContent = "Lokasi HP diblokir browser: halaman harus HTTPS atau localhost.";
      return;
    }
    elStatusHP.textContent = "Menunggu izin / lokasi HP...";
    navigator.geolocation.watchPosition(
      function (p) {
        hp = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy };
        tampilJarakHP();
      },
      function (e) {
        elStatusHP.textContent = e.code === 1
          ? "Izin lokasi ditolak. Izinkan lokasi pada pengaturan browser."
          : "Lokasi HP belum tersedia, coba di tempat terbuka.";
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 }
    );
  }
  mulaiLokasiHP();
  /* ===== akhir bagian jarak HP (inisialisasi) ===== */

  function perbarui() {
    ambilData(function (d) {
      var mencari = (d.gps === "MENCARI");
      var alarm = document.getElementById("alarm");
      var el = document.getElementById("statusGeo");

      // teks sumber data + status GPS
      var info = "Sumber data: " + d.sumber;
      if (d.gps !== "SIM") info += " | GPS: " + d.gps + ", satelit " + d.satelit;
      document.getElementById("sumber").textContent = info;
      document.getElementById("kecepatan").textContent = d.speed + " km/h";
      document.getElementById("baterai").textContent = d.battery + "%";
      document.getElementById("update").textContent = new Date().toLocaleTimeString("id-ID");

      // GPS belum dapat satelit: jangan anggap koordinat bawaan sebagai lokasi asli
      if (mencari) {
        alarm.style.display = "none";
        el.textContent = "GPS mencari satelit";
        el.className = "badge warn";
        document.getElementById("koordinat").textContent = "Menunggu sinyal GPS (koordinat belum valid)";
        document.getElementById("jarakZona").textContent = "-";
        kend = null;          // koordinat kendaraan belum valid
        tampilJarakHP();
        tampilRiwayat();
        return;
      }

      // tahan marker kalau alat hampir diam (kurangi goyangan GPS)
      if (posTerakhir && d.speed <= 5 &&
          jarakMeter(posTerakhir.lat, posTerakhir.lng, d.lat, d.lng) < 30) {
        d.lat = posTerakhir.lat;
        d.lng = posTerakhir.lng;
      } else {
        posTerakhir = { lat: d.lat, lng: d.lng };
        jejak.addLatLng([d.lat, d.lng]);
        titik.push(L.circleMarker([d.lat, d.lng], { radius: 3, color: "#2563eb" }).addTo(map));
        if (titik.length > 100) map.removeLayer(titik.shift());
      }
      marker.setLatLng([d.lat, d.lng]);
      map.panTo([d.lat, d.lng]);

      // perbarui jarak HP ke kendaraan (koordinat kendaraan dari GPS NEO-6M)
      if (!isNaN(d.lat) && !isNaN(d.lng)) {
        kend = { lat: d.lat, lng: d.lng, sim: (d.gps === "SIM") };
      }
      tampilJarakHP();

      var st = cekGeofence(d.lat, d.lng);
      catatRiwayat(d, st);

      // alarm keluar zona
      if (!st.dalam) {
        alarm.style.display = "block";
        if (navigator.vibrate) navigator.vibrate([400, 200, 400]);
        bunyiAlarm();
      } else {
        alarm.style.display = "none";
      }

      // jarak ke pusat zona terdekat
      var gl = getGeofences(), min = null;
      gl.forEach(function (g) {
        var j = jarakMeter(d.lat, d.lng, g.lat, g.lng);
        if (min === null || j < min) min = j;
      });
      document.getElementById("jarakZona").textContent =
        min === null ? "Belum ada zona" : "Jarak ke pusat zona terdekat: " + Math.round(min) + " m";

      el.textContent = st.dalam ? "Di dalam zona" : "Di luar zona";
      el.className = "badge " + (st.dalam ? "ok" : "bad");
      document.getElementById("koordinat").textContent = d.lat.toFixed(5) + ", " + d.lng.toFixed(5);
      tampilRiwayat();
    });
  }

  function tampilRiwayat() {
    var h = getHistory().slice(-5).reverse();
    document.getElementById("riwayat").innerHTML = h.map(function (r) {
      return '<div class="list-item"><div>' + fmtJam(r.waktu) +
        '<div class="sub">' + r.lat.toFixed(4) + ", " + r.lng.toFixed(4) + " &middot; " + r.speed + ' km/h</div></div>' +
        '<span class="badge ' + (r.status === "Masuk" ? "ok" : "bad") + '">' + r.status + "</span></div>";
    }).join("") || '<div class="sub">Belum ada data.</div>';
  }

  perbarui();
  setInterval(perbarui, Math.max(2, getSettings().interval) * 1000);
}

/* ---------- GEOFENCE ---------- */
function initGeofence() {
  cekLogin();
  buatTabbar("geofence");

  var map = L.map("map").setView([PUSAT_DEFAULT.lat, PUSAT_DEFAULT.lng], 14);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap"
  }).addTo(map);

  var terpilih = null, penanda = null, layerGeo = [];

  map.on("click", function (e) {
    terpilih = e.latlng;
    if (penanda) map.removeLayer(penanda);
    penanda = L.marker(e.latlng).addTo(map);
    document.getElementById("lokasi").textContent =
      "Titik pusat: " + e.latlng.lat.toFixed(5) + ", " + e.latlng.lng.toFixed(5);
  });

  function tampil() {
    var list = getGeofences();
    layerGeo.forEach(function (c) { map.removeLayer(c); });
    layerGeo = list.map(function (g) {
      return L.circle([g.lat, g.lng], { radius: g.radius, color: "#2563eb", fillOpacity: 0.12 }).addTo(map);
    });
    document.getElementById("daftar").innerHTML = list.map(function (g) {
      return '<div class="list-item"><div><b>' + g.nama + '</b><div class="sub">Radius ' + g.radius +
        ' m</div></div><div class="actions"><button class="small red" data-id="' + g.id + '">Hapus</button></div></div>';
    }).join("") || '<div class="sub">Belum ada geofence.</div>';
  }
  tampil();

  document.getElementById("daftar").addEventListener("click", function (e) {
    var id = e.target.getAttribute("data-id");
    if (!id) return;
    simpan("gt_geofences", getGeofences().filter(function (g) { return String(g.id) !== id; }));
    tampil();
  });

  document.getElementById("formGeo").addEventListener("submit", function (e) {
    e.preventDefault();
    var nama = document.getElementById("nama").value.trim();
    var radius = parseInt(document.getElementById("radius").value, 10);
    var pesan = document.getElementById("pesan");
    if (!nama || !radius || radius < 10) { pesan.textContent = "Isi nama dan radius (minimal 10 m)."; return; }
    if (!terpilih) { pesan.textContent = "Klik peta untuk memilih titik pusat."; return; }
    var list = getGeofences();
    list.push({ id: Date.now(), nama: nama, lat: terpilih.lat, lng: terpilih.lng, radius: radius });
    simpan("gt_geofences", list);
    pesan.textContent = "";
    e.target.reset();
    tampil();
  });
}

/* ---------- PUBLIC ---------- */
function initPublic() {
  buatTabbar("public");
  var ctx = document.getElementById("grafik").getContext("2d");
  var chart = new Chart(ctx, {
    type: "line",
    data: { labels: [], datasets: [{ label: "Kecepatan (km/h)", data: [], borderColor: "#2563eb", tension: 0.3, fill: false }] },
    options: { responsive: true, animation: false }
  });

  function perbarui() {
    var h = getHistory();
    var terakhir = h[h.length - 1];
    if (terakhir) {
      document.getElementById("lokasi").textContent = terakhir.lat.toFixed(5) + ", " + terakhir.lng.toFixed(5);
      var el = document.getElementById("statusGeo");
      el.textContent = terakhir.status === "Masuk" ? "Di dalam zona" : "Di luar zona";
      el.className = "badge " + (terakhir.status === "Masuk" ? "ok" : "bad");
    }
    var data = h.slice(-20);
    chart.data.labels = data.map(function (r) { return fmtJam(r.waktu); });
    chart.data.datasets[0].data = data.map(function (r) { return r.speed; });
    chart.update();
  }
  perbarui();
  setInterval(perbarui, 3000);

  function unduh(isi, nama, tipe) {
    var blob = new Blob([isi], { type: tipe });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = nama;
    a.click();
  }

  document.getElementById("btnCsv").addEventListener("click", function () {
    var baris = ["Waktu,Latitude,Longitude,Kecepatan(km/h),Status"];
    getHistory().forEach(function (r) {
      baris.push([fmtTanggal(r.waktu), r.lat, r.lng, r.speed, r.status].map(function (v) { return '"' + v + '"'; }).join(","));
    });
    unduh(baris.join("\n"), "riwayat_lokasi.csv", "text/csv");
  });

  document.getElementById("btnTxt").addEventListener("click", function () {
    var baris = ["RIWAYAT LOKASI - GEOTRACK MOTOR", "=============================="];
    getHistory().forEach(function (r) {
      baris.push(fmtTanggal(r.waktu) + " | " + r.lat.toFixed(5) + ", " + r.lng.toFixed(5) +
        " | " + r.speed + " km/h | " + r.status);
    });
    unduh(baris.join("\n"), "riwayat_lokasi.txt", "text/plain");
  });
}
