# Spec: session-stats — V1

## Objective

Tính **tóm tắt phiên chạy hiện tại** để UI trả lời nhanh: bot đã làm bao nhiêu, thành công bao nhiêu, lỗi/cảnh báo bao nhiêu, xu/job thành công bao nhiêu — không bắt người dùng đọc hết feed log.

**User story:** Nhìn một hàng counters là biết phiên đang khỏe hay đang lỗi, và đã “cày” được bao nhiêu.

## Tech Stack

- Node.js ≥18
- Phụ thuộc `event-bus` (subscribe `log` và/hoặc nhận cập nhật tường minh từ `run-control` / bot loop)

## Commands

```
Smoke: node --test test/session-stats.test.js
```

## Project Structure

```
src/stats/sessionStats.js    → accumulator + snapshot()
test/session-stats.test.js
spec/SPEC-session-stats.md
```

## Code Style

```js
function createSessionStats(bus) {
  const stats = {
    jobsStarted: 0,
    jobsSucceeded: 0,
    jobsSkipped: 0,
    errors: 0,
    warnings: 0,
    xuEarned: 0, // proxy: số job thành công đã claim trong phiên (cùng nghĩa sessionTotal hiện tại)
    startedAt: null,
    updatedAt: null,
  };

  function snapshot() {
    return { ...stats };
  }

  function reset() {
    // gọi khi Start phiên mới
  }

  return { snapshot, reset };
}
```

### Quy ước đếm (V1)

| Counter | Nguồn |
|---|---|
| `jobsStarted` | Mỗi lần bắt đầu mở/làm một nhiệm vụ (log wait/task kiểu `Job #N` / TDCV #N) hoặc hook tường minh trong loop |
| `jobsSucceeded` | Job `log.ok` hoàn thành + claim (tương đương tăng `successCount` / `sessionTotal` hiện tại) |
| `jobsSkipped` | `log.skip` |
| `errors` | `log.err` |
| `warnings` | `log.warn` |
| `xuEarned` | Bằng số job thành công đã nhận xu trong phiên (= `sessionTotal` semantics hiện tại). **Không** scrape số dư ví TTC |

Ưu tiên **hook tường minh** từ bot loop khi parse log mong manh; log-level counting là fallback cho warn/err/skip.

Mỗi lần đổi số liệu: `bus.emit('stats', snapshot())`.

Reset counters khi `run-control` Start phiên mới.

## Testing Strategy

- Unit: reset → simulate events → snapshot đúng
- Unit: warn/err tăng đúng; Start lại về 0
- Không phụ thuộc Puppeteer

## Boundaries

- **Always:** Snapshot thuần số; emit sau mỗi cập nhật có ý nghĩa; reset theo phiên Start
- **Ask first:** Đổi nghĩa `xuEarned` thành số dư ví TTC; persist stats ra disk
- **Never:** Bịa số xu khi không có tín hiệu thành công từ bot

## Success Criteria

- [ ] Có `snapshot()` với đủ field ở bảng trên
- [ ] Start phiên mới → counters = 0
- [ ] UI có thể subscribe `stats` và cập nhật không cần đọc lại toàn bộ log
- [ ] `xuEarned` khớp semantics `sessionTotal` hiện tại sau cùng một kịch bản chạy (manual hoặc test với hook)

## Out of Scope (Deferred)

- Lịch sử nhiều phiên / biểu đồ theo ngày — V2
- Scrape số dư xu realtime từ TTC DOM — V2
- Breakdown theo loại nhiệm vụ (`follow_subcheo`, …) — V2

## Open Questions

1. TDCV batch claim (`#nhanall`): `xuEarned` tăng theo từng follow thành công hay theo lần claim all? → Đề xuất V1: tăng theo **từng follow/job thành công** (giống `sessionTotal` cộng `successCount`), không đợi parse text xu từ site.
