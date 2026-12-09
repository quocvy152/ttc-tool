# Spec: event-bus — V1

## Objective

Tạo một nguồn sự kiện duy nhất cho bot để **Terminal và UI local** cùng nhận cùng một thông tin log/trạng thái, thay vì UI phải scrape stdout.

**User story:** Là người chạy bot, tôi muốn mọi dòng log có cấu trúc (mức độ, thời gian, message) để UI hiển thị realtime mà Terminal vẫn đọc được như trước.

## Tech Stack

- Node.js ≥18 (CommonJS như repo hiện tại)
- Không thêm framework UI ở module này
- Transport ra UI: WebSocket hoặc SSE (chọn ở `web-ui`; bus chỉ emit in-process)

## Commands

```
Dev / run host: npm start
Smoke (sau khi có test): node --test test/event-bus.test.js
```

## Project Structure

```
src/utils/logger.js          → giữ API cũ (info/ok/warn/…) nhưng emit qua bus
src/events/eventBus.js       → pub/sub in-process + kiểu sự kiện chuẩn
src/events/types.js          → hằng mức độ / loại sự kiện (optional colocate)
test/event-bus.test.js       → unit: subscribe nhận đúng payload
spec/SPEC-event-bus.md       → spec này
```

## Code Style

Bám style hiện tại: CommonJS, tên hàm ngắn, JSDoc nhẹ khi contract công khai.

```js
// Good: structured event
bus.emit('log', {
  ts: Date.now(),
  level: 'warn',
  message: 'humanClick lỗi — dùng click DOM',
});

// Avoid: chỉ console.log string không có level
console.log('something happened');
```

- Mức độ map 1–1 với logger hiện tại: `info | ok | warn | err | boot | wait | task | coin | skip | round | exit | search`
- Mỗi `log.*(msg)` vừa ghi Terminal (format cũ), vừa `emit('log', …)`
- Subscriber không được throw làm vỡ vòng bot; lỗi subscriber được nuốt + (tuỳ chọn) log một lần

## Testing Strategy

- Unit: subscribe → gọi `log.warn('x')` → nhận đúng `{ level: 'warn', message: 'x' }` và có `ts`
- Unit: nhiều subscriber đều nhận
- Không bắt buộc coverage tool; project hiện không có test runner nặng — dùng `node --test` nếu thêm test

## Boundaries

- **Always:** Giữ tương thích API `src/utils/logger.js` hiện có; Terminal format không đổi đáng kể
- **Ask first:** Đổi tên event, thêm dependency mạng/queue bên ngoài process
- **Never:** Đưa credentials vào payload event; block event loop trong subscriber

## Success Criteria

- [ ] Mọi `log.info/ok/warn/err/...` hiện có vẫn chạy; output Terminal vẫn đọc được
- [ ] Có thể `subscribe('log', handler)` và nhận đủ field: `ts`, `level`, `message`
- [ ] Ít nhất một test hoặc smoke script chứng minh emit → receive
- [ ] Module không phụ thuộc Puppeteer / UI HTTP

## Out of Scope (Deferred)

- Persist log ra file / DB — V2
- Remote multi-client auth — V2
- Structured fields ngoài message (jobId parse sẵn) — có thể thêm sau nếu `session-stats` cần

## Open Questions

1. Transport UI cuối cùng: WebSocket vs SSE? (quyết định ở `web-ui`, bus không khóa)
2. Có cần event riêng `stats` / `run.state` từ bus, hay chỉ `log` + modules khác emit thêm? → Đề xuất: bus hỗ trợ kênh `log`, `stats`, `run` (string topic).
