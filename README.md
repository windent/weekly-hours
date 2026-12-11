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
