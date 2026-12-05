# Hướng dẫn Deploy PreCare Free lên AWS EC2 + Tên miền HTTPS

Tài liệu này hướng dẫn từng bước triển khai toàn bộ hệ thống **PreCare** (`web_doctor`, `backend`, `analysis_service`, `celery_worker`, `db`, `redis`, `minio`, `caddy`) lên **AWS EC2** với chi phí **0đ** phục vụ demo và bảo vệ đồ án/NCKH.

---

## Bước 1: Thiết lập cảnh báo chi phí AWS (Bắt buộc)
1. Đăng nhập **AWS Console** $\rightarrow$ vào **Billing and Cost Management** $\rightarrow$ **Budgets** $\rightarrow$ **Create budget**.
2. Chọn **Zero spend budget** (cảnh báo ngay khi chi tiêu vượt `$0.01`) hoặc **Monthly cost budget** ở mức `$1.00`, nhập email nhận cảnh báo.
3. **Lưu ý chính sách AWS Free Tier:**
   - Tài khoản tạo **từ 15/07/2025 trở đi**: có `$100–$200` credit (dùng trong 6 tháng, chọn **Free Plan**). Có thể chọn `t3.medium` (4GB RAM) hoặc `t3.small` (2GB RAM) và trừ vào credit.
   - Tài khoản tạo **trước 15/07/2025**: chỉ miễn phí `t2.micro` / `t3.micro` (1GB RAM). Bắt buộc tạo Swap 4GB ở Bước 3 và theo dõi RAM khi chạy `celery_worker` (PaddleOCR).
   - Tuyệt đối giữ **EBS Volume $\le 30\text{ GB}$**, không tạo **NAT Gateway**, không để **Elastic IP** trống không gắn vào EC2.

---

## Bước 2: Khởi tạo EC2 Instance
1. Vào **EC2** $\rightarrow$ **Launch instance**:
   - **Name:** `precare-demo`
   - **AMI:** `Ubuntu Server 24.04 LTS (HVM)`
   - **Instance type:** `t3.medium` (khuyên dùng nếu có AWS Credit) hoặc `t3.small` / `t3.micro`
   - **Key pair:** Tạo mới hoặc chọn key `.pem` sẵn có (lưu file `.pem` cẩn thận).
   - **Network settings (Security Group):** Cho phép:
     - `SSH (22)` từ `My IP` (hoặc `0.0.0.0/0` nếu dùng GitHub Actions CD).
     - `HTTP (80)` từ `0.0.0.0/0` (Caddy dùng để xác thực Let's Encrypt và redirect sang HTTPS).
     - `HTTPS (443)` từ `0.0.0.0/0`.
   - **Configure storage:** `30 GiB` loại `gp3`.
2. Nhấn **Launch instance** và ghi lại **Public IPv4 address** của EC2.

---

## Bước 3: Cài Docker & Tạo Swap 4GB trên EC2
SSH vào EC2:
```bash
ssh -i precare-key.pem ubuntu@<EC2_PUBLIC_IP>
```

Chạy các lệnh sau để tạo Swap 4GB (chống tràn RAM khi chạy PaddleOCR) và cài Docker Engine + Docker Compose:
```bash
# 1. Tạo Swap 4GB
sudo fallocate -l 4G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# 2. Cài Docker Engine & Docker Compose plugin
sudo apt-get update
sudo apt-get install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker ubuntu
newgrp docker
```

---

## Bước 4: Đăng ký Tên miền Miễn phí (0đ) & Trỏ DNS

### Cách A: Tên miền chuyên nghiệp từ GitHub Student Developer Pack (Khuyên dùng)
1. Truy cập [GitHub Education](https://education.github.com/pack) và xác minh email/thẻ sinh viên.
2. Nhận miễn phí 1 năm tên miền `.me` (qua **Namecheap**) hoặc `.dev` / `.app` / `.live` (qua **Name.com**).
3. Thêm domain vào **Cloudflare** (gói Free), trỏ Nameserver về Cloudflare và tạo **2 bản ghi A** (tắt biểu tượng đám mây cam $\rightarrow$ **DNS only** để Caddy tự cấp SSL trực tiếp):
   - Type `A` | Name `@` | IPv4 `<EC2_PUBLIC_IP>`
   - Type `A` | Name `storage` | IPv4 `<EC2_PUBLIC_IP>`

### Cách B: DuckDNS (Miễn phí vĩnh viễn, không cần xác minh SV)
1. Đăng nhập [duckdns.org](https://www.duckdns.org) bằng GitHub/Google.
2. Tạo subdomain (ví dụ `precare-demo`) và nhập `<EC2_PUBLIC_IP>` vào ô IP.
3. DuckDNS tự động trỏ cả `precare-demo.duckdns.org` và `storage.precare-demo.duckdns.org` về IP của bạn.

---

## Bước 5: Deploy PreCare trên EC2
Trên EC2, clone repository và cấu hình `.env`:
```bash
cd ~
git clone <URL_REPO_CUA_BAN> precare
cd precare
cp .env.prod.example .env
```

Chỉnh sửa `.env` (`nano .env`) và điền:
- `DOMAIN=precare-demo.duckdns.org` (hoặc domain `.me`/`.dev` của bạn)
- `ACME_EMAIL=email-cua-ban@gmail.com`
- `JWT_SECRET_KEY` (tạo bằng lệnh `openssl rand -hex 32`)
- `POSTGRES_PASSWORD` và `MINIO_ROOT_PASSWORD` mạnh.

Khởi chạy toàn bộ hệ thống:
```bash
docker compose -f docker-compose.prod.yml up -d --build
```

Theo dõi quá trình build & cấp SSL của Caddy:
```bash
docker compose -f docker-compose.prod.yml logs -f caddy backend
```

---

## Bước 6: Kích hoạt CI/CD Tự động với GitHub Actions
Workflow [.github/workflows/cd-aws.yml](../.github/workflows/cd-aws.yml) đã được cấu hình sẵn. Trên GitHub Repository, vào **Settings $\rightarrow$ Secrets and variables $\rightarrow$ Actions $\rightarrow$ New repository secret** và thêm:
- `EC2_HOST`: `<EC2_PUBLIC_IP>`
- `EC2_USER`: `ubuntu`
- `EC2_SSH_KEY`: Toàn bộ nội dung file `.pem` của EC2.

Từ đây, mỗi lần push lên nhánh `main` (hoặc bấm **Run workflow** trên tab Actions), GitHub Actions sẽ tự động SSH vào EC2, pull code mới và rebuild container.

---

## Bước 7: Checklist Kiểm tra Trước Buổi Bảo vệ
- [ ] Truy cập `https://<DOMAIN>` $\rightarrow$ Hiển thị Web Doctor Dashboard với ổ khóa **HTTPS xanh**.
- [ ] Truy cập `https://<DOMAIN>/api/v1/health` (hoặc `/api/docs` nếu bật) $\rightarrow$ Trả về HTTP 200.
- [ ] Đăng nhập bác sĩ, tạo/xem hồ sơ thai phụ, thử upload 1 ảnh siêu âm để kiểm tra `celery_worker` OCR và link ảnh MinIO pre-signed URL qua `https://storage.<DOMAIN>`.
- [ ] (Tiết kiệm credit ngoài giờ demo): Có thể **Stop** EC2 instance trên AWS Console khi chưa demo, và **Start** lại trước buổi bảo vệ ~5 phút (nhớ cập nhật lại IP mới vào DNS nếu không dùng Elastic IP).
