(function () {
  "use strict";
  const nav = document.querySelector(".main-nav");
  const toggle = document.querySelector(".menu-toggle");
  if (!nav) return;

  const groups = Array.from(nav.querySelectorAll(".nav-group"));
  groups.forEach((group) => {
    group.addEventListener("toggle", () => {
      if (!group.open) return;
      groups.forEach((other) => {
        if (other !== group) other.open = false;
      });
    });
  });

  if (toggle) {
    toggle.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
    });
  }

  document.addEventListener("click", (event) => {
    if (!nav.contains(event.target) && !toggle?.contains(event.target)) {
      groups.forEach((group) => { group.open = false; });
      nav.classList.remove("open");
      toggle?.setAttribute("aria-expanded", "false");
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      groups.forEach((group) => { group.open = false; });
      nav.classList.remove("open");
      toggle?.setAttribute("aria-expanded", "false");
      toggle?.focus();
    }
  });

  nav.querySelectorAll(".nav-panel a").forEach((link) => {
    link.addEventListener("click", () => {
      groups.forEach((group) => { group.open = false; });
      nav.classList.remove("open");
      toggle?.setAttribute("aria-expanded", "false");
    });
  });
})();