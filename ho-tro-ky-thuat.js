"use strict";

const supportForm = document.querySelector("#support-form");
const supportTopic = document.querySelector("#support-topic");
const supportSubject = document.querySelector("#support-subject");
const supportDetails = document.querySelector("#support-details");
const supportReference = document.querySelector("#support-reference");
const supportResult = document.querySelector("#support-result");
const supportText = document.querySelector("#support-text");
const supportStatus = document.querySelector("#support-status");
const contactName = supportForm.elements.namedItem("name");
const contactEmail = supportForm.elements.namedItem("email");
let supportKey = "";

const requestedProduct = new URLSearchParams(location.search).get("san-pham")?.trim();
if (requestedProduct) {
  supportTopic.value = "Thông tin và giá sản phẩm";
  supportSubject.value = requestedProduct.slice(0, supportSubject.maxLength);
}

for (const link of document.querySelectorAll("[data-topic]")) {
  link.addEventListener("click", () => {
    if (!supportForm.hidden) supportTopic.value = link.dataset.topic;
  });
}

supportForm.addEventListener("input", event => {
  event.target.setCustomValidity("");
  supportStatus.textContent = "";
});

supportForm.addEventListener("submit", async event => {
  event.preventDefault();

  const subject = supportSubject.value.trim();
  const details = supportDetails.value.trim();
  const reference = supportReference.value.trim();
  if (!subject || !details) {
    const field = subject ? supportDetails : supportSubject;
    field.setCustomValidity("Vui lòng nhập nội dung cho mục này.");
    field.reportValidity();
    return;
  }

  const topic = supportTopic.value;
  const name = contactName.value;
  const email = contactEmail.value;
  const fields = supportForm.querySelectorAll("input, select, textarea, button");
  fields.forEach(field => { field.disabled = true; });
  supportStatus.textContent = "Đang gửi yêu cầu…";
  try {
    const response = await fetch("/api/support-requests", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: supportKey, name, email, topic, subject, description: details, reference })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    document.querySelector("#support-code").textContent = result.code;
    document.querySelector("#support-tracking").href = requestThread.trackingUrl(supportKey);
    supportText.value = [
      "PHIẾU YÊU CẦU HỖ TRỢ KỸ THUẬT · BTEC IC CLUB",
      result.code, "", `Chủ đề: ${topic}`, `Môn, đồ án hoặc câu hỏi: ${subject}`,
      "", "Nội dung cần hỗ trợ", details,
      ...(reference ? ["", `Tài liệu hoặc ảnh: ${reference}`] : [])
    ].join("\n");
    contactName.defaultValue = name;
    contactEmail.defaultValue = email;
    supportForm.hidden = true;
    supportResult.hidden = false;
    supportStatus.textContent = "Đã gửi yêu cầu cho CLB.";
    document.querySelector("#support-tracking").focus();
  } catch (error) {
    supportStatus.textContent = error instanceof TypeError ? "Chưa kết nối được. Bạn có thể bấm gửi lại." : error.message;
  } finally {
    fields.forEach(field => { field.disabled = false; });
  }
});

document.querySelector("#support-again").addEventListener("click", () => {
  supportKey = crypto.randomUUID();
  supportForm.reset();
  supportStatus.textContent = "";
  supportResult.hidden = true;
  supportForm.hidden = false;
  supportTopic.focus();
});

document.querySelector("#support-copy").addEventListener("click", async () => {
  const text = supportText.value;
  try {
    await navigator.clipboard.writeText(text);
    if (supportText.value === text) supportStatus.textContent = "Đã sao chép phiếu hỗ trợ.";
  } catch {
    if (supportText.value !== text) return;
    supportText.focus();
    supportText.select();
    supportStatus.textContent = "Đã chọn nội dung phiếu để bạn sao chép.";
  }
});

document.querySelector("#support-download").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([supportText.value], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "phieu-ho-tro-ky-thuat-btec.txt";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  supportStatus.textContent = "Đã yêu cầu tải phiếu hỗ trợ.";
});

if (location.protocol === "file:") {
  supportStatus.textContent = "Mở trang Hỗ trợ kỹ thuật qua máy chủ website để gửi yêu cầu.";
} else {
  supportKey = crypto.randomUUID();
  supportForm.hidden = false;
  fetch("/api/session").then(response => response.ok ? response.json() : null).then(data => {
    if (!data?.user) return;
    if (!contactName.value) contactName.defaultValue = data.user.name;
    if (!contactEmail.value) contactEmail.defaultValue = data.user.email;
  }).catch(() => {});
}
