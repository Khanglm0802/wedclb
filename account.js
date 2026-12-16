"use strict";

const accountStatus = document.querySelector("#account-status");
const guestPanel = document.querySelector("#account-guest");
const profilePanel = document.querySelector("#account-profile");
const forms = [...document.querySelectorAll("[data-account-form]")];
const modeButtons = [...document.querySelectorAll("[data-account-mode]")];
const setupLink = document.querySelector("#admin-setup-link");
const backToLogin = document.querySelector("#back-to-login");
const parameters = new URLSearchParams(location.search);
const loginEntry = location.pathname === "/dang-nhap.html";
const sitePages = new Set([
  "/", "/index.html", "/san-pham.html", "/ho-tro-ky-thuat.html", "/dat-lam-rieng.html",
  "/theo-doi-yeu-cau.html", "/tai-khoan.html", "/admin.html"
]);
const destination = loginEntry ? postLoginDestination() : null;
const wantsAdmin = parameters.get("den") === "quan-tri" || destination?.pathname === "/admin.html"
  || (destination?.pathname === "/tai-khoan.html" && destination.searchParams.get("den") === "quan-tri");
const accountRoutes = { login: "/api/login", register: "/api/register", setup: "/api/admin/setup" };
const managementRoles = new Set(["admin", "deputy_admin"]);
const roleNames = { admin: "Quản trị viên", deputy_admin: "Phó quản trị viên", customer: "Khách hàng" };
let setupRequired = false;

function postLoginDestination() {
  const home = new URL("/", location.origin);
  let target;
  try {
    target = new URL(parameters.get("tiep") || "/", location.origin);
  } catch {
    return home;
  }
  if (target.origin !== location.origin || !sitePages.has(target.pathname)) return home;
  if (location.hash) target.hash = location.hash;
  return target;
}

if (loginEntry) {
  document.body.classList.add("login-entry");
  document.title = "Đăng nhập · BTEC IC Club";
  document.querySelector("#account-title").textContent = "Đăng nhập BTEC IC Club";
  document.querySelector("#login-intro").hidden = false;
}

async function requestAccount(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Yêu cầu chưa thực hiện được.");
  return data;
}

function showAccountMode(mode, moveFocus = false) {
  profilePanel.hidden = true;
  guestPanel.hidden = mode === "setup";
  setupLink.hidden = !setupRequired;
  for (const button of modeButtons) button.setAttribute("aria-pressed", String(button.dataset.accountMode === mode));
  for (const form of forms) {
    form.hidden = form.dataset.accountForm !== mode;
    if (moveFocus && !form.hidden) form.querySelector("input").focus();
  }
}

function showProfile(user) {
  document.dispatchEvent(new CustomEvent("btec-account", { detail: user }));
  if (loginEntry) {
    if (wantsAdmin && !managementRoles.has(user.role)) {
      location.replace("/tai-khoan.html?loi=quyen");
    } else if (wantsAdmin) {
      location.replace(`/admin.html${destination.hash}`);
    } else {
      location.replace(`${destination.pathname}${destination.search}${destination.hash}`);
    }
    return;
  }
  if (wantsAdmin && managementRoles.has(user.role)) {
    location.replace("admin.html");
    return;
  }
  guestPanel.hidden = true;
  forms.forEach(form => { form.hidden = true; });
  profilePanel.hidden = false;
  document.querySelector("#profile-name").textContent = user.name;
  document.querySelector("#profile-email").textContent = user.email;
  document.querySelector("#profile-role").textContent = roleNames[user.role] ?? roleNames.customer;
  document.querySelector("#profile-admin-link").hidden = !managementRoles.has(user.role);
}

for (const button of modeButtons) {
  button.addEventListener("click", () => {
    accountStatus.textContent = "";
    showAccountMode(button.dataset.accountMode, true);
  });
}

backToLogin.addEventListener("click", () => {
  accountStatus.textContent = "";
  showAccountMode("login", true);
});

for (const form of forms) {
  const confirmation = form.elements.namedItem("confirm");
  const password = form.elements.namedItem("password");
  if (confirmation) {
    form.addEventListener("input", () => confirmation.setCustomValidity(""));
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (confirmation && confirmation.value !== password.value) {
      confirmation.setCustomValidity("Hai mật khẩu chưa giống nhau.");
      confirmation.reportValidity();
      return;
    }
    const submit = form.querySelector("button[type=submit]");
    if (submit.disabled) return;
    const controls = [submit, backToLogin, ...modeButtons];
    controls.forEach(button => { button.disabled = true; });
    accountStatus.textContent = "Đang xử lý…";
    try {
      const input = Object.fromEntries(new FormData(form));
      delete input.confirm;
      const { user } = await requestAccount(accountRoutes[form.dataset.accountForm], {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input)
      });
      if (user.role === "admin") setupRequired = false;
      form.reset();
      accountStatus.textContent = form.dataset.accountForm === "login" ? "" : "Đã tạo tài khoản.";
      showProfile(user);
    } catch (error) {
      accountStatus.textContent = error.message;
    } finally {
      controls.forEach(button => { button.disabled = false; });
    }
  });
}

document.querySelector("#logout").addEventListener("click", async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await requestAccount("/api/logout", { method: "POST" });
    document.dispatchEvent(new CustomEvent("btec-account", { detail: null }));
    location.replace("/dang-nhap.html");
  } catch (error) {
    accountStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

async function loadAccount() {
  if (location.protocol === "file:") {
    document.querySelector("#account-local").hidden = false;
    return;
  }
  try {
    const data = await requestAccount("/api/session");
    setupRequired = data.setupRequired;
    if (data.user) {
      if ((parameters.get("loi") === "quyen" || wantsAdmin) && !managementRoles.has(data.user.role)) {
        accountStatus.textContent = "Tài khoản khách không có quyền quản trị.";
      }
      showProfile(data.user);
    } else {
      showAccountMode(wantsAdmin && setupRequired ? "setup" : "login");
      if (wantsAdmin && !setupRequired) accountStatus.textContent = "Đăng nhập bằng tài khoản quản trị hoặc phó quản trị để mở trang này.";
    }
  } catch {
    accountStatus.textContent = "Chưa kết nối được với máy chủ. Hãy kiểm tra cửa sổ chạy website rồi tải lại trang.";
  }
}

loadAccount();
