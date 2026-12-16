"use strict";

(() => {
  const loginEntry = location.pathname === "/dang-nhap.html";
  if (location.protocol === "file:" && !location.pathname.endsWith("/tai-khoan.html")) {
    location.replace("tai-khoan.html");
    return;
  }

  // 1. Account navigation icon & real-time Staff order alerts
  const accountLink = document.querySelector('.main-nav a[href="tai-khoan.html"]');
  let staffLink = null;
  let staffBadge = null;
  let staffStream = null;
  let liveAlertEl = null;
  let liveAlertTimer = 0;

  function isStaffRole(user) {
    return user?.role === "admin" || user?.role === "deputy_admin";
  }

  function updateStaffBadge(count) {
    if (!staffBadge) return;
    const total = Number(count) || 0;
    staffBadge.textContent = total;
    staffBadge.hidden = total <= 0;
    if (total > 0) {
      staffBadge.classList.remove("is-bumping");
      void staffBadge.offsetWidth;
      staffBadge.classList.add("is-bumping");
    }
  }

  function showStaffLiveAlert(order) {
    const price = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(order.total);
    showStaffAlert(
      `Đơn hàng mới ${order.code} · ${price}`,
      `${order.name} · ${order.phone} — Bấm để xem trong Quản trị`,
      "admin.html#admin-orders-panel"
    );
  }

  function showStaffAlert(titleText, metaText, href) {
    if (!liveAlertEl) {
      liveAlertEl = document.createElement("a");
      liveAlertEl.className = "staff-live-alert";
      document.body.append(liveAlertEl);
    }
    liveAlertEl.href = href;
    liveAlertEl.innerHTML = "";
    const title = document.createElement("strong");
    title.textContent = titleText;
    const meta = document.createElement("span");
    meta.textContent = metaText;
    liveAlertEl.append(title, meta);
    liveAlertEl.classList.add("is-visible");
    window.clearTimeout(liveAlertTimer);
    liveAlertTimer = window.setTimeout(() => {
      liveAlertEl.classList.remove("is-visible");
    }, 6500);
  }

  function ensureStaffNav(user, newOrdersCount = 0) {
    if (!accountLink) return;
    if (!isStaffRole(user)) {
      if (staffLink) {
        staffLink.remove();
        staffLink = null;
        staffBadge = null;
      }
      if (staffStream) {
        staffStream.close();
        staffStream = null;
      }
      return;
    }
    if (!staffLink) {
      staffLink = document.createElement("a");
      staffLink.href = "admin.html#admin-orders-panel";
      staffLink.className = "staff-order-link";
      if (location.pathname.endsWith("/admin.html")) {
        staffLink.setAttribute("aria-current", "page");
      }
      staffLink.innerHTML =
        '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>' +
        "</svg><span>Quản trị</span>";
      staffBadge = document.createElement("span");
      staffBadge.className = "staff-order-badge";
      staffBadge.hidden = true;
      staffLink.append(staffBadge);
      accountLink.before(staffLink);
    }
    updateStaffBadge(newOrdersCount);

    // On non-admin pages, listen via SSE so Admin gets live notifications anywhere on the site
    if (!location.pathname.endsWith("/admin.html") && !staffStream && "EventSource" in window) {
      staffStream = new EventSource("/api/admin/events");
      staffStream.addEventListener("sync", event => {
        try {
          updateStaffBadge(JSON.parse(event.data).newOrdersCount);
        } catch {}
      });
      staffStream.addEventListener("order", event => {
        try {
          const data = JSON.parse(event.data);
          updateStaffBadge(data.newOrdersCount);
          if (data.order) showStaffLiveAlert(data.order);
        } catch {}
      });
      staffStream.addEventListener("custom_request", event => {
        try {
          const { request } = JSON.parse(event.data);
          if (request) {
            showStaffAlert(
              `Yêu cầu làm riêng mới ${request.code}`,
              `${request.name} · ${request.subject} — Bấm để xem trong Quản trị`,
              "admin.html#admin-custom-title"
            );
          }
        } catch {}
      });
      staffStream.addEventListener("order_status", event => {
        try {
          updateStaffBadge(JSON.parse(event.data).newOrdersCount);
        } catch {}
      });
    }
  }

  document.addEventListener("btec-staff-orders", event => {
    updateStaffBadge(event.detail);
  });

  function showAccountIcon(user, newOrdersCount = 0) {
    if (!accountLink) return;
    accountLink.classList.toggle("account-nav-icon", Boolean(user));
    if (user) {
      accountLink.setAttribute("aria-label", "Tài khoản của bạn");
      accountLink.title = "Tài khoản của bạn";
      accountLink.innerHTML = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M4 20v-1a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v1"/></svg>';
    } else {
      accountLink.removeAttribute("aria-label");
      accountLink.removeAttribute("title");
      accountLink.textContent = "Tài khoản";
    }
    ensureStaffNav(user, newOrdersCount);
  }

  if (accountLink && location.protocol !== "file:") {
    let accountChanged = false;
    document.addEventListener("btec-account", event => {
      accountChanged = true;
      showAccountIcon(event.detail, 0);
    });
    const syncAccount = (restored = false) => fetch("/api/session")
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (!data || (accountChanged && !restored)) return;
        if (!data.user && !loginEntry) {
          const destination = encodeURIComponent(location.pathname + location.search);
          location.replace(`/dang-nhap.html?tiep=${destination}${location.hash}`);
          return;
        }
        if (data.user) showAccountIcon(data.user, data.newOrdersCount ?? 0);
      })
      .catch(() => {});
    syncAccount();
    window.addEventListener("pageshow", event => {
      if (event.persisted && !loginEntry) syncAccount(true);
    });
  }

  // 2. Sticky header elevation & progressive scroll reveal
  const header = document.querySelector(".site-header");
  if (header) {
    const syncHeader = () => {
      header.classList.toggle("is-scrolled", window.scrollY > 8);
    };
    syncHeader();
    window.addEventListener("scroll", syncHeader, { passive: true });
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (!reducedMotion.matches && "IntersectionObserver" in window) {
    const targets = document.querySelectorAll(
      ".home-overview > section, .team-card, .club-content, .support-topic, .support-guides, .support-request, .custom-guide, .account-card, .admin-stats > div, .admin-panel"
    );
    if (targets.length) {
      const cleanReveal = element => {
        element.classList.remove("reveal-item", "is-revealed", "reveal-delay-1", "reveal-delay-2", "reveal-delay-3");
      };
      const revealElement = element => {
        element.classList.add("is-revealed");
        const timer = window.setTimeout(() => cleanReveal(element), 750);
        element.addEventListener("transitionend", event => {
          if (event.target !== element) return;
          window.clearTimeout(timer);
          cleanReveal(element);
        }, { once: true });
      };
      const observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          revealElement(entry.target);
        }
      }, { rootMargin: "0px 0px -40px 0px", threshold: 0.06 });

      const parentCounts = new Map();
      for (const element of targets) {
        const siblingIndex = parentCounts.get(element.parentElement) ?? 0;
        parentCounts.set(element.parentElement, siblingIndex + 1);
        const delaySlot = siblingIndex % 4;
        element.classList.add("reveal-item");
        if (delaySlot > 0) element.classList.add(`reveal-delay-${delaySlot}`);
        observer.observe(element);
      }

      reducedMotion.addEventListener("change", event => {
        if (!event.matches) return;
        observer.disconnect();
        targets.forEach(cleanReveal);
      });
    }
  }

  // 3. Noel Snowflakes (60fps cached-sprite Canvas) & Festive LED Garland
  const noelStorageKey = "btec-noel-snow";
  let savedNoel = null;
  try {
    savedNoel = localStorage.getItem(noelStorageKey);
  } catch {
    // Storage optional.
  }
  let snowEnabled = savedNoel === "0" ? false : savedNoel === "1" ? true : !reducedMotion.matches;

  const locationBar = document.querySelector(".location-bar");
  const locationContent = document.querySelector(".location-content");

  if (locationBar) {
    const garland = document.createElement("div");
    garland.className = "noel-garland";
    garland.setAttribute("aria-hidden", "true");
    for (let index = 0; index < 18; index += 1) {
      const bulb = document.createElement("span");
      bulb.className = "noel-bulb";
      garland.append(bulb);
    }
    locationBar.after(garland);
  }

  let toggleButton = null;
  if (locationContent) {
    const rightGroup = document.createElement("div");
    rightGroup.className = "location-right";
    const existingNote = locationContent.querySelector("span");
    if (existingNote) rightGroup.append(existingNote);

    toggleButton = document.createElement("button");
    toggleButton.type = "button";
    toggleButton.className = "noel-toggle";
    toggleButton.setAttribute("aria-pressed", String(snowEnabled));
    toggleButton.title = "Bật hoặc tắt hiệu ứng bông tuyết Noel";
    toggleButton.innerHTML =
      '<svg class="noel-flake-icon" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9 4.9 19.1M12 5.5 9.8 3.3M12 5.5l2.2-2.2M12 18.5l-2.2 2.2M12 18.5l2.2 2.2M5.5 12 3.3 9.8M5.5 12l-2.2 2.2M18.5 12l2.2-2.2M18.5 12l2.2 2.2"/>' +
      "</svg><span>Tuyết Noel</span>";
    rightGroup.append(toggleButton);
    locationContent.append(rightGroup);
  }

  const canvas = document.createElement("canvas");
  canvas.className = "noel-snow-canvas";
  canvas.setAttribute("aria-hidden", "true");
  document.body.append(canvas);
  const ctx = canvas.getContext("2d");

  function createCrystalSprite(radius, dpr) {
    const pad = 8;
    const size = Math.ceil((radius + pad) * 2 * dpr);
    const sprite = document.createElement("canvas");
    sprite.width = size;
    sprite.height = size;
    const sctx = sprite.getContext("2d");
    sctx.scale(dpr, dpr);
    const center = radius + pad;

    const drawArms = (lineWidth, strokeStyle) => {
      sctx.lineWidth = lineWidth;
      sctx.strokeStyle = strokeStyle;
      sctx.lineCap = "round";
      sctx.beginPath();
      for (let arm = 0; arm < 6; arm += 1) {
        const angle = (arm * Math.PI) / 3;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        sctx.moveTo(center, center);
        sctx.lineTo(center + cos * radius, center + sin * radius);

        for (const [stop, branchLen] of [[0.46, 0.34], [0.74, 0.24]]) {
          const bx = center + cos * radius * stop;
          const by = center + sin * radius * stop;
          for (const side of [-0.62, 0.62]) {
            sctx.moveTo(bx, by);
            sctx.lineTo(
              bx + Math.cos(angle + side) * radius * branchLen,
              by + Math.sin(angle + side) * radius * branchLen
            );
          }
        }
      }
      sctx.stroke();
    };

    // Subtle frosted halo so snowflakes remain crisp over light backgrounds as well as dark ones
    sctx.shadowColor = "rgba(105, 138, 175, 0.62)";
    sctx.shadowBlur = 4.5;
    drawArms(Math.max(1.35, radius * 0.2), "rgba(218, 236, 255, 0.9)");
    sctx.shadowBlur = 0;
    drawArms(Math.max(1.0, radius * 0.14), "#ffffff");

    sctx.fillStyle = "#ffffff";
    sctx.beginPath();
    sctx.arc(center, center, Math.max(1.1, radius * 0.16), 0, Math.PI * 2);
    sctx.fill();

    return { canvas: sprite, half: radius + pad };
  }

  function createSoftSprite(radius, dpr) {
    const pad = 5;
    const total = radius + pad;
    const size = Math.ceil(total * 2 * dpr);
    const sprite = document.createElement("canvas");
    sprite.width = size;
    sprite.height = size;
    const sctx = sprite.getContext("2d");
    sctx.scale(dpr, dpr);

    const gradient = sctx.createRadialGradient(total, total, 0, total, total, radius + 2.5);
    gradient.addColorStop(0, "rgba(255, 255, 255, 0.98)");
    gradient.addColorStop(0.55, "rgba(236, 246, 255, 0.85)");
    gradient.addColorStop(0.82, "rgba(145, 176, 210, 0.34)");
    gradient.addColorStop(1, "rgba(145, 176, 210, 0)");

    sctx.fillStyle = gradient;
    sctx.beginPath();
    sctx.arc(total, total, radius + 2.5, 0, Math.PI * 2);
    sctx.fill();
    return { canvas: sprite, half: total };
  }

  let viewportWidth = 0;
  let viewportHeight = 0;
  let sprites = [];
  let flakes = [];
  let animationFrame = 0;
  let lastTimestamp = 0;
  let wind = 0;
  let windTarget = 0;
  let lastPointerX = null;

  function buildSprites() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    sprites = [
      createSoftSprite(1.9, dpr),
      createSoftSprite(3.2, dpr),
      createCrystalSprite(5.6, dpr),
      createCrystalSprite(8.0, dpr)
    ];
  }

  function makeFlake(initial = false) {
    const roll = Math.random();
    const spriteIndex = roll < 0.32 ? 0 : roll < 0.66 ? 1 : roll < 0.86 ? 2 : 3;
    const crystal = spriteIndex >= 2;
    const depth = 0.48 + spriteIndex * 0.22 + Math.random() * 0.16;
    return {
      spriteIndex,
      crystal,
      x: Math.random() * (viewportWidth + 60) - 30,
      y: initial ? Math.random() * viewportHeight : -24 - Math.random() * 45,
      speedY: (0.48 + Math.random() * 0.65) * depth,
      swayAmp: 0.32 + Math.random() * 0.68,
      swayFreq: 0.008 + Math.random() * 0.014,
      phase: Math.random() * Math.PI * 2,
      angle: Math.random() * Math.PI * 2,
      spin: crystal ? (Math.random() - 0.5) * 0.022 : 0,
      alpha: crystal ? 0.82 + Math.random() * 0.18 : 0.68 + Math.random() * 0.28,
      depth
    };
  }

  function resizeSnow() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewportWidth = window.innerWidth;
    viewportHeight = window.innerHeight;
    canvas.width = Math.floor(viewportWidth * dpr);
    canvas.height = Math.floor(viewportHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildSprites();

    const targetCount = Math.min(92, Math.max(40, Math.floor((viewportWidth * viewportHeight) / 17000)));
    while (flakes.length < targetCount) flakes.push(makeFlake(true));
    if (flakes.length > targetCount) flakes.length = targetCount;
  }

  function renderFrame(timestamp) {
    if (!snowEnabled || document.hidden) {
      animationFrame = 0;
      return;
    }
    const dt = lastTimestamp ? Math.min(34, timestamp - lastTimestamp) / 16.67 : 1;
    lastTimestamp = timestamp;

    wind += (windTarget - wind) * 0.035 * dt;
    windTarget *= Math.pow(0.985, dt);

    ctx.clearRect(0, 0, viewportWidth, viewportHeight);

    for (let i = 0; i < flakes.length; i += 1) {
      const flake = flakes[i];
      flake.phase += flake.swayFreq * dt;
      flake.x += (Math.sin(flake.phase) * flake.swayAmp + wind * flake.depth) * dt;
      flake.y += flake.speedY * dt;
      if (flake.crystal) flake.angle += flake.spin * dt;

      if (flake.y > viewportHeight + 24) {
        flakes[i] = makeFlake(false);
        continue;
      }
      if (flake.x > viewportWidth + 30) flake.x = -28;
      else if (flake.x < -30) flake.x = viewportWidth + 28;

      const sprite = sprites[flake.spriteIndex];
      ctx.save();
      ctx.globalAlpha = flake.alpha;
      ctx.translate(flake.x, flake.y);
      if (flake.crystal) ctx.rotate(flake.angle);
      ctx.drawImage(sprite.canvas, -sprite.half, -sprite.half, sprite.half * 2, sprite.half * 2);
      ctx.restore();
    }

    animationFrame = window.requestAnimationFrame(renderFrame);
  }

  function syncSnowState() {
    document.body.classList.toggle("noel-off", !snowEnabled);
    if (toggleButton) toggleButton.setAttribute("aria-pressed", String(snowEnabled));
    if (snowEnabled && !document.hidden && !animationFrame) {
      if (!viewportWidth) resizeSnow();
      lastTimestamp = 0;
      animationFrame = window.requestAnimationFrame(renderFrame);
    } else if (!snowEnabled && animationFrame) {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = 0;
      ctx.clearRect(0, 0, viewportWidth, viewportHeight);
    }
  }

  window.addEventListener("resize", () => {
    if (snowEnabled) resizeSnow();
    else viewportWidth = 0;
  }, { passive: true });

  window.addEventListener("pointermove", event => {
    if (!snowEnabled) return;
    if (lastPointerX !== null) {
      const delta = (event.clientX - lastPointerX) * 0.012;
      windTarget = Math.max(-0.85, Math.min(0.85, windTarget + delta));
    }
    lastPointerX = event.clientX;
  }, { passive: true });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && snowEnabled && !animationFrame) {
      lastTimestamp = 0;
      animationFrame = window.requestAnimationFrame(renderFrame);
    }
  });

  if (toggleButton) {
    toggleButton.addEventListener("click", () => {
      snowEnabled = !snowEnabled;
      try {
        localStorage.setItem(noelStorageKey, snowEnabled ? "1" : "0");
      } catch {
        // Storage optional.
      }
      syncSnowState();
    });
  }

  syncSnowState();
})();
