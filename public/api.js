/*
 * Shared authentication helpers.
 *
 * The JWT is kept in localStorage and attached to every API request as
 * "Authorization: Bearer <token>". A 401 from the API clears the session and
 * sends the user back to the login page.
 */
(function () {
    const TOKEN_KEY = "sm_token";
    const USER_KEY = "sm_user";

    function getToken() {
        return localStorage.getItem(TOKEN_KEY);
    }

    function getUser() {
        try {
            const raw = localStorage.getItem(USER_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (err) {
            return null;
        }
    }

    function setSession(token, user) {
        localStorage.setItem(TOKEN_KEY, token);
        if (user) {
            localStorage.setItem(USER_KEY, JSON.stringify(user));
        }
    }

    function clearSession() {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
    }

    function isLoggedIn() {
        return Boolean(getToken());
    }

    function isOnLoginPage() {
        return /\/login(\.html)?$/i.test(window.location.pathname);
    }

    function loginUrl(reason) {
        const url = new URL("/login.html", window.location.origin);
        if (reason) {
            url.searchParams.set("reason", reason);
        }
        return url.toString();
    }

    function redirectToLogin(reason) {
        if (isOnLoginPage()) {
            return;
        }

        window.location.replace(loginUrl(reason));
    }

    /**
     * Guard for protected pages. Returns false (and starts a redirect)
     * when there is no token.
     */
    function requireAuth() {
        if (!getToken()) {
            redirectToLogin("login-required");
            return false;
        }

        return true;
    }

    /**
     * Read the most useful message out of an error response.
     */
    async function readError(response, fallback) {
        try {
            const data = await response.json();

            if (Array.isArray(data.errors) && data.errors.length > 0) {
                return data.errors[0].message;
            }

            return data.message || fallback;
        } catch (err) {
            return fallback;
        }
    }

    /**
     * fetch() wrapper that adds the bearer token and handles expired sessions.
     */
    async function apiFetch(url, options = {}) {
        const headers = new Headers(options.headers || {});
        const token = getToken();

        if (token) {
            headers.set("Authorization", `Bearer ${token}`);
        }

        if (options.body && !headers.has("Content-Type")) {
            headers.set("Content-Type", "application/json");
        }

        const response = await fetch(url, { ...options, headers });

        if (response.status === 401 && !isOnLoginPage()) {
            clearSession();
            redirectToLogin("expired");
            throw new Error("Session expired");
        }

        return response;
    }

    /**
     * Add a Login/Logout item to the page navigation.
     */
    function initNav() {
        const navList = document.querySelector("nav ul");

        if (!navList || navList.dataset.authNav === "ready") {
            return;
        }

        navList.dataset.authNav = "ready";

        const item = document.createElement("li");

        if (isLoggedIn()) {
            const user = getUser();
            const label = document.createElement("a");
            label.href = "#";
            label.textContent = user && user.name ? `Logout (${user.name})` : "Logout";
            label.addEventListener("click", (event) => {
                event.preventDefault();
                clearSession();
                window.location.href = "/login.html";
            });
            item.appendChild(label);
        } else {
            const link = document.createElement("a");
            link.href = "/login.html";
            link.textContent = "Login";
            item.appendChild(link);
        }

        navList.appendChild(item);
    }

    function boot() {
        initNav();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }

    window.StudentAuth = {
        getToken,
        getUser,
        setSession,
        clearSession,
        isLoggedIn,
        requireAuth,
        redirectToLogin,
        readError,
        apiFetch,
    };
})();
