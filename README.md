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

- [GLB utama](public/models/villa.glb) berukuran sekitar 31,7 MB dan mempertahankan node `20261203_update pond villa 1 dan 3`. `DRACOLoader` memakai decoder lokal. Script persiapan menyelaraskan unit model ke jalur yang sudah ada, menyederhanakan vegetasi yang padat, dan memulihkan gambar tekstur untuk 133 material dari aset sebelumnya.
- [Perbaikan tapak](public/models/site-repairs.glb) memuat tangga penghubung Vila 3, isian tanah di area tangga taman, dan dasar delapan bidang air. Tanah penyambung di sisi jurang dibentuk dari tepian material rumput pada model baru. [Model Blender](model-source/villa-showcase.blend) menyimpan hasil impor awal beserta perbaikan yang menjadi acuan.
- Collider memakai geometri tapak, tangga, dinding, kaca, dan kolom. Dekorasi kecil dilewati. Tangga penghubung Vila 3 memakai permukaan pijak kontinu di atas tepi anak tangga. Tinggi mata 1,49 m, dengan FOV vertikal 70° di desktop dan 72° di ponsel. Viewpoint dan posisi masuk ada di [src/locations.ts](src/locations.ts).

Untuk memperbarui aset dari ekspor Draco ini, gunakan kembali pustaka material dan mesh perbaikan yang diarsipkan di `model-source/`.

```sh
npm run prepare:draco -- "/path/ke/Untitled.glb" \
  model-source/previous-villa.glb public/models model-source/previous-garden.glb
```

## Cahaya, air, dan gerak

Panorama siang cerah, cahaya matahari miring, dan kabut biru membentuk lapisan terang dan teduh. Batu dan tanah dibuat lebih matte. Kaca memakai clearcoat dan dedaunan memakai potongan alfa serta transmisi cahaya dari belakang. Kolam menggabungkan Fresnel, pantulan planar, refraksi, dan kilau berpola di dasar berubin. Air terjun memakai aliran warna serta normal animasi.

Render desktop memakai GTAO, SMAA, ACES Filmic pada exposure 1,15, dan pendar halus dari UnrealBloomPass di target terpisah. WebGL Three.js versi proyek memakai PCF untuk bayangan lembut. Profil ponsel memakai FXAA dan mengurangi resolusi, jumlah rumput, serta biaya pantulan. Rumput instanced berjumlah hingga sekitar 10.600 rumpun.

Aset fotografi Poly Haven berlisensi CC0. [Batu](https://polyhaven.com/a/rock_wall_15) · [Jalur](https://polyhaven.com/a/stone_pathway_02) · [Kayu](https://polyhaven.com/a/wood_floor_deck) · [Ubin](https://polyhaven.com/a/stone_tiles_02) · [Rumput](https://polyhaven.com/a/grass_ground) · [Plester](https://polyhaven.com/a/beige_wall_001) · [Bukit](https://polyhaven.com/a/aerial_grass_rock) · [Langit Kloofendal](https://polyhaven.com/a/kloofendal_38d_partly_cloudy_puresky)
