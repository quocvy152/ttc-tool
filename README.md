# TTC Facebook Bot

Bot Node.js làm nhiệm vụ **Facebook** trên [tuongtaccheo.com](https://tuongtaccheo.com/) bằng Puppeteer Stealth + ghost-cursor. Miễn phí, chạy local.

## Yêu cầu

- Node.js 18+
- Đã có tài khoản TTC và Facebook (đăng nhập thủ công trên profile bot)

## Cài đặt

```bash
cd ttc-tool
npm install
```

## Chạy (có cửa sổ — mặc định)

```bash
npm start
```

1. Cửa sổ Chromium mở với profile `./chrome-profile`.
2. Lần đầu: đăng nhập **TTC** + **Facebook**, rồi nhấn **Enter** trong terminal.
3. Bot lần lượt từng loại trong `facebookTaskTypes` (Follow → Like page → Like post…).
4. Hết loại này mới sang loại khác; 2 vòng liên tiếp không còn job thì dừng.
5. `Ctrl+C` để thoát.

Chạy nền (tuỳ chọn): `npm run start:bg`

## Cấu hình

Mở [`src/config.js`](src/config.js) — danh sách loại + selector đã điền sẵn các mục Facebook chính.

Bật/tắt loại bằng `enabled: true/false`. Share đang tắt vì chưa có selector ổn định.

## Lưu ý

- Đừng chạy 2 bot cùng lúc trên một `chrome-profile` (lỗi profile lock).
- Profile tại `chrome-profile/` (gitignore).
- Bot không tự nhập mật khẩu.
- Headless tiện hơn nhưng rủi ro detect có thể cao hơn một chút so với cửa sổ thật; nếu FB checkpoint nhiều, dùng tạm `npm run start:ui`.

## Cấu trúc

```
src/
  config.js
  browser.js
  index.js
  utils/humanizer.js
  utils/logger.js
  services/ttcService.js
  services/socialService.js
```
