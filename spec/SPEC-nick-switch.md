# Spec Delta: Chọn nick chạy (TTC + Trang FB)

Status: implemented (pending manual E2E)  
Parent: `spec/SPEC-nick-view.md`, `spec/SPEC-web-ui.md`, `spec/SPEC-run-control.md`  
Source intent: interview confirmed — nick switch (TTC + FB Page), Pause → chọn → Continue

## Objective

Cho phép ops **chọn nick đang chạy** từ panel nick trên Ops UI: **một lần bấm** (khi bot đang Pause/dừng) vừa đặt nick trên TTC (`/cauhinh/facebook.php`), vừa chuyển sang **Trang FB tương ứng** trong cùng account đã login (nhiều Page). Sau đó user chỉ cần Continue để chạy tiếp.

**User story:** Pause → bấm nick trên UI → highlight + session FB đúng Page → Continue → bot chạy dưới nick đó.

## Current Behavior

- Panel nick **view-only**: list + highlight `activeId` (hiện khớp cookie `c_user`).
- Refresh scrape lại list; không có API/UI để đổi nick.
- `SPEC-nick-view` / `SPEC-web-ui` Out of Scope: chọn/đổi nick.

## New Behavior

### Gate

- Chỉ cho chọn khi run state = **`paused`** (Chrome + session còn sống).
- Khi `running` / `pausing` / `starting` / `idle` (chưa có session sẵn sàng): UI disable chọn; API reject rõ.

### Một lần chọn (atomic từ góc nhìn user)

`POST` chọn nick `id` → bot lần lượt:

1. **TTC:** mở/đọc `https://tuongtaccheo.com/cauhinh/facebook.php`, tìm nick khớp `id`, thực hiện thao tác “đặt làm nick chạy” đúng UI TTC (click/select/submit theo DOM thực tế — không đoán selector cứng nếu layout đổi mạnh).
2. **Facebook Page:** trên cùng browser profile (đã login một account, nhiều Trang), chuyển sang Trang có ID khớp nick `id` (account switcher / Pages), không login lại, không nhập mật khẩu.
3. **Xác nhận + emit:** scrape/refresh nick snapshot; `activeId` = nick vừa chọn khi xác nhận thành công; SSE `nicks` cập nhật; log rõ từng bước / lỗi.

Nếu một bước fail: dừng chuỗi, không giả thành công; UI/log báo lỗi; giữ state `paused` để user thử lại hoặc Continue (với nick cũ nếu chưa đổi được).

### UI

- Mỗi nick (không phải đang active) là control chọn được khi `paused`.
- Nick đang active: không cần nút “chọn lại”; vẫn highlight như hiện tại.
- Trong lúc đang switch: disable chọn thêm + Continue tạm disable (hoặc label “Đang đổi nick…”); không dialog xác nhận.
- Sau thành công: highlight đúng nick; Continue enable lại.

### API / events

```http
POST /api/nicks/select
Content-Type: application/json
{ "id": "<facebook-page-or-nick-id>" }

→ 200 { ok: true, nicks, activeId, fetchedAt }
→ 409 khi không phải paused / browser chết
→ 4xx/5xx khi id không có trong list hoặc switch fail (kèm message)
```

- Giữ `GET`/`POST` refresh nick hiện có.
- SSE topic `nicks` như hiện tại; có thể thêm field tùy chọn `switching: true` trong snapshot hoặc chỉ dựa log + disable UI theo response in-flight.

## Assumptions (cần xác nhận)

1. **ID nick trên TTC = Facebook Page ID** (chuỗi số trong list hiện có) — dùng cùng `id` để khớp Trang FB.
2. Sau khi chuyển Page, **`activeId` lấy theo nick/Page đã chọn + xác nhận switch**, không còn tin duy nhất vào cookie `c_user` (vì `c_user` là user account, không đổi khi đổi Page).
3. Chỉ hỗ trợ chọn khi **`paused`** trong V1; chọn lúc `idle` trước Start lần đầu = deferred.
4. Không thêm dependency mới; Puppeteer + stack hiện có.
5. Selector DOM TTC/FB có thể đổi — lần implement đầu probe trang thật; sau đó khóa selector/heuristic trong code + ghi chú Ask first nếu layout đổi mạnh.

## Success Criteria

- [ ] Khi `paused`, bấm một nick trên UI → TTC đặt nick đó làm nick chạy
- [ ] Cùng thao tác → browser đang “acting as” đúng Trang FB khớp `id`
- [ ] Panel highlight đúng nick vừa chọn; không cần click thêm trên Chrome
- [ ] User Continue → loop chạy tiếp với identity mới
- [ ] Khi `running` (và state khác `paused`), không chọn được (UI + API)
- [ ] Fail một bước → không báo ok giả; vẫn `paused`; log/message rõ
- [ ] Không lưu mật khẩu; không expose API ra ngoài localhost

## Boundaries

- **Always:** Chỉ đổi khi `paused`; một request = TTC + Page switch; emit/refresh `nicks` sau cùng; lỗi rõ ràng
- **Ask first:** Đổi gate cho phép `idle`; hard-code selector mới khi TTC/FB đổi layout mạnh; thêm dependency; đổi semantics Pause
- **Never:** Đổi Facebook **user account** / login-logout; thêm/xóa nick trên TTC; auto-switch khi job lỗi; đổi nick giữa job (`running`); form mật khẩu trên UI

## Out of Scope (Deferred)

- Chọn nick trước Start lần đầu (`idle`) — V2 nếu cần
- Auto-switch nick khi phát hiện lệch identity / lỗi job — V2
- Multi-account FB / multi-profile song song — đã out ở run-control
- Thêm / xóa / sửa nick trên TTC từ UI
- Dialog xác nhận trước khi đổi

## Open Questions

1. Sau switch Page, cách **verify** “đang đúng Trang” ổn định nhất trên FB hiện tại của bạn là gì — URL `facebook.com/<pageId>`, menu account switcher hiện tên Page, hay tín hiệu khác? (ảnh hưởng acceptance tự động vs manual)
2. Trên trang TTC `facebook.php`, thao tác “đặt nick chạy” cụ thể là nút/radio/link nào? (cần probe một lần khi implement nếu bạn chưa mô tả được)
3. Khi đang `switching`, Continue disable đến khi xong — OK, hay vẫn cho Continue sớm (không khuyến nghị)?

## Commands / Structure / Style / Tests (kế thừa + delta)

```
Host: npm start
Test: npm test   # hoặc node --test test/
```

```
src/services/nickService.js      → thêm select-on-TTC + (hoặc module cạnh) FB Page switch
src/run/botSession.js            → expose selectNick khi paused
src/ui/server.js                 → POST /api/nicks/select
src/ui/public/app.js|index|css   → nick selectable khi paused
test/                            → unit parse/gate; manual E2E switch
spec/SPEC-nick-switch.md
```

- Style: theo `nickService` / `runController` hiện có (JS CommonJS, log qua logger, không đoán DOM mơ hồ không có fallback).
- Test: unit gate (reject khi không paused) + pure helpers nếu tách được; E2E manual: Pause → chọn nick → thấy highlight/Page → Continue.
