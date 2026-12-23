/*
 * Temple page photo gallery + 3D view for rajrappamandir.in
 *
 * - Any link with [data-lightbox] opens in a full-screen viewer
 *   (prev/next, arrow keys, Esc, swipe). Without JS the link opens the image.
 * - A [data-ring] element becomes a rotating 3D photo ring
 *   (drag/swipe, prev/next buttons, auto-rotate with play/pause).
 *
 * Include on a page:  <script src="/assetes/temple-gallery.js" defer></script>
 */
(function () {
    "use strict";

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    /* ---------------- Lightbox ---------------- */
    function initLightbox() {
        const links = Array.from(document.querySelectorAll("a[data-lightbox]"));
        if (!links.length || typeof HTMLDialogElement === "undefined") return null;

        const dialog = document.createElement("dialog");
        dialog.className = "lightbox";
        dialog.setAttribute("aria-label", "Photo viewer");
        dialog.innerHTML =
            '<button type="button" class="lb-btn lb-close" aria-label="Close photo viewer"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>' +
            '<button type="button" class="lb-btn lb-prev" aria-label="Previous photo"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>' +
            '<figure class="lb-figure"><img alt=""><figcaption><span class="lb-caption"></span><span class="lb-count"></span></figcaption></figure>' +
            '<button type="button" class="lb-btn lb-next" aria-label="Next photo"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>';
        document.body.appendChild(dialog);

        const img = dialog.querySelector("img");
        const caption = dialog.querySelector(".lb-caption");
        const count = dialog.querySelector(".lb-count");
        let index = 0;
        let returnFocus = null;

        function show(i) {
            index = (i + links.length) % links.length;
            const link = links[index];
            const thumb = link.querySelector("img");
            img.src = link.href;
            img.alt = thumb ? thumb.alt : "";
            caption.textContent = link.dataset.caption || (thumb ? thumb.alt : "");
            count.textContent = (index + 1) + " / " + links.length;
        }

        function open(i) {
            returnFocus = document.activeElement;
            show(i);
            dialog.showModal();
            document.documentElement.classList.add("lb-open");
        }

        dialog.addEventListener("close", function () {
            document.documentElement.classList.remove("lb-open");
            img.removeAttribute("src");
            if (returnFocus && returnFocus.focus) returnFocus.focus();
        });

        links.forEach(function (link, i) {
            link.addEventListener("click", function (e) {
                e.preventDefault();
                open(i);
            });
        });

        dialog.querySelector(".lb-close").addEventListener("click", function () { dialog.close(); });
        dialog.querySelector(".lb-prev").addEventListener("click", function () { show(index - 1); });
        dialog.querySelector(".lb-next").addEventListener("click", function () { show(index + 1); });

        // Click on the dark backdrop (not the photo or buttons) closes.
        dialog.addEventListener("click", function (e) {
            if (e.target === dialog) dialog.close();
        });

        dialog.addEventListener("keydown", function (e) {
            if (e.key === "ArrowLeft") { e.preventDefault(); show(index - 1); }
            if (e.key === "ArrowRight") { e.preventDefault(); show(index + 1); }
        });

        // Swipe left/right on touch screens.
        let startX = null;
        dialog.addEventListener("touchstart", function (e) { startX = e.touches[0].clientX; }, { passive: true });
        dialog.addEventListener("touchend", function (e) {
            if (startX === null) return;
            const dx = e.changedTouches[0].clientX - startX;
            if (Math.abs(dx) > 50) show(index + (dx < 0 ? 1 : -1));
            startX = null;
        });

        return { openByHref: function (href) {
            const i = links.findIndex(function (l) { return l.href === href; });
            if (i > -1) open(i);
        } };
    }

    /* ---------------- 3D ring ---------------- */
    function initRing(root, lightbox) {
        const ring = root.querySelector(".ring");
        const items = Array.from(ring.children);
        const n = items.length;
        if (n < 3) return;

        const step = 360 / n;
        let angle = 0;          // current rotation in degrees
        let target = null;      // angle we are easing towards (after a button / click)
        let playing = !reduceMotion;
        let hovering = false;
        let dragging = false;
        let lastX = 0;
        let moved = 0;
        let lastTime = null;

        const playBtn = root.querySelector("[data-ring-play]");

        function layout() {
            const stageWidth = root.querySelector(".ring-stage").clientWidth;
            const w = Math.max(150, Math.min(280, stageWidth * 0.42));
            const radius = Math.round((w / 2) / Math.tan(Math.PI / n) + 24);
            root.style.setProperty("--ring-item-w", w + "px");
            items.forEach(function (item, i) {
                item.style.transform = "rotateY(" + (i * step) + "deg) translateZ(" + radius + "px)";
            });
            ring.style.setProperty("--ring-radius", radius + "px");
        }

        function frontIndex() {
            return ((Math.round(-angle / step) % n) + n) % n;
        }

        function render() {
            ring.style.transform = "translateZ(calc(var(--ring-radius) * -1)) rotateY(" + angle + "deg)";
            const front = frontIndex();
            items.forEach(function (item, i) {
                item.classList.toggle("is-front", i === front);
                const link = item.querySelector("a");
                if (link) link.tabIndex = i === front ? 0 : -1;
            });
        }

        function goTo(i) {
            // Shortest rotation to bring item i to the front.
            const desired = -i * step;
            let diff = ((desired - angle) % 360 + 540) % 360 - 180;
            target = angle + diff;
        }

        function setPlaying(value) {
            playing = value;
            if (playBtn) {
                playBtn.setAttribute("aria-pressed", String(playing));
                playBtn.setAttribute("aria-label", playing ? "Pause rotation" : "Play rotation");
                playBtn.innerHTML = playing
                    ? '<i class="fa-solid fa-pause" aria-hidden="true"></i>'
                    : '<i class="fa-solid fa-play" aria-hidden="true"></i>';
            }
        }

        function tick(time) {
            const dt = lastTime === null ? 0 : Math.min(64, time - lastTime);
            lastTime = time;
            if (!dragging) {
                if (target !== null) {
                    const diff = target - angle;
                    if (Math.abs(diff) < 0.1) { angle = target; target = null; }
                    else angle += diff * (reduceMotion ? 1 : Math.min(1, dt / 120));
                    render();
                } else if (playing && !hovering && !document.hidden) {
                    angle -= dt * 0.012; // ~12 degrees per second
                    render();
                }
            }
            requestAnimationFrame(tick);
        }

        // Dragging / swiping
        const stage = root.querySelector(".ring-stage");
        stage.addEventListener("pointerdown", function (e) {
            dragging = true;
            moved = 0;
            lastX = e.clientX;
            target = null;
            stage.classList.add("is-dragging");
        });
        window.addEventListener("pointermove", function (e) {
            if (!dragging) return;
            const dx = e.clientX - lastX;
            lastX = e.clientX;
            moved += Math.abs(dx);
            angle += dx * 0.35;
            render();
        });
        window.addEventListener("pointerup", function () {
            if (!dragging) return;
            dragging = false;
            stage.classList.remove("is-dragging");
            goTo(frontIndex()); // settle on the nearest photo
        });

        // Clicking a side photo turns it to the front; clicking the front photo opens it.
        items.forEach(function (item, i) {
            const link = item.querySelector("a");
            if (!link) return;
            link.addEventListener("click", function (e) {
                e.preventDefault();
                if (moved > 6) return; // it was a drag, not a click
                if (i === frontIndex() && lightbox) lightbox.openByHref(link.href);
                else if (i === frontIndex()) window.open(link.href, "_blank", "noopener");
                else goTo(i);
            });
            link.addEventListener("dragstart", function (e) { e.preventDefault(); });
        });

        root.addEventListener("mouseenter", function () { hovering = true; });
        root.addEventListener("mouseleave", function () { hovering = false; });

        const prev = root.querySelector("[data-ring-prev]");
        const next = root.querySelector("[data-ring-next]");
        if (prev) prev.addEventListener("click", function () { goTo(frontIndex() - 1); });
        if (next) next.addEventListener("click", function () { goTo(frontIndex() + 1); });
        if (playBtn) playBtn.addEventListener("click", function () { setPlaying(!playing); });

        root.addEventListener("keydown", function (e) {
            if (e.key === "ArrowLeft") { e.preventDefault(); goTo(frontIndex() - 1); }
            if (e.key === "ArrowRight") { e.preventDefault(); goTo(frontIndex() + 1); }
        });

        root.classList.add("is-3d");
        setPlaying(playing);
        layout();
        render();
        window.addEventListener("resize", layout);
        requestAnimationFrame(tick);
    }

    function init() {
        const lightbox = initLightbox();
        document.querySelectorAll("[data-ring]").forEach(function (root) { initRing(root, lightbox); });
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();
