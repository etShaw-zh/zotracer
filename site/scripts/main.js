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

    document.querySelectorAll("[data-i18n-aria-label]").forEach(function (el) {
      var key = el.getAttribute("data-i18n-aria-label");
      if (key && dict[key] !== undefined) {
        el.setAttribute("aria-label", dict[key]);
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
  }

  function applyTheme(theme) {
    var next = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    var themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute(
        "content",
        next === "light" ? "#fafafa" : "#050807",
      );
    }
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
    var tabs = document.querySelectorAll(".hero-switch button");
    var cards = document.querySelectorAll(".hero-card");
    var dict = getDict();

    function select(key) {
      document.getElementById("hero-guide").hash = SHOTS[key].chapter;
      hub.setAttribute("aria-expanded", String(key === "status-widget"));
      tabs.forEach(function (tab) {
        tab.setAttribute("aria-pressed", String(tab.dataset.preview === key));
      });
      cards.forEach(function (card) {
        var active = card.dataset.preview === key;
        var label =
          card.dataset.preview === "overview"
            ? dict.overviewTab
            : dict.sidebarTab;
        card.classList.toggle("active", active);
        card.setAttribute(
          "aria-label",
          (active ? dict.zoomAction : dict.switchAction) + label,
        );
        if (active) card.setAttribute("aria-haspopup", "dialog");
        else card.removeAttribute("aria-haspopup");
      });
    }

    hub.addEventListener("click", function () {
      if (hub.getAttribute("aria-expanded") === "true") {
        hub.setAttribute("aria-expanded", "false");
      } else {
        select("status-widget");
      }
    });
    tabs.forEach(function (tab) {
      tab.addEventListener("click", function () {
        select(tab.dataset.preview);
      });
    });
    cards.forEach(function (card) {
      card.addEventListener("click", function () {
        if (card.classList.contains("active")) openShot(card.dataset.preview);
        else select(card.dataset.preview);
      });
    });
  }

  function setupPromo() {
    var link = document.querySelector(".hero-promo");
    var dialog = document.getElementById("promo-player");
    if (!link || !dialog || !dialog.showModal) return;
    var video = dialog.querySelector("video");
    var error = dialog.querySelector('[role="status"]');
    var portraitCover = link.querySelector("source");
    var landscapeCover = link.querySelector("img");
    var mobile = window.matchMedia(portraitCover.media);
    var switchButton = dialog.querySelector("[data-promo-switch]");

    function selectVideo(portrait, time, play) {
      var dict = getDict();
      error.hidden = true;
      dialog.classList.toggle("is-portrait", portrait);
      switchButton.textContent = portrait
        ? dict.promoLandscape
        : dict.promoPortrait;
      video.poster = portrait ? portraitCover.srcset : landscapeCover.src;
      if (!dialog.open) dialog.showModal();
      // With preload="none", switching while paused leaves the poster at 0:00.
      // Allow the requested frame to load only while the viewer is open.
      video.preload = "auto";
      video.src = portrait ? link.dataset.portrait : link.href;
      if (time) video.currentTime = time;
      if (play) {
        video.play().catch(function () {
          // Native controls stay available if automatic playback is blocked.
        });
      }
    }

    link.addEventListener("click", function (event) {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      event.preventDefault();
      // Pick once per viewing so rotating the device never restarts the film.
      selectVideo(mobile.matches, 0, true);
    });
    switchButton.addEventListener("click", function () {
      selectVideo(
        !dialog.classList.contains("is-portrait"),
        video.ended ? 0 : video.currentTime,
        !video.paused,
      );
    });
    video.addEventListener("error", function () {
      if (dialog.open) error.hidden = false;
    });
    dialog
      .querySelector("[data-promo-close]")
      .addEventListener("click", function () {
        dialog.close();
      });
    dialog.addEventListener("click", function (event) {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", function () {
      video.pause();
      video.removeAttribute("src");
      video.preload = "none";
      video.load();
      error.hidden = true;
    });
  }

  function setupLightbox() {
    var lightbox = document.getElementById("lightbox");
    var lightboxImg = document.getElementById("lightbox-img");
    var lightboxCaption = document.getElementById("lightbox-caption");
    var lightboxCounter = document.getElementById("lightbox-counter");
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
      var label = (titleEl && titleEl.textContent) || img.alt || "";
      lightboxCaption.textContent = label + " · " + getDict().previewNote;
      if (lightboxCounter) {
        lightboxCounter.textContent = activeIndex + 1 + " / " + triggers.length;
      }
    }

    // The page behind the dialog must not be reachable by pointer, keyboard
    // or screen reader while the preview is open.
    function setBackgroundInert(on) {
      Array.prototype.forEach.call(document.body.children, function (el) {
        if (el.id === "lightbox" || el.tagName === "SCRIPT") return;
        if (on) {
          el.setAttribute("inert", "");
        } else {
          el.removeAttribute("inert");
        }
      });
    }

    var opener;
    function closeLightbox() {
      lightbox.hidden = true;
      setBackgroundInert(false);
      document.body.style.overflow = "";
      if (opener) opener.focus();
    }

    function openAt(idx) {
      opener = document.activeElement;
      showAt(idx);
      lightbox.hidden = false;
      setBackgroundInert(true);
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
    var touchStartX = 0;
    lightbox.addEventListener(
      "touchstart",
      function (event) {
        if (event.touches.length === 1) {
          touchStartX = event.touches[0].clientX;
        }
      },
      { passive: true },
    );
    lightbox.addEventListener(
      "touchend",
      function (event) {
        if (event.target.closest && event.target.closest("button")) return;
        if (event.changedTouches.length !== 1) return;
        var delta = event.changedTouches[0].clientX - touchStartX;
        if (Math.abs(delta) < 40) return;
        showAt(activeIndex + (delta < 0 ? 1 : -1));
      },
      { passive: true },
    );
    function trapFocus(event) {
      var focusable = Array.prototype.slice
        .call(lightbox.querySelectorAll("button:not([disabled])"))
        .filter(function (el) {
          return el.getClientRects().length > 0;
        });
      if (focusable.length === 0) return;
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", function (event) {
      if (lightbox.hidden) return;
      if (event.key === "Escape") {
        closeLightbox();
      } else if (event.key === "ArrowLeft") {
        showAt(activeIndex - 1);
      } else if (event.key === "ArrowRight") {
        showAt(activeIndex + 1);
      } else if (event.key === "Tab") {
        trapFocus(event);
      }
    });
  }

  function setupMobileMenu() {
    var btn = document.getElementById("mobile-menu-toggle");
    var drawer = document.getElementById("mobile-drawer");
    if (!btn || !drawer) return;

    function isOpen() {
      return !drawer.hidden;
    }

    function closeDrawer(restoreFocus) {
      if (!isOpen()) return;
      btn.setAttribute("aria-expanded", "false");
      drawer.hidden = true;
      if (restoreFocus) btn.focus();
    }

    function openDrawer() {
      btn.setAttribute("aria-expanded", "true");
      drawer.hidden = false;
      var firstLink = drawer.querySelector("a");
      if (firstLink) firstLink.focus();
    }

    btn.addEventListener("click", function () {
      if (isOpen()) closeDrawer(true);
      else openDrawer();
    });

    drawer.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        closeDrawer(false);
      });
    });

    document.addEventListener("keydown", function (event) {
      if (!isOpen()) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeDrawer(true);
        return;
      }
      if (event.key !== "Tab") return;
      var focusable = [btn].concat(
        Array.prototype.slice.call(drawer.querySelectorAll("a")),
      );
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });

    document.addEventListener("click", function (event) {
      if (!isOpen()) return;
      if (drawer.contains(event.target) || btn.contains(event.target)) return;
      closeDrawer(false);
    });

    window.addEventListener("resize", function () {
      if (window.innerWidth > 1080) closeDrawer(false);
    });
  }

  function updateDownloadLinks(url, versionText) {
    var dict = getDict();
    var direct = url !== LATEST_RELEASE_PAGE;
    var label = direct ? dict.ctaDownload : dict.heroDownload;
    document.querySelectorAll("[data-download-link]").forEach(function (a) {
      a.href = url;
      var text = a.querySelector("[data-download-label]");
      if (text) text.textContent = label;
      else a.setAttribute("aria-label", label);
      var version = a.querySelector("[data-version-label]");
      if (version) {
        version.hidden = !direct;
        version.textContent = direct ? versionText : "";
      }
    });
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

    // Each language is its own static page, so switching navigates instead
    // of rewriting the DOM: the URL, the served HTML and the stored choice
    // always agree.
    var langBtn = document.getElementById("lang-toggle");
    if (langBtn) {
      langBtn.addEventListener("click", function () {
        var next = currentLang === "zh" ? "en" : "zh";
        try {
          localStorage.setItem("zotracer-site-lang", next);
        } catch (_err) {
          /* Ignore storage restrictions. */
        }
        var params = new URLSearchParams(window.location.search);
        params.delete("lang");
        var query = params.toString();
        window.location.assign(
          (next === "zh" ? "zh.html" : "index.html") +
            (query ? "?" + query : "") +
            window.location.hash,
        );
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
    setupPromo();
    setupLightbox();
    setupMobileMenu();
    hydrateFromGitHub();
  });
})();
