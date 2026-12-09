# Spec: web-ui — V1

## Objective

Phục vụ một **trang web local** trong repo: feed log realtime (màu + lọc), counters phiên, và nút **Start / Pause / Continue** — thay Terminal làm mặt theo dõi/điều khiển chính.

**User story:** `npm start` → mở `http://localhost:<port>` → Start → thấy Chrome + trên UI thấy log/counters; Pause/Continue khi cần mà không kill Terminal.

## Tech Stack

- Node.js `http` (hoặc dependency tối thiểu đã được approve) phục vụ static + realtime
- Frontend V1: HTML/CSS/JS thuần trong repo (không React/Next trừ khi ask first)
- Realtime: **SSE ưu tiên** (đơn giản, one-way log/stats/run); control qua `POST` JSON
- Design direction (ui-ux-pro-max + frontend-ui-engineering):
  - **Ops console dày**, không marketing landing
  - Palette: nền `#0F172A`, chữ `#F8FAFC`, muted `#94A3B8`, accent Start `#22C55E`, lỗi `#EF4444`, cảnh báo ấm (amber)
  - Font: **Fira Sans** (UI) + **Fira Code** (log lines)
  - **Tránh:** glassmorphism, purple gradient, card grid vô nghĩa, emoji làm icon chrome (dùng SVG/Lucide hoặc CSS badge theo level)

## Commands

```
Start host: npm start
Open UI:    http://localhost:3847   # port mặc định đề xuất; đổi được bằng env TTC_UI_PORT
```

## Project Structure

```
src/ui/server.js             → HTTP static + SSE + control routes
src/ui/public/index.html
src/ui/public/styles.css
src/ui/public/app.js
spec/SPEC-web-ui.md
```

## Code Style

Control API mỏng, rõ:

```http
POST /api/run/start
POST /api/run/pause
POST /api/run/continue
GET  /api/run/state
GET  /api/events      → text/event-stream (log | stats | run)
```

UI:

- Một màn hình: **status + controls** → **counters** → **log feed** (filter chips: All / ok / warn / err / …)
- Log auto-scroll khi đang ở đáy; tạm dừng auto-scroll nếu user kéo lên
- Nút disabled theo state (`idle` → chỉ Start; `running` → Pause; `pausing` → Pause disabled + label “Đang hoàn thành job…”; `paused` → Continue)
- Keyboard: nút là `<button>`; focus ring rõ; `prefers-reduced-motion` tắt transition không cần thiết
- Responsive: dùng được từ ~768px trở lên là ưu tiên (ops trên desktop); mobile không phá layout

## Testing Strategy

- Manual checklist (project chưa có e2e):
  - Host lên, mở UI, Start, thấy log stream
  - Filter err chỉ còn lỗi
  - Pause → state pausing → paused; Continue
- Optional: unit parse SSE message shape phía server helper

## Boundaries

- **Always:** Serve từ cùng process `npm start`; không yêu cầu build step phức tạp; a11y cơ bản (label nút, contrast)
- **Ask first:** Thêm React/Vite; đổi port mặc định; auth cho UI; mở browser tự động tới UI
- **Never:** Form login TTC/FB trên web; expose UI ra mạng public mặc định (listen `127.0.0.1`)

## Success Criteria

- [ ] `npm start` in URL local; lắng nghe `127.0.0.1`
- [ ] Mở UI thấy trạng thái idle + nút Start
- [ ] Start → bot chạy; feed nhận log realtime; counters cập nhật
- [ ] Lọc theo level hoạt động
- [ ] Pause/Continue đúng semantics `run-control`
- [ ] Không cần đọc Terminal để biết lỗi/cảnh báo gần nhất và số job/xu phiên

## Out of Scope (Deferred)

- Cấu hình nick / loại nhiệm vụ trên UI — V2
- Lịch sử nhiều phiên / export log file — V2
- Electron / tray app — V2
- Dark/light toggle (V1 dark ops cố định) — V2 nếu cần

## Open Questions

1. Có tự mở tab UI khi `npm start` không? → Đề xuất: **không** (tránh tranh focus với Chrome bot); in URL rõ trên Terminal.
2. Port `3847` ổn? → Có thể đổi bằng `TTC_UI_PORT`.
