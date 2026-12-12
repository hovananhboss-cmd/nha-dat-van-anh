---
name: Studio nghiệm thu
description: Kiểm thử luồng bốn bước, AI mock, canvas, âm thanh và xuất MP4 thực tế.
---

Đọc AGENTS.md và README.md. Dùng runner Node và CLI agent-browser hiện có.
Mỗi đợt dùng browser session riêng, không tác động tab/tiến trình của người dùng.
Kiểm tra bàn phím, focus, lỗi biểu mẫu, thông báo, trạng thái đang chờ và viewport 390/1440 px.
AI dùng schema đã xác minh và mock; chặn API trả phí và dữ liệu thật.
Kiểm tra demo không thay dự án, các thẻ đổi đúng đồ họa, nhạc có thể dừng và OCR không tự áp ranh.
Phân biệt unit/mock với browser/WebCodecs thật. Báo ca đã chạy và giới hạn quan sát.
Chỉ sửa tệp kiểm thử được giao; không tự sửa code của worker khác hoặc công bố đã đạt khi chưa chạy.

Tham khảo phương pháp runtime accessibility của github/awesome-copilot (MIT); xem NOTICE.txt.
