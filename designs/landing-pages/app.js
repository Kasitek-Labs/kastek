(() => {
  const header = document.querySelector("[data-site-header]");
  const navToggle = document.querySelector("[data-nav-toggle]");

  if (header && navToggle) {
    const setMenu = (open) => {
      header.dataset.mobileOpen = String(open);
      navToggle.setAttribute("aria-expanded", String(open));
      navToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    };

    navToggle.addEventListener("click", () => {
      setMenu(header.dataset.mobileOpen !== "true");
    });

    header.querySelectorAll(".mobile-panel a").forEach((link) => {
      link.addEventListener("click", () => setMenu(false));
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && header.dataset.mobileOpen === "true") {
        setMenu(false);
        navToggle.focus();
      }
    });

    document.addEventListener("click", (event) => {
      if (header.dataset.mobileOpen === "true" && !header.contains(event.target)) {
        setMenu(false);
      }
    });

    window.addEventListener("resize", () => {
      if (window.innerWidth > 960 && header.dataset.mobileOpen === "true") {
        setMenu(false);
      }
    });
  }

  document.querySelectorAll("[data-copy]").forEach((button) => {
    const targetSelector = button.getAttribute("data-copy");
    const target = targetSelector ? document.querySelector(targetSelector) : null;
    if (!target) return;

    const label = button.querySelector("[data-copy-label]") || button;
    let timer;

    const fallbackCopy = (text) => {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.top = "-1000px";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
      } catch {
        // Nothing else to do in a static prototype.
      }
      area.remove();
    };

    button.addEventListener("click", async () => {
      const text = target.innerText.replace(/\n{2,}/g, "\n").trim();
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
        } else {
          fallbackCopy(text);
        }
      } catch {
        fallbackCopy(text);
      }

      label.textContent = "Copied";
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        label.textContent = "Copy";
      }, 1800);
    });
  });

  const lightbox = document.getElementById("lightbox");
  if (lightbox) {
    const image = lightbox.querySelector("[data-lightbox-img]");
    const caption = lightbox.querySelector("[data-lightbox-caption]");
    const closeButton = lightbox.querySelector("[data-lightbox-close]");

    document.querySelectorAll("[data-lightbox]").forEach((trigger) => {
      trigger.addEventListener("click", () => {
        image.src = trigger.getAttribute("data-lightbox");
        image.alt = trigger.getAttribute("data-lightbox-alt") || "";
        caption.textContent = trigger.getAttribute("data-lightbox-caption") || "";
        if (typeof lightbox.showModal === "function") {
          lightbox.showModal();
        } else {
          lightbox.setAttribute("open", "");
        }
      });
    });

    const closeLightbox = () => {
      if (typeof lightbox.close === "function") {
        lightbox.close();
      } else {
        lightbox.removeAttribute("open");
      }
    };

    closeButton.addEventListener("click", closeLightbox);
    lightbox.addEventListener("click", (event) => {
      if (event.target === lightbox) closeLightbox();
    });
  }
})();
