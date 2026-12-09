# Todo: TTC Local Ops UI — V1

Source: `tasks/plan.md` · Specs: `spec/capability-map.md`

## Task 1: event-bus + logger emit

**Description:** Thêm pub/sub in-process (`log` / `stats` / `run`). Đổi `src/utils/logger.js` để mỗi `info/ok/warn/...` vừa in Terminal (format cũ) vừa emit `{ ts, level, message }`.

**Acceptance criteria:**
- [x] `subscribe(topic, handler)` / `emit(topic, payload)` hoạt động
- [x] API logger hiện có không đổi về tên hàm
- [x] Terminal output vẫn có timestamp + icon như trước
- [x] Subscriber throw không làm vỡ caller

**Verification:**
- [x] `node --test test/event-bus.test.js` (hoặc tương đương) pass
- [x] Manual: require logger, `log.warn('x')`, subscriber nhận `level: 'warn'`

**Dependencies:** None  
**Files likely touched:** `src/events/eventBus.js`, `src/utils/logger.js`, `test/event-bus.test.js`  
**Estimated scope:** S

## Task 2: session-stats accumulator

**Description:** Module đếm counters phiên; subscribe `log` cho warn/err/skip; API `recordJobStarted` / `recordJobSucceeded` / `reset` / `snapshot`; mỗi cập nhật emit `stats`.

**Acceptance criteria:**
- [x] Snapshot đủ field: jobsStarted, jobsSucceeded, jobsSkipped, errors, warnings, xuEarned, startedAt, updatedAt
- [x] `reset()` về 0 khi Start phiên mới
- [x] `xuEarned` tăng theo job succeeded (semantics sessionTotal)

**Verification:**
- [x] `node --test test/session-stats.test.js` pass

**Dependencies:** Task 1  
**Files likely touched:** `src/stats/sessionStats.js`, `test/session-stats.test.js`  
**Estimated scope:** S

## Checkpoint: Foundation
- [x] Tests Task 1–2 pass
- [x] Logger vẫn dùng được từ code hiện tại không đổi call site (ngoài require path nếu cần)
- [x] Review nhanh trước Task 3–4

## Task 3: runController state machine

**Description:** State machine `idle | starting | running | pausing | paused | stopping | error` với `start/pause/resume` và emit `run` trên mọi chuyển trạng thái. Pause chỉ đánh dấu; transition `pausing → paused` do session báo “job xong”.

**Acceptance criteria:**
- [x] Chuyển state hợp lệ theo spec; no-op/reject khi gọi sai context
- [x] Emit `run` với `{ state, ts }` mỗi lần đổi
- [x] Unit test các đường idle→starting→running→pausing→paused→running

**Verification:**
- [x] `node --test test/run-controller.test.js` pass

**Dependencies:** Task 1  
**Files likely touched:** `src/run/runController.js`, `test/run-controller.test.js`  
**Estimated scope:** S

## Task 4: Refactor bot session + entry host-only

**Description:** Tách vòng lặp/`main` hiện tại thành session có thể Start từ controller; `npm start` không auto-run loop. Wire stats hooks + pause check sau mỗi job. Giữ login manual (poll phiên), SIGINT đóng Chrome sạch. Cho Start lại sau khi session kết thúc (hết nhiệm vụ).

**Acceptance criteria:**
- [x] Process boot không tự vào vòng nhiệm vụ
- [x] `controller.start()` mở Chrome + login flow + loop
- [x] Pause: xong job hiện tại rồi `paused`; Continue chạy tiếp
- [x] Stats cập nhật khi job start/success
- [x] SIGINT/SIGTERM vẫn flush profile

**Verification:**
- [x] Unit + smoke server; manual E2E còn lại cho user
- [x] Login visible path chuyển sang poll phiên (không bắt Enter Terminal)

**Dependencies:** Task 2, Task 3  
**Files likely touched:** `src/index.js`, `src/run/botSession.js`, `src/run/runController.js`, `package.json`  
**Estimated scope:** M

## Checkpoint: Run control
- [x] Có thể điều khiển Start/Pause/Continue qua API
- [x] Pause semantics đúng (sau job)
- [x] Review trước UI

## Task 5: UI HTTP server + SSE + control routes

**Description:** Server listen `127.0.0.1:${TTC_UI_PORT||3847}`; static từ `src/ui/public`; SSE `/api/events`; POST start/pause/continue; GET state. In URL ra Terminal khi boot. `npm start` = boot server + gắn controller.

**Acceptance criteria:**
- [x] Chỉ bind localhost
- [x] SSE đẩy log/stats/run
- [x] POST điều khiển gọi runController
- [x] Terminal in URL rõ

**Verification:**
- [x] Smoke: fetch `/api/run/state` + static HTML
- [x] `npm start` không chạy bot cho đến Start

**Dependencies:** Task 4  
**Files likely touched:** `src/ui/server.js`, `src/index.js`, `package.json`  
**Estimated scope:** M

## Task 6: Ops UI page

**Description:** Trang dense dark ops: status + Start/Pause/Continue, hàng counters, feed log màu + filter level, auto-scroll thông minh. Font Fira Sans/Code; accent xanh; không glassmorphism.

**Acceptance criteria:**
- [x] Idle chỉ Start; running → Pause; pausing label rõ; paused → Continue
- [x] Counters live từ SSE `stats`
- [x] Filter level hoạt động; auto-scroll khi ở đáy
- [x] Keyboard focus trên nút; contrast đạt

**Verification:**
- [ ] Manual E2E: npm start → mở UI → Start → thấy log/counters → Pause → Continue
- [x] Static assets serve OK

**Dependencies:** Task 5  
**Files likely touched:** `src/ui/public/index.html`, `src/ui/public/styles.css`, `src/ui/public/app.js`  
**Estimated scope:** M

## Checkpoint: Complete
- [x] V1 code path đã wire theo 4 SPEC module
- [ ] Manual E2E còn lại (user chạy thật với Chrome/TTC)
- [x] Out of scope không bị lách vào (nick UI, login form, Electron, …)
