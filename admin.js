"use strict";

const adminStatus = document.querySelector("#admin-status");
const adminWorkspace = document.querySelector("#admin-workspace");
const adminProducts = document.querySelector("#admin-products");
const adminCustomers = document.querySelector("#admin-customers");
const reloadButton = document.querySelector("#admin-reload");
const orderReload = document.querySelector("#admin-order-reload");
const orderList = document.querySelector("#admin-orders");
const orderTemplate = document.querySelector("#admin-order-template");
const orderSearch = document.querySelector("#admin-order-search");
const orderFilter = document.querySelector("#admin-order-filter");
const ordersEmpty = document.querySelector("#admin-orders-empty");
const livePill = document.querySelector("#admin-live-pill");
const notifyBtn = document.querySelector("#admin-notify-btn");
const adminToast = document.querySelector("#admin-toast");
const requestReload = document.querySelector("#admin-custom-reload");
const requestList = document.querySelector("#admin-requests");
const requestTemplate = document.querySelector("#admin-request-template");
const requestLink = document.querySelector("#admin-request-link");
const requestCount = document.querySelector("#admin-request-count");
const newRequestCount = document.querySelector("#admin-new-request-count");
const requestStatus = document.querySelector("#admin-request-status");
const requestsEmpty = document.querySelector("#admin-requests-empty");
const requestKind = document.querySelector("#admin-request-kind");
const requestFilter = document.querySelector("#admin-request-filter");
const deleteDialog = document.querySelector("#request-delete-dialog");
const deleteForm = document.querySelector("#request-delete-form");
const deleteDescription = document.querySelector("#request-delete-description");
const deleteCancel = deleteForm.querySelector("[data-cancel-delete]");
const deleteConfirm = deleteForm.querySelector("[type=submit]");
const deleteStatus = deleteForm.querySelector("[role=status]");
const productTemplate = document.querySelector("#admin-product-template");
const productSearch = document.querySelector("#admin-search");
const productFilter = document.querySelector("#admin-filter");
const productsEmpty = document.querySelector("#admin-products-empty");
const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short" });
const dateTimeFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" });
const priceFormat = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const orderStatusLabels = {
  new: "Mới",
  confirmed: "Đã xác nhận",
  completed: "Hoàn tất",
  cancelled: "Đã hủy"
};
const productRows = new Map();
const orderRows = [];
const requestRows = new Map();
const deletedRequestIds = new Set();
let requestToDelete;
let toastTimer;
let toastClearTimer;
let eventStream = null;

function showAdminToast(message) {
  if (!adminToast) return;
  clearTimeout(toastTimer);
  clearTimeout(toastClearTimer);
  adminToast.textContent = message;
  adminToast.classList.add("is-visible");
  toastTimer = setTimeout(() => {
    adminToast.classList.remove("is-visible");
    toastClearTimer = setTimeout(() => { adminToast.textContent = ""; }, 260);
  }, 4800);
}

function playOrderChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    for (const [freq, start, duration] of [[659.25, 0, 0.14], [880, 0.13, 0.22]]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.12, now + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + duration + 0.02);
    }
    setTimeout(() => ctx.close().catch(() => {}), 500);
  } catch {
    // Audio playback optional until user interacts with page.
  }
}

async function requestAdmin(path, options) {
  const response = await fetch(path, options);
  if (response.status === 401 || response.status === 403) {
    location.replace(response.status === 401 ? "tai-khoan.html?den=quan-tri" : "tai-khoan.html?loi=quyen");
    throw new Error("Phiên quản trị đã kết thúc.");
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Yêu cầu chưa thực hiện được.");
  return data;
}

function searchable(text) {
  return text.toLocaleLowerCase("vi").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
}

function filterProducts() {
  const query = searchable(productSearch.value.trim());
  const matchesStatus = {
    all: () => true,
    visible: product => product.visible,
    hidden: product => !product.visible,
    quote: product => product.price === null
  };
  let matches = 0;
  const products = [];
  for (const { form, product } of productRows.values()) {
    const show = matchesStatus[productFilter.value](product) && searchable(product.name).includes(query);
    form.hidden = !show;
    if (show) matches += 1;
    products.push(product);
  }
  productsEmpty.hidden = Boolean(matches);
  document.querySelector("#stat-products").textContent = products.length;
  document.querySelector("#stat-visible").textContent = products.filter(product => product.visible).length;
  document.querySelector("#stat-quotes").textContent = products.filter(product => product.price === null).length;
}

function readImage(file) {
  return new Promise((resolve, reject) => {
    if (file.size > 2 * 1024 * 1024) {
      reject(new Error("Ảnh phải nhỏ hơn hoặc bằng 2 MB."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Không đọc được ảnh. Hãy chọn lại tệp."));
    reader.readAsDataURL(file);
  });
}

function createProductRow(product = null) {
  const creating = !product;
  const form = productTemplate.content.firstElementChild.cloneNode(true);
  const name = form.elements.namedItem("name");
  const price = form.elements.namedItem("price");
  const visible = form.elements.namedItem("visible");
  const summary = form.elements.namedItem("summary");
  const details = form.elements.namedItem("details");
  const image = form.elements.namedItem("image");
  const thumbnail = form.querySelector(".admin-thumb");
  const submit = form.querySelector("button");
  const status = form.querySelector("[role=status]");
  const row = { product, form };
  const fields = [name, price, visible, summary, details, image, submit];

  function applyProduct(saved) {
    row.product = saved;
    name.value = saved.name;
    price.value = saved.price ?? "";
    visible.checked = saved.visible;
    summary.value = saved.summary ?? "";
    details.value = saved.details ?? "";
    thumbnail.hidden = !saved.image;
    if (saved.image) thumbnail.src = `${saved.image}?v=${saved.version}`;
    submit.setAttribute("aria-label", `Lưu ${saved.name}`);
  }

  if (creating) {
    visible.defaultChecked = true;
    image.required = true;
    form.classList.add("admin-new-product");
    const editor = form.querySelector("details");
    const openEditor = document.createElement("div");
    openEditor.className = editor.className;
    editor.querySelector("summary").remove();
    openEditor.append(...editor.children);
    editor.replaceWith(openEditor);
    submit.textContent = "Thêm sản phẩm";
  } else {
    applyProduct(product);
  }

  form.addEventListener("input", () => { status.textContent = ""; });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const changes = {
      name: name.value.trim(),
      price: price.value === "" ? null : price.valueAsNumber,
      visible: visible.checked,
      summary: summary.value.trim(),
      details: details.value.trim(),
      version: row.product?.version
    };
    const photo = image.files[0];
    fields.forEach(field => { field.disabled = true; });
    status.textContent = "Đang lưu…";
    try {
      if (photo) changes.image = await readImage(photo);
      const route = creating ? "/api/admin/products" : `/api/admin/products/${encodeURIComponent(product.id)}`;
      const { product: saved } = await requestAdmin(route, {
        method: creating ? "POST" : "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(changes)
      });
      if (creating) {
        const savedRow = createProductRow(saved);
        productRows.set(saved.id, savedRow);
        adminProducts.prepend(savedRow.form);
        form.reset();
        status.textContent = `Đã thêm ${saved.name}.`;
      } else {
        applyProduct(saved);
        image.value = "";
        status.textContent = "Đã lưu.";
      }
      filterProducts();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      fields.forEach(field => { field.disabled = false; });
    }
  });
  return row;
}

function createCustomerRow(customer) {
  const row = document.createElement("li");
  const name = document.createElement("strong");
  const email = document.createElement("span");
  const time = document.createElement("time");
  name.textContent = customer.name;
  email.textContent = customer.email;
  time.dateTime = new Date(customer.createdAt).toISOString();
  time.textContent = `Đăng ký ${dateFormat.format(customer.createdAt)}`;
  row.append(name, email, time);
  return row;
}

function filterOrders() {
  const query = searchable(orderSearch.value.trim());
  const statusFilter = orderFilter.value;
  let matches = 0;
  let newCount = 0;
  for (const { card, entry, searchText } of orderRows) {
    if (entry.status === "new") newCount += 1;
    const show = (statusFilter === "all" || entry.status === statusFilter) && searchText.includes(query);
    card.hidden = !show;
    if (show) matches += 1;
  }
  document.querySelector("#stat-new-orders").textContent = newCount;
  document.querySelector("#admin-order-count").textContent = orderRows.length;
  document.dispatchEvent(new CustomEvent("btec-staff-orders", { detail: newCount }));
  ordersEmpty.textContent = orderRows.length === 0 ? "Chưa có đơn đặt hàng." : "Không có đơn hàng phù hợp với bộ lọc.";
  ordersEmpty.hidden = matches > 0;
}

function createOrderCard(entry, isFresh = false) {
  const card = orderTemplate.content.firstElementChild.cloneNode(true);
  if (isFresh) card.classList.add("is-fresh-order");
  const badge = card.querySelector("[data-order-badge]");
  const addressBlock = card.querySelector("[data-order-address]");
  const itemsList = card.querySelector("[data-order-items]");
  const noteBlock = card.querySelector("[data-order-note]");
  const totalQuantity = entry.items.reduce((sum, item) => sum + item.quantity, 0);

  function updateBadge(status) {
    badge.dataset.status = status;
    badge.textContent = orderStatusLabels[status] ?? status;
  }

  const deliveryText = entry.delivery === "pickup"
    ? "Nhận tại CLB · BTEC FPT Cần Thơ"
    : `Giao tận nơi: ${entry.address || "Chưa ghi địa chỉ"}`;

  card.querySelector("[data-order-code]").textContent = entry.code;
  updateBadge(entry.status);
  card.querySelector("[data-order-customer]").textContent = `${entry.name} · ${entry.phone}`;
  card.querySelector("[data-order-meta]").textContent = `${totalQuantity} sản phẩm · ${dateTimeFormat.format(entry.createdAt)}`;
  addressBlock.textContent = deliveryText;
  card.querySelector("[data-order-total]").textContent = priceFormat.format(entry.total);

  for (const item of entry.items) {
    const li = document.createElement("li");
    const label = document.createElement("span");
    const subtotal = document.createElement("strong");
    label.textContent = `${item.name} × ${item.quantity}`;
    subtotal.textContent = priceFormat.format(item.price * item.quantity);
    li.append(label, subtotal);
    itemsList.append(li);
  }

  if (entry.note) {
    noteBlock.textContent = `Ghi chú: ${entry.note}`;
    noteBlock.hidden = false;
  }

  const form = card.querySelector("form");
  const select = form.elements.namedItem("status");
  const submit = form.querySelector("button");
  const message = form.querySelector("[role=status]");
  let version = entry.version;
  select.value = entry.status;
  submit.setAttribute("aria-label", `Lưu trạng thái ${entry.code}`);
  select.addEventListener("change", () => { message.textContent = ""; });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const status = select.value;
    submit.disabled = true;
    select.disabled = true;
    message.textContent = "Đang lưu…";
    try {
      const { order } = await requestAdmin(`/api/admin/orders/${entry.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status, version })
      });
      version = order.version;
      entry.status = order.status;
      select.value = order.status;
      updateBadge(order.status);
      filterOrders();
      message.textContent = "Đã lưu trạng thái.";
    } catch (error) {
      message.textContent = error.message;
    } finally {
      submit.disabled = false;
      select.disabled = false;
    }
  });

  function applyRemoteStatus(nextStatus, nextVersion) {
    if (nextVersion <= version) return;
    version = nextVersion;
    entry.status = nextStatus;
    select.value = nextStatus;
    updateBadge(nextStatus);
  }

  const searchText = searchable(
    `${entry.code} ${entry.name} ${entry.phone} ${deliveryText} ${entry.note} ${entry.items.map(item => item.name).join(" ")}`
  );
  return { card, entry, searchText, applyRemoteStatus };
}

function createRequestCard(entry) {
  const card = requestTemplate.content.firstElementChild.cloneNode(true);
  const kindLabel = entry.kind === "support" ? "Hỗ trợ kỹ thuật" : "Đặt làm riêng";
  card.querySelector("[data-request-code]").textContent = `${entry.code} · ${kindLabel}`;
  card.querySelector("[data-request-subject]").textContent = entry.subject;
  const deleteButton = card.querySelector("[data-delete-request]");
  deleteButton.setAttribute("aria-label", `Xóa yêu cầu ${entry.code}`);
  deleteButton.addEventListener("click", () => {
    requestToDelete = entry;
    deleteDescription.textContent = `Yêu cầu ${entry.code} sẽ biến mất khỏi danh sách và khách sẽ không mở được liên kết theo dõi.`;
    deleteStatus.textContent = "";
    deleteDialog.showModal();
  });
  const requestDetails = entry.kind === "support" ? entry.topic : `Số lượng ${entry.quantity}`;
  card.querySelector("[data-request-summary]").textContent =
    [entry.name, entry.email, requestDetails, dateFormat.format(entry.createdAt)].filter(Boolean).join(" · ");
  card.querySelector("[data-request-description]").textContent = entry.description;
  if (entry.reference) {
    const reference = card.querySelector("[data-request-reference]");
    reference.href = entry.reference;
    reference.hidden = false;
  }

  const form = card.querySelector(".custom-admin-form");
  const select = form.elements.namedItem("status");
  const submit = form.querySelector("button");
  const message = form.querySelector("[role=status]");
  let version = entry.version;
  card.dataset.requestId = entry.id;
  select.value = entry.status;
  submit.setAttribute("aria-label", `Lưu trạng thái ${entry.code}`);
  select.addEventListener("change", () => { message.textContent = ""; });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const status = select.value;
    submit.disabled = true;
    select.disabled = true;
    message.textContent = "Đang lưu…";
    try {
      const { request } = await requestAdmin(`/api/admin/custom-requests/${entry.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status, version })
      });
      version = request.version;
      entry.status = request.status;
      select.value = request.status;
      updateRequestCounts();
      message.textContent = "Đã lưu trạng thái.";
    } catch (error) {
      message.textContent = error.message;
    } finally {
      submit.disabled = false;
      select.disabled = false;
    }
  });
  function applyRemoteStatus(nextStatus, nextVersion, resetDraft) {
    if (nextVersion <= version || submit.disabled || (!resetDraft && select.value !== entry.status)) return;
    version = nextVersion;
    entry.status = nextStatus;
    select.value = nextStatus;
    message.textContent = "";
  }

  const thread = card.querySelector(".admin-thread");
  const messages = card.querySelector("[data-request-messages]");
  const messagesCount = card.querySelector("[data-request-messages-count]");
  const replyForm = card.querySelector("[data-staff-reply]");
  const bodyField = replyForm.elements.namedItem("body");
  const replyButton = replyForm.querySelector("button");
  const copyTrack = card.querySelector("[data-copy-track]");
  const openTrack = card.querySelector("[data-open-track]");
  const threadStatus = card.querySelector("[data-thread-status]");
  const threadRoute = `/api/admin/custom-requests/${entry.id}/thread`;
  let postingReply = false;
  let replyKey = "";

  function setMessageCount(count) {
    messagesCount.textContent = count ? `${count}` : "";
  }

  function applyThread(data) {
    applyRemoteStatus(data.request.status, data.request.version);
    requestThread.renderMessages(messages, data.messages);
    setMessageCount(Number(messages.dataset.count));
    openTrack.href = requestThread.trackingUrl(data.request.trackingKey);
    openTrack.hidden = false;
    copyTrack.hidden = false;
    replyButton.disabled = postingReply;
    updateRequestCounts();
  }

  async function refreshThread() {
    if (!thread.open) return;
    try {
      applyThread(await requestAdmin(threadRoute));
    } catch (error) {
      if (!postingReply) threadStatus.textContent = error.message;
    }
  }

  setMessageCount(entry.messageCount);
  thread.addEventListener("toggle", refreshThread);
  replyForm.addEventListener("submit", async event => {
    event.preventDefault();
    const body = bodyField.value.trim();
    if (!body || replyButton.disabled) return;
    replyKey ||= crypto.randomUUID();
    postingReply = true;
    replyButton.disabled = true;
    bodyField.readOnly = true;
    threadStatus.textContent = "Đang gửi phản hồi…";
    try {
      const data = await requestAdmin(threadRoute, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body, messageKey: replyKey })
      });
      applyThread(data);
      replyKey = "";
      bodyField.value = "";
      threadStatus.textContent = "Đã gửi phản hồi. Khách có thể xem trên trang theo dõi.";
    } catch (error) {
      threadStatus.textContent = error.message;
    } finally {
      postingReply = false;
      replyButton.disabled = false;
      bodyField.readOnly = false;
    }
  });
  copyTrack.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(openTrack.href);
      threadStatus.textContent = "Đã sao chép liên kết riêng để gửi cho khách.";
    } catch {
      threadStatus.textContent = "Mở liên kết theo dõi rồi sao chép địa chỉ từ thanh trình duyệt.";
    }
  });

  return { card, entry, applyRemoteStatus, setMessageCount, refreshThread };
}

function updateRequestCounts() {
  const count = Array.from(requestRows.values()).filter(row => row.entry.status === "new").length;
  let visibleCount = 0;
  for (const { card, entry } of requestRows.values()) {
    card.hidden = Boolean((requestKind.value && entry.kind !== requestKind.value) ||
      (requestFilter.value && entry.status !== requestFilter.value));
    if (!card.hidden) visibleCount += 1;
  }
  requestCount.textContent = requestRows.size;
  requestsEmpty.hidden = visibleCount > 0;
  requestsEmpty.textContent = requestRows.size ? "Không có yêu cầu khớp bộ lọc." : "Chưa có yêu cầu.";
  newRequestCount.textContent = `${count} mới`;
  newRequestCount.hidden = count === 0;
}

function updateRequestCards(entries, resetDraft = false) {
  for (const entry of entries) {
    if (deletedRequestIds.has(entry.id)) continue;
    const existing = requestRows.get(entry.id);
    if (existing) {
      existing.applyRemoteStatus(entry.status, entry.version, resetDraft);
      existing.setMessageCount(entry.messageCount);
      existing.refreshThread();
      continue;
    }
    const row = createRequestCard(entry);
    const nextCard = Array.from(requestList.children).find(card => Number(card.dataset.requestId) < entry.id);
    requestList.insertBefore(row.card, nextCard ?? null);
    requestRows.set(entry.id, row);
  }
  updateRequestCounts();
}

function removeRequestCard(id) {
  deletedRequestIds.add(id);
  requestRows.get(id)?.card.remove();
  requestRows.delete(id);
}

function reconcileRequestCards(entries, previousIds, resetDraft) {
  const currentIds = new Set(entries.map(entry => entry.id));
  for (const id of previousIds) {
    if (!currentIds.has(id)) removeRequestCard(id);
  }
  updateRequestCards(entries, resetDraft);
}

deleteCancel.addEventListener("click", () => deleteDialog.close());
deleteDialog.addEventListener("cancel", event => {
  if (deleteConfirm.disabled) event.preventDefault();
});
deleteForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!requestToDelete || deleteConfirm.disabled) return;
  const { id, code } = requestToDelete;
  deleteConfirm.disabled = true;
  deleteCancel.disabled = true;
  deleteStatus.textContent = "Đang xóa yêu cầu…";
  try {
    await requestAdmin(`/api/admin/custom-requests/${id}`, { method: "DELETE" });
    removeRequestCard(id);
    updateRequestCounts();
    deleteDialog.close();
    requestReload.focus();
    showAdminToast(`Đã xóa yêu cầu ${code}.`);
  } catch (error) {
    deleteStatus.textContent = error.message;
  } finally {
    deleteConfirm.disabled = false;
    deleteCancel.disabled = false;
  }
});

async function reloadCustomRequests(manual = false) {
  if (requestReload.disabled) return;
  requestReload.disabled = true;
  if (manual) requestStatus.textContent = "Đang tải yêu cầu…";
  const previousIds = [...requestRows.keys()];
  try {
    const { customRequests } = await requestAdmin("/api/admin/custom-requests");
    reconcileRequestCards(customRequests, previousIds, manual);
    requestStatus.textContent = manual ? "Đã cập nhật danh sách yêu cầu." : "";
  } catch {
    requestStatus.textContent = "Chưa kết nối được để tải yêu cầu. Hãy thử lại khi website đang chạy.";
  } finally {
    requestReload.disabled = false;
  }
}

async function loadOverview() {
  if (location.protocol === "file:") {
    document.querySelector("#admin-local").hidden = false;
    return;
  }
  if (
    adminProducts.querySelector("button:disabled")
    || createForm.querySelector("button:disabled")
    || orderList.querySelector("button:disabled")
    || requestList.querySelector("button:disabled")
  ) {
    adminStatus.textContent = "Chờ lưu xong rồi tải lại danh sách.";
    return;
  }
  reloadButton.disabled = true;
  orderReload.disabled = true;
  requestReload.disabled = true;
  adminProducts.inert = true;
  orderList.inert = true;
  requestList.inert = true;
  createForm.inert = true;
  adminStatus.textContent = "Đang tải dữ liệu…";
  const previousRequestIds = [...requestRows.keys()];
  try {
    const { products, customers, orders = [], customRequests, canViewCustomers } = await requestAdmin("/api/admin/overview");
    productRows.clear();
    for (const product of products) productRows.set(product.id, createProductRow(product));
    adminProducts.replaceChildren(...Array.from(productRows.values(), row => row.form));
    orderRows.length = 0;
    for (const entry of orders) orderRows.push(createOrderCard(entry));
    orderList.replaceChildren(...orderRows.map(row => row.card));
    document.querySelector("#admin-order-count").textContent = orders.length;
    adminCustomers.replaceChildren(...customers.map(createCustomerRow));
    document.querySelector("#admin-customer-panel").hidden = !canViewCustomers;
    document.querySelector("#admin-customer-stat").hidden = !canViewCustomers;
    reconcileRequestCards(customRequests, previousRequestIds, true);
    document.querySelector("#admin-customers-empty").hidden = customers.length > 0;
    document.querySelector("#admin-customer-count").textContent = customers.length;
    document.querySelector("#stat-customers").textContent = customers.length;
    document.querySelector("#admin-stats").hidden = false;
    filterProducts();
    filterOrders();
    adminWorkspace.hidden = false;
    requestLink.hidden = false;
    if (location.hash === "#yeu-cau-lam-rieng") document.querySelector(location.hash).scrollIntoView();
    adminStatus.textContent = "";
    startOrderStream();
  } catch (error) {
    adminStatus.textContent = error.message;
  } finally {
    reloadButton.disabled = false;
    orderReload.disabled = false;
    requestReload.disabled = false;
    adminProducts.inert = false;
    orderList.inert = false;
    requestList.inert = false;
    createForm.inert = false;
  }
}

function setupDesktopNotifyButton() {
  if (!("Notification" in window) || !notifyBtn) return;
  if (Notification.permission === "default") {
    notifyBtn.hidden = false;
    notifyBtn.addEventListener("click", async () => {
      const permission = await Notification.requestPermission();
      notifyBtn.hidden = permission !== "default";
      if (permission === "granted") showAdminToast("Đã bật thông báo đơn hàng trên trình duyệt.");
    });
  }
}

function startOrderStream() {
  if (eventStream || !("EventSource" in window) || location.protocol === "file:") return;
  eventStream = new EventSource("/api/admin/events");
  eventStream.addEventListener("open", () => {
    if (livePill) livePill.hidden = false;
  });
  eventStream.addEventListener("error", () => {
    if (livePill) livePill.hidden = true;
  });
  eventStream.addEventListener("sync", () => reloadCustomRequests());
  eventStream.addEventListener("order", event => {
    try {
      const { order } = JSON.parse(event.data);
      if (!order || orderRows.some(row => row.entry.id === order.id)) return;
      const row = createOrderCard(order, true);
      orderRows.unshift(row);
      orderList.prepend(row.card);
      filterOrders();
      playOrderChime();
      const summary = `Đơn mới ${order.code} · ${order.name} (${priceFormat.format(order.total)})`;
      showAdminToast(summary);
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification(`Đơn hàng mới ${order.code} · BTEC IC Club`, {
          body: `${order.name} · ${order.phone} · ${priceFormat.format(order.total)}`
        });
      }
    } catch {
      // Ignore malformed stream frame.
    }
  });
  eventStream.addEventListener("custom_request", event => {
    try {
      const { request } = JSON.parse(event.data);
      if (!request || requestRows.has(request.id) || deletedRequestIds.has(request.id)) return;
      updateRequestCards([request]);
      requestRows.get(request.id).card.classList.add("is-fresh-order");
      playOrderChime();
      showAdminToast(`Yêu cầu mới ${request.code} · ${request.subject}`);
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification(`Yêu cầu mới ${request.code} · BTEC IC Club`, {
          body: request.kind === "support" ? "Có phiếu hỗ trợ kỹ thuật mới." : "Có yêu cầu đặt làm riêng mới."
        });
      }
    } catch {
      // Ignore malformed stream frame.
    }
  });
  eventStream.addEventListener("request_deleted", event => {
    try {
      const { id } = JSON.parse(event.data);
      if (!Number.isSafeInteger(id)) return;
      removeRequestCard(id);
      updateRequestCounts();
    } catch {
      // Ignore malformed stream frame.
    }
  });
  eventStream.addEventListener("request_status", () => reloadCustomRequests());
  eventStream.addEventListener("request_message", event => {
    try {
      const { id, author, code } = JSON.parse(event.data);
      requestRows.get(id)?.refreshThread();
      reloadCustomRequests();
      if (author === "customer") showAdminToast(`Khách vừa phản hồi yêu cầu ${code}.`);
    } catch {
      // Ignore malformed stream frame.
    }
  });
  eventStream.addEventListener("order_status", event => {
    try {
      const { id, status, version } = JSON.parse(event.data);
      const target = orderRows.find(row => row.entry.id === id);
      if (target) {
        target.applyRemoteStatus(status, version);
        filterOrders();
      }
    } catch {
      // Ignore malformed stream frame.
    }
  });
}

const { form: createForm } = createProductRow();
document.querySelector("#admin-create-form").append(createForm);
setupDesktopNotifyButton();
productSearch.addEventListener("input", filterProducts);
productFilter.addEventListener("change", filterProducts);
orderSearch.addEventListener("input", filterOrders);
orderFilter.addEventListener("change", filterOrders);
reloadButton.addEventListener("click", loadOverview);
orderReload.addEventListener("click", loadOverview);
requestReload.addEventListener("click", () => reloadCustomRequests(true));
requestKind.addEventListener("change", updateRequestCounts);
requestFilter.addEventListener("change", updateRequestCounts);
loadOverview();
