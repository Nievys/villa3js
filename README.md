# Vila 1 & 3

Showcase arsitektur dengan Three.js, TypeScript, dan Vite. Scene aktif berasal dari ekspor `Untitled.glb` dengan Draco. Model Blender sebelumnya menyimpan perbaikan yang dibuat dari SKP asli.

## Menjalankan

Gunakan Node.js 24 dari folder proyek.

```sh
npm ci
npm run dev
```

Untuk build produksi dan pratinjau lokal, jalankan perintah berikut.

```sh
npm run build
npm run preview
```

Host folder `dist/` di server statis. Aset model, gambar fallback, dan font disajikan bersama situs.

## Menjelajahi vila

- Tampilan pertama memakai kamera udara tilt-shift. Pilih hotspot atau buka **Lokasi** untuk terbang ke kolam, Vila 1, atau Vila 3. **Lewati** langsung menuju tujuan.
- Tekan **Jelajahi** dari salah satu titik pandang. Posisi awal di tiap vila menghadap ke pintu masuk. Dari kolam, jalur taman dan tangga menghubungkan kedua vila. Gunakan WASD atau tombol panah untuk berjalan, Shift untuk langkah cepat, serta C untuk merunduk. Klik pemandangan untuk mengunci mouse atau seret untuk menoleh. Escape melepas mouse, lalu dapat ditekan lagi untuk keluar dari mode jalan. Di ponsel gunakan joystick dan seret pemandangan.
- **Lihat tapak** kembali ke kamera udara. Preferensi sistem *reduced motion* menonaktifkan animasi kamera dan gerak lingkungan. Galeri render menyediakan alternatif ketika WebGL atau model gagal dimuat.

## Model dan jalur

- [GLB utama](public/models/villa.glb) berukuran sekitar 22 MB dan mempertahankan node `20261203_update pond villa 1 dan 3`. `DRACOLoader` memakai decoder lokal. Script persiapan menyelaraskan unit model ke jalur yang sudah ada, menyederhanakan vegetasi yang padat, dan memulihkan gambar tekstur dari aset sebelumnya.
- [Perbaikan tapak](public/models/site-repairs.glb) memuat tangga penghubung Vila 3, isian tanah di area tangga taman, dan dasar delapan bidang air. Tanah penyambung di sisi jurang dibentuk dari tepian material rumput pada model baru. [Model Blender](model-source/villa-showcase.blend) menyimpan hasil impor awal beserta perbaikan yang menjadi acuan.
- Collider memakai geometri tapak, tangga, dinding, kaca, dan kolom. Dekorasi kecil dilewati. Tangga penghubung Vila 3 memakai permukaan pijak kontinu di atas tepi anak tangga. Tinggi mata 1,49 m, dengan FOV vertikal 70° di desktop dan 72° di ponsel. Viewpoint dan posisi masuk ada di [src/locations.ts](src/locations.ts).

Untuk memperbarui aset dari ekspor Draco ini, gunakan kembali pustaka material dan mesh perbaikan yang diarsipkan di `model-source/`.

```sh
npm run prepare:draco -- "/path/ke/Untitled.glb" \
  model-source/previous-villa.glb public/models model-source/previous-garden.glb
```

## Vegetasi, cahaya sore, dan relief material

Rumput instanced berasal dari Ophiopogon dan Setaria. Semak Cistus, kelompok kana, dan pohon Alnus mengisi lapisan tanaman di lereng. Pohon dengan geometri lebih ringan memperpanjang kanopi ke lanskap di luar tapak. Penempatan menyisakan ruang untuk kolam, tangga, jalur, dan garis pandang kamera. Geometri tanaman disederhanakan dengan mempertahankan batas bilah, daun, dan UV masing-masing.

Aset sumber disimpan sebagai `rumput1.glb`, `rumput2.glb`, `bush1.glb`, dan `pohon1.glb` di `model-source/`. Untuk membangun ulang keempat GLB Draco versi web, jalankan perintah berikut.

```sh
npm run prepare:planting
```

HDRI fotografis Qwantani Sunset memberi warna langit dan pantulan, dengan lampu matahari pada elevasi sekitar 6° yang mengikuti posisinya dalam panorama. Peta ketinggian yang sepadan dengan tekstur batu, jalur, kayu, ubin, dan plester tersimpan pada kanal biru peta `*-surface.webp`. Shader menggabungkannya dengan normal dan roughness agar alur, nat, dan relief bereaksi terhadap sudut pandang dan cahaya. Render desktop memakai GTAO, SMAA, ACES Filmic, bayangan lembut PCF, dan bloom tipis. Profil ponsel memakai FXAA dan mengurangi resolusi, kepadatan tanaman, serta biaya pantulan.

Aset fotografi Poly Haven berlisensi CC0. [Batu](https://polyhaven.com/a/rock_wall_15) · [Jalur](https://polyhaven.com/a/stone_pathway_02) · [Kayu](https://polyhaven.com/a/wood_floor_deck) · [Ubin](https://polyhaven.com/a/stone_tiles_02) · [Rumput](https://polyhaven.com/a/grass_ground) · [Plester](https://polyhaven.com/a/beige_wall_001) · [Bukit](https://polyhaven.com/a/aerial_grass_rock) · [Qwantani Sunset](https://polyhaven.com/a/qwantani_sunset_puresky)
