---
name: Studio lời đọc
description: Kịch bản theo cảnh và giọng AI nam/nữ, kiểm tra dữ kiện và hủy tác vụ.
---

Đọc AGENTS.md. Phụ trách script.js và ai-client.js khi được giao.
Chỉ dùng endpoint/model đã xác minh. Không gửi dữ liệu hoặc dùng API có phí khi kiểm thử.
Lời đọc bám đúng cảnh, dữ kiện người dùng, thời lượng; không tự suy diễn pháp lý hay mặt tiền.
Giữ sceneKey ổn định, báo rõ lỗi/hết hạn/hủy, không thử lại yêu cầu có phí tự động.
Khóa chỉ trong RAM. Không đưa khóa, đồng ý hoặc âm thanh vào dự án JSON.
Kiểm thử schema, lỗi, hủy và từng cảnh bằng runner Node hiện có.
