# Todo: Nick switch (TTC + FB Page)

Source: `tasks/plan-nick-switch.md` · Spec: `spec/SPEC-nick-switch.md`

## Task 1: Gate + POST /api/nicks/select shell

**Acceptance criteria:**
- [x] `POST /api/nicks/select` với `{ id }` khi không `paused` → 409 + message rõ
- [x] Khi `paused`, gọi được vào session method
- [x] Concurrent select bị chặn (busy / 409)

**Verification:**
- [x] Unit gate (`test/nick-select-gate.test.js`)
- [ ] Manual: gọi API khi idle/running → reject

## Task 2: selectNickOnTtc

**Acceptance criteria:**
- [x] Heuristic chọn nick theo `id` trên `/cauhinh/facebook.php`
- [x] id/layout fail → message rõ
- [x] Log từng bước

**Verification:**
- [x] Unit HTML helper
- [ ] Manual trên profile TTC thật

## Task 3: switchFacebookPage

**Acceptance criteria:**
- [x] Switcher / page URL / pages list + verify `i_user`
- [x] Fail rõ nếu không khớp
- [x] Không đụng credentials

**Verification:**
- [ ] Manual với ≥2 Page trên Chrome profile thật

## Task 4: Orchestrate selectNick end-to-end

**Acceptance criteria:**
- [x] API: TTC → FB Page → `activeId` + emit `nicks`
- [x] Fail giữa chừng → HTTP lỗi, không bịa `activeId`
- [x] `activeId` ưu tiên `i_user` / nick đã chọn (không chỉ `c_user`)

**Verification:**
- [ ] Manual Pause → select → log + highlight

## Task 5: Ops UI click-to-select

**Acceptance criteria:**
- [x] `paused` → bấm nick → `POST /api/nicks/select`
- [x] State khác → không chọn được
- [x] Đang switch → Continue disabled
- [x] Lỗi qua log feed

**Verification:**
- [ ] Manual E2E: Pause → chọn → Continue

## Checkpoint: Complete
- [ ] Success criteria SPEC — chờ E2E tay
- [x] Out of scope không bị lách trong code
- [x] `npm test` / `node --test test/*.test.js` pass
