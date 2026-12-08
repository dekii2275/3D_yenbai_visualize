# Bản đồ địa hình 3D phường Yên Bái

Web hiển thị địa hình 3D từ mô hình độ cao, cùng 87 điểm trượt lở/nguy cơ trong bộ dữ liệu. Có thể xoay, thu phóng, tìm kiếm, lọc trạng thái, xem thông tin từng điểm và bật/tắt các lớp đường, công trình, mặt nước. Chế độ ảnh vệ tinh tải trực tuyến từ Esri World Imagery; nếu không truy cập được, ứng dụng trở về nền địa hình có sẵn.

## Chạy bằng Docker

Cần cài Docker và Docker Compose. Tại thư mục dự án:

```bash
docker compose up --build -d
```

Mở **http://localhost:18087**. Dừng ứng dụng bằng `docker compose down`. Cổng có thể đổi trong `compose.yaml` (ví dụ `8080:8000`). Lần build đầu cần tải image Python từ registry nếu chưa có sẵn.

Có thể thử trực tiếp khi đã cài Python 3: `python3 -m http.server 18087 --directory web`.

## Phát triển và kiểm tra mã

Ứng dụng là web tĩnh, không cần bước build JavaScript. Node.js **22.13 trở lên** và Python **3.12 trở lên** được dùng cho các công cụ phát triển. Cài các phiên bản công cụ đã khóa:

```bash
npm ci
python -m venv .venv
```

Kích hoạt môi trường Python bằng `.venv\Scripts\activate.bat` trên Windows CMD hoặc `source .venv/bin/activate` trên macOS/Linux, sau đó:

```bash
python -m pip install -r requirements-dev.txt
npm run check
python -m ruff check .
python -m ruff format --check .
python -m compileall -q scripts
```

Trên PowerShell nếu `npm.ps1` bị chặn bởi execution policy, dùng `npm.cmd` thay cho `npm`. Có thể gọi trực tiếp `.venv\Scripts\python.exe` thay cho `python` để dùng môi trường ảo mà không cần kích hoạt.

Định dạng mã bằng `npm run format` và `python -m ruff format .`. Prettier chuẩn hóa JavaScript, HTML, CSS, JSON cấu hình, YAML và Markdown; Ruff chuẩn hóa và kiểm tra Python. ESLint phát hiện lỗi JavaScript và mã không dùng. `.editorconfig` cùng `.gitattributes` thống nhất UTF-8, thụt lề và xuống dòng giữa các hệ điều hành.

`npm test` kiểm tra mái lõm, chiều cao nhà, toàn bộ công trình trong dữ liệu và kích thước DEM gốc. GitHub Actions tự chạy các bước kiểm tra khi push hoặc mở pull request. Dữ liệu sinh tự động `web/assets/data.json` được giữ dạng JSON gọn; thư mục dữ liệu gốc `data/` không được commit. Chỉ cần cài thêm Pillow khi chạy lại `scripts/prepare_data.py` từ dữ liệu gốc.

## Điều khiển bản đồ

- Cuộn chuột để phóng to tại vị trí con trỏ; nút +/− phóng to hoặc thu nhỏ từ tâm. Mức zoom từ 0,55× đến 16×.
- Sa bàn giữ đủ lưới DEM gốc **496 × 359** mẫu. **7.968 công trình** được dựng bằng WebGL, có tường, mái, bóng nền và chi tiết cửa khi phóng gần; nhà được che khuất theo địa hình. Bật **Đồng mức địa hình · 10 m** để đọc độ cao, phóng từ 3× để xem thêm tên đường. Bề mặt dùng texture tối đa 4096 × 4096, mipmap và lọc theo góc nhìn; ảnh vệ tinh tải bản nhỏ trước rồi nâng độ nét khi kết nối cho phép.
- Kéo để xoay; giữ Shift và kéo hoặc kéo chuột phải để di chuyển. Nút hình nhà đặt lại góc nhìn.
- Bảng **Tổng hợp** (góc phải) cho biết số nhà, cơ sở thiết yếu trong vùng, thống kê theo địa bàn cũ (bấm để lọc) và 10 điểm cần kiểm tra trước. **Bộ lọc** trên thanh tiêu đề lọc theo địa bàn, mức ưu tiên, độ tin cậy, có nhà hoặc vết trượt Yagi gần.
- Danh sách vị trí sắp xếp được theo ưu tiên, tên hoặc mã, và **Xuất CSV** (mở bằng Excel) đúng các điểm đang lọc.
- Mỗi điểm có link riêng dạng `http://localhost:18087/#VN15-05938`; phiếu chi tiết có nút chép tọa độ, mở Google Maps, chép link và **In phiếu** (in hoặc lưu PDF kèm ảnh bản đồ).
- Phóng đại không tạo thêm độ chi tiết thực so với ảnh và DEM nguồn; các lớp công trình và đường có thể làm thao tác chậm hơn khi bật.

## Dữ liệu và giới hạn

Thư mục `data/` chứa dữ liệu gốc và được giữ cục bộ, không đưa lên GitHub; nếu có sẵn, phần mô tả nằm trong `data/README.md`. Bản web sử dụng DEM WGS84 và lớp `truot_lo_phuong_Yen_Bai.gpkg`; tệp Excel 90 dòng chưa được đối chiếu và hợp nhất với 87 điểm trong lớp này. Màu cờ thể hiện **mức ưu tiên kiểm tra**: điểm 0–100 tự tính từ số nhà trong 100 m (35), số vết trượt Yagi trong 300 m (20), độ dốc (20), đã từng xảy ra trượt (15) và khoảng cách tới đứt gãy (10); ngưỡng Rất cao ≥ 55, Cao ≥ 40, Trung bình ≥ 25. Trọng số chỉ mang tính minh họa (xem `computePriority` trong `web/app.js`), không phải mức cảnh báo chính thức. Đây không phải hệ thống cảnh báo thời gian thực; dữ liệu cần được kiểm chứng trước khi sử dụng cho quyết định an toàn.

Mô hình giữ toàn bộ mẫu DEM WGS84 được cung cấp và phóng đại địa hình để dễ nhìn; nội suy khi đặt điểm không bổ sung thông tin đo đạc mới. Lớp ảnh vệ tinh cần Internet và WebGL; chất lượng ảnh tùy nguồn Esri, không làm tăng độ phân giải của DEM gốc. Ảnh được tải trực tiếp về trình duyệt và không đóng gói trong image Docker. Các lớp đường, công trình và mặt nước lấy từ OpenStreetMap trong `nen_phuong_Yen_Bai.gpkg`; chỉ các đối tượng có dữ liệu địa hình phù hợp được vẽ. Công trình dùng dấu chân gốc, tường cao minh họa 6 m theo tỷ lệ mặt bằng, mái dốc thêm 2 m cho dấu chân gần chữ nhật; hình mái, cửa, vật liệu và phần móng trên sườn dốc đều minh họa, không phải khảo sát kiến trúc thực tế. Dữ liệu gốc không có vị trí cây hoặc ảnh vệ tinh; ảnh vệ tinh được cung cấp trực tuyến. Các vị trí không có ô độ cao hợp lệ ở gần sẽ không vẽ trên địa hình nhưng vẫn có trong danh sách. Chưa tích hợp mưa, cờ IoT hoặc thông báo tự động.

Tệp `web/assets/data.json` chứa dữ liệu đã xử lý từ dữ liệu gốc (địa hình, vị trí trượt lở và các lớp bản đồ), được lưu trong kho mã và đóng gói sẵn trong image để ứng dụng chạy được mà không cần thư mục `data/`. Nếu dữ liệu gốc thay đổi, chạy `python3 scripts/prepare_data.py` với thư viện Pillow rồi build lại image. Quá trình build và chạy ứng dụng không cần Pillow.
