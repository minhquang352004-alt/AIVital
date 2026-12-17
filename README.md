# AIVitals — Hệ Thống Đo Sinh Hiệu Không Tiếp Xúc (rPPG V1)

> **AIVitals** là nền tảng Web + Real-time Camera đo lường và theo dõi sinh hiệu không tiếp xúc qua công nghệ **rPPG (Remote Photoplethysmography)**. Hệ thống trích xuất sóng thể tích xung mạch máu (**BVP**) từ khuôn mặt theo thời gian thực để ước lượng **Nhịp tim (HR)**, **Biến thiên nhịp tim (HRV - RMSSD/SDNN)**, **Nhịp thở (RR)** và **Chỉ số chất lượng tín hiệu (SQI)**, lưu trữ trên PostgreSQL và tích hợp lớp giải thích/báo cáo sức khỏe bằng AI.

---

## 1. Kiến Trúc Tổng Quan

```mermaid
flowchart LR
    subgraph Browser ["Browser (Client)"]
        CAM["Camera + MediaPipe Face Lock"]
    end

    subgraph Frontend ["Next.js 16 App (Port 3000)"]
        UI["Web UI & Auth Session"]
        FE_API["/api/v0/* & /api/auth/*"]
    end

    subgraph Engine ["Python FastAPI Engine (Port 8000)"]
        SIG["Face/ROI -> rPPG (POS/CHROM) -> BVP"]
        VAL["SQI Quality Gate -> HR/HRV/RR Validation"]
        AI["OpenAI Reasoning Layer (Optional)"]
    end

    subgraph Data ["PostgreSQL 16"]
        DB["Metadata, Vitals, Auth, Reports, Chat, Audit"]
    end

    CAM -->|JPEG Frames| FE_API
    FE_API -->|/api/v1/realtime| SIG
    SIG --> VAL
    VAL -->|Validated Vitals| FE_API
    FE_API --> DB
    FE_API -->|/api/v1/explanations| AI
```

### Nguyên tắc an toàn cốt lõi
- **100% chỉ số sinh hiệu** (BVP, SQI, HR, HRV, RR, Validation) được tính toán xác định bởi `aivitals_engine` — không dùng dữ liệu giả trên frontend.
- **OpenAI (tùy chọn)** chỉ hoạt động ở backend, chỉ nhận JSON chỉ số đã kiểm định để giải thích/tạo báo cáo/trả lời câu hỏi và luôn kèm tuyên bố miễn trừ trách nhiệm y tế.
- **Không lưu hình ảnh/video khuôn mặt thô** trong cơ sở dữ liệu; chỉ lưu metadata, chỉ số sinh hiệu và nhật ký kiểm toán.

---

## 2. Cấu Trúc Thư Mục

```text
AIVital/
├── README.md                     # Hướng dẫn cài đặt, vận hành & bàn giao (file này)
├── docker-compose.yml            # Khởi chạy full-stack (PostgreSQL, Engine, Frontend, Nginx)
├── nginx.conf                    # Reverse proxy điều phối /api/v1/ -> Engine, / -> Frontend
├── .env.docker.example           # Mẫu biến môi trường cho Docker Compose
├── aivitals_engine/              # Backend lõi xử lý tín hiệu rPPG & FastAPI (Python)
│   ├── api/                      # REST API (/api/v1/*) + realtime frame processing
│   ├── config/                   # Tham số sinh lý & ngưỡng validation
│   ├── face/, roi/, signal/, rppg/ # Pipeline trích xuất BVP thời gian thực
│   ├── vitals/, quality/, validation/ # Ước lượng HR/HRV/RR & kiểm định SQI
│   ├── features/, health/, explanation/, models/ # Trích xuất đặc trưng & OpenAI layer
│   ├── Dockerfile                # Docker image cho Engine
│   └── requirements.txt          # Thư viện Python
├── frontend/                     # Ứng dụng Web Next.js 16 + React 19 + TypeScript
│   ├── app/                      # Giao diện đo camera, lịch sử, báo cáo, đăng nhập & API routes (/api/v0/*)
│   ├── lib/                      # Kết nối PostgreSQL pool
│   ├── Dockerfile                # Docker image cho Frontend (Next.js standalone)
│   ├── .env.example              # Mẫu biến môi trường local cho Frontend
│   └── API_CONTRACT_V0.md        # Đặc tả API Frontend v0
├── db/                           # 4 file SQL migration PostgreSQL (chạy theo thứ tự 001 -> 004)
│   ├── 001_week2_camera_demo.sql
│   ├── 002_engine_metadata.sql
│   ├── 003_authentication.sql
│   └── 004_product_completion.sql
├── scripts/                      # PowerShell scripts cho migration & backup/restore DB
├── tests/                        # Bộ kiểm thử tự động cho aivitals_engine (pytest)
└── docs/
    └── handover/                 # Hồ sơ bàn giao: API, Test Report, Handover Report, Known Issues
```

---

## 3. Hướng Dẫn Chạy Dự Án

Bạn có thể chạy theo **Cách 1 (Docker Compose — nhanh nhất, tự tạo DB và chạy đủ 4 file SQL)** hoặc **Cách 2 (Chạy Local trực tiếp trên Windows/Linux)**.

---

### Cách 1: Chạy Full-Stack bằng Docker Compose (Khuyên dùng)

**Yêu cầu:** Đã cài Docker Engine / Docker Desktop (có `docker compose`).

**Bước 1 — Tạo file `.env` ở thư mục gốc:**
```powershell
Copy-Item .env.docker.example .env
```
Mở `.env` và thay đổi `POSTGRES_PASSWORD` (bắt buộc). Nếu muốn dùng tính năng Báo cáo AI & Chat sức khỏe, điền thêm `OPENAI_API_KEY`.

**Bước 2 — Build và khởi chạy toàn bộ dịch vụ:**
```powershell
docker compose up --build -d
```

> Khi khởi chạy lần đầu, container `postgres` sẽ **tự động nạp đủ 4 file migration** trong thư mục `db/` (`001` → `004`).

**Bước 3 — Kiểm tra trạng thái & truy cập ứng dụng:**
```powershell
docker compose ps
```
- **Giao diện Web:** `http://localhost:8080`
- **Kiểm tra Database Health:** `http://localhost:8080/api/health/db`
- **Kiểm tra Engine Health:** `http://localhost:8080/api/v1/health`

**Dừng hệ thống:**
```powershell
docker compose down
```
*(Thêm `-v` nếu muốn xóa sạch volume dữ liệu PostgreSQL để tạo lại từ đầu.)*

---

### Cách 2: Chạy Local (Không dùng Docker)

**Yêu cầu hệ thống:**
- **Python** 3.11+
- **Node.js** 22+ và **npm**
- **PostgreSQL** 15+ (khuyên dùng PostgreSQL 16)

#### Bước 1 — Khởi tạo PostgreSQL và chạy 4 file SQL Migration

Tạo database tên `aivitals` trong PostgreSQL, sau đó chạy **đủ 4 file SQL theo đúng thứ tự `001` → `004`**:
1. `db/001_week2_camera_demo.sql`
2. `db/002_engine_metadata.sql`
3. `db/003_authentication.sql`
4. `db/004_product_completion.sql`

**Trên Windows (PowerShell):**
```powershell
$env:AIVITALS_DB_PASSWORD = "mat_khau_postgres_cua_ban"
powershell -ExecutionPolicy Bypass -File scripts/run_migrations.ps1
```
*(Nếu cài PostgreSQL khác đường dẫn mặc định `C:\Program Files\PostgreSQL\16\bin\psql.exe`, có thể chạy trực tiếp bằng `psql` như bên dưới.)*

**Hoặc chạy trực tiếp bằng `psql` (Windows/Linux/macOS):**
```bash
psql -U postgres -d aivitals -v ON_ERROR_STOP=1 -f db/001_week2_camera_demo.sql
psql -U postgres -d aivitals -v ON_ERROR_STOP=1 -f db/002_engine_metadata.sql
psql -U postgres -d aivitals -v ON_ERROR_STOP=1 -f db/003_authentication.sql
psql -U postgres -d aivitals -v ON_ERROR_STOP=1 -f db/004_product_completion.sql
```

#### Bước 2 — Cài đặt và chạy Python Signal Engine (Terminal 1)

Chạy từ **thư mục gốc `AIVital/`**:
```powershell
python -m pip install -r aivitals_engine/requirements.txt

# (Tùy chọn) Bật tính năng Báo cáo & Chat AI
# $env:OPENAI_API_KEY = "sk-..."
# $env:OPENAI_MODEL = "gpt-5.4-nano"

python -m uvicorn aivitals_engine.api.app:create_app --factory --host 127.0.0.1 --port 8000
```
Kiểm tra Engine: mở `http://127.0.0.1:8000/api/v1/health` (kết quả trả về `"success": true`).

#### Bước 3 — Cấu hình, cài đặt và chạy Next.js Frontend (Terminal 2)

```powershell
cd frontend
Copy-Item .env.example .env.local
```
Mở `frontend/.env.local` và cập nhật đúng thông tin PostgreSQL:
```env
DATABASE_URL=postgresql://postgres:mat_khau_cua_ban@localhost:5432/aivitals
DB_POOL_MAX=10
AIVITALS_ENGINE_URL=http://127.0.0.1:8000
```
Cài đặt dependencies và khởi chạy:
```powershell
npm ci
npm run dev
```
*(Nếu chạy bản production local: `npm run build` rồi `npm run start`.)*

Truy cập ứng dụng tại **`http://localhost:3000`** và kiểm tra kết nối DB tại **`http://localhost:3000/api/health/db`**.

> **Lưu ý trên Windows PowerShell:** Nếu gặp lỗi Execution Policy chặn `npm.ps1`, dùng `npm.cmd` thay cho `npm` (ví dụ `npm.cmd ci`, `npm.cmd run dev`).

---

## 4. Biến Môi Trường

| Nhóm | Biến | Bắt buộc | Mặc định / Mô tả |
|---|---|---|---|
| **Frontend** | `DATABASE_URL` | Có | Chuỗi kết nối PostgreSQL (`postgresql://user:pass@host:5432/aivitals`) |
| **Frontend** | `DB_POOL_MAX` | Không | `10` — Số kết nối tối đa trong pool |
| **Frontend** | `AIVITALS_ENGINE_URL` | Không | `http://127.0.0.1:8000` (Docker dùng `http://engine:8000`) |
| **Frontend** | `COOKIE_SECURE` | Không | `false` khi chạy HTTP local/Docker; đặt `true` khi deploy HTTPS |
| **Engine** | `OPENAI_API_KEY` | Không | Key OpenAI server-side (bỏ trống thì tính năng AI báo cáo/chat ở chế độ tắt an toàn) |
| **Engine** | `OPENAI_MODEL` | Không | `gpt-5.4-nano` |
| **Engine** | `OPENAI_BASE_URL` | Không | Custom base URL tương thích OpenAI (nếu có) |
| **Engine** | `AIVITALS_CORS_ORIGINS` | Không | Danh sách origin bổ sung phân tách bởi dấu `,` |
| **Engine** | `AIVITALS_MODEL_REGISTRY_DIR` | Không | `model_store` |
| **Docker** | `POSTGRES_USER` | Không | `postgres` |
| **Docker** | `POSTGRES_PASSWORD` | Có (Docker) | Mật khẩu mạnh cho PostgreSQL container |
| **Docker** | `HTTP_PORT` | Không | `8080` — Cổng public của Nginx |

> Không bao giờ đặt secret vào biến bắt đầu bằng `NEXT_PUBLIC_*` và không commit file `.env` / `frontend/.env.local`.

---

## 5. Kiểm Thử & Kiểm Tra Chất Lượng

### Chạy unit & integration tests (Python Engine)
Chạy từ thư mục gốc `AIVital/`:
```powershell
python -m pytest tests -q --ignore=tests/test_week8_device_matrix_qa.py
```
*(Ghi chú: `tests/test_week8_device_matrix_qa.py` yêu cầu file video thử nghiệm `aivitals_engine/samples/vid.avi` không lưu trên Git do dung lượng lớn.)*

### Kiểm tra TypeScript & Production Build (Frontend)
```powershell
cd frontend
npm run typecheck
npm run build
```

---

## 6. Sao Lưu & Khôi Phục Database (PostgreSQL)

Đặt biến mật khẩu trước khi chạy script:
```powershell
$env:AIVITALS_DB_PASSWORD = "mat_khau_postgres_cua_ban"
```

- **Backup** (lưu file `.dump` vào thư mục `backups/`):
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/backup_database.ps1
  ```
- **Restore** (chỉ chạy trên database đích đã chuẩn bị sẵn; có cờ `--clean --if-exists`):
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/restore_database.ps1 -BackupFile "backups\aivitals-YYYYMMDD-HHMMSS.dump"
  ```

---

## 7. Tài Liệu Bàn Giao & Tham Khảo

- **Danh sách API (Engine & Frontend):** [docs/handover/API_DOCUMENTATION.md](docs/handover/API_DOCUMENTATION.md)
- **Báo cáo bàn giao tổng hợp:** [docs/handover/FINAL_HANDOVER_REPORT.md](docs/handover/FINAL_HANDOVER_REPORT.md)
- **Báo cáo kiểm thử:** [docs/handover/TEST_REPORT.md](docs/handover/TEST_REPORT.md)
- **Các vấn đề/hạn chế đã biết:** [docs/handover/KNOWN_ISSUES.md](docs/handover/KNOWN_ISSUES.md)
- **Tài liệu kỹ thuật Engine:** [aivitals_engine/README.md](aivitals_engine/README.md) & [aivitals_engine/SOURCE_AUDIT.md](aivitals_engine/SOURCE_AUDIT.md)
- **API Contract Frontend:** [frontend/API_CONTRACT_V0.md](frontend/API_CONTRACT_V0.md)

---

## 8. Tuyên Bố Miễn Trừ Trách Nhiệm Y Tế (Medical Disclaimer)

- AIVitals V1 được xây dựng phục vụ mục đích **trình diễn công nghệ, nghiên cứu và theo dõi chăm sóc sức khỏe chủ động (wellness)**.
- Kết quả đo và nội dung giải thích AI **không phải là chẩn đoán y khoa**, không thay thế thiết bị y tế chuyên dụng hoặc tư vấn của bác sĩ.
