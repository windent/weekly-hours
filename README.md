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

## Dịch video Trung → Việt (`/editor/`)

Mở `https://windent.github.io/weekly-hours/editor/` bằng Chrome/Edge trên máy tính. Chạy hoàn toàn trên trình duyệt:
chọn video MP4 → Gemini nghe tiếng Trung & dịch sang tiếng Việt (chia đoạn ~4 phút, cắt ở chỗ im lặng) → sửa lời, chỉnh thời gian →
kéo chọn vùng chữ Trung để che (làm mờ / nền màu) → chữ Việt đè lên vùng che, khớp thời gian SRT → xuất MP4 (không lời hoặc giữ tiếng gốc)
+ tải file SRT để lồng giọng "Cô gái hoạt ngôn" trong CapCut. Gemini API key và bản dịch chỉ lưu trong trình duyệt.
