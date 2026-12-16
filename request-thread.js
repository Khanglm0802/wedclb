"use strict";

const requestThread = {
  trackingUrl(key) {
    return `theo-doi-yeu-cau.html#ma=${encodeURIComponent(key)}`;
  },
  renderMessages(container, messages) {
    const latest = messages.at(-1)?.id ?? 0;
    if (container.dataset.latest !== undefined && Number(container.dataset.latest) >= latest) return;
    container.dataset.latest = latest;
    container.dataset.count = messages.length;
    if (!messages.length) {
      const empty = document.createElement("p");
      empty.className = "support-note";
      empty.textContent = "Chưa có phản hồi.";
      container.replaceChildren(empty);
      return;
    }
    const dates = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" });
    container.replaceChildren(...messages.map(message => {
      const item = document.createElement("article");
      item.className = message.author === "staff" ? "thread-message thread-message-staff" : "thread-message";
      const heading = document.createElement("strong");
      heading.textContent = message.author === "staff" ? "BTEC IC Club" : "Khách hàng";
      const time = document.createElement("time");
      time.dateTime = new Date(message.createdAt).toISOString();
      time.textContent = dates.format(message.createdAt);
      const body = document.createElement("p");
      body.textContent = message.body;
      item.append(heading, time, body);
      return item;
    }));
  }
};
