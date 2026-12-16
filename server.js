"use strict";

const { createServer } = require("node:http");
const { readFile } = require("node:fs/promises");
const { join } = require("node:path");
const { createHash, randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");
const { openDatabase } = require("./database");
const catalog = require("./catalog");

const deriveKey = promisify(scrypt);
const scryptOptions = { N: 2 ** 15, r: 8, p: 3, maxmem: 48 * 1024 ** 2 };
const sessionLifetime = 12 * 60 * 60;
const sessionCookie = "btec_session";
const rateWindow = 15 * 60 * 1000;
const maxProductImage = 2 * 1024 ** 2;
const requestStatuses = new Set(["new", "in_progress", "completed"]);
const supportTopics = new Set(["Tìm hiểu điện tử", "Bài thực hành môn học", "Đồ án và sản phẩm", "Thông tin và giá sản phẩm"]);
const orderStatuses = new Set(["new", "confirmed", "completed", "cancelled"]);
const deliveryModes = new Set(["shipping", "pickup"]);
const baseProducts = new Map(catalog.products.map(product => [product.id, product]));
const contentTypes = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg"
};
const publicFiles = new Set([
  "index.html", "san-pham.html", "ho-tro-ky-thuat.html", "dat-lam-rieng.html", "tai-khoan.html", "admin.html",
  "theo-doi-yeu-cau.html", "theo-doi-yeu-cau.js", "request-thread.js",
  "styles.css", "app.js", "ho-tro-ky-thuat.js", "dat-lam-rieng.js", "account.js", "account-icon.js", "admin.js"
]);
const loginPage = "/dang-nhap.html";
const protectedPages = new Set([
  "/", "/index.html", "/san-pham.html", "/ho-tro-ky-thuat.html", "/dat-lam-rieng.html",
  "/tai-khoan.html", "/theo-doi-yeu-cau.html", "/admin.html"
]);
const guestApi = new Set([
  "GET /api/session", "POST /api/login", "POST /api/register", "POST /api/admin/setup", "POST /api/logout"
]);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(response, status, data, headers = {}) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...headers });
  response.end(JSON.stringify(data));
}

function redirect(response, destination) {
  response.writeHead(302, { Location: destination });
  response.end();
}

function textField(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeEmail(value) {
  return textField(value).toLowerCase();
}

function validEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email);
}

function validPhone(phone) {
  return phone.length <= 25 && /^\+?[0-9][0-9. ()-]*$/.test(phone) && /^\d{9,15}$/.test(phone.replace(/\D/g, ""));
}

function requestCode(id, kind) {
  return `${kind === "support" ? "HT" : "YC"}-${String(id).padStart(4, "0")}`;
}

function validRequestKey(key) {
  return typeof key === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(key);
}

function orderCode(id) {
  return `DH-${String(id).padStart(4, "0")}`;
}

function isStaff(user) {
  return user?.role === "admin" || user?.role === "deputy_admin";
}

async function readJson(request, limit = 8192) {
  if (request.headers["content-type"]?.split(";")[0].trim() !== "application/json") {
    throw new HttpError(415, "Yêu cầu cần dùng định dạng JSON.");
  }
  const chunks = [];
  let size = 0;
  let tooLarge = false;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) tooLarge = true;
    if (!tooLarge) chunks.push(chunk);
  }
  if (tooLarge) throw new HttpError(413, "Nội dung yêu cầu quá dài.");

  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch {
    // Invalid JSON follows the same response as a non-object body.
  }
  throw new HttpError(400, "Nội dung yêu cầu không hợp lệ.");
}

function readProductImage(input) {
  if (input === undefined) return null;
  const parsed = typeof input === "string" && /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(input);
  if (!parsed) throw new HttpError(400, "Ảnh phải ở định dạng PNG, JPG hoặc WebP.");
  const [, type, encoded] = parsed;
  const bytes = Buffer.from(encoded, "base64");
  const matchesType = {
    "image/jpeg": bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])),
    "image/png": bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    "image/webp": bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP"
  };
  if (bytes.length < 12 || bytes.length > maxProductImage || !matchesType[type]) {
    throw new HttpError(400, "Ảnh không hợp lệ hoặc lớn hơn 2 MB.");
  }
  return { type, bytes };
}

function productField(value, maximum) {
  if (value === undefined) return null;
  if (typeof value !== "string" || value.length > maximum) {
    throw new HttpError(400, "Nội dung mô tả sản phẩm quá dài hoặc không hợp lệ.");
  }
  return value.trim();
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, 64, scryptOptions);
  return `${salt.toString("hex")}.${key.toString("hex")}`;
}

async function matchesPassword(password, record) {
  const [salt, hash] = record ? record.split(".") : ["00".repeat(16), "00".repeat(64)];
  const key = await deriveKey(password, Buffer.from(salt, "hex"), 64, scryptOptions);
  return timingSafeEqual(key, Buffer.from(hash, "hex")) && Boolean(record);
}

function tokenHash(token) {
  return createHash("sha256").update(token).digest("hex");
}

function getToken(request) {
  const cookie = request.headers.cookie?.split(";").map(value => value.trim()).find(value => value.startsWith(`${sessionCookie}=`));
  const token = cookie?.slice(sessionCookie.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(token ?? "") ? token : "";
}

function sessionHeader(token, lifetime) {
  return { "Set-Cookie": `${sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${lifetime}` };
}

function createSite({ filename = join(__dirname, "data", "shop.sqlite") } = {}) {
  const db = openDatabase(filename);
  const setupCode = db.hasAdmin.get() ? "" : randomBytes(12).toString("hex");
  const attempts = new Map();
  const staffStreams = new Set();
  let activeChecks = 0;

  function broadcastStaffEvent(event, payload) {
    const message = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const stream of staffStreams) {
      if (!stream.destroyed) stream.write(message);
    }
  }

  function currentUser(request) {
    const token = getToken(request);
    return token ? db.findSession.get(tokenHash(token), Date.now()) ?? null : null;
  }

  function startSession(request, response, user, status) {
    const previousToken = getToken(request);
    if (previousToken) db.deleteSession.run(tokenHash(previousToken));
    const token = randomBytes(32).toString("base64url");
    const now = Date.now();
    db.deleteExpiredSessions.run(now);
    db.createSession.run(tokenHash(token), user.id, now + sessionLifetime * 1000);
    json(response, status, { user }, sessionHeader(token, sessionLifetime));
  }

  function requireStaff(request) {
    const user = currentUser(request);
    if (!user) throw new HttpError(401, "Vui lòng đăng nhập.");
    if (!isStaff(user)) throw new HttpError(403, "Tài khoản này không có quyền quản trị.");
    return user;
  }

  function catalogProducts() {
    const overrides = new Map(db.listProductOverrides.all().map(product => [product.id, product]));
    const added = [...overrides.keys()].filter(id => !baseProducts.has(id)).map(id => ({ id, category: "club" }));
    return [...added.reverse(), ...catalog.products].map(product => {
      const saved = overrides.get(product.id);
      if (!saved) return { ...product, visible: 1, version: 0 };
      return {
        ...product,
        name: saved.name,
        price: saved.price,
        visible: saved.visible,
        version: saved.version,
        summary: saved.summary ?? product.summary ?? "",
        details: saved.details ?? product.details ?? "",
        ...(saved.image_type ? { image: `/anh-san-pham/${product.id}`, imageAlt: saved.name } : {})
      };
    });
  }

  function adminProduct({ id, name, price, summary, details, image, version, visible }) {
    return { id, name, price, summary, details, image, version, visible: Boolean(visible) };
  }

  function limitAttempts(key) {
    const now = Date.now();
    const rate = attempts.get(key) ?? { count: 0, until: 0 };
    if (rate.until <= now) {
      rate.count = 0;
      rate.until = now + rateWindow;
    }
    if (rate.count >= 15 || activeChecks >= 4) {
      throw new HttpError(429, "Có quá nhiều yêu cầu. Vui lòng thử lại sau.");
    }
    rate.count += 1;
    attempts.set(key, rate);
  }

  async function handleAccountAction(path, request, response) {
    const input = await readJson(request);
    const email = normalizeEmail(input.email);
    const password = typeof input.password === "string" ? input.password : "";
    if (!validEmail(email) || password.length < 15 || password.length > 128) {
      throw new HttpError(400, "Nhập email hợp lệ và mật khẩu từ 15 đến 128 ký tự.");
    }

    const rateKey = `${request.socket.remoteAddress}:${path}`;
    limitAttempts(rateKey);
    activeChecks += 1;
    try {
      if (path === "/api/login") {
        const account = db.findUser.get(email);
        if (!await matchesPassword(password, account?.password_hash)) {
          throw new HttpError(401, "Email hoặc mật khẩu chưa đúng.");
        }
        const { id, name, role } = account;
        startSession(request, response, { id, name, email, role }, 200);
        return;
      }

      const name = textField(input.name);
      if (!name || name.length > 100) throw new HttpError(400, "Họ tên phải có từ 1 đến 100 ký tự.");
      const settingUp = path === "/api/admin/setup";
      if (settingUp) {
        const code = Buffer.from(textField(input.code));
        const expected = Buffer.from(setupCode);
        if (!setupCode || db.hasAdmin.get()) throw new HttpError(409, "Trang quản trị đã được thiết lập.");
        if (code.length !== expected.length || !timingSafeEqual(code, expected)) {
          throw new HttpError(403, "Mã thiết lập chưa đúng. Xem mã trong cửa sổ chạy website.");
        }
      }
      if (db.findUser.get(email)) throw new HttpError(409, "Email này đã được đăng ký. Hãy dùng email khác.");
      const passwordHash = await hashPassword(password);
      const create = settingUp ? db.createAdmin : db.createCustomer;
      const user = create.get(name, email, passwordHash, Date.now());
      if (!user) throw new HttpError(409, "Tài khoản đã tồn tại hoặc trang quản trị đã được thiết lập.");
      startSession(request, response, user, 201);
    } finally {
      activeChecks -= 1;
    }
  }

  async function saveProduct(id, request, response) {
    const creating = !id;
    if (!creating && !catalogProducts().some(product => product.id === id)) {
      throw new HttpError(404, "Không tìm thấy sản phẩm.");
    }
    const input = await readJson(request, Math.ceil(maxProductImage / 3) * 4 + 8192);
    const name = textField(input.name);
    const { price, visible } = input;
    const version = creating ? 0 : input.version;
    if (!name || name.length > 120 || typeof visible !== "boolean" || !Number.isSafeInteger(version) || version < 0) {
      throw new HttpError(400, "Tên, trạng thái hoặc phiên bản sản phẩm không hợp lệ.");
    }
    if (price !== null && (!Number.isSafeInteger(price) || price < 0 || price > 999999999)) {
      throw new HttpError(400, "Nhập giá nguyên từ 0 đến 999.999.999 đồng hoặc để trống.");
    }
    const summary = productField(input.summary, 180);
    const details = productField(input.details, 1200);
    const image = readProductImage(input.image);
    if (creating && !image) throw new HttpError(400, "Hãy chọn ảnh cho sản phẩm mới.");
    const productId = creating ? `san-pham-${randomBytes(8).toString("hex")}` : id;
    const updated = db.saveProduct({ id: productId, name, price, visible, version, summary, details, image });
    if (!updated) throw new HttpError(409, "Sản phẩm vừa thay đổi. Tải lại danh sách rồi lưu lại.");
    json(response, creating ? 201 : 200, { product: adminProduct(catalogProducts().find(product => product.id === productId)) });
  }

  async function createCustomRequest(request, response, kind = "custom") {
    const input = await readJson(request);
    const name = textField(input.name);
    const email = normalizeEmail(input.email);
    const subject = textField(input.subject);
    const description = textField(input.description);
    const reference = textField(input.reference);
    const { key } = input;
    const quantity = kind === "support" ? 1 : input.quantity;
    const topic = kind === "support" ? textField(input.topic) : "";
    if (!validRequestKey(key)) {
      throw new HttpError(400, "Mã gửi yêu cầu không hợp lệ. Hãy tải lại trang.");
    }
    if (!name || name.length > 100 || !validEmail(email)) {
      throw new HttpError(400, "Nhập họ tên và email liên hệ hợp lệ.");
    }
    if (!subject || subject.length > 120 || !description || description.length > 1600) {
      throw new HttpError(400, "Nhập tên sản phẩm và mô tả yêu cầu trong độ dài cho phép.");
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
      throw new HttpError(400, "Số lượng phải là số nguyên từ 1 đến 999.");
    }
    if (kind === "support" && !supportTopics.has(topic)) {
      throw new HttpError(400, "Hãy chọn chủ đề hỗ trợ.");
    }
    if (reference) {
      const link = URL.parse(reference);
      if (reference.length > 500 || !link || !["https:", "http:"].includes(link.protocol) || link.username || link.password) {
        throw new HttpError(400, "Đường dẫn tham khảo phải là một địa chỉ HTTP hoặc HTTPS hợp lệ.");
      }
    }
    const createdAt = Date.now();
    const userId = currentUser(request)?.id ?? null;
    const saved = db.createCustomRequest.get(key, name, email, subject, quantity, description, reference, createdAt, kind, topic, userId);
    if (saved) {
      const code = requestCode(saved.id, kind);
      broadcastStaffEvent("custom_request", {
        request: { id: saved.id, code, name, email, subject, quantity, description, reference, kind, topic, createdAt, status: "new", version: 1 }
      });
      return json(response, 201, { code });
    }

    const existing = db.findCustomRequest.get(key);
    if (existing?.deletedAt != null) throw new HttpError(409, "Yêu cầu này đã được xóa. Hãy tải lại trang để gửi yêu cầu mới.");
    const sameRequest = existing && Object.entries({ name, email, subject, quantity, description, reference, kind, topic })
      .every(([field, value]) => existing[field] === value);
    if (!sameRequest) throw new HttpError(409, "Lần gửi trước đã được lưu với nội dung khác. Hãy tải lại trang để gửi yêu cầu mới.");
    return json(response, 200, { code: requestCode(existing.id, kind) });
  }

  async function updateCustomRequest(id, request, response) {
    const { status, version } = await readJson(request);
    if (!requestStatuses.has(status) || !Number.isSafeInteger(version) || version < 1 || !Number.isSafeInteger(id)) {
      throw new HttpError(400, "Trạng thái yêu cầu không hợp lệ.");
    }
    const updated = db.updateCustomRequest.get(status, id, version);
    if (!updated) throw new HttpError(409, "Yêu cầu vừa thay đổi. Hãy tải lại danh sách.");
    broadcastStaffEvent("request_status", { id, ...updated });
    json(response, 200, { request: updated });
  }

  function listCustomRequests() {
    return db.listCustomRequests.all().map(entry => ({ ...entry, code: requestCode(entry.id, entry.kind) }));
  }

  function threadDetails(entry, includeTracking = false) {
    const { id, trackingKey, ...request } = entry;
    return {
      request: {
        ...request, code: requestCode(id, entry.kind),
        ...(includeTracking ? { trackingKey } : {})
      },
      messages: db.listRequestMessages.all(id)
    };
  }

  function sendRequestMessage(response, entry, author, messageKey, value) {
    const body = textField(value);
    if (!validRequestKey(messageKey) || !body || body.length > 1400) {
      throw new HttpError(400, "Nhập phản hồi từ 1 đến 1.400 ký tự.");
    }
    const result = db.appendRequestMessage({ id: entry.id, author, key: messageKey, body, createdAt: Date.now() });
    if (!result.matches) throw new HttpError(409, "Lần gửi trước đã được lưu với nội dung khác. Hãy tải lại phần trao đổi.");
    const updated = db.findStaffRequestThread.get(entry.id);
    if (result.added) {
      broadcastStaffEvent("request_message", {
        id: entry.id, status: updated.status, version: updated.version, author,
        code: requestCode(entry.id, entry.kind)
      });
    }
    json(response, result.added ? 201 : 200, threadDetails(updated, author === "staff"));
  }

  async function createOrder(request, response, userId) {
    const input = await readJson(request);
    const name = textField(input.name);
    const phone = textField(input.phone);
    const delivery = input.delivery === undefined ? "shipping" : textField(input.delivery);
    const rawAddress = textField(input.address);
    const note = typeof input.note === "string" ? input.note.trim() : "";
    const { key, items } = input;
    if (typeof key !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(key)) {
      throw new HttpError(400, "Mã gửi đơn hàng không hợp lệ. Hãy tải lại trang.");
    }
    if (!name || name.length > 100 || !validPhone(phone)) {
      throw new HttpError(400, "Nhập họ tên và số điện thoại liên hệ hợp lệ (9–15 chữ số).");
    }
    if (!deliveryModes.has(delivery)) {
      throw new HttpError(400, "Hình thức nhận hàng không hợp lệ.");
    }
    if (delivery === "shipping" && (!rawAddress || rawAddress.length > 300)) {
      throw new HttpError(400, "Vui lòng nhập địa chỉ nhận hàng (tối đa 300 ký tự).");
    }
    if (rawAddress.length > 300) {
      throw new HttpError(400, "Địa chỉ không vượt quá 300 ký tự.");
    }
    const address = delivery === "pickup"
      ? (rawAddress || "Nhận tại CLB · BTEC FPT Cần Thơ")
      : rawAddress;
    if (typeof input.note === "string" && note.length > 500) {
      throw new HttpError(400, "Ghi chú không vượt quá 500 ký tự.");
    }
    if (!Array.isArray(items) || items.length < 1 || items.length > 50) {
      throw new HttpError(400, "Giỏ hàng cần có ít nhất một sản phẩm hợp lệ.");
    }

    const available = new Map(
      catalogProducts()
        .filter(product => product.visible && Number.isSafeInteger(product.price) && product.price >= 0)
        .map(product => [product.id, product])
    );
    const seen = new Set();
    const resolvedItems = [];
    let total = 0;
    for (const entry of items) {
      if (!entry || typeof entry !== "object" || typeof entry.id !== "string" || !Number.isInteger(entry.quantity) || entry.quantity < 1 || entry.quantity > 99 || seen.has(entry.id)) {
        throw new HttpError(400, "Danh sách sản phẩm đặt hàng không hợp lệ.");
      }
      seen.add(entry.id);
      const product = available.get(entry.id);
      if (!product) {
        throw new HttpError(400, "Một số sản phẩm trong giỏ đã thay đổi hoặc ngừng bán. Hãy tải lại trang.");
      }
      resolvedItems.push({ id: product.id, name: product.name, price: product.price, quantity: entry.quantity });
      total += product.price * entry.quantity;
    }

    const createdAt = Date.now();
    const saved = db.createOrder({ key, userId, name, phone, delivery, address, note, total, items: resolvedItems, createdAt });
    if (saved) {
      const code = orderCode(saved.id);
      broadcastStaffEvent("order", {
        order: {
          id: saved.id,
          code,
          name,
          phone,
          delivery,
          address,
          note,
          total: saved.total,
          createdAt,
          status: "new",
          version: 1,
          items: resolvedItems.map(({ id: productId, name: itemName, price, quantity }) => ({
            productId,
            name: itemName,
            price,
            quantity
          }))
        },
        newOrdersCount: db.countNewOrders.get().count
      });
      return json(response, 201, { code, total: saved.total });
    }

    const existing = db.findOrder(key);
    const sameOrder = existing
      && existing.userId === userId
      && existing.name === name
      && existing.phone === phone
      && existing.delivery === delivery
      && existing.address === address
      && existing.note === note
      && existing.items.length === resolvedItems.length
      && existing.items.every((item, index) => item.id === resolvedItems[index].id && item.quantity === resolvedItems[index].quantity);
    if (!sameOrder) {
      throw new HttpError(409, "Lần đặt trước đã được lưu với nội dung khác. Hãy mở lại giỏ hàng để gửi đơn mới.");
    }
    return json(response, 200, { code: orderCode(existing.id), total: existing.total });
  }

  async function updateOrder(id, request, response) {
    const { status, version } = await readJson(request);
    if (!orderStatuses.has(status) || !Number.isSafeInteger(version) || version < 1 || !Number.isSafeInteger(id)) {
      throw new HttpError(400, "Trạng thái đơn hàng không hợp lệ.");
    }
    const updated = db.updateOrder.get(status, id, version);
    if (!updated) throw new HttpError(409, "Đơn hàng vừa thay đổi. Hãy tải lại danh sách.");
    broadcastStaffEvent("order_status", {
      id,
      status: updated.status,
      version: updated.version,
      newOrdersCount: db.countNewOrders.get().count
    });
    json(response, 200, { order: updated });
  }

  async function dispatch(request, response) {
    const address = server.address();
    const allowedHosts = [`127.0.0.1:${address.port}`, `localhost:${address.port}`];
    if (!allowedHosts.includes(request.headers.host)) throw new HttpError(400, "Địa chỉ truy cập không hợp lệ.");
    const origin = `http://${request.headers.host}`;
    const url = new URL(request.url, origin);
    if (url.origin !== origin) throw new HttpError(400, "Địa chỉ truy cập không hợp lệ.");
    const path = url.pathname;
    const method = request.method;
    const reading = method === "GET" || method === "HEAD";
    const user = currentUser(request);

    if (path.startsWith("/api/")) {
      if (!reading && request.headers.origin !== origin) throw new HttpError(403, "Yêu cầu phải đến từ website này.");
      if (!user && !guestApi.has(`${method} ${path}`)) {
        throw new HttpError(401, "Vui lòng đăng nhập để tiếp tục.");
      }
      if (path === "/api/session" && method === "GET") {
        const user = currentUser(request);
        return json(response, 200, {
          user,
          setupRequired: !db.hasAdmin.get(),
          ...(isStaff(user) ? { newOrdersCount: db.countNewOrders.get().count } : {})
        });
      }
      if (path === "/api/admin/events" && method === "GET") {
        requireStaff(request);
        request.socket.setTimeout(0);
        response.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          "Connection": "keep-alive"
        });
        response.write(`event: sync\ndata: ${JSON.stringify({ newOrdersCount: db.countNewOrders.get().count })}\n\n`);
        staffStreams.add(response);
        const heartbeat = setInterval(() => {
          if (!response.destroyed) response.write(": ping\n\n");
        }, 20000);
        heartbeat.unref();
        request.on("close", () => {
          clearInterval(heartbeat);
          staffStreams.delete(response);
        });
        return;
      }
      if (path === "/api/logout" && method === "POST") {
        const token = getToken(request);
        if (token) db.deleteSession.run(tokenHash(token));
        return json(response, 200, { user: null }, sessionHeader("", 0));
      }
      if (["/api/login", "/api/register", "/api/admin/setup"].includes(path) && method === "POST") {
        return handleAccountAction(path, request, response);
      }
      if (path === "/api/custom-requests" && method === "POST") {
        return createCustomRequest(request, response);
      }
      if (path === "/api/support-requests" && method === "POST") {
        return createCustomRequest(request, response, "support");
      }
      if (path === "/api/my-requests" && method === "GET") {
        const user = currentUser(request);
        if (!user) throw new HttpError(401, "Bạn có thể đăng nhập để xem các yêu cầu đã gửi bằng tài khoản.");
        return json(response, 200, {
          requests: db.listOwnRequestThreads.all(user.id).map(({ id, ...entry }) => ({
            ...entry, code: requestCode(id, entry.kind)
          }))
        });
      }
      if ((path === "/api/request-thread" || path === "/api/request-thread/messages") && method === "POST") {
        const input = await readJson(request);
        const entry = validRequestKey(input.key) ? db.findRequestThread.get(input.key) : null;
        if (!entry) throw new HttpError(404, "Không tìm thấy yêu cầu từ liên kết này.");
        if (path.endsWith("/messages")) return sendRequestMessage(response, entry, "customer", input.messageKey, input.body);
        return json(response, 200, threadDetails(entry));
      }
      if (path === "/api/orders" && method === "POST") {
        return createOrder(request, response, user.id);
      }
      if (path === "/api/admin/overview" && method === "GET") {
        const user = requireStaff(request);
        const canViewCustomers = user.role === "admin";
        return json(response, 200, {
          canViewCustomers,
          customers: canViewCustomers ? db.listCustomers.all() : [],
          products: catalogProducts().map(adminProduct),
          orders: db.listOrders().map(entry => ({ ...entry, code: orderCode(entry.id) })),
          customRequests: listCustomRequests()
        });
      }
      if (path === "/api/admin/custom-requests" && method === "GET") {
        requireStaff(request);
        return json(response, 200, { customRequests: listCustomRequests() });
      }
      const orderRoute = /^\/api\/admin\/orders\/([1-9][0-9]*)$/.exec(path);
      if (orderRoute && method === "PATCH") {
        requireStaff(request);
        return updateOrder(Number(orderRoute[1]), request, response);
      }
      const requestRoute = /^\/api\/admin\/custom-requests\/([1-9][0-9]*)$/.exec(path);
      if (requestRoute && (method === "PATCH" || method === "DELETE")) {
        requireStaff(request);
        const id = Number(requestRoute[1]);
        if (method === "PATCH") return updateCustomRequest(id, request, response);
        if (!Number.isSafeInteger(id)) throw new HttpError(400, "Mã yêu cầu không hợp lệ.");
        const { changes } = db.deleteCustomRequest.run(Date.now(), id);
        if (changes) broadcastStaffEvent("request_deleted", { id });
        return json(response, 200, { id });
      }
      const staffThread = /^\/api\/admin\/custom-requests\/([1-9][0-9]*)\/thread$/.exec(path);
      if (staffThread && (method === "GET" || method === "POST")) {
        requireStaff(request);
        const input = method === "POST" ? await readJson(request) : null;
        const entry = db.findStaffRequestThread.get(Number(staffThread[1]));
        if (!entry) throw new HttpError(404, "Không tìm thấy yêu cầu.");
        if (input) return sendRequestMessage(response, entry, "staff", input.messageKey, input.body);
        return json(response, 200, threadDetails(entry, true));
      }
      if (path === "/api/admin/products" && method === "POST") {
        requireStaff(request);
        return saveProduct(null, request, response);
      }
      const productRoute = /^\/api\/admin\/products\/([a-z0-9-]+)$/.exec(path);
      if (productRoute && method === "PATCH") {
        requireStaff(request);
        return saveProduct(productRoute[1], request, response);
      }
      throw new HttpError(404, "Không tìm thấy chức năng này.");
    }

    if (!reading) throw new HttpError(405, "Phương thức yêu cầu không được hỗ trợ.");
    if (protectedPages.has(path) && !user) {
      const destination = path + url.search;
      return redirect(response, destination === "/" ? loginPage : `${loginPage}?tiep=${encodeURIComponent(destination)}`);
    }
    if (!user && (path === "/catalog.js" || path.startsWith("/anh-san-pham/") ||
      (path.startsWith("/assets/") && path !== "/assets/btec-ic-logo.png"))) {
      throw new HttpError(401, "Vui lòng đăng nhập để tiếp tục.");
    }
    const productImage = /^\/anh-san-pham\/([a-z0-9-]+)$/.exec(path);
    if (productImage) {
      const image = db.getProductImage.get(productImage[1]);
      if (!image || (!image.visible && !isStaff(user))) throw new HttpError(404, "Không tìm thấy ảnh.");
      response.writeHead(200, { "Content-Type": image.image_type });
      response.end(method === "HEAD" ? undefined : image.image_data);
      return;
    }
    if (path === "/catalog.js") {
      const products = catalogProducts().filter(product => product.visible).map(({ visible, version, ...product }) => product);
      const source = `const shopCatalog = ${JSON.stringify({ ...catalog, products })};\n`;
      response.writeHead(200, { "Content-Type": contentTypes.js });
      response.end(method === "HEAD" ? undefined : source);
      return;
    }
    if (path === "/admin.html" && !isStaff(user)) return redirect(response, "/tai-khoan.html?loi=quyen");
    const file = path === "/" ? "index.html" : path === loginPage ? "tai-khoan.html" : path.slice(1);
    if (!publicFiles.has(file) && !/^assets\/[a-z0-9-]+\.(png|jpg)$/.test(file)) {
      throw new HttpError(404, "Không tìm thấy trang.");
    }
    const body = await readFile(join(__dirname, file)).catch(error => {
      if (error.code === "ENOENT") throw new HttpError(404, "Không tìm thấy tệp.");
      throw error;
    });
    response.writeHead(200, { "Content-Type": contentTypes[file.split(".").at(-1)] });
    response.end(method === "HEAD" ? undefined : body);
  }

  const server = createServer({ requestTimeout: 15000 }, (request, response) => {
    response.setHeader("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "same-origin");
    response.setHeader("Cache-Control", "no-store");
    dispatch(request, response).catch(error => {
      if (response.headersSent || response.destroyed) return response.destroy();
      if (error instanceof HttpError) return json(response, error.status, { error: error.message });
      console.error(error);
      return json(response, 500, { error: "Máy chủ gặp lỗi. Vui lòng thử lại." });
    });
  });
  server.once("close", () => {
    for (const stream of staffStreams) stream.end();
    staffStreams.clear();
    db.close();
  });
  return { server, setupCode };
}

if (require.main === module) {
  const { server, setupCode } = createSite();
  server.on("error", error => {
    if (error.code === "EADDRINUSE") console.error("Địa chỉ 127.0.0.1:3000 đang được sử dụng.");
    else console.error(error);
    process.exitCode = 1;
  });
  server.listen(3000, "127.0.0.1", () => {
    console.log("BTEC IC Club đang chạy tại http://127.0.0.1:3000/");
    if (setupCode) {
      console.log(`Mã thiết lập admin lần đầu: ${setupCode}`);
      console.log("Mở Tài khoản → Thiết lập quản trị và nhập mã trên.");
    }
  });
}

module.exports = { createSite, hashPassword };
