(function () {
  var SITE = window.__ZOTRACER_SITE__ || {};
  var FALLBACK_VERSION = SITE.version || "0.0.0";
  var SHOTS = (SITE.media && SITE.media.shots) || {};
  var I18N = SITE.i18n || { en: {}, zh: {} };

  var REPO_OWNER = "etShaw-zh";
  var REPO_NAME = "zotracer";
  var LATEST_RELEASE_PAGE =
    "https://github.com/etShaw-zh/zotracer/releases/latest";

  var currentLang =
    document.documentElement.dataset.lang === "zh" ? "zh" : "en";

  function getDict() {
    return I18N[currentLang] || I18N.en || {};
  }

  function updateShotImage(img, shotKey) {
    var spec = SHOTS[shotKey];
    if (!img || !spec) return;
    var dict = getDict();
    img.setAttribute("data-shot-key", shotKey);
    img.src = currentLang === "zh" ? spec.zh : spec.en;
    img.alt = (spec.altKey && dict[spec.altKey]) || "";
  }

  function applyLanguage(lang) {
    currentLang = lang === "zh" ? "zh" : "en";
    var dict = getDict();
    document.documentElement.lang = currentLang === "zh" ? "zh-CN" : "en";
    document.documentElement.dataset.lang = currentLang;

    if (dict.pageTitle) {
      document.title = dict.pageTitle;
    }
    var metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc && dict.metaDescription) {
      metaDesc.setAttribute("content", dict.metaDescription);
    }

    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      var key = el.getAttribute("data-i18n");
      if (key && dict[key] !== undefined) {
        el.textContent = dict[key];
      }
    });

    document.querySelectorAll("[data-i18n-title]").forEach(function (el) {
      var key = el.getAttribute("data-i18n-title");
      if (key && dict[key] !== undefined) {
        el.setAttribute("title", dict[key]);
      }
    });

    var langLabel = document.getElementById("lang-label");
    if (langLabel && dict.langButton) {
      langLabel.textContent = dict.langButton;
    }

    document.querySelectorAll("img[data-shot-key]").forEach(function (img) {
      updateShotImage(img, img.getAttribute("data-shot-key"));
    });

    document.dispatchEvent(new Event("site-language"));
    try {
      localStorage.setItem("zotracer-site-lang", currentLang);
    } catch (_err) {
      /* Ignore storage restrictions. */
    }
  }

  function applyTheme(theme) {
    var next = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("zotracer-site-theme", next);
    } catch (_err) {
      /* Ignore storage restrictions. */
    }
  }

  function setupScrollHeader() {
    var header = document.querySelector(".site-header");
    if (!header) return;
    function sync() {
      header.classList.toggle("is-scrolled", window.scrollY > 24);
    }
    sync();
    window.addEventListener("scroll", sync, { passive: true });
  }

  function setupHero(openShot) {
    var hub = document.getElementById("convergence-hub");
    var tabs = hub.querySelectorAll("button");
    var cards = document.querySelectorAll(".hero-card");
    var desc = document.querySelector(".hero-desc");
    var current = 0;

    function select(index) {
      var dict = getDict();
      var animate =
        index !== current &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      current = index;
      hub.setAttribute("aria-label", dict.hubLabel);
      desc.dataset.i18n = index === 0 ? "sidebarDesc" : "overviewDesc";
      desc.textContent = dict[desc.dataset.i18n];
      cards.forEach(function (card, i) {
        var active = i === index;
        tabs[i].setAttribute("aria-pressed", String(active));
        card.classList.toggle("active", active);
        card.setAttribute(
          "aria-label",
          (active ? dict.zoomAction : dict.switchAction) + tabs[i].textContent,
        );
        if (animate) {
          card.animate(
            [
              { translate: "0" },
              { translate: i ? "12%" : "-12%" },
              { translate: "0" },
            ],
            { duration: 600, easing: "ease-in-out" },
          );
        }
      });
    }
    cards.forEach(function (card, i) {
      tabs[i].addEventListener("click", function () {
        select(i);
      });
      card.addEventListener("click", function () {
        if (i === current) openShot(card.querySelector("img").dataset.shotKey);
        else select(i);
      });
    });
    select(0);
    document.addEventListener("site-language", function () {
      select(current);
    });
  }

  function setupLightbox() {
    var lightbox = document.getElementById("lightbox");
    var lightboxImg = document.getElementById("lightbox-img");
    var lightboxCaption = document.getElementById("lightbox-caption");
    var closeBtn = document.getElementById("lightbox-close");
    var prevBtn = document.getElementById("lightbox-prev");
    var nextBtn = document.getElementById("lightbox-next");
    if (!lightbox || !lightboxImg || !lightboxCaption || !closeBtn) return;

    var triggers = Array.prototype.slice.call(
      document.querySelectorAll("[data-zoom-index]"),
    );
    var activeIndex = 0;

    function showAt(index) {
      if (triggers.length === 0) return;
      activeIndex = (index + triggers.length) % triggers.length;
      var img = triggers[activeIndex].querySelector("img");
      var titleEl = triggers[activeIndex].querySelector(".gallery-title");
      if (!img) return;
      lightboxImg.src = img.src;
      lightboxImg.alt = img.alt;
      lightboxCaption.textContent =
        (titleEl && titleEl.textContent) || img.alt || "";
    }

    var opener;
    function closeLightbox() {
      lightbox.hidden = true;
      lightboxImg.src = "";
      document.body.style.overflow = "";
      if (opener) opener.focus();
    }

    function openAt(idx) {
      opener = document.activeElement;
      showAt(idx);
      lightbox.hidden = false;
      document.body.style.overflow = "hidden";
      closeBtn.focus();
    }
    triggers.forEach(function (trigger, idx) {
      trigger.addEventListener("click", function () {
        openAt(idx);
      });
    });
    setupHero(function (key) {
      var idx = triggers.findIndex(function (trigger) {
        return trigger.querySelector("img").dataset.shotKey === key;
      });
      if (idx >= 0) openAt(idx);
    });

    if (prevBtn) {
      prevBtn.addEventListener("click", function () {
        showAt(activeIndex - 1);
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener("click", function () {
        showAt(activeIndex + 1);
      });
    }

    closeBtn.addEventListener("click", closeLightbox);
    lightbox.addEventListener("click", function (event) {
      if (event.target === lightbox) {
        closeLightbox();
      }
    });
    document.addEventListener("keydown", function (event) {
      if (lightbox.hidden) return;
      if (event.key === "Escape") {
        closeLightbox();
      } else if (event.key === "ArrowLeft") {
        showAt(activeIndex - 1);
      } else if (event.key === "ArrowRight") {
        showAt(activeIndex + 1);
      }
    });
  }

  function setupMobileMenu() {
    var btn = document.getElementById("mobile-menu-toggle");
    var drawer = document.getElementById("mobile-drawer");
    if (!btn || !drawer) return;

    btn.addEventListener("click", function () {
      var expanded = btn.getAttribute("aria-expanded") === "true";
      btn.setAttribute("aria-expanded", expanded ? "false" : "true");
      drawer.hidden = expanded;
    });

    drawer.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        btn.setAttribute("aria-expanded", "false");
        drawer.hidden = true;
      });
    });
  }

  function updateDownloadLinks(url, versionText) {
    if (url) {
      document.querySelectorAll("[data-download-link]").forEach(function (a) {
        a.href = url;
      });
    }
    if (versionText) {
      var heroVer = document.getElementById("hero-version");
      if (heroVer) heroVer.textContent = versionText;
    }
  }

  function updateStars(count) {
    var el = document.getElementById("github-stars");
    if (!el || typeof count !== "number" || count < 0) return;
    el.textContent = String(count);
  }

  function hydrateFromGitHub() {
    var CACHE_KEY = "zotracer-site-gh-meta";
    var TTL_MS = 3600 * 1000;

    try {
      var raw = sessionStorage.getItem(CACHE_KEY);
      if (raw) {
        var cached = JSON.parse(raw);
        if (cached && Date.now() - cached.ts < TTL_MS) {
          updateDownloadLinks(
            cached.xpiUrl || LATEST_RELEASE_PAGE,
            cached.tagName || "v" + FALLBACK_VERSION,
          );
          if (typeof cached.stars === "number") {
            updateStars(cached.stars);
          }
          return;
        }
      }
    } catch (_err) {
      /* Ignore storage errors. */
    }

    if (typeof fetch !== "function" || typeof AbortController !== "function") {
      return;
    }

    var controller = new AbortController();
    var timer = window.setTimeout(function () {
      controller.abort();
    }, 5000);

    var releaseUrl =
      "https://api.github.com/repos/" +
      REPO_OWNER +
      "/" +
      REPO_NAME +
      "/releases/latest";
    var repoUrl =
      "https://api.github.com/repos/" + REPO_OWNER + "/" + REPO_NAME;

    Promise.allSettled([
      fetch(releaseUrl, { signal: controller.signal }).then(function (r) {
        return r.ok ? r.json() : null;
      }),
      fetch(repoUrl, { signal: controller.signal }).then(function (r) {
        return r.ok ? r.json() : null;
      }),
    ])
      .then(function (results) {
        window.clearTimeout(timer);
        var rel = results[0].status === "fulfilled" ? results[0].value : null;
        var repo = results[1].status === "fulfilled" ? results[1].value : null;

        var xpiAsset =
          rel && Array.isArray(rel.assets)
            ? rel.assets.find(function (asset) {
                return (
                  asset &&
                  typeof asset.name === "string" &&
                  asset.name.endsWith(".xpi")
                );
              })
            : null;
        var xpiUrl =
          (xpiAsset && xpiAsset.browser_download_url) || LATEST_RELEASE_PAGE;
        var tagName =
          (rel && typeof rel.tag_name === "string" && rel.tag_name) ||
          "v" + FALLBACK_VERSION;
        var stars =
          repo && typeof repo.stargazers_count === "number"
            ? repo.stargazers_count
            : null;

        updateDownloadLinks(xpiUrl, tagName);
        if (stars !== null) {
          updateStars(stars);
        }

        try {
          sessionStorage.setItem(
            CACHE_KEY,
            JSON.stringify({
              ts: Date.now(),
              xpiUrl: xpiUrl,
              tagName: tagName,
              stars: stars,
            }),
          );
        } catch (_err) {
          /* Ignore storage errors. */
        }
      })
      .catch(function () {
        window.clearTimeout(timer);
      });
  }

  document.addEventListener("DOMContentLoaded", function () {
    applyLanguage(currentLang);

    var langBtn = document.getElementById("lang-toggle");
    if (langBtn) {
      langBtn.addEventListener("click", function () {
        applyLanguage(currentLang === "zh" ? "en" : "zh");
      });
    }

    var themeBtn = document.getElementById("theme-toggle");
    if (themeBtn) {
      themeBtn.addEventListener("click", function () {
        var currentTheme = document.documentElement.dataset.theme;
        applyTheme(currentTheme === "dark" ? "light" : "dark");
      });
    }

    setupScrollHeader();
    setupLightbox();
    setupMobileMenu();
    hydrateFromGitHub();
  });
})();
