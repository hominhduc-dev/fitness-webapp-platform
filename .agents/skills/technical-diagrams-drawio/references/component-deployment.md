# Quy chuẩn Biểu đồ Thành phần & Triển khai (UML 2.x · Đơn sắc `#000000`)

Kế thừa quy chuẩn thị giác từ `visual-style-guide.md` (**font `Times New Roman`**, **đơn sắc đen `#000000`** trên nền trắng `#FFFFFF`, nền phụ `#F8FAFC` chỉ dùng cho phần đầu gói/subsystem, node bao hoặc hộp chú thích). Tiêu đề và phụ đề **chỉ mô tả phạm vi** (không ghi quy chuẩn nét/font hay lời tự đánh giá vào phụ đề).

---

## 1. Hai chế độ & Phân biệt Component vs Deployment

- **Hiện trạng (`As-Is` · Mặc định):** Khớp 100% các module trong mã nguồn (`AppModule`, packages) và cấu hình triển khai thực tế (`docker-compose*.yml`, `Dockerfile`, reverse proxy, cloud hosts). Không tự thêm container hay dịch vụ không tồn tại; nếu chỉ vẽ một phần module lõi thì ghi rõ **`n/N`** ở phụ đề và **`…`** liệt kê các module còn lại.
- **Đề xuất thiết kế (`Proposed`):** Chỉ dùng khi người dùng yêu cầu và phải ghi rõ **`(đề xuất)`** trong tiêu đề sơ đồ.

| Tiêu chí | Biểu đồ Thành phần (Component Diagram) | Biểu đồ Triển khai (Deployment Diagram) |
| --- | --- | --- |
| **Góc nhìn** | **Kiến trúc logic phần mềm**: các module, gói, giao diện và sự phụ thuộc mã nguồn | **Kiến trúc vật lý & runtime**: máy chủ, thiết bị, container, tệp thực thi và kết nối mạng |
| **Đơn vị chính** | `«component»` (1 hộp = 1 module/package), `«subsystem»`, `«artifact»` dữ liệu nội bộ | **Node khối hộp 3D** (`«device»`, `«executionEnvironment»`) chứa `«artifact»` triển khai |
| **Đường nối** | Giao diện **Ball-and-Socket (`○)` )** + Dependency (`- - ->`) ghi **tên interface hoặc mục đích** (*không* ghi số cổng mạng) | **Communication Path** (đường liền nét) gắn **`«giao_thức :cổng»`** (`«HTTPS :443»`, `«TLS :5432»`, `«TCP :6379»`) |

---

## 2. Biểu đồ Thành phần (UML 2.x Component Diagram)

- **Một component = một module/package:** Tuyệt đối **không** gộp nhiều module vào chung một hộp (VD: không viết `Rooms & AdminModule`). Khi muốn gom nhóm theo tầng logic, dùng khung `«subsystem»`; khi sơ đồ quá chật, đưa module ít trọng tâm vào danh sách `…` kèm tỷ lệ `n/N`.
- **Chiều mũi tên Dependency bắt buộc khớp `import` thật:** Mũi tên nét đứt (`- - ->`) đi từ module **import** tới module **được import**. Phải kiểm **từng cạnh một** dựa trên mảng `imports: [...]` của decorator `@Module` và các câu lệnh `import` chéo thư mục (hàm thuần không import tầng DB thì không nối xuống DB).
- **Chạm trực tiếp & không xuyên hộp:** Dây giao diện (`«REST API»`, `«Socket.IO»`) phải chạm thẳng vào component cung cấp, tuyệt đối không đi xuyên qua hộp khác hay chạy dọc sát mép hộp khác.

| Thành phần | Quy tắc ngữ nghĩa | Style Draw.io (Đơn sắc `#000000`) |
| --- | --- | --- |
| **`«component»`** | Hộp chữ nhật có biểu tượng component ở góc trên phải + stereotype `«component»`, 1 tên module duy nhất in đậm | `shape=component;jettyWidth=12;jettyHeight=6;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;` |
| **`«subsystem»` / Package** | Khung lớn gom các module theo tầng (`Frontend Web`, `Backend API`, `Persistence & Infra`) | `swimlane;startSize=32;rounded=0;html=1;fillColor=#F8FAFC;strokeColor=#000000;strokeWidth=1.6;fontFamily=Times New Roman;fontColor=#000000;` |
| **Provided (`○`) / Required (`)`)** | Kẹo mút `○` + Ổ cắm `)` khớp cặp **Ball-and-Socket** giữa bên gọi và component cung cấp | `ellipse` (`14×14`) gắn nhãn `«REST API»`, `«WebSocket»` |
| **Dependency (`- - ->`)** | Mũi tên nét đứt đầu mở từ module **import** → **được import**, nhãn ghi **mục đích** (`enqueue job`, `SQL / transaction`, `rate limit`, `OTP / SMTP`) | `edgeStyle=orthogonalEdgeStyle;rounded=0;dashed=1;dashPattern=5 4;endArrow=open;endFill=0;html=1;strokeColor=#000000;strokeWidth=1.4;fontFamily=Times New Roman;fontColor=#000000;labelBackgroundColor=#FFFFFF;` |

---

## 3. Biểu đồ Triển khai (UML 2.x Deployment Diagram)

- **Dùng `«artifact»` đúng nghĩa triển khai:** Chỉ gắn `«artifact»` cho tệp/gói thực thi triển khai được (VD: `dist/main.js`, `dist/db/migrate.js`, bundle web, image Docker, file SQL migration).
  - Các lớp/module chạy bên trong cùng một file build (như các service/gateway trong `dist/main.js`) liệt kê dưới dạng `«manifest»` trong cùng artifact đó.
  - Biến môi trường và cấu hình triển khai (VD: `NEXT_PUBLIC_API_URL`) đặt thành **`«deployment spec»`** hoặc ghi trong Note, **không** gán nhãn `«artifact»`.
  - Dịch vụ ngoài (LLM API, Email SaaS, Web Push) mô hình hóa là **Node ngoài** (`«executionEnvironment»`), **không** phải artifact.
- **Định tuyến sạch:** Đường Communication Path không cắt ngang chữ tiêu đề của Node bao (như khung Docker Compose) hay chạy xuyên qua Node khác; nếu 1 container kết nối tới 2 dịch vụ khác giao thức/cổng trên cùng Cloud (VD: Database Pooler `:5432` và Object Storage `:443`), tách thành **2 đường Communication Path riêng biệt**.

| Thành phần | Quy tắc ngữ nghĩa | Style Draw.io (Đơn sắc `#000000`) |
| --- | --- | --- |
| **Node (`«device»` / `«executionEnvironment»`)** | **Khối hộp 3D (`shape=cube;`)**. `«device»` cho phần cứng/máy khách/VPS; `«executionEnvironment»` cho runtime, container, reverse proxy, Cloud PaaS/SaaS | `shape=cube;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=14;verticalAlign=top;spacingTop=8;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;` |
| **`«artifact»` / `«deployment spec»`** | Tệp triển khai được hoặc đặc tả cấu hình nằm trong Node | `rounded=0;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.2;fontFamily=Times New Roman;fontColor=#000000;` |
| **Communication Path** | Đường **liền nét** nối giữa hai Node, gắn nhãn **`«giao_thức :cổng»`** trong hộp nền trắng `#FFFFFF` | `edgeStyle=orthogonalEdgeStyle;rounded=0;endArrow=none;html=1;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;labelBackgroundColor=#FFFFFF;` |

---

## 4. Checklist tự kiểm tra (Bắt buộc)

1. **Phụ đề sạch & đơn sắc:** 100% nét, biểu tượng, chữ dùng `#000000` trên nền `#FFFFFF`/`#F8FAFC`, font `Times New Roman`; phụ đề chỉ mô tả phạm vi (không ghi màu/font hay tự đánh giá)?
2. **Kiểm từng cạnh Dependency theo `imports` thật:** Mọi mũi tên `- - ->` trên Component Diagram đều đi từ module **import** → module **được import** đã đối chiếu file `*.module.ts` và `import` chéo?
3. **1 Component = 1 Module & tách góc nhìn:** Không có hộp ghép 2 module; không có cổng mạng (`:5432`, `:6379`) trên Component Diagram; đã ghi đủ `n/N` và `…` nếu rút gọn module?
4. **Đúng ngữ nghĩa Artifact & Hạ tầng thật trên Deployment Diagram:** Mọi `«artifact»` đều là file triển khai được khớp `Dockerfile` / `docker-compose*.yml`; biến môi trường là `«deployment spec»`; dịch vụ ngoài là Node độc lập?
5. **Đường nối không xuyên hộp / cắt chữ:** Không có đường nối chạy xuyên qua hộp khác, chạy dọc sát mép hộp khác, hay cắt ngang tiêu đề Node; nhãn cách đầu nối đủ rộng trên nền `#FFFFFF`?
6. **Chú thích ngoại lệ triển khai:** Vị trí thật của CSDL, migration script (`migrate.js`) hay dịch vụ bên thứ ba đã được chú thích minh bạch bằng UML Note khi cần?
