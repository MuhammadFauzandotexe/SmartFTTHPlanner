# Jalur kabel manual dari FDT

Pilih marker FDT. Toolbar Distribusi menampilkan **Buat/Edit Line 1** dan
**Buat/Edit Line 2** untuk perangkat tersebut. Setiap line berawal dari koordinat
FDT yang sedang dipilih. Klik tiang secara berurutan pada peta; gunakan **Urungkan
tiang** untuk menghapus titik terakhir, **Simpan Line** untuk menerapkan, atau
**Batal/Escape** untuk membuang draft. Editing line existing dimulai dengan urutan
lama dan mengganti line tersebut saat disimpan, tanpa menambah duplikat.

Turf menghitung jarak geodesik setiap ruas FDT–tiang dan tiang–tiang dalam meter.
Total line adalah penjumlahan ruas berurutan, bukan jarak FDT ke endpoint saja.
Line 1 biru dan Line 2 jingga; label juga menyebut nomor line agar tidak hanya
mengandalkan warna. Label ruas hanya tampil saat hover, termasuk ketika menggambar, agar peta tidak
tertutup. Total dan panjang ruas terakhir tersedia pada toolbar. Rincian ruas
dapat dibuka melalui ringkasan yang dapat dilipat. Ringkasan kedua
line tersedia saat FDT dipilih.

Ini adalah estimasi jalur manual antar titik survei, belum termasuk cadangan kabel,
lendutan, tinggi tiang, atau verifikasi kelayakan lapangan. Tidak ada snapping,
optimasi otomatis, atau penambahan penyangga yang diasumsikan. Dua line dihitung
independen, termasuk jika menggunakan tiang yang sama. Rumah–FAT dan rute drop
existing tidak diubah.

Simpan line memvalidasi kembali ID FDT, ID/urutan tiang, dan posisi FDT terbaru,
lalu menyimpan snapshot sebelum mengganti state aktif. Draft tidak dipersist.
Snapshot browser mempertahankan kedua line setelah refresh. Jika lokasi FDT
berubah, line lama tetap menjadi referensi dalam data, tetapi disembunyikan dari
peta dan diberi status perlu digambar ulang. Edit kemudian simpan ulang line untuk
mengikatnya ke lokasi baru. Impor pengganti yang menghilangkan FDT/tiang berline
ditolak agar referensinya tidak rusak.

## Jalur bolak-balik

Satu lokasi tiang dapat dikunjungi maksimal dua kali per line, termasuk lokasi
awal FDT. Ruas yang sama dapat dilewati sekali lagi dengan arah berlawanan.
Contoh: FDT → T1 → T2 → T1 → tiang FDT. Klik langsung pada titik terakhir
atau kunjungan ketiga ditolak. Total kabel mencakup kedua perjalanan.

Ruas kembali diberi warna ungu (Line 1) atau merah muda (Line 2), pola titik,
dan label Kembali/masuk. Ruas pergi memakai biru/jingga dan label Pergi/keluar.
Ruas berimpit digambar berdampingan dengan offset 4 piksel per sisi; ini hanya
tampilan Leaflet. Koordinat tersimpan dan pengukuran Turf tidak digeser.
