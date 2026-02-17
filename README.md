# 🎬 YouTube Auto Order Bot - Railway Edition

Hệ thống tự động đặt hàng cho video YouTube mới theo lịch, chạy 24/7 trên **Railway.app** (miễn phí $5/tháng).

---

## ✨ Tính năng

- ✅ **Chạy 24/7 trên cloud** - không cần mở máy tính
- ✅ **MySQL bền vững** - data không bao giờ bị mất
- ✅ **Deploy tự động** - push GitHub = auto deploy
- ✅ **Đăng nhập bảo mật** - username/password
- ✅ **Quản lý nhiều kênh** độc lập
- ✅ **Lên lịch linh hoạt** - theo giờ cố định hoặc liên tục
- ✅ **Tự động phát hiện** video mới qua RSS
- ✅ **Phân biệt livestream** - với YouTube API (tùy chọn)
- ✅ **Đặt hàng tự động** qua TUTMXH API
- ✅ **Logs real-time** - theo dõi hoạt động
- ✅ **Lưu lịch sử vĩnh viễn** - tất cả video đã xử lý

---

## 🚀 HƯỚNG DẪN DEPLOY LÊN RAILWAY (5 PHÚT)

### **Bước 1: Chuẩn bị GitHub**

1. **Fork hoặc tạo repo mới**
   ```bash
   git clone https://github.com/YOUR_USERNAME/youtube-auto-order-railway.git
   cd youtube-auto-order-railway
   
   # Hoặc nếu đã có folder:
   cd youtube-auto-order-railway
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/youtube-auto-order-railway.git
   git push -u origin main
   ```

---

### **Bước 2: Tạo tài khoản Railway**

1. Truy cập: **https://railway.app**
2. Click **"Login"** → chọn **"Login with GitHub"**
3. Cho phép Railway truy cập GitHub repositories

---

### **Bước 3: Deploy app lên Railway**

#### 3.1. Tạo Project mới

1. Vào Dashboard Railway → Click **"New Project"**
2. Chọn **"Deploy from GitHub repo"**
3. Chọn repository `youtube-auto-order-railway`
4. Railway sẽ **tự động detect Node.js** và bắt đầu build!

#### 3.2. Thêm MySQL Database

1. Trong cùng project, click **"+ New"** → **"Database"** → **"Add MySQL"**
2. Railway sẽ tự động:
   - Tạo MySQL database
   - Tạo biến `DATABASE_URL`
   - Inject vào app của bạn

#### 3.3. Thêm Environment Variables

1. Click vào **Node.js service** → tab **"Variables"**
2. Thêm các biến sau:

```bash
NODE_ENV=production
ADMIN_USERNAME=admin
ADMIN_PASSWORD=ThayDoiMatKhauManh123!
SESSION_SECRET=chuoiRandomDai1234567890abcdef
```

**⚠️ QUAN TRỌNG:**
- Đổi `ADMIN_PASSWORD` thành mật khẩu mạnh của bạn!
- Đổi `SESSION_SECRET` thành chuỗi random bất kỳ (20+ ký tự)
- `TUTMXH_API_KEY` và `YOUTUBE_API_KEY` để trống, điền sau trên dashboard

#### 3.4. Deploy!

Railway sẽ tự động build và deploy. Sau 1-2 phút bạn sẽ có URL dạng:

```
https://youtube-auto-order-railway-production.up.railway.app
```

Click vào **"Deployments"** để xem progress và logs!

---

### **Bước 4: Truy cập và cấu hình**

1. **Truy cập URL** Railway cung cấp
2. **Đăng nhập** bằng username/password đã cấu hình
3. **Cấu hình API Key**:
   - Lấy API Key từ: https://tutmxh.com/
   - Dán vào ô "API Key"
   - Click "💾 Lưu & Tải dịch vụ"
4. **Thêm kênh**:
   - Click "➕ Thêm kênh mới"
   - Điền thông tin kênh
   - Chọn dịch vụ & số lượng
   - Click "✅ Thêm kênh"
5. **Bật kênh**:
   - Click "▶️ Chạy" ở kênh muốn bật
   - Hoặc "▶️ Chạy tất cả"

---

## 🎯 TÍNH NĂNG NÂNG CAO

### Phân biệt Video thường vs Livestream

Để bot tự động phân biệt video thường và livestream, bạn cần cấu hình **YouTube Data API v3**:

#### Lấy YouTube API Key:

1. Vào: https://console.cloud.google.com/
2. Tạo project mới hoặc chọn project có sẵn
3. **Enable API**:
   - APIs & Services → Library
   - Tìm "YouTube Data API v3"
   - Click "Enable"
4. **Tạo API Key**:
   - APIs & Services → Credentials
   - Create Credentials → API Key
   - Copy API Key
5. **Thêm vào Railway**:
   - Railway → Service → Variables
   - Add variable: `YOUTUBE_API_KEY=AIzaSy...`

**Hạn mức miễn phí:** 10,000 units/ngày (mỗi lần check = 1 unit)

**Lưu ý:** Không có YouTube API Key thì bot vẫn hoạt động bình thường, nhưng không phân biệt được video thường vs livestream.

---

## 📊 QUẢN LÝ & THEO DÕI

### Xem Logs trực tiếp

Railway cung cấp 2 cách xem logs:

**1. Trên Dashboard web:**
- Phần "Nhật ký hoạt động" tự động refresh mỗi 15 giây

**2. Trên Railway Console:**
- Railway → Service → Deployments → View Logs
- Real-time logs từ server

### Lịch sử video đã xử lý

- Click "📋" ở mỗi kênh để xem lịch sử
- Hiển thị tất cả video đã xử lý + đơn hàng đã tạo

### Stats theo dõi

Dashboard hiển thị:
- Tổng số kênh
- Số kênh đang chạy
- Số dư TUTMXH
- Số dịch vụ đã tải
- Stats từng kênh (số video, số đơn)

---

## 🔧 CẬP NHẬT CODE

Khi bạn sửa code và muốn cập nhật:

```bash
git add .
git commit -m "Update features"
git push
```

Railway sẽ **TỰ ĐỘNG** detect và deploy lại!

---

## 💡 MẸO & LƯU Ý

### Railway Free Tier

- ✅ **$5 credit/tháng** miễn phí (đủ chạy app nhỏ như này)
- ✅ **500 GB Bandwidth**
- ✅ **MySQL 1GB storage** (đủ cho hàng ngàn video)
- ✅ **Không ngủ** như Render free tier
- ✅ **Auto deploy** khi push GitHub

### Bảo mật

- ⚠️ **LUÔN đổi** `ADMIN_PASSWORD` và `SESSION_SECRET`
- ⚠️ **KHÔNG share** password hoặc API key
- ✅ Dùng password mạnh (12+ ký tự, chữ hoa, chữ thường, số, ký tự đặc biệt)

### Lịch chạy

**Chế độ liên tục** (để trống):
- Bot check video mới mỗi 5 phút
- Phù hợp khi muốn phát hiện nhanh nhất

**Chế độ theo lịch** (VD: `17:00,17:01,18:00`):
- Bot chỉ check vào đúng các giờ đã đặt (múi giờ VN - GMT+7)
- Phù hợp khi biết chính xác giờ đăng video

### Backup dữ liệu

Railway MySQL data tự động backup, nhưng để an toàn:

1. Vào Railway → MySQL service → Connect
2. Dùng tool như **MySQL Workbench** hoặc **phpMyAdmin** để export
3. Hoặc dùng Railway CLI:
   ```bash
   railway connect mysql
   mysqldump -u root -p database_name > backup.sql
   ```

---

## 🐛 TROUBLESHOOTING

### Lỗi: "Application failed to start"

**Nguyên nhân:** Thiếu environment variables

**Giải pháp:**
1. Railway → Service → Variables
2. Kiểm tra đã có:
   - `ADMIN_USERNAME`
   - `ADMIN_PASSWORD`
   - `SESSION_SECRET`
   - `NODE_ENV=production`
3. Redeploy

### Lỗi: "Cannot connect to database"

**Nguyên nhân:** MySQL chưa được link vào app

**Giải pháp:**
1. Railway → MySQL service → kiểm tra đang chạy
2. Railway → Node.js service → Settings → Link MySQL
3. Redeploy

### Không đặt được đơn

**Nguyên nhân:** API Key sai hoặc hết tiền

**Giải pháp:**
1. Kiểm tra API Key trên dashboard
2. Kiểm tra số dư TUTMXH
3. Xem logs để biết lỗi cụ thể

### App không phát hiện video mới

**Kiểm tra:**
- Kênh đã được bật chưa? (màu xanh = đang chạy)
- Channel ID có đúng không?
- Xem logs để biết bot đang làm gì

---

## 📞 HỖ TRỢ

Nếu gặp vấn đề:
1. Kiểm tra logs trên Railway Console
2. Kiểm tra logs trong app (phần "Nhật ký hoạt động")
3. Xem lại từng bước trong README

---

## 📄 LICENSE

MIT License - Tự do sử dụng và chỉnh sửa.

---

## 🎉 HOÀN THÀNH!

Giờ bạn đã có một hệ thống tự động mua view/like/sub cho YouTube chạy 24/7 trên cloud, hoàn toàn miễn phí!

**Tính năng nổi bật:**
- ✅ Data bền vững (MySQL)
- ✅ Không giới hạn thời gian (không như Render 90 ngày)
- ✅ Deploy tự động qua GitHub
- ✅ UI đẹp, dễ dùng
- ✅ Logs chi tiết

**Chúc bạn thành công!** 🚀
