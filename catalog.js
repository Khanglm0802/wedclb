// Cập nhật danh mục, ảnh, giá và email chính thức của CLB khi sẵn sàng nhận đơn.
const shopCatalog = {
  orderEmail: "",
  categories: [
    { id: "club", name: "Sản phẩm CLB" },
    { id: "boards", name: "Bo mạch" },
    { id: "kits", name: "Bộ kit" },
    { id: "tools", name: "Dụng cụ" }
  ],
  products: [
    {
      id: "robot-vo-xam",
      category: "club",
      image: "assets/robot-vo-xam.png",
      imageAlt: "Mặt trước có màn hình biểu cảm và mặt sau để lộ bo mạch của robot vỏ xám",
      price: null,
      name: "Robot mini vỏ xám",
      summary: "Vỏ xám viền hồng, mặt trước hiển thị biểu cảm.",
      details: "Ảnh sản phẩm cho thấy mặt trước và cụm bo mạch bên trong ở mặt sau."
    },
    {
      id: "robot-man-hinh-tron",
      category: "club",
      image: "assets/robot-man-hinh-tron.png",
      imageAlt: "Robot để bàn thân trắng, mặt tròn màu đen và màn hình tròn đặt cạnh",
      price: null,
      name: "Robot để bàn màn hình tròn",
      summary: "Thiết kế thân trắng, màn hình tròn màu đen.",
      details: "Mẫu để bàn có thiết kế mặt tròn hiển thị biểu cảm. Hỏi CLB để biết phiên bản và cấu hình sản phẩm."
    },
    {
      id: "robot-mini-moc-treo",
      category: "club",
      image: "assets/robot-mini-moc-treo.png",
      imageAlt: "Robot mini vỏ trắng, đế đen và quai treo nhỏ ở phía trên",
      price: null,
      name: "Robot mini có móc treo",
      summary: "Mẫu cỡ nhỏ, vỏ trắng và có quai treo.",
      details: "Màn hình trước hiển thị biểu cảm, phần vỏ có quai treo tích hợp ở phía trên."
    },
    {
      id: "dung-cu-cam-tay-do-den",
      category: "club",
      image: "assets/dung-cu-cam-tay-do-den.png",
      imageAlt: "Dụng cụ thân đỏ, tay cầm đen và đầu dạng ống ngắn",
      price: null,
      name: "Dụng cụ cầm tay đỏ đen",
      summary: "Thân đỏ, tay cầm đen và nút bấm ở mặt trước.",
      details: "Hỏi CLB để xác nhận công dụng, kích thước và phiên bản của mẫu trong ảnh."
    },
    {
      id: "mo-hinh-mu-noel",
      category: "club",
      image: "assets/mo-hinh-mu-noel.png",
      imageAlt: "Mô hình nhân vật đội mũ Noel đỏ, quàng khăn đỏ và đứng trên đế giả đá",
      price: null,
      name: "Mô hình nhân vật đội mũ Noel",
      summary: "Nhân vật đội mũ Noel, quàng khăn đỏ và đứng trên đế giả đá.",
      details: "Mô hình trang trí với áo choàng xanh xám và các chi tiết phối màu như trong ảnh."
    },
    {
      id: "bo-nut-bieu-cam",
      category: "club",
      image: "assets/bo-nut-bieu-cam.png",
      imageAlt: "Các mẫu nút cam in biểu cảm, có đế đen hoặc trắng và dây treo màu kem",
      price: null,
      name: "Bộ nút biểu cảm có dây treo",
      summary: "Nút màu cam với nhiều biểu cảm, phối đế đen hoặc trắng.",
      details: "Ảnh có mẫu một nút và mẫu ba nút. Hỏi CLB về các phiên bản hiện có."
    },
    {
      id: "esp32", category: "boards", photo: "esp32", price: 125000,
      name: "ESP32 DevKit V1",
      summary: "Bo mạch phát triển tích hợp Wi-Fi và Bluetooth.",
      details: "Dùng để làm quen với lập trình vi điều khiển, đọc cảm biến và thử nghiệm các dự án IoT."
    },
    {
      id: "uno", category: "boards", photo: "uno", price: 145000,
      name: "Arduino Uno R3",
      summary: "Bo mạch thực hành lập trình và điều khiển cơ bản.",
      details: "Phù hợp cho bài tập với LED, nút nhấn và cảm biến. Có thể lập trình qua cổng USB trên bo mạch."
    },
    {
      id: "breadboard", category: "kits", photo: "breadboard", price: 89000,
      name: "Kit lắp mạch cơ bản",
      summary: "Breadboard, dây nối, đèn LED và điện trở.",
      details: "Dùng để ráp thử các mạch điện áp thấp trên breadboard và thay đổi cách nối trong lúc thực hành."
    },
    {
      id: "multimeter", category: "tools", photo: "multimeter", price: 159000,
      name: "Đồng hồ vạn năng số",
      summary: "Dụng cụ đo kiểm cho mạch điện tử thực hành.",
      details: "Dùng để đo điện áp, điện trở và kiểm tra thông mạch trên các bộ mạch điện áp thấp."
    }
  ]
};

if (typeof module !== "undefined") module.exports = shopCatalog;
