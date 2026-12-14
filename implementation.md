# Implementasi revisi showcase Vila 1 & 3

## Ekspor Draco dan tampilan siang

- `Untitled.glb` berisi satu node utama dengan 499 kelompok material dan ekstensi Draco. Versi web meringankan vegetasi padat dan memulihkan tekstur yang tidak disertakan pada ekspor. Delapan bidang kolam menentukan registrasi ke koordinat jalur, tangga, serta kamera yang sudah ada. FOV mode jalan adalah 70° pada desktop dan 72° pada ponsel.
- Material rumput baru menjadi dasar lereng penyambung prosedural di sisi jurang. Ketinggiannya dibatasi oleh permukaan jalan di tepi tapak. Permukaan tersebut memakai perpaduan tekstur tanah dan batu untuk menyambung ke lanskap berkabut.
- Pencahayaan siang dan grade menambah biru pada bayangan serta warna hijau pada tanaman. Dedaunan memakai alpha test 0,5 dan efek tembus cahaya. Sudut pandang kolam menunjukkan pantulan permukaan dan dasar ubin di balik riak. GTAO memberi bayangan kontak, SMAA menghaluskan tepi pada desktop, dan bloom bekerja di target terpisah selama render.

## Gerak, interior, dan atmosfer

- Mode jalan memakai tinggi mata 1,49 m serta FOV vertikal 55° di desktop dan 60° pada layar sentuh. Pengontrol mengikuti sisi penghalang dan memberi ruang gerak keluar jika pemain sudah bersinggungan dengan collider. Aksesori kecil dan dekorasi ringan dikeluarkan dari collider.
- Pintu pada rute tur dibuka di model Blender. Vila 1 bisa dicapai melalui tangga aslinya. Sebuah tangga pendek menghubungkan jalur taman dan bordes Vila 3. Permukaan pijak kontinu mengikuti tangga baru agar sambungan antar anak tangga yang dibulatkan bisa dilalui dua arah.
- Bibir tanah yang curam dibulatkan. Bagian tanah yang hilang di bawah kaki tangga taman diberi isian sesuai profil lereng setempat. Kelompok rumput di area pijak dipangkas.
- Bukit di luar tapak berangsur memudar ke dalam kabut. Cahaya matahari yang lebih rendah dan hangat dipadukan dengan bayangan sejuk dan cahaya isi di dalam vila. Gerak angin pada semak dibatasi ke sebagian rumpun.

## Hasil revisi

- SKP asli diimpor secara lokal dengan Blender 4.5 dan OpenSKP 0.8. Delapan bidang kolam cocok dengan posisi pada ekspor sebelumnya. Sepuluh kaki kolom di Vila 3 ternyata menggantung pada geometri sumber dan sudah diteruskan sampai lereng. Model kerja tersimpan di [model-source/villa-showcase.blend](model-source/villa-showcase.blend). Aset GLB utama berukuran 34 MB.
- Penelusuran collider dari ketiga titik masuk menemukan rute dua arah antara bordes kolam dan jalur luar kedua vila. Mode jalan bisa dimulai dari masing-masing titik pandang. Galeri fallback memakai hasil render dari model baru.
- Uji build lama menangkap frame hitam dengan UI masih terlihat. Menonaktifkan pass bloom lama menghilangkan kedip pada uji isolasi. Bloom pengganti merender sorotan ke target terpisah. Pengujian satu menit pada build revisi mencatat nol frame gelap dari 1.738 sampel tampilan dan 1.802 sampel piksel GPU di Chrome.
- Panorama awan diperkuat pada area horizon, sorotan matahari ditahan, dan bayangan matahari tetap menyentuh lereng. Delapan dasar kolam berubin terlihat melalui refraksi dan pantulan. Rumput tinggi ditanam berkelompok dan bergerak bersama daun, riak, serta aliran kolam.
- Alur Chrome desktop, simulasi perangkat sentuh, pengaturan *reduced motion*, dan galeri fallback telah diperiksa. Safari WebDriver belum tersedia karena pengaturan otomasi Safari pada mesin ini dinonaktifkan.

## Rencana awal yang disetujui

Prioritasnya adalah **layar stabil saat berjalan, model yang rapi dari dekat, dan jalur yang benar-benar tersambung**. Setelah fondasinya beres, tampilan diarahkan ke sore cerah dengan langit biru berawan, bayangan yang terbaca di bawah vila, kolam yang memperlihatkan dasarnya, dan vegetasi yang bergerak ringan. Tilt-shift, hotspot, kamera drone, dan kontrol jalan tetap dipakai di showcase Three.js.

## 1. Telusuri kedip hitam pada versi sekarang

Uji rekam saat masuk dari **Tepi Kolam**, berjalan dan berputar di bordes, melihat ke bawah vila, serta menghadap kolam dari beberapa sudut. Sertakan momen saat detail taman baru selesai dimuat, saat masuk atau keluar layar penuh, dan saat ukuran jendela berubah. Bedakan layar hitam penuh, permukaan 3D yang berkedip sementara UI masih terlihat, dan kamera yang sesaat masuk ke geometri.

- Jalankan rute yang sama dengan render dasar, lalu aktifkan pantulan kolam, ambient occlusion, bloom, serta perubahan resolusi satu per satu. Catat kegagalan shader, perubahan ukuran buffer render, dan kejadian kehilangan konteks WebGL. Versi sekarang memakai pantulan yang merender adegan tambahan dan efek bayangan yang membaca buffer kedalaman. Keduanya layak diuji, bersama clipping kamera. Uji ini yang akan menentukan penyebabnya.
- Jika kedipan berasal dari render, benahi urutan pass dan pemulihan buffer sesuai temuan. Uji mode render yang lebih sederhana sebagai jalur pemulihan jika efek tertentu gagal. Jika kedipan berasal dari dua permukaan bertumpuk atau kamera masuk ke objek, perbaiki mesh, posisi kamera, atau tumbukannya.
- **Patokan uji.** Ulangi rute selama minimal satu menit per percobaan di Chrome desktop, lalu cek alur yang sama di Safari dan pada layar sempit sejauh perangkat tersedia. Sasaran untuk setiap percobaan adalah nol frame hitam yang terlihat selama berjalan dan berputar. Catat browser yang diuji, pemicu yang ditemukan, dan hasil sebelum serta sesudah.

## 2. Konversi ulang dari SKP dan rapikan model

Saya akan mengimpor `20261203_update pond villa 1 dan 3.skp` langsung ke Blender lewat OpenSKP pada Mac, lalu mengerjakan salinan model di sana. File SKP tersedia dan berukuran sekitar 313 MB. Ini bisa dilakukan tanpa aplikasi SketchUp. Kecocokan importer dengan file ini akan dipastikan dari hasil impor. Jika ada posisi komponen atau material yang mencurigakan, saya akan membandingkan hasilnya dengan importer berbasis SketchUp API yang kompatibel dengan versi file. [OpenSKP untuk Blender](https://github.com/iamahsanmehmood/blender-openskp) · [Importer pembanding untuk Apple Silicon](https://github.com/venkateshraju04/skp-importer/releases)

1. **Buat pembanding sebelum mengedit.** Periksa unit, sumbu, origin, transformasi grup dan komponen bersarang, tag tersembunyi, muka terbalik, serta tekstur. Bandingkan posisi kedua vila, elevasi lantai, titik acuan tangga, dan kontur dengan SKP dan GLB lama. Simpan tangkapan dari sudut bawah vila seperti pada laporan kamu, termasuk potongan samping yang memperlihatkan ujung atas dan kaki pilar.
2. **Perbaiki geometri pada model kerja.** Jika celah muncul karena transformasi saat impor, pulihkan posisi, skala, dan orientasi komponen dari sumbernya. Jika celah juga ada pada geometri SKP, saya bisa mengedit mesh pada salinan Blender, misalnya menyesuaikan ujung pilar ke bidang tumpu, merapikan pertemuan tangga dengan bordes, menutup lubang kecil, dan membersihkan muka bertumpuk. Perubahan elevasi atau bentuk arsitektur yang tidak bisa ditentukan dari sumber akan ditandai di perbandingan untuk review.
3. **Siapkan ekspor GLB baru.** Beri identitas yang bisa dilacak untuk bangunan, kelompok kolam, pijakan, penghalang, dan vegetasi. Pipeline saat ini mengenali sebagian kolam dari urutan node ekspor lama. Pindahkan penandaan itu ke identitas yang bisa diverifikasi pada ekspor baru. Periksa material PBR yang sudah ada supaya batu, kayu, plester, dan ubin kembali terpasang pada bidang yang tepat.
4. **Bandingkan sebelum mengganti aset yang dipakai situs.** Buka GLB kandidat di viewer yang sama dan cek skala, bukaan pintu, tangga, pilar, serta kolam sebelum kompresi. Setelah itu optimalkan dan periksa lagi posisi objek serta detail di jarak dekat. Keluaran tahap ini adalah model kerja yang bisa diedit, GLB baru, dan gambar pembanding pada area yang bermasalah.

## 3. Bangun ulang jalur jalan dari model baru

Perbaikan visual dan pijakan perlu diuji bersama. Saat ini mode jalan memakai collider yang disederhanakan dari GLB lama, dengan batas koordinat tetap. Pengambilan pijakan juga memakai hit pertama dari ray ke bawah. Sebuah muka miring atau dinding yang terkena lebih dulu bisa membuat kaki kehilangan lantai yang sebenarnya berada di bawah.

- Tandai permukaan pijak di medan, trotoar, bordes, tangga, dan dek. Siapkan collider untuk dinding, pilar, pagar, tepi jatuh, dan kolam. Gunakan permukaan bantu yang mengikuti tinggi anak tangga untuk gerak kaki yang halus, serta collider penghalang yang mengikuti bentuk dan ukuran yang terlihat.
- Pilih pijakan yang sesuai dengan elevasi pemain ketika ada beberapa permukaan bertumpuk. Kalibrasi tinggi langkah, kemiringan yang bisa dilalui, jarak bebas kepala, dan cara badan bergeser saat menyentuh dinding. Sesuaikan batas area, titik spawn, dan titik lintasan drone dengan model baru.
- **Patokan uji.** Dari bordes, pengunjung bisa naik dan turun tangga luar, mengitari tepi kolam yang memang punya jalur, dan berjalan ke teras atau pintu luar yang tersambung. Uji kedua arah dengan gerak biasa, bergerak cepat, merunduk, dan sentuhan. Pembukaan rute interior mengikuti kelengkapan lantai, pintu, dan akses dalam file sumber.

## 4. Langit, kolam, dan gerak lingkungan

| Bagian | Yang akan dikerjakan | Yang akan dicek dari dekat |
| --- | --- | --- |
| **Langit dan cahaya** | Gunakan langit biru dengan awan yang bentuknya jelas, mengikuti suasana screenshot referensi. Tata matahari sore dari samping, kendalikan sorotan dan bloom, serta beri cahaya isi lembut di bagian teduh. Bayangan langsung tetap menjadi penanda bentuk. | Awan terbaca saat kamera mendongak. Langit dan pantulannya memberi suasana cerah tanpa menutupi fasad dengan silau. Bayangan pilar, anak tangga, dan vegetasi terbaca, dengan detail yang masih terlihat di bawah bangunan. |
| **Air bening** | Ganti lapisan air opak dengan permukaan yang memperlihatkan geometri di bawahnya. Pakai dasar dan dinding kolam dari SKP jika lengkap. Jika kosong, buat dasar dangkal berlapis ubin matte, sambungan dengan dinding, dan variasi kedalaman sesuai bentuk kolam yang tersedia. Gunakan warna yang bertambah pekat mengikuti kedalaman, refraksi ringan, dan pantulan yang menguat saat dilihat dari sudut rendah. | Saat melihat ke bawah dari tepi, dasar dan garis ubin terlihat melalui riak. Dari sudut rendah, air masih menangkap pantulan. Efek refraksi dibatasi pada bidang air agar dinding dan tanaman di darat tetap stabil. |
| **Rumput panjang** | Tambahkan rumpun rumput atau alang-alang dengan beberapa bentuk, tinggi awal sekitar 25–60 cm, dan penempatan berkelompok di lereng serta tepi kolam. Gunakan instance agar jumlah rumpun bisa bertambah dengan biaya render yang terkendali. Pangkal mengikuti medan dan ujung melentur saat terkena angin. | Rumpun terlihat tumbuh dari tanah, geraknya punya jeda dan arah yang bervariasi, serta tangga dan jalur tetap terbaca dan bisa dilalui. |
| **Gerak tambahan** | Buat dahan kecil dan semak yang sudah ada merespons embusan, tambahkan gerak lembut pada daun yang mengapung jika ada, dan beri riak lokal serta buih ringan di titik jatuh air. Gerak awan boleh lambat. Terapkan preferensi *reduced motion* pada gerak lingkungan dan kamera. | Dari sudut diam, ada gerak di dekat kaki, pada tajuk, dan di permukaan air dengan ritme berbeda. Gerak tetap nyaman dilihat saat berjalan atau menoleh. |

Di desktop, kualitas tinggi bisa memakai refraksi dan pantulan kolam dinamis. Pada profil yang lebih ringan, sederhanakan pantulan, refraksi, dan jumlah rumpun sambil menjaga dasar kolam tetap terlihat. Uji biaya render setelah rute jalan berfungsi.

## Urutan hasil yang akan diperlihatkan

| Tahap | Hasil untuk dicek |
| --- | --- |
| **Stabilitas dan geometri** | Temuan penyebab kedip atau kondisi yang berhasil diuji. Perbandingan GLB lama dengan hasil konversi SKP dari bawah vila dan di tangga, termasuk penandaan setiap koreksi mesh. |
| **Jalur** | Demo dari tilt-shift ke kolam, masuk mode jalan, naik dan turun tangga, lalu mencapai teras yang terhubung. Sertakan batas area yang bisa dimasuki. |
| **Visual dan build** | Tangkapan udara, bawah pilar, dan pandangan ke dalam kolam, serta rekaman singkat gerak rumput dan air. Verifikasi `npm run dev`, `npm run build`, dan alur pada build produksi. |

Ukuran keberhasilan revisi ini adalah satu rute utuh yang bisa dilalui bolak-balik, pilar yang menyambung seperti yang dimaksud model, dan permukaan kolam yang memperlihatkan dasar sambil tetap memberi pantulan.
