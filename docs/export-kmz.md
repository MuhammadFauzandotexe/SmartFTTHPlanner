# Ekspor KMZ seluruh proyek

Gunakan **Ekspor KMZ** pada header atau kelompok File. Tombol **GeoJSON** tetap
tersedia dengan perilaku sebelumnya. KMZ selalu memakai seluruh proyek tersimpan,
bukan hasil filter pencarian, layer terlihat, atau pilihan marker saat ini. Selesaikan
atau batalkan editing sebelum ekspor agar draft tidak disalahartikan sebagai hasil aktif.

Arsip `smart-ftth-proyek.kmz` berisi:

- `doc.kml`: survei (termasuk polygon dan lubangnya), FDT dan referensi tiang,
  perangkat FAT, splitter/cluster dan anggota, status rumah/alokasi manual,
  kabel drop atau titik masalah jika rute gagal, Line 1/2 distribusi dan setiap
  ruas masuk/keluar dengan panjang dalam meter.
- `icons/*.png`: ikon lokal; tidak memerlukan URL ikon pihak ketiga.
- `project.json`: snapshot proyek beserta konfigurasi dan keputusan manual.
- `README.txt`: penjelasan isi dan status estimasi.

Folder kandidat FAT, splitter metadata, dan referensi jalur stale dinonaktifkan
secara default di KML agar tidak dikira layanan aktif. Metadata ExtendedData menyimpan
ID, hubungan perangkat/rumah, status, panjang, dan batas aktif. Jalur stale tetap
memakai geometri asal sebagai referensi; jalur yang gagal validasi tidak diberi
sambungan aktif rekaan. Panjang geodesik dan koordinat survei asli diekspor tanpa
offset piksel yang digunakan untuk membedakan garis bolak-balik di Leaflet.

KMZ adalah arsip tampilan dan data. Importer KML/KMZ aplikasi saat ini hanya membaca
geometri KML, bukan memulihkan `project.json` sebagai proyek lengkap. Jangan menganggap
impor ulang KMZ otomatis mengembalikan seluruh state perencanaan. Snapshot disertakan
sebagai cadangan data; pemulihan snapshot melalui UI belum tersedia.
