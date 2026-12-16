"use strict";

const trackStatus = document.querySelector("#track-status");
const trackOwn = document.querySelector("#track-own");
const trackDetail = document.querySelector("#track-detail");
const trackMessages = document.querySelector("#track-messages");
const trackForm = document.querySelector("#track-reply");
const trackInput = document.querySelector("#track-body");
const trackSend = trackForm.querySelector("button");
const states = { new: "Mới", in_progress: "Đang trao đổi", completed: "Hoàn tất" };
let activeTrackingKey = "";
let draftKey = "";
let loadingRevision = 0;

async function trackingRequest(path, input) {
  const options = input ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input)
  } : {};
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error);
    error.status = response.status;
    throw error;
  }
  return data;
}

function hideMissingRequest(error) {
  trackDetail.hidden = true;
  trackMessages.replaceChildren();
  delete trackMessages.dataset.latest;
  trackStatus.textContent = error.message;
}

function showTrackedRequest({ request, messages }) {
  document.querySelector("#track-code").textContent = request.code;
  document.querySelector("#track-subject").textContent = request.subject;
  document.querySelector("#track-state").textContent = states[request.status];
  requestThread.renderMessages(trackMessages, messages);
  trackDetail.hidden = false;
}

async function refreshThread(quiet = false) {
  const key = activeTrackingKey;
  if (!key || trackSend.disabled) return;
  const revision = ++loadingRevision;
  if (!quiet) trackStatus.textContent = "Đang tải yêu cầu…";
  try {
    const data = await trackingRequest("/api/request-thread", { key });
    if (revision !== loadingRevision) return;
    showTrackedRequest(data);
    if (!quiet) trackStatus.textContent = "";
  } catch (error) {
    if (revision !== loadingRevision) return;
    if (error.status === 404) hideMissingRequest(error);
    else if (!quiet) trackStatus.textContent = error.message;
  }
}

async function loadTrackingPage() {
  const key = new URLSearchParams(location.hash.slice(1)).get("ma") ?? "";
  const revision = ++loadingRevision;
  activeTrackingKey = key;
  trackDetail.hidden = true;
  trackOwn.hidden = Boolean(key);
  trackMessages.replaceChildren();
  delete trackMessages.dataset.latest;
  trackInput.value = "";
  trackInput.readOnly = false;
  trackSend.disabled = false;
  draftKey = "";
  trackStatus.textContent = "";
  if (key) return refreshThread();
  const hint = document.querySelector("#track-own-hint");
  const list = document.querySelector("#track-own-list");
  list.replaceChildren();
  hint.textContent = "Đang tải danh sách…";
  try {
    const { requests } = await trackingRequest("/api/my-requests");
    if (revision !== loadingRevision) return;
    hint.textContent = requests.length ? "" : "Tài khoản này chưa gửi yêu cầu nào.";
    for (const request of requests) {
      const link = document.createElement("a");
      link.className = "track-own-link";
      link.href = requestThread.trackingUrl(request.trackingKey);
      const replies = request.staffReplies ? ` · ${request.staffReplies} phản hồi từ CLB` : "";
      link.textContent = `${request.code} · ${request.subject} · ${states[request.status]}${replies}`;
      list.append(link);
    }
  } catch {
    if (revision !== loadingRevision) return;
    hint.textContent = "Mở liên kết theo dõi đã nhận khi gửi yêu cầu, hoặc đăng nhập để xem yêu cầu của tài khoản.";
    const account = document.createElement("a");
    account.href = "tai-khoan.html";
    account.className = "support-topic-link";
    account.textContent = "Mở trang Tài khoản";
    list.append(account);
  }
}

trackForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (trackSend.disabled) return;
  const body = trackInput.value.trim();
  if (!body) return trackInput.focus();
  const key = activeTrackingKey;
  const revision = ++loadingRevision;
  draftKey ||= crypto.randomUUID();
  trackSend.disabled = true;
  trackInput.readOnly = true;
  trackStatus.textContent = "Đang gửi phản hồi…";
  try {
    const data = await trackingRequest("/api/request-thread/messages", { key, messageKey: draftKey, body });
    if (revision !== loadingRevision) return;
    showTrackedRequest(data);
    draftKey = "";
    trackInput.value = "";
    trackStatus.textContent = "Đã gửi phản hồi cho CLB.";
  } catch (error) {
    if (revision !== loadingRevision) return;
    if (error.status === 404) hideMissingRequest(error);
    else trackStatus.textContent = error.message;
  } finally {
    if (revision === loadingRevision) {
      trackSend.disabled = false;
      trackInput.readOnly = false;
    }
  }
});

document.querySelector("#track-refresh").addEventListener("click", () => refreshThread());
document.querySelector("#track-copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    trackStatus.textContent = "Đã sao chép liên kết theo dõi riêng.";
  } catch {
    trackStatus.textContent = "Bạn có thể sao chép liên kết từ thanh địa chỉ.";
  }
});
window.addEventListener("hashchange", loadTrackingPage);
setInterval(() => { if (!document.hidden) refreshThread(true); }, 10000);
loadTrackingPage();
