# Buat Jalur Kabel Otomatis

Toolbar **Distribusi otomatis** berada di luar sidebar. Pilih FDT existing (FDT
terpilih pada peta dipakai sebagai konteks), cakupan tiang pada viewport atau seluruh
proyek, dan batas panjang ruas. Klik **Buat Jalur Kabel Otomatis**, periksa preview,
lalu **Terapkan**. Batal tidak mengubah proyek. Rumah/pelanggan tidak dijadikan node.
Tiang pemasangan yang sama dengan koordinat FDT direpresentasikan oleh akar FDT,
bukan node duplikat berjarak nol. Beberapa ID pada koordinat sama tanpa hubungan
pemasangan eksplisit ditolak agar tidak mengasumsikan sambungan.

## Kandidat dan pengukuran

- Tanpa koridor, kandidat berupa estimasi garis lurus. Batas awal adalah tiga kali
  median jarak tiang terdekat dan bisa diubah. Kandidat yang melintasi node tiang
  lain di tengahnya tidak dibuat; sambungan harus melalui node tersebut.
- Jika ada polyline `drop_support=true`, hanya koridor tersebut yang dipakai.
  Polyline dibagi pada node infrastruktur yang tepat berada pada garis; belokan
  dipertahankan dan Turf menghitung panjang seluruh geometri. Tidak ada snapping
  tiang yang hanya berdekatan. Data jalan tanpa penanda tidak dianggap koridor sah.
- Garis survei kabel tanpa penanda koridor dilindungi sebagai penghalang geometri.
  Line manual yang aktif dalam cakupan dijadikan ruas tetap dan digunakan kembali.
  Pengulangan pergi/pulang manual menyumbang satu ruas fisik. Ruas manual di luar
  cakupan dan jaringan otomatis FDT lain diperiksa sebagai penghalang.
- Pertemuan sah hanya pada endpoint dengan ID infrastruktur sama. Kontak pada
  belokan/tengah ruas, overlap tanpa ruas bersama termodelkan, dan persilangan
  segmen manapun ditolak. Ruas manual bersiklus tidak dihapus: operasi ditolak
  karena hasil yang diminta harus berupa pohon yang mempertahankan kabel manual.

## Optimasi dan batas

Generator mencari satu atau dua line dari FDT. Tiap tiang memiliki tepat satu
ruas masuk dan paling banyak satu ruas keluar. Jarak dari FDT harus bertambah
menuju tiang berikutnya. Pemeriksaan arah mencakup belokan pada koridor. Ruas
manual yang ditempuh pergi dan kembali dihitung sekali dalam graf fisik. Jika
ruas wajib mengharuskan cabang atau putaran, pratinjau melaporkan kendalanya.

Pencarian branch and bound memilih satu ruas masuk per tiang, memeriksa kapasitas
dan persilangan saat memilih, lalu memakai jumlah biaya masuk minimum yang tersisa
sebagai batas bawah. Arah keluar menjamin graf bebas siklus. Semua hasil memiliki
nol percabangan sehingga ketiga tujuan memilih rancangan terpendek yang sama.

Status dibedakan menjadi minimum terbukti pada graf kandidat, pohon valid dengan
optimalitas belum terbukti, tidak ada solusi pada graf kandidat, dan batas pencarian
tercapai sebelum ada solusi. Batas: 1600 kandidat, 60000 state pencarian, sekitar
1800 ms untuk pemeriksaan pasangan konflik/pencarian. Ini bukan jaminan optimum
global di luar cakupan, batas ruas, atau koridor yang tersedia. Tiang terisolasi
akibat graf terputus disorot merah; kegagalan kombinatorial tidak selalu dapat
menentukan satu tiang sebagai penyebab. Hasil parsial tidak dapat diterapkan.

## Penyimpanan

Pohon disimpan sebagai `automaticNetworks` dalam snapshot proyek existing, karena
urutan line manual dengan batas dua kunjungan per tiang tidak merepresentasikan
pohon bercabang. Ruas digambar dan dijumlahkan sekali; urutan DFS tidak diperlukan
untuk penyimpanan fisik ini. Line manual, rumah–FAT, dan koordinat survei dipertahankan.

Preview merekam revision proyek. Terapkan menolak preview yang kedaluwarsa,
memeriksa integritas pohon, dan menyimpan snapshot sebelum mengganti state aktif.
ID jaringan stabil per FDT membuat klik berulang idempotent. Perubahan koordinat,
koridor, atau kabel lain yang menjadi kendala membuat hasil lama stale/disembunyikan.
Snapshot JSON dan KMZ membawa jaringan otomatis; geometri stale diekspor sebagai
referensi tersembunyi. Tidak ada klaim verifikasi pemasangan lapangan.

Jika dua line tidak cukup, generator menggunakan pencocokan bipartit pada graf
ruas maju untuk menghitung batas bawah jumlah line. Cincin jingga putus-putus
menunjukkan tiang yang tidak memiliki ruas lanjutan. Cincin merah menunjukkan
tiang tanpa akses. Bila kenaikan batas ruas hingga 50% menambahkan kandidat maju
yang lolos pemeriksaan geometri, tombol **Coba batas ruas** menghitung pratinjau
baru. Semua aturan tetap diperiksa sebelum hasil dapat diterapkan.
