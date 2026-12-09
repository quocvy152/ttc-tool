# Capability Map: TTC Local Ops UI

Status: approved  
Source intent: local ops UI for `ttc-automation-bot` (confirmed interview)

## Assumptions (approved)

1. `npm start` chỉ host UI local; bot không tự chạy cho đến khi bấm Start trên UI.
2. UI = trang web local phục vụ từ repo; realtime qua WebSocket hoặc SSE — chưa cần React/Next ở V1.
3. Terminal vẫn in log như hiện tại; UI nhận cùng sự kiện qua lớp event/logger mới.
4. Counters tính trong phiên chạy hiện tại; reset khi Start lại — chưa lưu lịch sử nhiều phiên.
5. Xu session lấy từ số liệu bot đã có / sự kiện thành công; chưa scrape số dư TTC realtime.
6. Login TTC + FB vẫn manual trên Chrome sau Start — UI không đụng credentials.

## Modules

| Module id | Responsibility | Depends on |
|---|---|---|
| `event-bus` | Chuẩn hóa sự kiện log/metrics từ bot → Terminal + UI | — |
| `run-control` | Start / Pause (xong job hiện tại) / Continue; vòng đời browser + loop | `event-bus` |
| `session-stats` | Đếm job chạy / thành công / lỗi / cảnh báo / xu trong phiên | `event-bus` |
| `web-ui` | Host local + feed log (màu/lọc) + counters + nút điều khiển | `event-bus`, `run-control`, `session-stats` |

## Build order

`event-bus` → `run-control` + `session-stats` → `web-ui`

## Spec index

- [SPEC-event-bus.md](./SPEC-event-bus.md)
- [SPEC-run-control.md](./SPEC-run-control.md)
- [SPEC-session-stats.md](./SPEC-session-stats.md)
- [SPEC-web-ui.md](./SPEC-web-ui.md)
