/**
 * Pure gate for POST /api/nicks/select — no browser I/O.
 * @param {{ runState: string, hasBrowser: boolean, switching: boolean, id: unknown }} input
 * @returns {{ ok: true, id: string } | { ok: false, status: number, error: string }}
 */
function validateNickSelectRequest({ runState, hasBrowser, switching, id }) {
  const nickId = String(id ?? '').trim();
  if (!nickId) {
    return { ok: false, status: 400, error: 'Thiếu id nick' };
  }
  if (switching) {
    return { ok: false, status: 409, error: 'Đang đổi nick — đợi xong rồi chọn lại' };
  }
  if (runState !== 'paused') {
    return {
      ok: false,
      status: 409,
      error: `Chỉ chọn nick khi paused (hiện: ${runState || 'unknown'})`,
    };
  }
  if (!hasBrowser) {
    return { ok: false, status: 409, error: 'Browser chưa sẵn sàng — Start bot trước' };
  }
  return { ok: true, id: nickId };
}

module.exports = { validateNickSelectRequest };
