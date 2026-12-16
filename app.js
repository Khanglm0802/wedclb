"use strict";

const { categories, products, orderEmail } = shopCatalog;
const productById = new Map(products.map(product => [product.id, product]));
const categoryById = new Map(categories.map(category => [category.id, category.name]));
const formatPrice = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const storageKey = "btec-ic-shop-cart-v1";
const buyerStorageKey = "btec-ic-shop-buyer-v1";
const favoriteKeyPrefix = "btec-ic-shop-favorite:";
const quantityLimit = 99;
const defaultCategory = "club";
const catalog = document.querySelector("#san-pham");
const catalogDescription = document.querySelector("#catalog-description");
const grid = document.querySelector("#catalog-grid");
const filters = document.querySelector("#filters");
const sort = document.querySelector("#sort");
const searchForm = document.querySelector("#search-form");
const searchInput = document.querySelector("#search-input");
const searchResult = document.querySelector("#search-result");
const productDialog = document.querySelector("#product-dialog");
const imageDialog = document.querySelector("#image-dialog");
const cartDialog = document.querySelector("#cart-dialog");
const cartContent = document.querySelector("#cart-content");
const cartTitle = document.querySelector("#cart-title");
const toast = document.querySelector("#toast");

let activeCategory = defaultCategory;
let searchQuery = "";
let toastTimeout;
let toastCleanupTimeout;
let order = null;
let orderKey = "";
let savedOrderCode = "";
let sessionUserName = "";
let directBuyItem = null;

function readBuyerProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(buyerStorageKey) || "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

function saveBuyerProfile(profile) {
  try {
    localStorage.setItem(buyerStorageKey, JSON.stringify(profile));
  } catch {
    // Optional convenience storage.
  }
}

if (location.protocol !== "file:") {
  fetch("/api/session")
    .then(response => response.ok ? response.json() : null)
    .then(data => { if (data?.user?.name) sessionUserName = data.user.name; })
    .catch(() => {});
}
const cart = readCart();
const favorites = new Set(products.filter(({ id }) => {
  try {
    return localStorage.getItem(favoriteKeyPrefix + id) === "1";
  } catch {
    return false;
  }
}).map(({ id }) => id));

function readCart() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || "{}");
    return new Map(products.flatMap(({ id, price }) => {
      const quantity = stored?.[id];
      return Number.isFinite(price) && Number.isInteger(quantity) && quantity > 0 ? [[id, Math.min(quantity, quantityLimit)]] : [];
    }));
  } catch {
    return new Map();
  }
}

function saveCart() {
  orderKey = "";
  try {
    localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(cart)));
  } catch {
    // The cart remains available during this visit if storage is disabled.
  }
  updateCartCount(true);
}

function escaped(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function icon(name) {
  return `<svg class="icon" aria-hidden="true"><use href="#icon-${name}"></use></svg>`;
}

function normalized(value) {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
}

function renderPhoto(product) {
  return product.image ? `<img src="${escaped(product.image)}" alt="${escaped(product.imageAlt)}" loading="lazy">` : "";
}

function quoteLink(product) {
  const subject = encodeURIComponent(product.name);
  return `<a class="support-topic-link" href="ho-tro-ky-thuat.html?san-pham=${subject}#tao-yeu-cau">Hỏi về sản phẩm${icon("arrow")}</a>`;
}

function favoriteButton(product) {
  return `<button type="button" class="icon-button favorite-button" data-favorite="${escaped(product.id)}"
    aria-pressed="${favorites.has(product.id)}" aria-label="Lưu ${escaped(product.name)} vào yêu thích" title="Yêu thích">${icon("heart")}</button>`;
}

function toggleFavorite(button, product) {
  const { id, name } = product;
  const saved = !favorites.has(id);
  if (saved) favorites.add(id);
  else favorites.delete(id);
  try {
    if (saved) localStorage.setItem(favoriteKeyPrefix + id, "1");
    else localStorage.removeItem(favoriteKeyPrefix + id);
  } catch {
    // The selection is still available for this visit.
  }
  if (activeCategory === "favorites") {
    const previousIndex = [...grid.querySelectorAll("[data-favorite]")].indexOf(button);
    renderCatalog();
    const remaining = grid.querySelectorAll("[data-favorite]");
    const next = remaining[Math.min(previousIndex, remaining.length - 1)] || document.querySelector("#favorites-filter");
    next.focus({ preventScroll: true });
  } else {
    button.setAttribute("aria-pressed", String(saved));
    document.querySelector("#favorite-count").textContent = favorites.size;
  }
  showToast(saved ? `Đã lưu ${name} vào yêu thích.` : `Đã bỏ lưu ${name}.`);
}

function renderCatalog() {
  document.querySelector("#favorite-count").textContent = favorites.size;
  for (const filter of filters.querySelectorAll("button")) {
    filter.setAttribute("aria-pressed", String(filter.dataset.category === activeCategory));
  }

  const terms = normalized(searchQuery).split(/\s+/).filter(Boolean);
  const results = products.filter(product => {
    const text = normalized(`${product.name} ${categoryById.get(product.category)} ${product.summary}`);
    const inCategory = activeCategory === "favorites"
      ? favorites.has(product.id)
      : activeCategory === "all" || product.category === activeCategory;
    return inCategory && terms.every(term => text.includes(term));
  });
  if (sort.value === "price-up" || sort.value === "price-down") {
    const direction = sort.value === "price-up" ? 1 : -1;
    results.sort((first, second) =>
      Number(first.price === null) - Number(second.price === null) || ((first.price ?? 0) - (second.price ?? 0)) * direction
    );
  }
  if (sort.value === "name") results.sort((first, second) => first.name.localeCompare(second.name, "vi"));

  const onlyClub = results.length > 0 && results.every(product => product.category === "club");
  grid.classList.toggle("catalog-grid-club", onlyClub);
  const descriptions = {
    club: "Sản phẩm hoàn thiện của CLB.",
    favorites: "Sản phẩm đã lưu trên trình duyệt này."
  };
  catalogDescription.textContent = descriptions[activeCategory] || "Linh kiện, bộ kit và dụng cụ được ghi là mẫu dùng giá và ảnh minh họa.";
  searchResult.hidden = !searchQuery;
  document.querySelector("#search-summary").textContent = searchQuery ? `Kết quả cho “${searchQuery}”` : "";
  document.querySelector("#results-count").textContent = `${results.length} sản phẩm`;
  grid.innerHTML = results.length ? results.map(product => {
    const { id, photo, name, summary, category, price } = product;
    const safeId = escaped(id);
    const safeName = escaped(name);
    const categoryLabel = `${categoryById.get(category)}${category === "club" ? "" : " · Mẫu"}`;
    const purchase = Number.isFinite(price)
      ? `<div class="product-price-row">
          <span class="product-price">${formatPrice.format(price)}</span>
          <div class="product-card-actions">
            <button type="button" class="button button-outline add-button" data-add="${safeId}" aria-label="Thêm ${safeName} vào giỏ" title="Thêm vào giỏ">${icon("bag")}</button>
            <button type="button" class="button button-orange buy-now-button" data-buy="${safeId}" aria-label="Mua ngay ${safeName}">Mua ngay</button>
          </div>
        </div>`
      : `<div class="product-price-row quote-price"><span>Liên hệ báo giá</span>${quoteLink(product)}</div>`;
    return `<article class="product-card">
      <div class="product-visual">
        <button type="button" class="product-media" data-photo="${escaped(photo ?? "")}" data-detail="${safeId}" aria-label="Xem ${safeName}">${renderPhoto(product)}</button>
        ${favoriteButton(product)}
      </div>
      <div class="product-body">
        <p class="product-category">${escaped(categoryLabel)}</p>
        <h3><button type="button" class="product-name" data-detail="${safeId}">${safeName}</button></h3>
        <p class="product-summary">${escaped(summary)}</p>
        ${purchase}
      </div>
    </article>`;
  }).join("") : `<div class="empty-catalog">
    <p>${activeCategory === "favorites" && !favorites.size
      ? "Chưa có sản phẩm yêu thích. Bấm trái tim trên sản phẩm để lưu."
      : "Không tìm thấy sản phẩm phù hợp."}</p>
    <button type="button" class="button button-outline" id="reset-filters">Xem tất cả sản phẩm</button>
  </div>`;
}

function updateSearch() {
  const query = searchInput.value.trim();
  if (query === searchQuery) return;
  if (query && !searchQuery && activeCategory !== "favorites") activeCategory = "all";
  searchQuery = query;
  renderCatalog();
}

function updateCartCount(animate = false) {
  const quantity = [...cart.values()].reduce((total, count) => total + count, 0);
  const countBadge = document.querySelector("#cart-count");
  countBadge.textContent = quantity;
  document.querySelector("#cart-toggle").setAttribute("aria-label", `Giỏ hàng, ${quantity} sản phẩm`);
  if (animate) {
    countBadge.classList.remove("is-bumping");
    void countBadge.offsetWidth;
    countBadge.classList.add("is-bumping");
  }
}

function showToast(message) {
  clearTimeout(toastTimeout);
  clearTimeout(toastCleanupTimeout);
  toast.textContent = message;
  toast.classList.add("is-visible");
  toastTimeout = setTimeout(() => {
    toast.classList.remove("is-visible");
    toastCleanupTimeout = setTimeout(() => { toast.textContent = ""; }, 260);
  }, 2600);
}

function addToCart(product) {
  if (!Number.isFinite(product.price)) return;
  const current = cart.get(product.id) || 0;
  if (current >= quantityLimit) {
    showToast(`Giỏ hàng đã có tối đa ${quantityLimit} sản phẩm này.`);
    return;
  }
  cart.set(product.id, current + 1);
  saveCart();
  showToast(`Đã thêm ${product.name} vào giỏ hàng.`);
}

function buyNow(product) {
  if (!product || !Number.isFinite(product.price)) return;
  directBuyItem = { id: product.id, quantity: 1 };
  orderKey = "";
  showCheckout();
  if (!cartDialog.open) cartDialog.showModal();
}

function showProduct(product) {
  const priceNote = product.category === "club" ? "" : '<small class="detail-note">Giá và ảnh minh họa</small>';
  const purchase = Number.isFinite(product.price)
    ? `<strong class="detail-price">${formatPrice.format(product.price)}</strong>
      ${priceNote}
      <div class="detail-actions">
        <button type="button" class="button button-orange" data-buy="${escaped(product.id)}">Mua ngay${icon("arrow")}</button>
        <button type="button" class="button button-outline" data-add="${escaped(product.id)}">${icon("bag")}Thêm vào giỏ</button>
      </div>`
    : `<strong class="detail-price">Liên hệ báo giá</strong>${quoteLink(product)}`;
  document.querySelector("#product-detail").innerHTML = `<div class="detail-layout">
    <button type="button" class="product-media detail-photo" data-photo="${escaped(product.photo ?? "")}" data-zoom="${escaped(product.id)}" aria-label="Phóng to ảnh ${escaped(product.name)}">
      ${renderPhoto(product)}<span class="zoom-hint">${icon("expand")} Phóng to</span>
    </button>
    <div class="product-detail-body">
      <p class="product-category">${escaped(categoryById.get(product.category))}</p>
      <h2 id="product-title">${escaped(product.name)}</h2>
      <p>${escaped(product.summary)}</p>
      <p>${escaped(product.details)}</p>
      ${purchase}
    </div>
  </div>`;
  productDialog.showModal();
}

function showImage(product) {
  document.querySelector("#image-title").textContent = product.name;
  document.querySelector("#image-preview").innerHTML = product.image
    ? renderPhoto(product)
    : `<div class="product-media" data-photo="${escaped(product.photo)}" role="img" aria-label="Ảnh minh họa ${escaped(product.name)}"></div>`;
  imageDialog.showModal();
}

function cartTotal() {
  return [...cart].reduce((total, [id, quantity]) => total + productById.get(id).price * quantity, 0);
}

function renderCart(focusControl) {
  cartTitle.textContent = "Giỏ hàng";
  if (cart.size === 0) {
    cartContent.innerHTML = `<div class="empty-cart">
      ${icon("bag")}<h3>Giỏ hàng đang trống</h3><p>Chọn sản phẩm để bắt đầu.</p>
      <a class="button button-orange" href="#san-pham" data-close="cart-dialog">Xem sản phẩm${icon("arrow")}</a>
    </div>`;
  } else {
    const items = [...cart].map(([id, quantity]) => {
      const product = productById.get(id);
      const safeName = escaped(product.name);
      return `<div class="cart-item">
        <div class="product-media" data-photo="${escaped(product.photo ?? "")}">${renderPhoto(product)}</div>
        <div>
          <h3>${safeName}</h3>
          <div class="quantity" role="group" aria-label="Số lượng ${safeName}">
            <button type="button" class="icon-button" data-quantity="${escaped(id)}" data-change="-1" aria-label="Giảm số lượng ${safeName}">${icon("minus")}</button>
            <span>${quantity}</span>
            <button type="button" class="icon-button" data-quantity="${escaped(id)}" data-change="1" aria-label="Tăng số lượng ${safeName}" ${quantity >= quantityLimit ? "disabled" : ""}>${icon("plus")}</button>
          </div>
          <button type="button" class="text-button" data-quantity="${escaped(id)}" data-change="remove" aria-label="Xóa ${safeName}">Xóa</button>
        </div>
        <span class="cart-item-price">${formatPrice.format(product.price * quantity)}</span>
      </div>`;
    }).join("");
    cartContent.innerHTML = `<div class="cart-list">${items}</div>
      <div class="cart-footer">
        <div class="cart-total"><span>Tạm tính</span><strong>${formatPrice.format(cartTotal())}</strong></div>
        <p>Chưa gồm phí giao hàng.</p>
        <button type="button" class="button button-orange wide-button" data-cart-view="checkout">Tiến hành đặt hàng${icon("arrow")}</button>
      </div>`;
  }
  if (focusControl) {
    const matchingControl = [...cartContent.querySelectorAll("[data-quantity]")].find(
      button => button.dataset.quantity === focusControl.quantity && button.dataset.change === focusControl.change && !button.disabled
    );
    (matchingControl || cartContent.querySelector("button:not(:disabled), a") || cartTitle).focus({ preventScroll: true });
  }
}

function checkoutEntries() {
  if (directBuyItem) {
    const product = productById.get(directBuyItem.id);
    return product ? [{ id: product.id, quantity: directBuyItem.quantity, product }] : [];
  }
  return [...cart].map(([id, quantity]) => ({ id, quantity, product: productById.get(id) }));
}

function checkoutTotal() {
  return checkoutEntries().reduce((sum, { product, quantity }) => sum + product.price * quantity, 0);
}

function renderCheckoutSummary() {
  const summary = document.querySelector("#checkout-summary");
  const totalEl = document.querySelector("#checkout-total");
  if (!summary || !totalEl) return;
  totalEl.textContent = formatPrice.format(checkoutTotal());

  if (directBuyItem) {
    const product = productById.get(directBuyItem.id);
    const safeName = escaped(product.name);
    const qty = directBuyItem.quantity;
    summary.innerHTML = `<div class="direct-buy-card">
      <div class="product-media" data-photo="${escaped(product.photo ?? "")}">${renderPhoto(product)}</div>
      <div class="direct-buy-info">
        <p class="product-category">Mua trực tiếp</p>
        <h3>${safeName}</h3>
        <div class="direct-buy-controls">
          <div class="quantity" role="group" aria-label="Số lượng ${safeName}">
            <button type="button" class="icon-button" data-direct-change="-1" aria-label="Giảm số lượng" ${qty <= 1 ? "disabled" : ""}>${icon("minus")}</button>
            <span>${qty}</span>
            <button type="button" class="icon-button" data-direct-change="1" aria-label="Tăng số lượng" ${qty >= quantityLimit ? "disabled" : ""}>${icon("plus")}</button>
          </div>
          <strong>${formatPrice.format(product.price * qty)}</strong>
        </div>
      </div>
    </div>`;
    return;
  }

  const items = checkoutEntries();
  summary.innerHTML = `<ul class="checkout-cart-mini">${items.map(({ product, quantity }) =>
    `<li><span>${escaped(product.name)} × ${quantity}</span><strong>${formatPrice.format(product.price * quantity)}</strong></li>`
  ).join("")}</ul>`;
}

function applyDeliveryMode(mode) {
  const deliveryInput = document.querySelector("#order-delivery");
  const addressField = document.querySelector("#address-field");
  const addressInput = document.querySelector("#order-address");
  const pickupHint = document.querySelector("#pickup-hint");
  if (!deliveryInput || !addressField || !addressInput || !pickupHint) return;

  const isPickup = mode === "pickup";
  deliveryInput.value = isPickup ? "pickup" : "shipping";
  addressField.hidden = isPickup;
  addressInput.required = !isPickup;
  if (isPickup) addressInput.setCustomValidity("");
  pickupHint.hidden = !isPickup;
  for (const btn of cartContent.querySelectorAll("[data-delivery-mode]")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.deliveryMode === deliveryInput.value));
  }
}

function showCheckout() {
  if (!orderKey) orderKey = crypto.randomUUID();
  cartTitle.textContent = directBuyItem ? "Mua ngay · Địa chỉ nhận" : "Thông tin nhận hàng";
  cartContent.replaceChildren(document.querySelector("#checkout-template").content.cloneNode(true));

  const backButton = document.querySelector("#checkout-back");
  const backLabel = document.querySelector("#checkout-back-label");
  if (directBuyItem && cart.size === 0) {
    backButton.removeAttribute("data-cart-view");
    backButton.dataset.close = "cart-dialog";
    backLabel.textContent = "Đóng";
  } else if (directBuyItem) {
    backLabel.textContent = "Xem giỏ hàng";
  }

  renderCheckoutSummary();

  const savedBuyer = readBuyerProfile();
  const nameInput = document.querySelector("#order-name");
  const phoneInput = document.querySelector("#order-phone");
  const addressInput = document.querySelector("#order-address");
  nameInput.defaultValue = savedBuyer.name || sessionUserName || "";
  phoneInput.defaultValue = savedBuyer.phone || "";
  addressInput.defaultValue = savedBuyer.address || "";
  applyDeliveryMode(savedBuyer.delivery === "pickup" ? "pickup" : "shipping");

  phoneInput.addEventListener("input", event => event.target.setCustomValidity(""));
  addressInput.addEventListener("input", event => event.target.setCustomValidity(""));
  document.querySelector("#checkout-form").addEventListener("submit", createOrder);
  cartDialog.scrollTop = 0;
  (nameInput.value ? (phoneInput.value ? addressInput : phoneInput) : nameInput).focus({ preventScroll: true });
}

async function createOrder(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const submitButton = form.querySelector("button[type=submit]");
  if (submitButton.disabled) return;
  const data = new FormData(form);
  const name = data.get("name").trim();
  const phone = data.get("phone").trim();
  const delivery = data.get("delivery") === "pickup" ? "pickup" : "shipping";
  const rawAddress = (data.get("address") || "").trim();
  const note = data.get("note").trim();
  const nameInput = form.elements.namedItem("name");
  const phoneInput = form.elements.namedItem("phone");
  const addressInput = form.elements.namedItem("address");

  if (!name) {
    nameInput.setCustomValidity("Vui lòng nhập họ và tên người nhận.");
    nameInput.addEventListener("input", () => nameInput.setCustomValidity(""), { once: true });
    nameInput.reportValidity();
    return;
  }
  if (!/^\+?[0-9][0-9. ()-]*$/.test(phone) || !/^\d{9,15}$/.test(phone.replace(/\D/g, ""))) {
    phoneInput.setCustomValidity("Vui lòng nhập số điện thoại có từ 9 đến 15 chữ số.");
    phoneInput.reportValidity();
    return;
  }
  if (delivery === "shipping" && !rawAddress) {
    addressInput.setCustomValidity("Vui lòng nhập địa chỉ nhận hàng.");
    addressInput.reportValidity();
    return;
  }

  const deliveryAddress = delivery === "pickup"
    ? "Nhận tại CLB · BTEC FPT Cần Thơ"
    : rawAddress;
  const deliveryLabel = delivery === "pickup" ? "Nhận tại CLB" : "Giao tận nơi";

  saveBuyerProfile({
    name,
    phone,
    delivery,
    address: delivery === "shipping" ? rawAddress : (readBuyerProfile().address || "")
  });

  const snapshotItems = checkoutEntries();
  const lines = snapshotItems.map(({ product, quantity }) =>
    `- ${product.name} × ${quantity} · ${formatPrice.format(quantity * product.price)}`
  );

  const checkoutStatus = form.querySelector("#checkout-status");
  const controls = form.querySelectorAll("input, textarea, button");
  controls.forEach(control => { control.disabled = true; });
  checkoutStatus.textContent = "Đang gửi đơn hàng lên hệ thống…";

  try {
    if (!orderKey) orderKey = crypto.randomUUID();
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        key: orderKey,
        name,
        phone,
        delivery,
        address: deliveryAddress,
        note,
        items: snapshotItems.map(({ id, quantity }) => ({ id, quantity }))
      })
    });
    if (response.status === 401) {
      location.replace("/dang-nhap.html?tiep=%2Fsan-pham.html");
      return;
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Chưa gửi được đơn hàng.");

    savedOrderCode = result.code;
    sessionUserName = name;
    if (directBuyItem) {
      directBuyItem = null;
      orderKey = "";
    } else {
      cart.clear();
      saveCart();
    }
    order = [
      `ĐƠN ĐẶT HÀNG · ${savedOrderCode} · BTEC IC CLUB`, "",
      `Người nhận: ${name}`, `Số điện thoại: ${phone}`,
      `Hình thức: ${deliveryLabel}`, `Địa chỉ: ${deliveryAddress}`, "",
      ...lines, "", `Tổng tạm tính: ${formatPrice.format(result.total)}`,
      ...(note ? [`Ghi chú: ${note}`] : []),
      "", "Đơn hàng đã được gửi thông báo đến Admin CLB. CLB sẽ sớm liên hệ xác nhận."
    ].join("\n");
    showOrder();
    showToast(`Đặt hàng thành công · Mã ${savedOrderCode}`);
  } catch (error) {
    checkoutStatus.textContent = error instanceof TypeError
      ? "Chưa kết nối được với máy chủ. Bạn có thể bấm đặt mua lại."
      : error.message;
  } finally {
    controls.forEach(control => { control.disabled = false; });
  }
}

function showOrder() {
  cartTitle.textContent = "Đặt hàng thành công";
  cartContent.innerHTML = `<div class="order-result">
    <div class="order-success-banner">
        <span class="order-success-icon">${icon("check")}</span>
        <div>
          <strong>Mã đơn hàng: ${escaped(savedOrderCode)}</strong>
          <p>Đơn đã được lưu và thông báo trực tiếp tới Admin CLB. Bạn có thể lưu phiếu bên dưới để đối chiếu.</p>
        </div>
    </div>
    <label class="sr-only" for="order-text">Nội dung phiếu đặt hàng</label>
    <textarea readonly id="order-text" rows="10"></textarea>
    <div class="order-actions">
      <button type="button" class="button button-outline" id="copy-order">${icon("copy")}Sao chép</button>
      <button type="button" class="button button-orange" id="download-order">${icon("download")}Tải phiếu</button>
    </div>
    <button type="button" class="button button-outline wide-button" data-close="cart-dialog">Tiếp tục xem sản phẩm</button>
    <a class="button button-dark wide-button" id="email-order" hidden>Soạn email gửi CLB${icon("arrow")}</a>
    <p id="order-status" role="status" class="checkout-note"></p>
  </div>`;
  document.querySelector("#order-text").value = order;
  if (orderEmail) {
    const emailLink = document.querySelector("#email-order");
    const subject = savedOrderCode ? `Đặt hàng ${savedOrderCode} · BTEC IC Club` : "Đặt hàng BTEC IC Club";
    emailLink.href = `mailto:${encodeURIComponent(orderEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(order)}`;
    emailLink.hidden = false;
  }
  cartDialog.scrollTop = 0;
  cartTitle.focus({ preventScroll: true });
}

async function copyOrder() {
  const status = document.querySelector("#order-status");
  try {
    await navigator.clipboard.writeText(order);
    status.textContent = "Đã sao chép nội dung phiếu.";
  } catch {
    const orderText = document.querySelector("#order-text");
    if (!orderText) return;
    orderText.focus();
    orderText.select();
    status.textContent = "Nội dung đã được chọn để bạn sao chép.";
  }
}

function downloadOrder() {
  const url = URL.createObjectURL(new Blob([order], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = savedOrderCode
    ? `don-hang-${savedOrderCode.toLowerCase()}-btec-ic-club.txt`
    : "phieu-dat-hang-btec-ic-club.txt";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  document.querySelector("#order-status").textContent = "Đã yêu cầu tải phiếu đặt hàng.";
}

filters.innerHTML = [{ id: "all", name: "Tất cả" }, ...categories].map(category =>
  `<button type="button" class="filter" data-category="${escaped(category.id)}" aria-pressed="false">${escaped(category.name)}</button>`
).join("") + `<button type="button" class="filter favorite-filter" id="favorites-filter" data-category="favorites" aria-pressed="false">
  ${icon("heart")} Yêu thích <span id="favorite-count">0</span>
</button>`;

filters.addEventListener("click", event => {
  const button = event.target.closest("[data-category]");
  if (!button || button.dataset.category === activeCategory) return;
  activeCategory = button.dataset.category;
  renderCatalog();
});
sort.addEventListener("change", renderCatalog);
document.querySelector("#search-toggle").addEventListener("click", () => {
  const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  catalog.scrollIntoView({ behavior: smooth ? "smooth" : "auto" });
  searchInput.focus({ preventScroll: true });
});
searchInput.addEventListener("input", event => {
  if (!event.isComposing) updateSearch();
});
searchInput.addEventListener("compositionend", updateSearch);
searchForm.addEventListener("submit", event => {
  event.preventDefault();
  updateSearch();
  grid.querySelector("[data-detail], #reset-filters")?.focus();
});

document.querySelector("#cart-toggle").addEventListener("click", () => {
  directBuyItem = null;
  renderCart();
  cartDialog.showModal();
  cartTitle.focus();
});

document.addEventListener("click", event => {
  const target = event.target.closest("button, a");
  if (event.target === productDialog || event.target === imageDialog || event.target === cartDialog) event.target.close();
  if (!target) return;

  if (target.dataset.close) document.getElementById(target.dataset.close).close();
  if (target.dataset.detail) showProduct(productById.get(target.dataset.detail));
  if (target.dataset.zoom) showImage(productById.get(target.dataset.zoom));
  if (target.dataset.favorite) toggleFavorite(target, productById.get(target.dataset.favorite));
  if (target.dataset.buy) {
    if (productDialog.open) productDialog.close();
    buyNow(productById.get(target.dataset.buy));
  }
  if (target.dataset.add) {
    if (productDialog.open) productDialog.close();
    addToCart(productById.get(target.dataset.add));
  }
  if (target.id === "clear-search" || target.id === "reset-filters") {
    if (target.id === "reset-filters") activeCategory = "all";
    searchQuery = "";
    searchInput.value = "";
    renderCatalog();
    if (target.id === "clear-search") searchInput.focus();
    else filters.querySelector('[aria-pressed="true"]').focus();
  }
});

cartContent.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const { quantity: id, change, cartView, directChange, deliveryMode } = button.dataset;
  if (id) {
    const quantity = change === "remove" ? 0 : cart.get(id) + Number(change);
    if (quantity > 0) cart.set(id, Math.min(quantity, quantityLimit));
    else cart.delete(id);
    saveCart();
    renderCart(button.dataset);
  }
  if (directChange && directBuyItem) {
    const nextQty = Math.max(1, Math.min(quantityLimit, directBuyItem.quantity + Number(directChange)));
    if (nextQty !== directBuyItem.quantity) {
      directBuyItem.quantity = nextQty;
      orderKey = "";
      renderCheckoutSummary();
    }
  }
  if (deliveryMode) {
    applyDeliveryMode(deliveryMode);
  }
  if (cartView === "checkout" && cart.size) {
    directBuyItem = null;
    orderKey = "";
    showCheckout();
  }
  if (cartView === "cart") {
    directBuyItem = null;
    order = null;
    renderCart();
    cartTitle.focus();
  }
  if (button.id === "copy-order") copyOrder();
  if (button.id === "download-order") downloadOrder();
});

cartDialog.addEventListener("close", () => {
  order = null;
  savedOrderCode = "";
  directBuyItem = null;
});

renderCatalog();
updateCartCount();
