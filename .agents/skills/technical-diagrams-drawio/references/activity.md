# Quy chuẩn Biểu đồ Hoạt động (UML Activity Diagram)

Dùng để mô tả **luồng xử lý nghiệp vụ từng bước**, rẽ nhánh điều kiện `[guard]`, xử lý song song (`Fork`/`Join`) và phân chia trách nhiệm theo **Swimlane**. Tuân thủ chuẩn đơn sắc (`#000000`), phông `Times New Roman` và hộp nhãn trắng trong [`visual-style-guide.md`](./visual-style-guide.md).

## 1. Phân biệt Activity Diagram (UML 2.x) vs Flowchart

- **Activity Diagram** thuộc UML 2.x, dùng để mô hình hoá **luồng công việc nghiệp vụ có phân làn trách nhiệm (Swimlane)**, **xử lý song song thực sự (`Fork`/`Join`)**, **trạng thái dữ liệu truyền qua (`Object Node`)** và **hai mức kết thúc (`Activity Final` vs `Flow Final`)**.
- **Không** vẽ theo kiểu Flowchart truyền thống (không dùng hình bình hành nhập/xuất, không vẽ hình thoi rẽ nhánh thiếu `[guard]`, không bỏ phân làn trách nhiệm khi có nhiều tác nhân/tầng tham gia).

## 2. Thành phần & Ký hiệu Draw.io (đơn sắc `#000000`)

| Thành phần | Quy tắc ngữ nghĩa | Style Draw.io gợi ý |
| --- | --- | --- |
| **Initial Node** | Chấm tròn đen đặc (`22×22`). Mỗi sơ đồ chỉ có **đúng 1** điểm đầu | `ellipse;html=1;fillColor=#000000;strokeColor=#000000;` |
| **Activity Final** | Mắt bò tròn đồng tâm (`28×28`), **kết thúc toàn bộ quy trình** | `ellipse;shape=doubleEllipse;html=1;fillColor=#000000;strokeColor=#000000;` (vòng ngoài trắng viền đen + nhân đen) |
| **Flow Final** | Vòng tròn có dấu `×` (`28×28`), **chỉ kết thúc 1 nhánh phụ / nhánh song song** mà không dừng toàn bộ quy trình | `shape=sumEllipse;perimeter=ellipsePerimeter;html=1;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.6;` |
| **Action** | Chữ nhật bo tròn; tên là **cụm động từ** (`Sinh khóa chống gửi lặp`) | `rounded=1;arcSize=20;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;` |
| **Decision / Merge** | Hình thoi (`38×38`). Decision: 1 vào → nhiều ra có `[guard]`; Merge: nhiều vào → 1 ra | `rhombus;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.5;` |
| **Fork / Join** | Thanh đen đặc dày (`height=6`). Fork: 1 vào → nhiều nhánh đồng thời; Join: đồng bộ chờ đủ nhánh | `rounded=0;html=1;fillColor=#000000;strokeColor=#000000;` |
| **Object Node** | Chữ nhật **góc vuông** (`rounded=0`) ghi `TênThựcThể [TrạngThái]` (VD: `Sự cố [NEW]`). Khi nối trực tiếp vào **Fork (▬)**, luồng qua Object Node là **Object Flow** — bản ghi được nhân bản chuyển tiếp cho cả các nhánh song song | `rounded=0;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;` |
| **UML Note** | Hộp chữ nhật **gấp góc** (`size=14`) nối nét đứt không mũi tên tới Action / Flow để giải thích cơ chế ngầm (VD: Background Sync tự kích hoạt kèm `Idempotency-Key`) | `shape=note;whiteSpace=wrap;html=1;backgroundOutline=1;darkOpacity=0.05;size=14;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.4;fontFamily=Times New Roman;fontColor=#000000;` |
| **Accept Time Event** | Hình đồng hồ cát khi luồng chờ timeout / sự kiện định thời SLA | `shape=collate;html=1;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.5;` |
| **Control Flow** | Mũi tên liền nét vuông góc nối tuần tự các bước | `edgeStyle=orthogonalEdgeStyle;rounded=0;endArrow=open;endFill=0;html=1;strokeColor=#000000;strokeWidth=1.6;fontFamily=Times New Roman;fontColor=#000000;labelBackgroundColor=#FFFFFF;` |
| **Swimlane** | Cột phân trách nhiệm theo Actor / tầng hệ thống | `swimlane;startSize=32;html=1;fillColor=#F8FAFC;strokeColor=#000000;strokeWidth=1.6;fontFamily=Times New Roman;fontColor=#000000;` |

## 3. Quy tắc bố cục Swimlane, `[guard]` & đồng bộ A4

- **Swimlane dọc rõ ràng:** Giới hạn **3–4 làn dọc** mỗi sơ đồ (khổ A4 dọc `~1100–1240 × 1340–1440 px`, hoặc A4 ngang `~1480 × 960 px`), đặt tên làn khớp 1-1 với Actor hoặc tầng kiến trúc thật (VD: `Sinh viên / Giảng viên` | `Client / PWA` | `API Server & Hệ thống`).
- **Hướng đọc tự nhiên:** Luồng đi từ **trên xuống dưới, trái sang phải**; hạn chế tối đa mũi tên quay ngược. Mọi vòng lặp quay lại bước trước phải đi qua một **Decision** có `[guard]` thoát rõ ràng.
- **Điều kiện `[guard]` bằng ngôn ngữ nghiệp vụ:**
  - Mọi nhánh ra từ Decision bắt buộc có nhãn trong ngoặc vuông `[...]` **loại trừ lẫn nhau và phủ kín đầu vào** (VD: `[Có mạng]` / `[Mất mạng]`, `[Có ảnh]` / `[Không có ảnh]`), không viết biểu thức code thô (`!net || err === 409`).
  - Mọi nhãn `[guard]` phải đặt trong **hộp nền trắng `#FFFFFF`** để đường nối không cắt ngang chữ.
- **Action súc tích (1 ý/ô):** Mỗi ô Action chỉ nêu **1 hành động hoặc cụm động từ ngắn (≤ 6–8 từ)** (VD: `Nhập thông tin & gửi báo cáo`, `Phân loại sơ bộ & lưu CSDL`), tránh nhồi 3–4 việc vào một ô. Chi tiết kỹ thuật ngầm (như Background Sync tự gửi lại kèm `Idempotency-Key`) tách ra **UML Note** nối nét đứt vào Action liên quan.
- **Phân biệt dứt khoát Merge và Join:**
  - **Merge (hình thoi)** gom các nhánh rẽ điều kiện từ **Decision** (chỉ cần 1 nhánh tới là đi tiếp).
  - **Join (thanh đen)** đồng bộ các nhánh song song tách từ **Fork** (phải chờ tất cả nhánh hoàn tất mới đi tiếp).
- **Object Flow qua Fork:** Khi đặt **Object Node** (`Thực thể [Trạng thái]`) ngay trước thanh **Fork (▬)**, luồng dữ liệu sẽ truyền bản sao đối tượng cho đồng thời các nhánh song song phía sau; hợp chuẩn UML 2.x khi các tác vụ bất đồng bộ cùng đọc/xử lý bản ghi vừa tạo.
- **Đồng bộ chéo:** Tên Swimlane, bước xử lý và nhánh `[guard]` phải khớp 1-1 với **Đặc tả Use Case** (luồng chính + luồng phụ) và trạng thái trên **Object Node** phải khớp với **Biểu đồ Trạng thái**.

## 4. Checklist 8 lỗi cấm kỵ hay bị trừ điểm

1. Nhầm **Merge (hình thoi)** với **Join (thanh đen)**, hoặc tách `Fork` mà thiếu `Join` / `Flow Final`.
2. Có `> 1` `Initial Node`, hoặc để nhánh cụt không đi về `Activity Final` / `Flow Final`.
3. Dùng nhầm `Activity Final` thay cho `Flow Final` làm dừng luôn nhánh phụ/ngoại tuyến trong khi luồng chính vẫn độc lập.
4. `Decision` thiếu `[guard]`, hai điều kiện trùng lặp không loại trừ nhau, hoặc dùng biểu thức code thô trong `[guard]`.
5. Đặt tên `Action` bằng danh từ thay vì cụm động từ (hoặc nhầm ký hiệu `Object Node` góc vuông với `Action` bo góc).
6. Chia Swimlane không khớp với Actor/tầng hệ thống trong đặc tả Use Case và Sequence/BCE.
7. Mũi tên Control Flow đi xuyên qua khối `Action`, hình thoi hoặc cắt chéo nhiều làn rối mắt.
8. Chữ hoặc đường vẽ/mũi tên còn màu khác `#000000`, hoặc phông khác `Times New Roman`.
