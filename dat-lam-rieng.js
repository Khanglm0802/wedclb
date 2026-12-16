"use strict";

const customForm = document.querySelector("#custom-form");
const customStatus = document.querySelector("#custom-status");
const customConfirmation = document.querySelector("#custom-confirmation");

if (location.protocol === "file:") {
  document.querySelector("#custom-local").hidden = false;
} else {
  let submissionKey = crypto.randomUUID();
  const submit = customForm.querySelector("button[type=submit]");
  const contactName = customForm.elements.namedItem("name");
  const contactEmail = customForm.elements.namedItem("email");
  customForm.hidden = false;

  fetch("/api/session")
    .then(response => response.ok ? response.json() : null)
    .then(data => {
      if (!data?.user) return;
      if (!contactName.value) contactName.defaultValue = data.user.name;
      if (!contactEmail.value) contactEmail.defaultValue = data.user.email;
    })
    .catch(() => {});

  customForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const fields = Object.fromEntries(new FormData(customForm));
    const contact = { ...fields, quantity: Number(fields.quantity), key: submissionKey };
    const controls = customForm.querySelectorAll("input, textarea, button");
    controls.forEach(control => { control.disabled = true; });
    customStatus.textContent = "Đang gửi yêu cầu…";
    try {
      const response = await fetch("/api/custom-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(contact)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Chưa gửi được yêu cầu.");
      document.querySelector("#custom-code").textContent = result.code;
      document.querySelector("#custom-tracking").href = requestThread.trackingUrl(submissionKey);
      customStatus.textContent = "";
      customForm.hidden = true;
      customConfirmation.hidden = false;
      document.querySelector("#custom-result-title").focus();
      contactName.defaultValue = fields.name;
      contactEmail.defaultValue = fields.email;
    } catch (error) {
      customStatus.textContent = error instanceof TypeError
        ? "Chưa kết nối được với máy chủ. Bạn có thể bấm gửi lại."
        : error.message;
    } finally {
      controls.forEach(control => { control.disabled = false; });
    }
  });

  document.querySelector("#custom-again").addEventListener("click", () => {
    submissionKey = crypto.randomUUID();
    customForm.reset();
    customConfirmation.hidden = true;
    customForm.hidden = false;
    customForm.elements.namedItem("subject").focus();
  });
}
