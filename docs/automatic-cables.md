# Buat Jalur Kontinu

Toolbar **Jalur Kontinu** berada di luar sidebar. Pilih FDT existing (FDT
terpilih pada peta dipakai sebagai konteks), cakupan tiang pada viewport atau seluruh
proyek, dan batas panjang ruas. Klik **Buat Jalur Kontinu**, periksa preview,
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
  karena setiap jalur kontinu harus terbuka.

## Optimasi dan batas

Pencarian memulai satu jalur terbuka dari FDT dan mengunjungi setiap tiang target
sekali. Ujung dipilih oleh solver. Hanya setelah satu jalur terbukti tidak layak,
pencarian mencoba dua jalur dengan titik awal FDT yang sama. Batas proyek saat ini
dua keluaran, termasuk ruas luar cakupan yang telah memakai keluaran tersebut.
Setiap tiang pada jalur memiliki satu pendahulu dan maksimal satu penerus.

Pencarian menggunakan branch and bound dengan jumlah panjang ruas masuk minimum
sebagai batas bawah. Untuk panjang setara, solver memilih lebih sedikit perpindahan
antar ID koridor, lalu lebih sedikit belokan tajam (perubahan arah 135° ke atas).
Koridor penghubung dapat dipakai melalui simpul tiang atau FDT yang sah.

Batas pencarian bersama adalah 60.000 state dan sekitar 1,8 detik, dengan batas
1.600 kandidat. Jika batas tercapai, preview membedakan hasil lengkap dengan
panjang yang belum terbukti minimum dari pencarian tanpa hasil lengkap.
Tiang tanpa akses disorot merah. Jalur valid punya warna berbeda dan cincin pada
ujungnya. Hanya hasil lengkap bebas konflik yang dapat diterapkan.

## Penyimpanan

Ruas terurut disimpan dalam `automaticNetworks` dan diekspor ke KMZ. Ruas fisik
dihitung sekali, termasuk ruas manual yang dipakai kembali. Preview dibatalkan
jika proyek berubah. Terapkan menyimpan snapshot sebelum mengganti state aktif.
