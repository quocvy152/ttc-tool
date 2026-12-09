# Spec Delta: Nick list + highlight đang chạy

Status: implemented  
Parent: `spec/SPEC-web-ui.md`, `spec/capability-map.md`

## Objective

Hiển thị trên Ops UI danh sách nick FB đã gắn trên TTC (scrape `https://tuongtaccheo.com/cauhinh/facebook.php`) và highlight nick đang chạy (khớp cookie `c_user` / session FB hiện tại). View-only.

## Current Behavior

UI có log + counters + Start/Pause/Continue; không có identity nick.

## New Behavior

- Sau khi phiên TTC sẵn sàng (post-login / Start), bot mở/đọc trang cấu hình Facebook, parse list nick (id + tên nếu có).
- Emit sự kiện `nicks` qua event-bus: `{ nicks: [{ id, name }], activeId }`.
- UI hiện list; nick `activeId` được highlight.
- Nút Refresh (tuỳ chọn nhẹ) gọi lại scrape khi browser còn sống.

## Success Criteria

- [ ] List nick xuất hiện trên UI sau Start + login thành công
- [ ] Nick đang chạy được highlight rõ (không chỉ dựa vào màu)
- [ ] View-only: không chọn/đổi nick từ UI
- [ ] SSE đẩy `nicks`; refresh trang UI vẫn nhận snapshot

## Boundaries

- Always: chỉ đọc trang cấu hình; không submit form đổi nick
- Ask first: selector DOM nếu trang TTC đổi layout mạnh
- Never: lưu mật khẩu; expose list ra ngoài localhost

## Out of Scope

Chọn/đổi/thêm/xóa nick; auto-switch khi lỗi.
