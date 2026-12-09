# Implementation Plan: TTC Local Ops UI — V1

Source spec: `spec/capability-map.md` + `spec/SPEC-*.md` (approved)

## Overview

Đổi `npm start` thành host UI local (`127.0.0.1`). Người dùng Start/Pause/Continue trên web; bot mở Chrome và login manual như hiện tại. Log + counters phiên stream realtime (SSE). Pause hoàn thành job đang làm rồi dừng.

## Decisions locked at plan time (from SPEC open questions)

- Event topics: `log` | `stats` | `run`
- Pause lâu: giữ Chrome mở; chỉ đóng khi process exit / fatal
- Sau khi bot tự dừng (hết nhiệm vụ): cho Start lại trong cùng process
- `xuEarned`: tăng theo từng job/follow thành công (semantics `sessionTotal`)
- Không tự mở tab UI; in URL trên Terminal
- Port mặc định `3847`, override `TTC_UI_PORT`
- Listen `127.0.0.1` only
- Frontend: HTML/CSS/JS thuần + SSE + POST control; không React V1

## Architecture Decisions

- **event-bus trước:** `logger.js` giữ API cũ, thêm emit in-process; không đổi format Terminal đáng kể.
- **Tách bot loop** khỏi entry: `runController` + session runner refactor từ `index.js` (state machine), để Start không = process boot.
- **Stats:** hook tường minh từ loop cho job success/start; `warn`/`err`/`skip` từ bus `log` levels.
- **UI server** cùng process Node: static `src/ui/public` + `GET /api/events` (SSE) + `POST /api/run/{start,pause,continue}` + `GET /api/run/state`.
- **Vertical slices:** (1) bus+logger → (2) stats → (3) run-control idle/start/pause → (4) UI shell+SSE → (5) wire controls+polish.

## Dependency graph

```
event-bus / logger
    ├── session-stats
    └── run-control (bot session refactor)
            └── web-ui (server + public UI)
```

## Task List

Index → chi tiết trong `tasks/todo.md`.

### Phase 1: Foundation
- [x] Task 1: event-bus + logger emit
- [x] Task 2: session-stats accumulator

### Checkpoint: Foundation
- [x] Unit tests pass

### Phase 2: Run control
- [x] Task 3: runController state machine
- [x] Task 4: refactor bot loop thành session startable/pausable; entry chỉ host

### Checkpoint: Headless control (API hoặc script)
- [x] Control API wired

### Phase 3: Web UI
- [x] Task 5: HTTP server + SSE + control routes
- [x] Task 6: Ops UI (status, counters, log feed+filter, buttons)

### Checkpoint: Complete E2E
- [ ] Manual run với Chrome/TTC (user)

## Risks and Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| Refactor `index.js` phá flow login/loop | High | Tách từng bước; giữ `waitForManualLogin` / shutdown SIGINT; manual smoke sau Task 4 |
| Parse log cho counters sai | Med | Hook tường minh success/start trong loop; level count chỉ cho warn/err/skip |
| SSE buffer / backpressure khi log dày | Low | Giới hạn buffer client; drop oldest nếu cần; server không block bot trên write fail |
| `start:bg` hành vi cũ | Med | V1: giữ script; document rằng control path chính là UI visible; không đổi ngầm |

## Open Questions

- Không còn blocker. (Mọi SPEC open questions đã chốt theo đề xuất khi Approve.)
