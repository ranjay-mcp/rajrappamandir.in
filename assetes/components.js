/*
 * Shared page components for rajrappamandir.in
 * Loads header.html and footer.html into #header and #footer on every page.
 * Include in <head>:  <script src="/assetes/components.js" defer></script>
 */
(function () {
    "use strict";

    // Paths start with "/" so they also work from sub-folders such as /temples/.
    const COMPONENTS = [
        { id: "header", file: "/header.html" },
        { id: "footer", file: "/footer.html" }
    ];

    async function loadComponent(id, file) {
        const target = document.getElementById(id);
        if (!target) return;

        try {
            const response = await fetch(file);
            if (!response.ok) throw new Error("Unable to load " + file + " (" + response.status + ")");
            target.innerHTML = await response.text();
        } catch (error) {
            console.error(error);
        }
    }

    // Header behaviour. Scripts inside header.html do not run when it is
    // injected with innerHTML, so the header's interactions live here.
    function closeDropdowns(except) {
        document.querySelectorAll(".main-nav .nav-dropdown details[open]").forEach(function (dropdown) {
            if (dropdown !== except) dropdown.open = false;
        });
    }

    function closeMobileMenu() {
        const toggle = document.getElementById("navToggle");
        if (toggle) toggle.checked = false;
    }

    function initHeader() {
        // Opening one dropdown closes the others.
        document.querySelectorAll(".main-nav .nav-dropdown details").forEach(function (dropdown) {
            dropdown.addEventListener("toggle", function () {
                if (dropdown.open) closeDropdowns(dropdown);
            });
        });

        // Following a menu link closes the mobile menu (needed for #anchor links).
        document.querySelectorAll(".main-nav a").forEach(function (link) {
            link.addEventListener("click", closeMobileMenu);
        });
    }

    // Clicking outside the header closes dropdowns and the mobile menu.
    document.addEventListener("click", function (event) {
        if (!event.target.closest(".site-header")) {
            closeDropdowns();
            closeMobileMenu();
        }
    });

    // Escape closes dropdowns and the mobile menu.
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape") {
            closeDropdowns();
            closeMobileMenu();
        }
    });

    function init() {
        Promise.all(COMPONENTS.map(function (c) {
            return loadComponent(c.id, c.file);
        })).then(initHeader);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
