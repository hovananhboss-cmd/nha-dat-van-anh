# Studio Vị Trí – Nhà Đất Văn Anh – 0866.739.369

Web app tĩnh (HTML + JS thuần, **không có bước build**) tạo video giới thiệu vị trí lô đất / căn nhà
và tiện ích xung quanh cho video review bất động sản. Video được dựng và xuất MP4 **ngay trong trình duyệt**.

- Bản chạy thật: https://hovananhboss-cmd.github.io/nha-dat-van-anh/ (GitHub Pages, tự đăng khi push lên `main`)
- Bản cho khách dùng: https://studio.nhadatgiare.net/ (Hostinger, thư mục `public_html/studio-app`, **không tự cập nhật**: gom `index.html`, `css/`, `js/` rồi gắn `?v=` như `pages.yml`, chép đè lên, giữ `.htaccess` riêng của thư mục đó). Không đổi thư mục thành `studio` vì trùng trang giới thiệu nhadatgiare.net/studio
- Người dùng là môi giới BĐS, giao tiếp **tiếng Việt**. Giao diện, chú thích code, commit message đều viết tiếng Việt.

## Chạy trên máy

```bash
python3 -m http.server 8000      # hoặc: npx serve .
# mở http://localhost:8000
```
Phải chạy qua http (không mở file trực tiếp) vì dùng ES modules và WebCodecs.
Trong VS Code: `Terminal → Run Task → Chạy Studio Vị Trí`, hoặc extension Live Server.

## Cấu trúc

| File | Vai trò |
|---|---|
| `index.html`, `css/app.css` | Giao diện **4 bước**: Vị trí → Tiện ích → Nội dung (tab Thông tin / Phong cách / Âm thanh) → Xuất. Trong HTML vẫn là 6 khối `#step1`…`#step6`: 3–5 nằm trong bước Nội dung, 6 là Xuất |
| `js/app.js` | Trạng thái `state`, lưu localStorage (khoá `va-studio-v1`, dữ liệu hiện ở phiên bản `v: 6`: thêm `o_timing` – cách tính số phút, và `renamed` cho tiện ích đã sửa tên), kiểm tra & mở dự án JSON (`prepareProject`), dựng & xem trước, gọi AI/OCR, gọi xuất |
| `js/studio-ui.js` | Lớp giao diện wizard: chuyển bước, tab, thẻ chọn phong cách/nhạc, chỉnh nhanh, khung cắt ảnh OCR |
| `js/viewer.js` | Xem toàn màn hình: phủ kín cửa sổ bằng lớp `is-viewing` (chạy cả trên iPhone), thêm Fullscreen API nếu có; tự ẩn thanh điều khiển, phím F / Esc / cách / ← → |
| `js/admin-settings.js` | Cửa sổ ⚙ Cài đặt: chọn cổng/model AI, nhập và xoá khoá API |
| `js/ai-client.js` | Gọi AI tuỳ chọn: danh mục cổng/model `AI_GATEWAYS`, `AI_MODEL_CATALOG` (Motapis: viết kịch bản; Kie: viết, đọc ảnh, giọng nam/nữ), hạn chờ, huỷ |
| `js/corners-ocr.js` | Cắt ảnh bảng toạ độ tại máy rồi đọc bằng AI, kiểm tra kết quả trả về |
| `js/demo.js` | Dự án demo tự chạy (không tiếng) khi mở dự án trống; không ghi vào dữ liệu của người dùng |
| `js/scenes.js` | **Lõi chuyển động**: `buildTimeline(S)` tạo danh sách cảnh `{name, dur, cam(p), ms(p), draw(ctx,p,lt,E)}` |
| `js/stage.js` | Bản đồ MapLibre dùng để dựng (không tương tác), các lớp `va-*` (lô đất, đường, hạ tầng, vùng phút…), `settle()` chờ vẽ xong |
| `js/overlay.js` | Vẽ canvas: ghim, thẻ tên (`measureCard`/`cardBox`), đốm sáng `comet`, tiện ích chữ, khung & hoạ tiết theo phong cách (`lookPanel`, `lookMotif`), chữ ánh kim `metal`/`accentInk`, đĩa biểu tượng `medallion` |
| `js/icons.js` | Biểu tượng nét 24×24 dùng chung cho video (`drawIcon`) và giao diện (`iconSvg`); `glyphName` nhận cả emoji cũ trong `CATS`/điểm mốc |
| `js/imagery.js` | Chọn ảnh vệ tinh Esri theo từng khu: so tỉ lệ mây của World Imagery và Clarity ở từng mức z14–17, hỏi tilemap mức nét nhất (z18–20). Khu có mây: giao thức `va-khong-may://` (`cloudlessTile`) lấy ảnh Clarity bù vào chỗ có mây/bóng mây của hai mức kế tiếp. Lỗi mạng thì dùng World Imagery |
| `js/video-looks.js` | 7 phong cách chữ & đồ hoạ `VIDEO_LOOKS` (Ánh kim mặc định, id `signature`, Cực quang, Tạp chí, Tinh giản, Nhà vườn, Nhịp phố, Bản vẽ), độc lập với kiểu bản đồ. Mỗi phong cách có màu chủ đạo, phông (`lookFonts` – phải nạp trước khi vẽ canvas) và chất liệu `metal`/`paper`/`flat` |
| `js/mapstyles.js` | Bộ dựng style bản đồ (Vệ tinh + tên đường, Đêm, Ngày, 3 bảng tối Navy & Gold / Emerald Noir / Đen champagne, 32 theme nghệ thuật) trên dữ liệu OpenFreeMap. Ảnh vệ tinh tắt `raster-fade-duration` để xuất nhanh; các lớp `gr-*` chỉnh màu hoàng hôn theo `ms.grade` |
| `js/themes-artistic.js` | 32 bảng màu từ MapToPoster JS (MIT – giữ nguyên thông báo giấy phép) |
| `js/tiles.js` | **Nguồn tiện ích chính**: giải mã ô vector z14 OpenFreeMap (lớp `poi`, `transportation_name`) |
| `js/categories.js` | Danh mục tiện ích `CATS`, **một bảng duy nhất** cho nhãn, màu, thẻ OSM, mức quan tâm `weight`, từ thường có trong tên `expect`; `fixCategory` lọc nhãn gắn nhầm, `unclearName` nhận tên cần xác minh |
| `js/advisor.js` | Trợ lý, chỉ tính toán: `pickPois` gợi ý tiện ích theo thời gian đi thật và độ rõ của tên; `reviewProject` rà lỗi trước khi xuất (hộp `#reviewBox` ở bước 4) |
| `js/data.js` | Photon (nguồn phụ), Nominatim (tìm địa chỉ + **khu công nghiệp**: ô bản đồ không có tên vùng KCN), giải link rút gọn Google Maps |
| `js/routing.js` | **Bộ định tuyến**: Valhalla theo phương tiện `selIsoMode` (mặc định xe máy; kết nối vùng luôn ô tô) → OSRM dự phòng → ước tính. `pickRoute` chọn tuyến nhanh, ít rẽ; `clipRoute` dừng ở lối vào khu có ranh (`poi.area`, KCN); `connectRoad` tìm chỗ ra đường chính nhanh nhất và dừng khi chạm đường. `tripTimes` hỏi thời gian tới nhiều điểm trong một yêu cầu, `fetchIsochrones` lấy vùng 5–10–15 phút. Xếp hàng 1 yêu cầu/giây |
| `js/geo.js` | Hình học, đọc link/toạ độ, **VN-2000 → WGS84** (proj4, 7 tham số, KTT theo tỉnh – TT 973/2001) |
| `js/regional.js`, `js/infra-data.js` | Điểm mốc "Kết nối vùng"; tuyến Vành đai 3, Vành đai 4, Cao tốc TP.HCM – TDM – Chơn Thành (trích từ OSM) |
| `js/exporter.js` | Xuất MP4: WebCodecs + mp4-muxer, trộn giọng đọc/nhạc bằng OfflineAudioContext; `musicEnvelope` hạ nhạc còn 40% khi có lời đọc; `levelAudio` đưa âm lượng về khoảng -16 LUFS và chặn đỉnh |
| `js/sound.js` | 10 bản nhạc nền (`MUSIC_TRACKS`) + SFX tự tổng hợp (Web Audio), SFX xếp theo `start` của từng cảnh – không dùng file nhạc |
| `js/script.js` | Mẫu kịch bản lời đọc theo từng cảnh, giới hạn số từ theo thời lượng (không dùng AI; bản AI ở `ai-client.js`) |
| `.github/workflows/pages.yml` | Đăng Pages, **chỉ gồm** `index.html`, `css/`, `js/`; gắn `?v=<commit>` vào mọi import để điện thoại không dùng bản cũ trong bộ nhớ đệm |
| `tests/`, `e2e/` | Kiểm thử Node và kiểm thử giao diện (xem mục Kiểm thử) |
| `samples/` | Dự án mẫu VN-2000 (`du-an-mau-van-anh.json`) |
| `replica/` | Ghi chép khảo sát, danh sách tính năng, nhật ký nâng cấp |
| `.github/agents/` | 6 hồ sơ agent chuyên trách (giao diện, lời đọc, đồ hoạ, âm thanh, toạ độ, nghiệm thu) |
| `.claude/skills/` | Skill cài thêm về giao diện, chuyển động, bản đồ; nguồn và giấy phép ở `NGUON.md` |

Thư viện tải từ CDN, **ghim phiên bản cố định**: maplibre-gl 4.7.1, mp4-muxer 5.1.3, proj4 2.12.1,
@mapbox/vector-tile 2.0.3, pbf 4.0.1. Không có package.json / node_modules.

## Thứ tự cảnh trong video
intro (tên khu vực có sẵn từ khung đầu để làm ảnh bìa, trôi nhẹ rồi lao xuống; chữ khối tên phường/tỉnh – `o_place`, `f_place`, tan trước khi lô đất hiện rõ) → zoomlot (nhìn thẳng, lô đất phát sáng, kích thước cạnh kiểu bản vẽ, diện tích lớn)
→ plot (flycam 1 vòng 360°, tường sáng quanh lô; thẻ giá/thông tin khi tắt Video sạch, đặt lệch để không che lô) → road (nối tới đường chính) → iso (vùng 5–10–15 phút, tuỳ chọn)
→ scan (radar theo bán kính) → poi × N (dẫn đường từng tiện ích) → overview → region × N + region-all (kết nối vùng) → infra (hạ tầng) → media (ảnh/video) → outro (Video sạch: diện tích + địa danh; ngược lại: thẻ liên hệ; cuối cảnh có dòng "Tạo bằng nhadatgiare.net" – `o_madeWith`, bật sẵn, người dùng tắt được).
Độ tối của nền vệ tinh theo từng cảnh nằm ở bảng `GRADE` đầu `js/scenes.js`; zoom sát lô bị chặn theo mức ảnh nét nhất (`tileZoom`).
Khi chọn chế độ "Quét radar (nhanh)" (`o_mode = radar`), một cảnh `radar` thay cho scan + poi × N.

Camera: `lerpCam` di chuyển tâm theo tỉ lệ zoom (như flyTo); `chase()` + `chaseCamFn()` cho cảnh dẫn đường.

## Quyết định đã chốt với người dùng (đừng đổi nếu không được yêu cầu)
- Tên đường của bản đồ hiện ở mọi cảnh giữ hướng Bắc, mờ đi khi flycam xoay (`ms.labels`) – "tên đường bay vòng quanh rối mắt".
- **Camera luôn giữ hướng Bắc**, chỉ lia/zoom theo đường đi ("bay nhiều hướng nhìn rối"). Chỉ cảnh flycam lô đất được xoay: 360° / 180° / 90° / không xoay (90°, 180° lia đối xứng quanh hướng Bắc).
- Radar quét (cảnh `scan`, trước các cảnh tiện ích) có bán kính = bán kính quét tiện ích ở bước 2. Đường: tối đa 3 chính (nổi bật + đường nối) và 3 phụ (vẽ mảnh).
- Mặc định **Vệ tinh + tên đường**; **Video sạch** bật mặc định (không tiêu đề, giá, liên hệ, phụ đề – chỉ lô đất, diện tích, tiện ích).
- Toạ độ VN-2000: **nhập tay luôn dùng được độc lập**; đọc ảnh bảng toạ độ bằng AI là tuỳ chọn. Kết quả đọc ảnh chỉ điền vào bảng, người dùng phải so số, bấm "Đọc toạ độ" rồi mới "Dùng làm lô đất". Diện tích & cạnh tính trực tiếp từ X,Y để khớp số trên sổ.
- Dựng video miễn phí, không cần tài khoản; **AI chỉ là tuỳ chọn**. Phải có đồng ý trước khi gửi dữ liệu, tạo giọng phải xác nhận phí mỗi lần, không tự gửi lại yêu cầu có phí.
- Khoá API chỉ giữ trong phiên đang mở: không đưa vào mã nguồn, localStorage hay file dự án; đổi cổng thì xoá khoá cũ.
- Không làm QRCode.
- Khi flycam, lô đất nằm **giữa màn hình**.
- Không dùng Google Places (điều khoản cấm hiển thị trên bản đồ không phải Google), không dùng style CARTO (cần giấy phép thương mại), không dùng datawan-labs (cấm thương mại).
- Giữ dòng ghi công bản đồ nhỏ ở góc video (giấy phép OSM/Esri).

- Số phút trong video **sát thực tế** theo thời gian của tuyến (`tripMinutes` trong `geo.js`); tốc độ tự đặt chỉ là tuỳ chọn. OSRM tính như đường vắng nên nhân 2 (`OSRM_TRAFFIC`).

## Kiểm thử
Kiểm thử hồi quy chạy bằng Node, không cần cài gì thêm, không gọi mạng:

```bash
node --test tests/*.test.cjs
```

Kiểm thử giao diện cần CLI `agent-browser` cài toàn cục, có mạng, và máy chủ đang chạy ở cổng 8000 (đổi bằng `STUDIO_TEST_URL`); API AI được giả lập:

```bash
node --test e2e/*.test.cjs
```

Test nạp mã nguồn trong `js/` rồi cắt/thay dòng `import`, `export` bằng regex, nên đổi kiểu viết import có thể làm hỏng test.
Kiểm tra bằng mắt: gọi `window.__va` (`state`, `timeline`, `demoTimeline`, `demoActive`, `stage`, `ensureBuilt`, `renderPreview`,
`setCenter`, `doExport`, `playDemo`) rồi chụp khung hình, và quét `timeline.applyMap(t)` theo từng 1/30 s để phát hiện
camera giật (zoom > 0,3, pitch > 6°, xoay > 12° mỗi khung).
Phần AI mới kiểm thử bằng phản hồi giả lập, chưa nghiệm thu với tài khoản trả phí thật.

Dữ liệu mẫu của người dùng: GPS `10.9402770, 106.7212813`; VN-2000 (KTT 105°45', 130 m², 5 × 26 m):
```
1210022,957 605979,2481
1210017,957 605979,2231
1210018,086 605953,2231
1210023,086 605953,2481
```

## Quy ước khi sửa
- Biểu tượng giao diện đặt bằng thuộc tính `data-icon="…"` (hình ở biến `--i-*` trong `css/app.css`), không dùng emoji trên nút; nhờ vậy JS đổi `textContent` không mất hình. Mỗi bước chỉ một nút chính (`.primary`).
- Không thêm bước build / framework nếu không thật cần.
- Đổi định dạng dữ liệu lưu → tăng `v` trong `snapshot()`, thêm số phiên bản được chấp nhận và xử lý chuyển đổi trong `prepareProject()` (`restore()` gọi hàm này).
- Import giữa các file JS phải viết đúng dạng `from './ten-file.js'` (nháy đơn) để `pages.yml` gắn được `?v=`.
- Sửa mã xong chạy lại `tests/`.
- Xuất video chạy từng khung, chờ `stage.settle()`; mọi hiệu ứng phải tính theo thời gian `t` (không dùng trạng thái theo khung trước) để xem trước và xuất cho kết quả giống nhau.
