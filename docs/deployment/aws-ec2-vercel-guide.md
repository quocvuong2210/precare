# Hướng dẫn Deploy PreCare: Hybrid (Vercel + AWS EC2)

Tài liệu này hướng dẫn triển khai **PreCare** theo mô hình tối ưu hiệu năng và chi phí:
- **Frontend (`web_doctor/`):** Deploy lên **Vercel** (HTTPS, Global Edge CDN miễn phí, SPA routing qua `web_doctor/vercel.json`).
- **Backend, ML & OCR (`backend`, `analysis_service`, `celery_worker`, `db`, `redis`, `minio`, `caddy`):** Deploy lên **AWS EC2** (region `ap-southeast-1` - Singapore) bằng `docker-compose.prod.yml`.

---

## Phần 1: Khởi tạo AWS EC2 (`ap-southeast-1`)

1. Đăng nhập AWS Console $\rightarrow$ chọn region **Asia Pacific (Singapore) `ap-southeast-1`**.
2. Vào **EC2 $\rightarrow$ Launch instance**:
   - **OS:** Ubuntu Server 24.04 LTS (64-bit x86).
   - **Instance type:**
     - Khuyến nghị: **`t3.medium`** (2 vCPU, **4 GB RAM**) — chạy mượt `celery_worker` + PaddleOCR.
     - Tối thiểu cho demo: **`t3.small`** (2 vCPU, **2 GB RAM**) — *bắt buộc tạo thêm 4 GB Swap bên dưới*.
   - **Storage:** `30 GB` `gp3` (để đủ chỗ cho Docker image `paddlepaddle` và model cache OCR).
   - **Key pair:** Tạo hoặc chọn file `.pem` để SSH.
3. Cấu hình **Security Group (Inbound rules)**:
   - `22` (SSH): `My IP` (chỉ mở cho IP của bạn).
   - `80` (HTTP): `0.0.0.0/0` (Caddy dùng để cấp chứng chỉ SSL Let's Encrypt).
   - `443` (HTTPS): `0.0.0.0/0` (cổng API chính thức cho Vercel & Mobile).
   - **Lưu ý bảo mật:** Tuyệt đối **KHÔNG** mở các cổng `5432`, `5433`, `6379`, `8000`, `8001`, `9000`, `9001` ra Internet.

---

## Phần 2: Cài đặt Docker & Tạo Swap trên EC2

SSH vào EC2:
```bash
ssh -i /path/to/your-key.pem ubuntu@<EC2_PUBLIC_IP>
```

### 2.1. Tạo 4 GB Swap (Chống tràn RAM khi chạy PaddleOCR)
```bash
sudo fallocate -l 4G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h
```

### 2.2. Cài đặt Docker Engine & Docker Compose v2
```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
newgrp docker
docker compose version
```

---

## Phần 3: Trỏ Domain & Khởi chạy Backend trên EC2

### 3.1. Trỏ DNS để có HTTPS tự động
- **Nếu có tên miền riêng:** Tạo bản ghi `A` (ví dụ `api.precare.vn`) trỏ về `<EC2_PUBLIC_IP>`.
- **Nếu không có tên miền (demo/NCKH):** Dùng dịch vụ miễn phí `sslip.io` với dạng `<EC2_PUBLIC_IP>.sslip.io` (ví dụ `54.169.12.34.sslip.io` — tự động phân giải về đúng IP đó và Let's Encrypt cấp SSL được).

### 3.2. Clone mã nguồn & Cấu hình `.env`
```bash
git clone <URL_REPO_CUA_BAN> precare
cd precare
cp .env.prod.example .env
```

Tạo `JWT_SECRET_KEY` ngẫu nhiên:
```bash
openssl rand -hex 32
```

Mở file `.env` (`nano .env`) và cập nhật tối thiểu các biến sau:
- `API_DOMAIN=<domain-hoac-ip.sslip.io>`
- `POSTGRES_PASSWORD=<mat-khau-manh>`
- `JWT_SECRET_KEY=<chuoi-vua-tao>`
- `MINIO_ACCESS_KEY=<user-minio>`
- `MINIO_SECRET_KEY=<mat-khau-minio>`
- `CORS_ORIGINS=https://your-precare-app.vercel.app` *(sẽ cập nhật lại chính xác sau Bước 4)*

### 3.3. Build và chạy toàn bộ Backend Stack
```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps
```

Kiểm tra API HTTPS hoạt động:
```bash
curl -fsS https://<API_DOMAIN>/api/v1/health
```

---

## Phần 4: Deploy Frontend (`web_doctor/`) lên Vercel

1. Truy cập [vercel.com](https://vercel.com) $\rightarrow$ **Add New... $\rightarrow$ Project** $\rightarrow$ Import GitHub repository `precare`.
2. Cấu hình Build:
   - **Root Directory:** `web_doctor` *(quan trọng — chọn thư mục con `web_doctor`)*.
   - **Framework Preset:** `Vite`.
   - **Build Command:** `npm run build`.
   - **Output Directory:** `dist`.
3. Thêm **Environment Variables**:
   - Name: `VITE_API_URL`
   - Value: `https://<API_DOMAIN>/api/v1` *(bắt buộc dùng `https://`, không có dấu `/` ở cuối)*.
4. Nhấn **Deploy**. Sau khi xong, copy URL Vercel cấp (ví dụ `https://precare-doctor.vercel.app`).
5. Quay lại EC2, cập nhật `CORS_ORIGINS` trong `.env` khớp chính xác với URL Vercel vừa nhận, rồi restart `backend`:
   ```bash
   sed -i 's|^CORS_ORIGINS=.*|CORS_ORIGINS=https://precare-doctor.vercel.app|' .env
   docker compose -f docker-compose.prod.yml up -d backend
   ```

---

## Phần 5: Kiểm tra sau khi Deploy (Verification Checklist)

- [ ] Mở `https://<your-project>.vercel.app/login` và nhấn `F5` (Refresh) $\rightarrow$ trang vẫn load bình thường, không bị lỗi `404` (nhờ `web_doctor/vercel.json`).
- [ ] Đăng nhập thành công từ Vercel $\rightarrow$ kiểm tra Network tab không có lỗi CORS hoặc Mixed Content.
- [ ] Upload 1 ảnh/PDF siêu âm để kiểm tra `celery_worker` chạy OCR (`--concurrency=1`) và theo dõi RAM bằng:
  ```bash
  docker stats --no-stream
  ```
- **Mẹo tiết kiệm chi phí NCKH:** Khi không demo hoặc test, bạn có thể vào AWS Console $\rightarrow$ **Stop** EC2 instance (dữ liệu trên EBS vẫn còn nguyên). Nếu muốn IP không đổi mỗi lần bật lại, gắn thêm 1 **Elastic IP** cho instance.
