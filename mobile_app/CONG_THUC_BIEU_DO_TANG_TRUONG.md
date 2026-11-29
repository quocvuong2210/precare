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
        raise ValueError("value, m_val, and s_val must all be strictly positive.")
    ratio = value / m_val
    if abs(l_val) < 1e-9:
        return math.log(ratio) / s_val
    return ((ratio ** l_val) - 1.0) / (l_val * s_val)

def calculate_zscore_and_percentile(value: float, l_val: float, m_val: float, s_val: float) -> Tuple[float, float]:
    z_score = calculate_zscore_from_lms(value, l_val, m_val, s_val)
    percentile = max(0.0, min(100.0, normal_cdf(z_score) * 100.0))
    return round(z_score, 2), round(percentile, 2)
```

#### 3) Vị trí trang & Link file mã nguồn
- **Trang nhận kết quả trên Mobile App:** Trang **Biểu đồ tăng trưởng** nhận `z_score` và `percentile` qua `fetchPregnancyTrajectory` ([`api.ts`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/services/api.ts#L1284-L1306)) để kiểm tra tụt quỹ đạo tại [`ChartsScreen.tsx`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/screens/ChartsScreen.tsx#L216-L238).
- **File công thức Backend:** [`backend/app/services/growth_reference_service.py`](file:///d:/HOC-TAP/NCKH/precare/precare/backend/app/services/growth_reference_service.py#L18-L54)

#### 4) Tài liệu khoa học & Cách giải thích dễ hiểu
- **Cole TJ & Green PJ (1992):** https://onlinelibrary.wiley.com/doi/10.1002/sim.4780111005
- **Cách nói dễ hiểu khi phản biện:** *"Từ số đo siêu âm của bé, công thức tính ngược ra điểm Z rồi đổi sang phần trăm bách phân vị (0–100%). Ví dụ bé đạt bách phân vị 60 nghĩa là kích thước của bé lớn hơn 60% số bé bình thường ở cùng tuần tuổi thai."*

---

## Phần B. Công thức tính cho TỪNG CHỈ SỐ (INTERGROWTH-21st & Hadlock)

Trong tất cả công thức bên dưới:
- **d** = tuổi thai tính bằng **ngày** (`ga_days`).
- **g** = tuổi thai tính bằng **tuần** (`g = d / 7`).
- **ln(g)** = logarit tự nhiên của g.
- **e^(...)** = hàm mũ cơ số tự nhiên e.

---

### B.1. Cân nặng ước tính — `EFW` (đơn vị: `gam`)

#### 1) Theo chuẩn INTERGROWTH-21st (tuổi thai 154 đến 287 ngày, tức 22–41 tuần)

**Công thức toán học:**
```text
mu_ln = 4,956737 + 0,0005019687 × g^3 - 0,0001227065 × g^3 × ln(g)

Tham số LMS:
  L = 0
  M = e^(mu_ln)
  S = 0,115
```

**Đoạn code trong dự án:**
```python
def _intergrowth_efw(ga_days: int) -> Tuple[float, float, float]:
    g = ga_days / 7.0
    ln_g = math.log(g)
    mu_ln = 4.956737 + (0.0005019687 * (g ** 3)) - (0.0001227065 * (g ** 3) * ln_g)
    sigma_ln = 0.115
    return 0.0, math.exp(mu_ln), sigma_ln
```
- **Trang hiển thị trên Mobile App:** Tab **Biểu đồ** → nút **`Cân nặng`** (`id: 'efw'`) tại [`ChartsScreen.tsx`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/screens/ChartsScreen.tsx#L42).
- **Link file công thức:** [`backend/app/services/growth_reference_seeder.py`](file:///d:/HOC-TAP/NCKH/precare/precare/backend/app/services/growth_reference_seeder.py#L109-L115)
- **Tài liệu chứng minh (xem trực tiếp):**
  - **Bài báo toàn văn miễn phí (PubMed Central — PMC5516164):** https://pmc.ncbi.nlm.nih.gov/articles/PMC5516164/
  - **File PDF bảng chuẩn chính thức INTERGROWTH-21st EFW:** https://intergrowth21.com/sites/default/files/2023-01/grow_efw_ct_table_values.pdf

#### 2) Theo chuẩn Hadlock (tuổi thai 98 đến 287 ngày, tức 14–41 tuần)

**Công thức toán học:**
```text
Cân nặng trung bình M = max(50 ; 0,09 × g^2,9)
Độ lệch chuẩn SD     = 0,12 × M

Tham số LMS:
  L = 1
  M = max(50 ; 0,09 × g^2,9)
  S = 0,12
```

**Đoạn code trong dự án:**
```python
# Trong Backend Seeder (tạo bảng chuẩn LMS Hadlock):
def _hadlock_efw(ga_days: int) -> Tuple[float, float, float]:
    g = ga_days / 7.0
    expected = max(50.0, 0.09 * (g ** 2.9))
    return 1.0, expected, 0.12

# Trong Analysis Service (Rule Engine):
def get_hadlock_expected_efw(ga_weeks: float) -> Tuple[float, float]:
    expected_grams = 0.09 * (ga_weeks ** 2.9)
    sd_grams = expected_grams * 0.12
    return max(50.0, expected_grams), max(10.0, sd_grams)
```
- **Trang hiển thị trên Mobile App:** Tab **Biểu đồ** → nút **`Cân nặng`** (`id: 'efw'`) tại [`ChartsScreen.tsx`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/screens/ChartsScreen.tsx#L42).
- **Link file công thức:** [`growth_reference_seeder.py`](file:///d:/HOC-TAP/NCKH/precare/precare/backend/app/services/growth_reference_seeder.py#L142-L145) và [`constants.py`](file:///d:/HOC-TAP/NCKH/precare/precare/analysis_service/app/core/constants.py#L39-L44)
- **Tài liệu chứng minh:** Hadlock FP et al. (Radiology 1991): https://pubs.rsna.org/doi/10.1148/radiology.181.1.1887021

---

### B.2. Đường kính lưỡng đỉnh — `BPD` (đơn vị: `mm`)

#### 1) Theo chuẩn INTERGROWTH-21st (98 đến 287 ngày)

**Công thức toán học:**
```text
mean = 5,60878 + 0,158369 × g^2 - 0,00256379 × g^3
SD   = e^(0,101242 + 0,00150557 × g^3 - 0,000771535 × g^3 × ln(g) + 0,0000999638 × g^3 × (ln(g))^2)

Tham số LMS:
  L = 1
  M = mean
  S = SD / mean
```

**Đoạn code trong dự án:**
```python
def _intergrowth_bpd(ga_days: int) -> Tuple[float, float, float]:
    g = ga_days / 7.0
    ln_g = math.log(g)
    mean = 5.60878 + (0.158369 * (g ** 2)) - (0.00256379 * (g ** 3))
    sd = math.exp(
        0.101242
        + (0.00150557 * (g ** 3))
        - (0.000771535 * (g ** 3) * ln_g)
        + (0.0000999638 * (g ** 3) * (ln_g ** 2))
    )
    return 1.0, mean, sd / mean
```
- **Trang hiển thị trên Mobile App:** Tab **Biểu đồ** → nút **`Ngang đầu`** (`id: 'bpd'`) tại [`ChartsScreen.tsx`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/screens/ChartsScreen.tsx#L43).
- **Link file công thức:** [`backend/app/services/growth_reference_seeder.py`](file:///d:/HOC-TAP/NCKH/precare/precare/backend/app/services/growth_reference_seeder.py#L63-L73)
- **Tài liệu chứng minh (xem trực tiếp):**
  - **File PDF bảng chuẩn chính thức INTERGROWTH-21st BPD:** https://intergrowth21.com/sites/default/files/2023-01/grow_fetal-ct_bpd_table.pdf
  - **Bài báo gốc The Lancet (2014):** https://www.sciencedirect.com/science/article/pii/S0140673614614902

#### 2) Theo chuẩn Hadlock (98 đến 287 ngày)

**Công thức toán học:**
```text
BPD trung bình M = max(20 ; -23,3 + 4,43 × g - 0,0282 × g^2)
Độ lệch chuẩn SD = 0,05 × M

Tham số LMS:
  L = 1
  M = max(20 ; -23,3 + 4,43 × g - 0,0282 × g^2)
  S = 0,05
```

**Đoạn code trong dự án:**
```python
def _hadlock_bpd(ga_days: int) -> Tuple[float, float, float]:
    g = ga_days / 7.0
    expected = max(20.0, -23.3 + (4.43 * g) - (0.0282 * (g ** 2)))
    return 1.0, expected, 0.05
```
- **Link file công thức:** [`growth_reference_seeder.py`](file:///d:/HOC-TAP/NCKH/precare/precare/backend/app/services/growth_reference_seeder.py#L118-L121) và [`constants.py`](file:///d:/HOC-TAP/NCKH/precare/precare/analysis_service/app/core/constants.py#L11-L16)
- **Tài liệu chứng minh:** Hadlock FP et al. (Radiology 1984): https://pubs.rsna.org/doi/10.1148/radiology.152.2.6691115

---

### B.3. Chu vi vòng đầu — `HC` (đơn vị: `mm`)

#### 1) Theo chuẩn INTERGROWTH-21st (98 đến 287 ngày)

**Công thức toán học:**
```text
mean = -28,2849 + 1,69267 × g^2 - 0,397485 × g^2 × ln(g)
SD   = 1,98735 + 0,0136772 × g^3 - 0,00726264 × g^3 × ln(g) + 0,000976253 × g^3 × (ln(g))^2

Tham số LMS:
  L = 1
  M = mean
  S = SD / mean
```

**Đoạn code trong dự án:**
```python
def _intergrowth_hc(ga_days: int) -> Tuple[float, float, float]:
    g = ga_days / 7.0
    ln_g = math.log(g)
    mean = -28.2849 + (1.69267 * (g ** 2)) - (0.397485 * (g ** 2) * ln_g)
    sd = (
        1.98735
        + (0.0136772 * (g ** 3))
        - (0.00726264 * (g ** 3) * ln_g)
        + (0.000976253 * (g ** 3) * (ln_g ** 2))
    )
    return 1.0, mean, sd / mean
```
- **Trang hiển thị trên Mobile App:** Tab **Biểu đồ** → nút **`Vòng đầu`** (`id: 'hc'`) tại [`ChartsScreen.tsx`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/screens/ChartsScreen.tsx#L44).
- **Link file công thức:** [`backend/app/services/growth_reference_seeder.py`](file:///d:/HOC-TAP/NCKH/precare/precare/backend/app/services/growth_reference_seeder.py#L76-L86)
- **Tài liệu chứng minh (xem trực tiếp):**
  - **File PDF bảng chuẩn chính thức INTERGROWTH-21st HC:** https://intergrowth21.com/sites/default/files/2023-01/grow_fetal-ct_hc_table.pdf
  - **Bài báo gốc The Lancet (2014):** https://www.sciencedirect.com/science/article/pii/S0140673614614902

#### 2) Theo chuẩn Hadlock (98 đến 287 ngày)

**Công thức toán học:**
```text
HC trung bình M = max(40 ; -17,8 + 12,58 × g - 0,12 × g^2)
Độ lệch chuẩn SD = 0,04 × M

Tham số LMS:
  L = 1
  M = max(40 ; -17,8 + 12,58 × g - 0,12 × g^2)
  S = 0,04
```

**Đoạn code trong dự án:**
```python
def _hadlock_hc(ga_days: int) -> Tuple[float, float, float]:
    g = ga_days / 7.0
    expected = max(40.0, -17.8 + (12.58 * g) - (0.12 * (g ** 2)))
    return 1.0, expected, 0.04
```
- **Link file công thức:** [`growth_reference_seeder.py`](file:///d:/HOC-TAP/NCKH/precare/precare/backend/app/services/growth_reference_seeder.py#L124-L127) và [`constants.py`](file:///d:/HOC-TAP/NCKH/precare/precare/analysis_service/app/core/constants.py#L18-L23)
- **Tài liệu chứng minh:** Hadlock FP et al. (Radiology 1984): https://pubs.rsna.org/doi/10.1148/radiology.152.2.6691115

---

### B.4. Chu vi vòng bụng — `AC` (đơn vị: `mm`)

#### 1) Theo chuẩn INTERGROWTH-21st (98 đến 287 ngày)

**Công thức toán học:**
```text
mean = -81,3243 + 11,6772 × g - 0,000561865 × g^3
SD   = -4,36302 + 0,121445 × g^2 - 0,0130256 × g^3 + 0,00282143 × g^3 × ln(g)

Tham số LMS:
  L = 1
  M = mean
  S = SD / mean
```

**Đoạn code trong dự án:**
```python
def _intergrowth_ac(ga_days: int) -> Tuple[float, float, float]:
    g = ga_days / 7.0
    ln_g = math.log(g)
    mean = -81.3243 + (11.6772 * g) - (0.000561865 * (g ** 3))
    sd = (
        -4.36302
        + (0.121445 * (g ** 2))
        - (0.0130256 * (g ** 3))
        + (0.00282143 * (g ** 3) * ln_g)
    )
    return 1.0, mean, sd / mean
```
- **Trang hiển thị trên Mobile App:** Tab **Biểu đồ** → nút **`Vòng bụng`** (`id: 'ac'`) tại [`ChartsScreen.tsx`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/screens/ChartsScreen.tsx#L45).
- **Link file công thức:** [`backend/app/services/growth_reference_seeder.py`](file:///d:/HOC-TAP/NCKH/precare/precare/backend/app/services/growth_reference_seeder.py#L89-L99)
- **Tài liệu chứng minh (xem trực tiếp):**
  - **File PDF bảng chuẩn chính thức INTERGROWTH-21st AC:** https://intergrowth21.com/sites/default/files/2023-01/grow_fetal-ct_ac_table.pdf
  - **Bài báo gốc The Lancet (2014):** https://www.sciencedirect.com/science/article/pii/S0140673614614902

#### 2) Theo chuẩn Hadlock (98 đến 287 ngày)

**Công thức toán học:**
```text
AC trung bình M = max(40 ; -38,8 + 13,97 × g - 0,14 × g^2)
Độ lệch chuẩn SD = 0,05 × M

Tham số LMS:
  L = 1
  M = max(40 ; -38,8 + 13,97 × g - 0,14 × g^2)
  S = 0,05
```

**Đoạn code trong dự án:**
```python
def _hadlock_ac(ga_days: int) -> Tuple[float, float, float]:
    g = ga_days / 7.0
    expected = max(40.0, -38.8 + (13.97 * g) - (0.14 * (g ** 2)))
    return 1.0, expected, 0.05
```
- **Link file công thức:** [`growth_reference_seeder.py`](file:///d:/HOC-TAP/NCKH/precare/precare/backend/app/services/growth_reference_seeder.py#L130-L133) và [`constants.py`](file:///d:/HOC-TAP/NCKH/precare/precare/analysis_service/app/core/constants.py#L25-L30)
- **Tài liệu chứng minh:** Hadlock FP et al. (Radiology 1984): https://pubs.rsna.org/doi/10.1148/radiology.152.2.6691115

---

### B.5. Chiều dài xương đùi — `FL` (đơn vị: `mm`)

#### 1) Theo chuẩn INTERGROWTH-21st (98 đến 287 ngày)

**Công thức toán học:**
```text
mean = -39,9616 + 4,32298 × g - 0,0380156 × g^2
SD   = e^(0,605843 - 42,0014 × g^(-2) + 0,00000917972 × g^3)

Tham số LMS:
  L = 1
  M = mean
  S = SD / mean
```

**Đoạn code trong dự án:**
```python
def _intergrowth_fl(ga_days: int) -> Tuple[float, float, float]:
    g = ga_days / 7.0
    mean = -39.9616 + (4.32298 * g) - (0.0380156 * (g ** 2))
    sd = math.exp(0.605843 - (42.0014 * (g ** -2)) + (0.00000917972 * (g ** 3)))
    return 1.0, mean, sd / mean
```
- **Trang hiển thị trên Mobile App:** Tab **Biểu đồ** → nút **`Xương đùi`** (`id: 'fl'`) tại [`ChartsScreen.tsx`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/screens/ChartsScreen.tsx#L46).
- **Link file công thức:** [`backend/app/services/growth_reference_seeder.py`](file:///d:/HOC-TAP/NCKH/precare/precare/backend/app/services/growth_reference_seeder.py#L102-L106)
- **Tài liệu chứng minh (xem trực tiếp):**
  - **File PDF bảng chuẩn chính thức INTERGROWTH-21st FL:** https://intergrowth21.com/sites/default/files/2023-01/grow_fetal-ct_fl_table.pdf
  - **Bài báo gốc The Lancet (2014):** https://www.sciencedirect.com/science/article/pii/S0140673614614902

#### 2) Theo chuẩn Hadlock (98 đến 287 ngày)

**Công thức toán học:**
```text
FL trung bình M = max(10 ; -18,2 + 4,57 × g - 0,033 × g^2)
Độ lệch chuẩn SD = 0,05 × M

Tham số LMS:
  L = 1
  M = max(10 ; -18,2 + 4,57 × g - 0,033 × g^2)
  S = 0,05
```

**Đoạn code trong dự án:**
```python
def _hadlock_fl(ga_days: int) -> Tuple[float, float, float]:
    g = ga_days / 7.0
    expected = max(10.0, -18.2 + (4.57 * g) - (0.033 * (g ** 2)))
    return 1.0, expected, 0.05
```
- **Link file công thức:** [`growth_reference_seeder.py`](file:///d:/HOC-TAP/NCKH/precare/precare/backend/app/services/growth_reference_seeder.py#L136-L139) và [`constants.py`](file:///d:/HOC-TAP/NCKH/precare/precare/analysis_service/app/core/constants.py#L32-L37)
- **Tài liệu chứng minh:** Hadlock FP et al. (Radiology 1984): https://pubs.rsna.org/doi/10.1148/radiology.152.2.6691115

---

### B.6. Chiều dài đầu mông — `CRL` (đơn vị: `mm`, quý 1: 58 đến 98 ngày)

**Công thức toán học (INTERGROWTH-21st CRL):**
```text
mean = -50,6562 + 0,815118 × d + 0,00535302 × d^2
SD   = -2,21626 + 0,0984894 × d

Tham số LMS:
  L = 1
  M = mean
  S = SD / mean
```

**Đoạn code trong dự án:**
```python
def _intergrowth_crl(ga_days: int) -> Tuple[float, float, float]:
    mean = -50.6562 + (0.815118 * ga_days) + (0.00535302 * (ga_days ** 2))
    sd = -2.21626 + (0.0984894 * ga_days)
    return 1.0, mean, sd / mean
```
- **Link file công thức:** [`backend/app/services/growth_reference_seeder.py`](file:///d:/HOC-TAP/NCKH/precare/precare/backend/app/services/growth_reference_seeder.py#L57-L60)
- **Tài liệu chứng minh:** Papageorghiou AT et al., Ultrasound Obstet Gynecol (2014): https://obgyn.onlinelibrary.wiley.com/doi/10.1002/uog.13448

---

## Phần C. Công thức xác định Vùng An Toàn & Cảnh Báo Lâm Sàng

### C.1. Xác định số đo của bé có nằm trong vùng an toàn P10–P90 hay không

#### 1) Công thức toán học
Tại ngày tuổi thai của lần siêu âm đang xem, gọi **v** là số đo của bé, **P10** là ngưỡng dưới, **P90** là ngưỡng trên:
```text
- Nếu v < P10          --> Thấp hơn vùng tham chiếu ('below')
- Nếu v > P90          --> Cao hơn vùng tham chiếu ('above')
- Nếu P10 <= v <= P90  --> Nằm trong vùng an toàn ('within')
```

#### 2) Đoạn code trong dự án
```ts
export function getGrowthPosition(value: number, band: GrowthReferencePoint) {
  if (value < band.p10) return 'below';
  if (value > band.p90) return 'above';
  return 'within';
}
```
- **Vị trí trang & Link file:** Vẽ vùng xanh P10–P90 trên [`FetalGrowthChart.tsx`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/components/FetalGrowthChart.tsx#L204-L216) và tính vị trí tại [`fetalGrowth.ts`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/utils/fetalGrowth.ts#L114-L118).
- **Tài liệu chứng minh (Download PDF chính thức miễn phí):**
  - **ISUOG Practice Guidelines (2019):** https://www.isuog.org/resource/ultrasound-assessment-of-fetal-biometry-and-growth.html
- **Cách nói dễ hiểu khi phản biện:** *"Vùng tô xanh trên biểu đồ là khoảng P10–P90 (nơi 80% thai nhi bình thường khỏe mạnh nằm vào). Số đo nằm trong khoảng này gọi là đạt chuẩn an toàn."*

---

### C.2. Phân tầng mức cảnh báo (Xanh / Vàng / Đỏ) & Cảnh báo tụt quỹ đạo (> 20 điểm)

#### 1) Công thức toán học
Gọi **P_hiện_tại** là bách phân vị lần khám này, **P_trước** là bách phân vị lần khám trước đã xác nhận:
```text
Độ lệch bách phân vị = P_hiện_tại - P_trước

1. Cảnh báo tụt quỹ đạo (áp dụng cho EFW và AC):
   Nếu (P_hiện_tại - P_trước) < -20  -->  Bật cảnh báo tụt nhanh hơn 20 điểm

2. Phân loại màu cảnh báo tổng hợp:
   - Mức ĐỎ (red - cần bác sĩ xem sớm):
     Nếu P_EFW < 3  hoặc  P_AC < 3  hoặc  kết quả lưu từ Backend là 'red'
   - Mức VÀNG (yellow - cần theo dõi thêm):
     Nếu số đo < P10 hoặc > P90, HOẶC có tụt quỹ đạo > 20 điểm, HOẶC kết quả Backend là 'yellow'
   - Mức XANH (green - vùng an toàn, theo dõi định kỳ):
     Nếu P10 <= v <= P90 và không có cờ đỏ/vàng hay tụt quỹ đạo > 20 điểm
```

#### 2) Đoạn code trong dự án
- **Trên Mobile App ([`fetalGrowth.ts`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/utils/fetalGrowth.ts#L194-L202) & [`fetalGrowth.ts`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/utils/fetalGrowth.ts#L245-L250)):**
```ts
export function getGrowthWarningLevel(
  position: ReturnType<typeof getGrowthPosition> | undefined,
  savedLevel?: ClinicalWarningLevel,
  trajectoryDrop = false,
): ClinicalWarningLevel | undefined {
  if (savedLevel === 'red') return 'red';
  if (savedLevel === 'yellow' || trajectoryDrop || position === 'below' || position === 'above') return 'yellow';
  if (position === 'within' || savedLevel === 'green') return 'green';
}
```
```ts
dropAlert: Boolean(
  comparable && (trajectory.metric === 'efw' || trajectory.metric === 'ac') &&
  point.is_trajectory_drop_alert && point.delta_percentile_from_prev != null &&
  point.delta_percentile_from_prev < -20,
),
```
- **Trên Analysis Service ([`rule_engine.py`](file:///d:/HOC-TAP/NCKH/precare/precare/analysis_service/app/engines/rule_engine.py#L54-L89)):**
```python
if efw_p is not None and efw_p < 3.0:
    is_red = True
elif ac_p is not None and ac_p < 3.0:
    is_red = True

if is_red:
    warning_level = "red"
else:
    if efw_p is not None and (efw_p < 10.0 or efw_p > 97.0):
        is_yellow = True
    elif ac_p is not None and (ac_p < 10.0 or ac_p > 97.0):
        is_yellow = True
    elif any(p is not None and (p < 5.0 or p > 95.0) for p in [bpd_p, hc_p, fl_p]):
        is_yellow = True
```
- **Vị trí trang:** Thẻ **"Mức theo dõi của lần khám"** và màu chấm đo trên [`ChartsScreen.tsx`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/screens/ChartsScreen.tsx#L238-L246) và [`FetalGrowthChart.tsx`](file:///d:/HOC-TAP/NCKH/precare/precare/mobile_app/src/components/FetalGrowthChart.tsx#L142-L148).
- **Tài liệu chứng minh (Download PDF chính thức miễn phí):**
  - **ISUOG Practice Guidelines (2019):** https://www.isuog.org/resource/ultrasound-assessment-of-fetal-biometry-and-growth.html
- **Cách nói dễ hiểu khi phản biện:** *"Hệ thống không chỉ nhìn một lần đo đứng yên mà xét cả tốc độ lớn qua nhiều lần khám. Nếu cân nặng (EFW) hoặc vòng bụng (AC) nằm dưới P3 sẽ báo Đỏ; nếu nằm ngoài P10–P90 hoặc tụt hơn 20 điểm bách phân vị so với lần trước (ví dụ từ P70 tụt xuống P45) sẽ báo Vàng để bác sĩ kiểm tra sớm."*
