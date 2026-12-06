# Bản đồ địa hình 3D phường Yên Bái

Web hiển thị địa hình 3D từ mô hình độ cao, cùng 87 điểm trượt lở/nguy cơ trong bộ dữ liệu. Có thể xoay, thu phóng, tìm kiếm, lọc trạng thái, xem thông tin từng điểm và bật/tắt các lớp đường, công trình, mặt nước. Chế độ ảnh vệ tinh tải trực tuyến từ Esri World Imagery; nếu không truy cập được, ứng dụng trở về nền địa hình có sẵn.

## Chạy bằng Docker

Cần cài Docker và Docker Compose. Tại thư mục dự án:

```bash
docker compose up --build -d
```

Mở **http://localhost:18087**. Dừng ứng dụng bằng `docker compose down`. Cổng có thể đổi trong `compose.yaml` (ví dụ `8080:8000`). Lần build đầu cần tải image Python từ registry nếu chưa có sẵn.

Có thể thử trực tiếp khi đã cài Python 3: `python3 -m http.server 18087 --directory web`.

## Điều khiển bản đồ

- Cuộn chuột để phóng to tại vị trí con trỏ; nút +/− phóng to hoặc thu nhỏ từ tâm. Mức zoom từ 0,55× đến 16×.
- Kéo để xoay; giữ Shift và kéo hoặc kéo chuột phải để di chuyển. Trên thiết bị cảm ứng, chọn nút ✥ để chuyển sang chế độ di chuyển. Nút hình nhà đặt lại góc nhìn.
- Bảng **Tổng hợp** (góc phải) cho biết số nhà, cơ sở thiết yếu trong vùng, thống kê theo địa bàn cũ (bấm để lọc) và 10 điểm cần kiểm tra trước. **Bộ lọc** trên thanh tiêu đề lọc theo địa bàn, mức ưu tiên, độ tin cậy, có nhà hoặc vết trượt Yagi gần.
- Danh sách vị trí sắp xếp được theo ưu tiên, tên hoặc mã, và **Xuất CSV** (mở bằng Excel) đúng các điểm đang lọc.
- Mỗi điểm có link riêng dạng `http://localhost:18087/#VN15-05938`; phiếu chi tiết có nút chép tọa độ, mở Google Maps, chép link và **In phiếu** (in hoặc lưu PDF kèm ảnh bản đồ).
- Phóng đại không tạo thêm độ chi tiết thực so với ảnh và DEM nguồn; các lớp công trình và đường có thể làm thao tác chậm hơn khi bật.

## Dữ liệu và giới hạn

Thư mục `data/` chứa dữ liệu gốc và được giữ cục bộ, không đưa lên GitHub; nếu có sẵn, phần mô tả nằm trong `data/README.md`. Bản web sử dụng DEM WGS84 và lớp `truot_lo_phuong_Yen_Bai.gpkg`; tệp Excel 90 dòng chưa được đối chiếu và hợp nhất với 87 điểm trong lớp này. Màu cờ thể hiện **mức ưu tiên kiểm tra**: điểm 0–100 tự tính từ số nhà trong 100 m (35), số vết trượt Yagi trong 300 m (20), độ dốc (20), đã từng xảy ra trượt (15) và khoảng cách tới đứt gãy (10); ngưỡng Rất cao ≥ 55, Cao ≥ 40, Trung bình ≥ 25. Trọng số chỉ mang tính minh họa (xem `computePriority` trong `web/app.js`), không phải mức cảnh báo chính thức. Đây không phải hệ thống cảnh báo thời gian thực; dữ liệu cần được kiểm chứng trước khi sử dụng cho quyết định an toàn.

Mô hình lấy mẫu DEM để chạy trong trình duyệt và phóng đại độ cao để dễ nhìn. Lớp ảnh vệ tinh cần Internet và WebGL; chất lượng ảnh tùy nguồn Esri, không làm tăng độ phân giải của DEM gốc. Ảnh được tải trực tiếp về trình duyệt và không đóng gói trong image Docker. Các lớp đường, công trình và mặt nước lấy từ OpenStreetMap trong `nen_phuong_Yen_Bai.gpkg`; chỉ các đối tượng có dữ liệu địa hình phù hợp được vẽ. Công trình được dựng theo dấu chân với chiều cao minh họa đồng nhất, không phải chiều cao thực. Dữ liệu gốc không có vị trí cây hoặc ảnh vệ tinh; ảnh vệ tinh được cung cấp trực tuyến. Các vị trí không có ô độ cao hợp lệ ở gần sẽ không vẽ trên địa hình nhưng vẫn có trong danh sách. Chưa tích hợp mưa, các vùng vết trượt vệ tinh, cờ IoT hoặc thông báo tự động.

Tệp `web/assets/data.json` chứa dữ liệu đã xử lý từ dữ liệu gốc (địa hình, vị trí trượt lở và các lớp bản đồ), được lưu trong kho mã và đóng gói sẵn trong image để ứng dụng chạy được mà không cần thư mục `data/`. Nếu dữ liệu gốc thay đổi, chạy `python3 scripts/prepare_data.py` với thư viện Pillow rồi build lại image. Quá trình build và chạy ứng dụng không cần Pillow.
