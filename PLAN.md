Kế Hoạch Xây Dựng Tool Tự Động Hóa Tương Tác Chéo (Node.js)

1. Tổng Quan Kiến Trúc & Công NghệHệ thống được thiết kế bằng Node.js sử dụng phương pháp tự động hóa trình duyệt cấp thấp kết hợp các kỹ thuật chống phát hiện bot (Anti-Detection).Thành phầnCông nghệ / Thư việnMục đích sử dụngRuntimeNode.js (v18+)Môi trường thực thi codeBrowser Corepuppeteer-extraĐiều khiển trình duyệt Chrome/EdgeBypass Bot Detectorpuppeteer-extra-plugin-stealthXóa bỏ các dấu vết bot (navigator.webdriver, headless flags)Mô phỏng chuộtghost-cursorTạo quỹ đạo di chuyển chuột đường cong Bezier ngẫu nhiênQuản lý SessionPersistent Chrome ProfileTái sử dụng Cookie và LocalStorage từ trình duyệt thật

2. Cấu Trúc File Dự Án (Project Structure)
   Plaintext
   ttc-automation-bot/
   ├── src/
   │ ├── config.js # Lưu thông số delay, đường dẫn Chrome Profile, XPath selectors
   │ ├── browser.js # Khởi tạo Puppeteer với Stealth plugin & Ghost Cursor
   │ ├── utils/
   │ │ └── humanizer.js # Hàm tính toán delay ngẫu nhiên, mô phỏng cuộn trang
   │ ├── services/
   │ │ ├── ttcService.js # Xử lý giao diện Tương Tác Chéo (lấy nhiệm vụ, nhận xu)
   │ │ └── socialService.js # Xử lý giao diện Mạng xã hội (Like/Follow/Watch)
   │ └── index.js # Luồng điều khiển chính (Main Loop & Error Recovery)
   ├── package.json
   └── PLAN.md

3. Quy Trình Hoạt Động (Workflow Logic)Khởi tạo (Initialization):Mở trình duyệt Chrome với userDataDir trỏ đến Profile thật đã đăng nhập sẵn tài khoản.Kích hoạt stealth plugin và nạp cấu hình ghost-cursor.Vòng lặp Nhiệm vụ (Task Loop):Truy cập trang Tương Tác Chéo ([https://tuongtaccheo.com/](https://tuongtaccheo.com/)...).Tìm nút "Làm nhiệm vụ" bằng XPath/CSS Selector hợp lệ.Di chuyển con trỏ chuột tự nhiên đến nút bấm và kích hoạt sự kiện Click.Xử lý Chuyển Tab (Tab Switch & Execution):Lắng nghe sự kiện mở tab mới từ browserContext.Chuyển quyền điều khiển (switch context) sang tab mạng xã hội vừa mở.Chờ trang tải hoàn toàn ($5 - 8$ giây).Cuộn ngẫu nhiên ($100 - 300px$) để mô phỏng đọc nội dung.Tìm và click nút Like / Follow / Sub.Chờ $2 - 3$ giây rồi đóng tab mạng xã hội.Xác nhận Xu (Claim Rewards):Quay lại tab Tương Tác Chéo.Tạm dừng ngẫu nhiên từ $12 - 20$ giây (Gaussian delay).Click nút "Nhận xu".Lặp lại quy trình.4. Kỹ Thuật Anti-Detection Chi TiếtGaussian Random Delay: Tuyệt đối không dùng thời gian chờ cố định. Mọi thao tác chờ phải dùng số ngẫu nhiên:$$Delay = Min + \text{Math.random}() \times (Max - Min)$$Bezier Mouse Movement: Mọi hành vi click đều phải đi qua ghost-cursor để giả lập gia tốc di chuyển tay người.Human Scroll: Tự động cuộn trang ngẫu nhiên trước khi thực hiện tương tác chính.Profile Persistence: Sử dụng dữ liệu trình duyệt thực tế giúp vượt qua bước xác thực tài khoản.5. Instructions Cho Cursor AICopy đoạn dưới đây vào Cursor Chat (Ctrl+L) hoặc Composer (Ctrl+I):PlaintextBạn là một chuyên gia lập trình Node.js và Automation. Hãy đọc file PLAN.md và tiến hành khởi tạo dự án theo các bước sau:

4. Tạo file package.json với các dependency: puppeteer-extra, puppeteer-extra-plugin-stealth, ghost-cursor.
5. Viết file src/config.js chứa thông số cấu hình (đường dẫn Chrome Profile, min/max delay).
6. Viết file src/utils/humanizer.js cung cấp hàm randomDelay(min, max), humanScroll(page), và tích hợp ghost-cursor.
7. Viết file src/browser.js khởi tạo Puppeteer Stealth chỉ định đến userDataDir.
8. Viết src/services/ttcService.js và src/services/socialService.js xử lý thao tác DOM tương ứng.
9. Viết src/index.js liên kết toàn bộ luồng, có try-catch để tự khôi phục nếu tab bị ngắt kết nối hoặc hết nhiệm vụ.
