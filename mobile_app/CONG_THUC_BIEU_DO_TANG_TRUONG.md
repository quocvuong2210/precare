# Tài Liệu Giải Trình & Phản Biện: Công Thức Biểu Đồ Tăng Trưởng Thai Nhi (`mobile_app`)

Tài liệu này viết hoàn toàn bằng **toán học thuần Việt dễ đọc** (không dùng ký hiệu LaTeX), tách rành mạch:
1. **Công thức toán học** (phía trên, giải thích rõ từng đại lượng).
2. **Đoạn code cài đặt thực tế** (ngay phía dưới, đối chiếu từng biến).
3. **Vị trí màn hình & Link file mã nguồn**.
4. **Link tài liệu khoa học mở đối chiếu** (**INTERGROWTH-21st**, **Hadlock**, **Cole & Green LMS**, **ISUOG**, **NIST**) và **cách giải thích dễ hiểu khi phản biện**.

---

## Phần A. Công thức nền tảng tính Vùng Tham Chiếu & Bách Phân Vị

### A.1. Công thức Cole LMS (tính các ngưỡng P3, P5, P10, P50, P90, P95, P97)

#### 1) Công thức toán học
Tại một ngày tuổi thai bất kỳ, bảng chuẩn có 3 tham số:
- **M**: Giá trị trung bình chuẩn (mức giữa P50).
- **S**: Hệ số tỏa rộng (độ dao động bình thường quanh mức M).
- **L**: Hệ số chỉnh độ lệch của đường cong.
- **Z**: Điểm chuẩn tắc tương ứng với từng đường phân vị:
  - Ngưỡng **P3** dùng Z = -1,8807936081512509
  - Ngưỡng **P5** dùng Z = -1,6448536269514722
  - Ngưỡng **P10** dùng Z = -1,2815515655446004
  - Ngưỡng **P50** (trung bình) dùng Z = 0
  - Ngưỡng **P90** dùng Z = +1,2815515655446004
  - Ngưỡng **P95** dùng Z = +1,6448536269514722
  - Ngưỡng **P97** dùng Z = +1,8807936081512509

**Công thức tính giá trị ngưỡng V từ (L, M, S, Z):**
```text
- Trường hợp 1: Nếu L = 0 (phân phối log-chuẩn):
  V = M × e^(S × Z)

- Trường hợp 2: Nếu L khác 0 (biến đổi Box-Cox):
  V = M × (1 + L × S × Z)^(1 / L)
  (điều kiện: 1 + L × S × Z > 0)
```

#### 2) Đoạn code trong dự án
*(Trong code: `l_value` hoặc `l_val` là L; `m_value` hoặc `m_val` là M; `s_value` hoặc `s_val` là S; `z` hoặc `z_score` là Z)*

- **Mobile App** (tính P5 và P95 để vẽ đường nét đứt và bảng so sánh):
```ts
const P95_Z = 1.6448536269514722;

function valueFromLms(point: GrowthReferencePoint, z: number) {
  const { l_value: l, m_value: m, s_value: s } = point;
  if (!Number.isFinite(l) || !Number.isFinite(m) || !Number.isFinite(s) || m <= 0 || s <= 0) return;
  if (Math.abs(l) < 1e-9) return m * Math.exp(s * z);
  const base = 1 + l * s * z;
  if (base > 0) return m * base ** (1 / l);
}

export function getGrowthPercentiles(point: GrowthReferencePoint) {
  const p5 = valueFromLms(point, -P95_Z);
  const p95 = valueFromLms(point, P95_Z);
  if (
    p5 === undefined || p95 === undefined ||
    !Number.isFinite(p5) || !Number.isFinite(p95) ||
    p5 <= 0 || p5 > point.p10 || p95 < point.p90 ||
    !Number.isFinite(point.p50) || point.p50 < point.p10 || point.p50 > point.p90
  ) return;
  return { p5, p50: point.p50, p95 };
}
```
- **Backend** (tính P3, P10, P50, P90, P97 để lưu vào cơ sở dữ liệu):
```python
def compute_value_from_lms(l_val: float, m_val: float, s_val: float, z_score: float) -> float:
    if abs(l_val) < 1e-9:
        return m_val * math.exp(s_val * z_score)
    inner = 1.0 + l_val * s_val * z_score
    if inner <= 0.0:
        raise ValueError(f"Invalid LMS domain: 1 + L*S*Z = {inner} <= 0")
    return m_val * (inner ** (1.0 / l_val))
```

#### 3) Vị trí trang & Link file mã nguồn
- **Trang hiển thị trên Mobile App:** Màn hình **Biểu đồ tăng trưởng** ([`ChartsScreen.tsx`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/screens/ChartsScreen.tsx#L213-L231)) và thành phần vẽ biểu đồ ([`FetalGrowthChart.tsx`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/components/FetalGrowthChart.tsx#L76-L89)).
- **File công thức Mobile:** [`mobile_app/src/utils/fetalGrowth.ts`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/utils/fetalGrowth.ts#L120-L148)
- **File công thức Backend:** [`backend/app/services/growth_reference_seeder.py`](file:///d:/HOC-TAP/NCKH/precare/precare/backend/app/services/growth_reference_seeder.py#L27-L54)

#### 4) Tài liệu khoa học & Cách giải thích dễ hiểu
- **Cole TJ & Green PJ (1992)** — Bài báo gốc trên Wiley Online Library: https://onlinelibrary.wiley.com/doi/10.1002/sim.4780111005
- **NIST/SEMATECH e-Handbook** — Bảng tra giá trị chuẩn Z (xem trực tiếp toàn văn): https://www.itl.nist.gov/div898/handbook/eda/section3/eda3671.htm
- **Cách nói dễ hiểu khi phản biện:** *"Thay vì chỉ vẽ một đường trung bình cứng nhắc, hệ thống dùng phương pháp chuẩn Cole LMS (dựa trên 3 tham số M: mức giữa, S: độ dao động, L: độ lệch) để tính chính xác các đường ngưỡng P5, P10, P50, P90, P95 theo từng ngày tuổi thai."*

---

### A.2. Công thức quy đổi số đo của bé thành Z-score và Bách phân vị (0% đến 100%)

#### 1) Công thức toán học
Cho **y** là số đo siêu âm thực tế của bé và **(L, M, S)** là bộ tham số chuẩn ở cùng ngày tuổi thai:
```text
Bước 1: Tính điểm chuẩn Z-score
- Nếu L = 0:   Z = ln(y / M) / S
- Nếu L khác 0: Z = ((y / M)^L - 1) / (L × S)

Bước 2: Quy đổi Z thành Bách phân vị (từ 0% đến 100%)
  Bách phân vị = 0,5 × erfc(-Z / căn_bậc_2(2)) × 100
  (làm tròn 2 chữ số thập phân, giới hạn trong khoảng 0 đến 100)
```

#### 2) Đoạn code trong dự án
*(Trong code: `value` là y; `l_val` là L; `m_val` là M; `s_val` là S; `ratio` là y/M)*
```python
def normal_cdf(z_score: float) -> float:
    return 0.5 * math.erfc(-z_score / _SQRT_2)

def calculate_zscore_from_lms(value: float, l_val: float, m_val: float, s_val: float) -> float:
    if value <= 0 or m_val <= 0 or s_val <= 0:
