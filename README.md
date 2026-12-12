# Weekly Hours

App quản lý thời gian (KPI giờ theo tuần) và thu chi cá nhân/kinh doanh. Chạy trên GitHub Pages, dữ liệu đồng bộ qua Firebase.

## Cài đặt lần đầu

1. **Bật GitHub Pages**: Settings → Pages → Source: *Deploy from a branch* → Branch `main`, thư mục `/ (root)` → Save.
2. **Tạo Firebase** (miễn phí):
   - Vào console.firebase.google.com → Add project (tắt Google Analytics cũng được).
   - Build → **Authentication** → Get started → bật **Google**.
   - Authentication → Settings → **Authorized domains** → thêm `windent.github.io`.
   - Build → **Firestore Database** → Create database (Production mode).
   - Firestore → **Rules** → dán nội dung file `firestore.rules` → Publish.
   - Project settings → Your apps → **Web (</>)** → đăng ký app → copy đoạn `firebaseConfig`.
3. Mở file `config.js`, thay `null` bằng đoạn config vừa copy.

Chưa cài Firebase thì app vẫn chạy nhưng chỉ lưu trên trình duyệt đang dùng.

## Xuất thu chi sang bảng tính

Tab **Tài chính → Giao dịch → Xuất sang bảng sổ thu chi**: copy hoặc tải CSV theo tháng/năm, cột đúng thứ tự tab "Kalmo thu chi".

## Tool edit video aff (`/editor/`)

Mở `https://windent.github.io/weekly-hours/editor/`. Chạy hoàn toàn trên trình duyệt (cả iPhone): tách lời video đối thủ (ElevenLabs hoặc dán tay) → giữ nguyên hoặc viết lại lời (Claude hoặc copy prompt dán vào chat) → giọng đọc (tự thu âm / ElevenLabs / không lời) → ghép clip tự quay theo từng câu → nhạc nền, phụ đề → xuất video dọc 9:16. API key chỉ lưu trong trình duyệt, không nằm trong repo. Không đụng tới app Weekly Hours.
