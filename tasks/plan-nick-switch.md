# Implementation Plan: Nick switch (TTC + FB Page)

Source spec: `spec/SPEC-nick-switch.md` (approved)

## Overview

Khi bot `paused`, ops bấm một nick trên Ops UI → `POST /api/nicks/select` → session đặt nick trên TTC `/cauhinh/facebook.php` và chuyển sang Trang FB cùng ID → emit `nicks` với `activeId` mới → user Continue chạy tiếp. V1 không đổi account FB, không đổi nick lúc `running`.

## Decisions locked at plan time (spec open questions)

1. **Verify Page:** ưu tiên khớp Page ID trong UI switcher / URL / “acting as”; fallback tên; manual E2E vẫn là gate cuối.
2. **TTC “đặt nick chạy”:** probe DOM thật khi implement (hàng chứa UID → control chọn/cấu hình gần đó); không hard-code một selector duy nhất nếu layout có vài biến thể.
3. **Continue lúc switching:** disable Continue + disable chọn nick khác đến khi request xong (ok hoặc fail).
4. **`activeId`:** sau select thành công gán = `id` đã chọn (không phụ thuộc `c_user`); refresh list vẫn chạy nhưng không ghi đè `activeId` bằng `c_user` nếu vừa set Page.
5. **Plan files:** ghi vào `tasks/plan-nick-switch.md` + `tasks/todo-nick-switch.md` — không đụng `tasks/plan.md` / `todo.md` V1.

## Architecture Decisions

- **Orchestration trong `botSession`:** `selectNick(id)` chỉ chạy khi `controller.getState() === 'paused'` và browser sống; tuần tự TTC → FB Page → cập nhật snapshot → `bus.emit('nicks')`.
- **Tách helpers trong `nickService` (hoặc file cạnh nếu >1 trách nhiệm rõ):** `selectNickOnTtc(browser, id)` + `switchFacebookPage(browser, pageId, { name? })` — dễ unit/mock hơn nhét hết vào session.
- **Busy flag session-local** (`nickSwitching`): không thêm run-state mới; UI dựa response in-flight + optional `switching` trên snapshot/log.
- **API:** `POST /api/nicks/select` mirror pattern `refreshNicks` inject từ `index`/`botSession`.
- **UI:** nick không active thành `<button>` khi `paused` && !switching; active giữ highlight hiện tại.

## Dependency graph

```
gate + selectNick API stub (paused-only)
    │
    ├── selectNickOnTtc (DOM TTC)
    │
    └── switchFacebookPage (DOM FB)
            │
            └── botSession orchestration + activeId
                    │
                    └── Ops UI click-to-select
```

## Task List

Index → chi tiết trong `tasks/todo-nick-switch.md`.

### Phase 1: Gate + API surface
- Task 1: paused-only `selectNick` + `POST /api/nicks/select` (stub/orchestration shell)

### Checkpoint: Gate
- Reject đúng khi không paused; 200 path gọi được session method

### Phase 2: Browser actions
- Task 2: TTC select nick by id
- Task 3: FB Page switch by page id

### Checkpoint: Browser actions
- Manual hoặc log-level verify từng bước trên profile thật

### Phase 3: Wire + UI
- Task 4: Orchestrate TTC→FB→activeId emit
- Task 5: UI selectable nicks khi paused

### Checkpoint: Complete
- E2E: Pause → chọn nick → highlight/Page đúng → Continue

## Risks and Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| Layout TTC đổi / không rõ nút “chọn” | High | Probe + heuristic theo hàng UID; Ask first nếu phải đổi lớn |
| FB Page switcher UI đa dạng (mới/cũ) | High | Nhiều đường (switcher menu, `/pages`, URL); verify ID; fail rõ |
| `c_user` vẫn bị dùng làm activeId sau refresh | Med | Đổi semantics `loadConfiguredNicks` / snapshot: ưu tiên selected Page id |
| Double-click select chồng nhau | Med | Busy flag; reject 409 khi đang switching |

## Open Questions

- Không còn blocker cho plan; selector cụ thể resolve khi implement Task 2–3 trên Chrome profile thật.
