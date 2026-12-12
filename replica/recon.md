# Khảo sát luồng studio tạo video bất động sản

Phạm vi: cải tiến studio web tĩnh hiện có, giữ quy trình dựng và xuất MP4 ngay trong trình duyệt.
Đối tượng: môi giới và chủ nhà cần tạo video vị trí bất động sản.
Ngày khảo sát: 2026-12-12.

## Đợt nâng cấp theo phạm vi mới

Người dùng chốt năm nhóm: quy trình bốn bước với demo ngay khi mở; AI kịch bản/giọng nam-nữ theo cảnh; bảy phong cách chữ và đồ họa; nhiều bản nhạc; đọc ảnh bảng tọa độ kèm nhập VN-2000 thủ công. Không làm QRCode, thư viện căn hay thương hiệu video ở đợt này. Các mục ngoài phạm vi ở phần lịch sử bên dưới không được coi là yêu cầu triển khai mới.

Repo đã kiểm tra: [Replica Skill](https://github.com/Jakeschincariol/replica-skill) (MIT, workflow đang có); [Awesome Copilot](https://github.com/github/awesome-copilot) (MIT, tham khảo để viết sáu hồ sơ agent riêng); [MapLibre GL Video Export](https://github.com/bjperson/maplibre-gl-video-export) cần MapLibre ≥5.11 nên chưa tích hợp với 4.7.1 hiện tại. REA không cần thiết vì có đầy đủ mã nguồn Studio. Không cài QRCode.js theo yêu cầu.

Quan sát bổ sung trên trang công khai: demo đang chạy; điều hướng bốn bước và ba tab nội dung; bộ chọn loại bất động sản, nội dung, âm thanh, phong cách. Chỉ đọc UI/điều khoản, không đọc bundle, API riêng hay dữ liệu đăng nhập. Giữ thương hiệu và mã riêng.

## Nguồn công khai

| Nguồn | URL | Ghi nhận |
|---|---|---|
| Ứng dụng tạo video | https://vitristudio.com/ | Khảo sát bằng trình duyệt ở các bước vị trí, tiện ích, nội dung, phong cách, âm thanh và xuất; không đăng nhập, không gửi dữ liệu địa chỉ. |
| Giới thiệu tính năng | https://vitristudio.com/gioi-thieu | Mô tả công khai về luồng tạo video, nội dung và các dịch vụ tài khoản phụ trợ. |
| Điều khoản | https://vitristudio.com/dieu-khoan | Nguồn dữ liệu bản đồ cần được ghi công; dữ liệu địa điểm chỉ mang tính tham khảo. |

Chỉ dùng hành vi và mô hình tương tác làm tham khảo. Không lấy mã nguồn, ảnh chụp đưa vào sản phẩm, logo, tài sản, câu chữ, font độc quyền, API riêng hoặc nội dung người dùng. Không đăng nhập hay kiểm thử tải trên dịch vụ gốc.

## Vòng lặp cốt lõi

Đặt vị trí và ranh đất → xem/chọn tiện ích → nhập thông tin và chọn phong cách/âm thanh → xem trước → xuất video tải về.

## Màn hình và trạng thái

| ID | Màn hình / điểm vào | Mục đích | Thành phần chính | Trạng thái cần có |
|---|---|---|---|---|
| S01 | Studio, bước Vị trí | Định vị nhà đất và chỉnh ranh | Ô GPS/link, tìm địa chỉ, bản đồ, ghim kéo, chế độ vẽ ranh, VN-2000 | Chưa có vị trí, tọa độ hợp lệ/không hợp lệ, đang tìm, có ranh |
| S02 | Bước Tiện ích | Quét và chọn điểm/đường cần đưa vào video | Bán kính, quét, gợi ý chọn, lọc, POI, đường, kết nối vùng và hạ tầng | Chưa quét, đang tải, kết quả rỗng/có dữ liệu, quét lỗi, tự thêm |
| S03 | Bước Nội dung · Thông tin | Cung cấp dữ kiện bất động sản và ảnh/video riêng | Giá, diện tích, loại đất/nhà, pháp lý, điểm nổi bật, liên hệ, media | Trống, điền một phần, đủ dữ kiện, media giới hạn/lỗi |
| S04 | Bước Nội dung · Phong cách | Chọn khung hình và kiểu đồ họa | Preset phong cách, bản đồ, màu, quỹ đạo, tùy chọn nâng cao | Mặc định, preset được chọn, nâng cao mở |
| S05 | Bước Nội dung · Âm thanh | Chọn kịch bản, thu hoặc tải giọng và nhạc | Mẫu giọng văn, kịch bản, thu/tải giọng, nhạc/SFX | Kịch bản trống/tạo sẵn/tự viết, quyền microphone, tệp lỗi |
| S06 | Bước Xuất và preview | Kiểm tra video và xuất file | Preview có tua/phát, trạng thái dựng, độ phân giải, xuất/hủy, tải cover | Chưa dựng, đang chuẩn bị/xuất, thành công, lỗi, hủy, thiếu khả năng mã hóa |

## Luồng người dùng

```text
F01 Tạo video cho một căn
    S01 → S02 → S03 (thông tin) → S04 → S05 → S06
    Đường thuận: nhập hoặc tìm vị trí, quét POI, chọn điểm, nhập thông tin,
    kiểm tra preview và xuất MP4.
    Trường hợp biên: tọa độ không hợp lệ, mạng chậm/ngoại tuyến, không có POI,
    thiếu route, bỏ qua ranh, media sai định dạng, quyền microphone bị từ chối,
    máy thiếu codec, đổi dữ liệu trong lúc dựng, hủy khi xuất, viewport điện thoại.

F02 Sửa và xuất lại dự án đã lưu
    S06 → mở dự án → S01/S02/S03/S04/S05 → S06
    Trường hợp biên: JSON sai cấu trúc, media không có trong tệp dự án,
    tiện ích đã bị cắt khỏi danh sách lưu, dữ liệu phiên trước không được rò sang dự án mới.

F03 Chỉnh vị trí/range sau khi xem trước
    S06 preview → S01 chỉnh ghim/ranh → S02 quét lại/chọn → dựng lại S06
    Trường hợp biên: quay lại nhanh, thay đổi khi route/build đang đợi, nhiều kích thước màn hình.
```

## Thành phần dùng chung

| Thành phần | Biến thể/trạng thái | Dùng ở |
|---|---|---|
| Điều hướng bốn bước | hiện tại, hoàn thành, chưa sẵn sàng, quay lại/tiếp | S01–S06 |
| Nút thao tác | chính, phụ, gọn, bị vô hiệu hóa, đang xử lý | Tất cả |
| Nhập liệu | thường, số, tọa độ đơn sắc, nhiều dòng, lỗi | S01–S05 |
| Thẻ tiện ích/đường | chưa chọn, đã chọn, đánh dấu chính/phụ | S02 |
| Tab nội dung | thông tin, phong cách, âm thanh; bàn phím và ARIA | S03–S05 |
| Khung preview | rỗng, đang dựng, phát/dừng, tua, toàn màn hình | S06 |
| Thông báo | tiến độ/trạng thái/lỗi đọc được bằng trình đọc màn hình | S01–S06 |

## Mô hình dữ liệu suy ra

```text
PropertyProject: center, plot, tiện ích gốc/tự thêm/đã chọn, đường,
                 điểm mốc vùng, hạ tầng, thông tin rao, media cục bộ,
                 cấu hình khung hình/bản đồ/phong cách, kịch bản và âm thanh
                 evidence: màn hình S01–S06 và cấu trúc lưu/khôi phục hiện có
                 confidence: cao

Poi: id, name, category, lngLat, distance, route, selected
     evidence: màn hình S02 và dữ liệu app hiện có
     confidence: cao
```

Quan hệ: một dự án chứa một vị trí, tối đa một ranh, nhiều POI/đường/media; một POI có thể có đường dẫn được tính khi dựng.

## Tính năng theo dõi

Xem [features.csv](features.csv). Ưu tiên ở đợt này là giữ trọn vòng lặp ngoại tuyến/cục bộ hiện có, bố cục dễ hiểu trên điện thoại, sửa lỗi lưu/mở, định vị, quét và xuất đã được tái hiện. AI tạo nội dung phía máy chủ, tài khoản/trả phí, trang đích từng căn, CRM khách hàng, thông báo và chống sao chép cần backend/tích hợp riêng, không thuộc phạm vi sửa này.

## Quy mô

Sáu nhóm màn hình, ba luồng chính, hai thực thể lõi. Phần khó: bản đồ và nguồn tile, định tuyến/geocode cộng đồng, thời gian dựng video theo khung, codec/âm thanh trên nhiều thiết bị, trạng thái dự án khi nhập/xuất tệp. Quy mô: M cho đợt cải tiến cục bộ hiện tại; dịch vụ tài khoản/AI/CRM sẽ là một dự án backend riêng.
