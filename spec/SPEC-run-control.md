# Spec: run-control — V1

## Objective

Đưa vòng đời chạy bot lên điều khiển có chủ đích: **idle → running → pausing → paused → running**, thay vì `npm start` = chạy ngay và chỉ dừng bằng kill Terminal.

**User stories:**
- Start từ UI → mở Chrome → tôi login/config tay như hiện tại → bot vào vòng nhiệm vụ.
- Pause → **hoàn thành job đang làm** rồi dừng nhận job mới.
- Continue → chạy tiếp từ trạng thái paused.

## Tech Stack

- Node.js ≥18, Puppeteer stack hiện có (`src/browser.js`, `src/index.js`, services)
- Phụ thuộc `event-bus` để phát `run.state` / log

## Commands

```
Host UI + control API: npm start
(Background cũ): npm run start:bg   → hành vi V1: hỏi trước khi đổi; mặc định giữ hoặc document là out-of-band
```

## Project Structure

```
src/index.js                 → entry: khởi động host; không auto-run loop
src/run/runController.js     → state machine Start/Pause/Continue/Stop-safe
src/run/botSession.js        → tách logic vòng lặp hiện tại khỏi CLI bootstrap (refactor từ index.js)
spec/SPEC-run-control.md
```

## Code Style

State rõ ràng, một chỗ quyết định:

```js
/** @typedef {'idle' | 'starting' | 'running' | 'pausing' | 'paused' | 'stopping' | 'error'} RunState */

async function requestPause() {
  if (state !== 'running') return;
  state = 'pausing';
  bus.emit('run', { state, ts: Date.now() });
  // loop kiểm tra flag sau mỗi job xong → 'paused'
}
```

- Pause **không** `browser.close()` giữa job
- Start lần đầu: launch browser + `waitForManualLogin` (visible) như flow hiện tại
- Continue từ `paused`: không launch browser mới nếu session còn sống
- Không Start chồng khi đã `running` / `pausing` / `starting`

## Testing Strategy

- Unit state machine: idle→starting→running; running→pausing→paused; paused→running
- Unit: gọi pause khi idle → no-op / reject rõ
- Manual: Start → làm 1 job → Pause → xác nhận hết job hiện tại rồi dừng → Continue

## Boundaries

- **Always:** Pause chỉ cắt **sau** job hiện tại (theo intent); emit state mỗi lần đổi
- **Ask first:** Đổi semantics Pause thành hard-stop; tự động đóng Chrome khi Pause; đổi `start:bg` behavior
- **Never:** Nhúng form login / lưu mật khẩu trên UI; Start mà bỏ qua bước login manual khi chưa có session (trừ khi user đã có profile — giữ heuristic hiện tại)

## Success Criteria

- [ ] `npm start` không tự bắt đầu vòng nhiệm vụ cho đến lệnh Start
- [ ] Start mở Chrome (visible) và đi flow login manual như hiện tại
- [ ] Pause: job đang làm chạy xong; không mở job mới; state = `paused`
- [ ] Continue từ `paused` tiếp tục loop không bắt login lại nếu session/profile còn
- [ ] UI / subscriber nhận được sự kiện `run` với `state` hiện tại
- [ ] SIGINT/SIGTERM vẫn đóng Chrome sạch (giữ flush `chrome-profile`) như hiện tại

## Out of Scope (Deferred)

- Chọn nick / bật tắt loại nhiệm vụ trên UI — V2
- Stop cứng giữa job — V2 (nếu cần)
- Multi-browser / multi-profile song song — V2
- Thay thế hoàn toàn `npm run start:bg` bằng UI headless — hỏi trước

## Open Questions

1. Sau Pause lâu, Chrome để mở hay cho phép nút “Đóng browser” riêng? → Đề xuất V1: để mở; chỉ đóng khi process exit / lỗi fatal.
2. Start lần 2 sau khi loop tự dừng (hết nhiệm vụ): cho Start lại trong cùng process? → Đề xuất: có (`idle` sau shutdown sạch session loop, browser có thể cần launch lại).
