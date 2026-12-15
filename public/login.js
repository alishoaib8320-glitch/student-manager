const message = document.getElementById("message");

const loginPanel = document.getElementById("loginPanel");
const registerPanel = document.getElementById("registerPanel");
const loginTab = document.getElementById("loginTab");
const registerTab = document.getElementById("registerTab");

const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");

function setMessage(text, type) {
    message.textContent = text;
    message.className = type ? `message ${type}` : "message";
}

function showTab(name) {
    const isLogin = name === "login";

    loginPanel.hidden = !isLogin;
    registerPanel.hidden = isLogin;

    loginTab.setAttribute("aria-selected", String(isLogin));
    registerTab.setAttribute("aria-selected", String(!isLogin));

    setMessage("", "");
}

function setBusy(form, busy) {
    const button = form.querySelector('button[type="submit"]');

    if (!button) {
        return;
    }

    if (!button.dataset.label) {
        button.dataset.label = button.textContent;
    }

    button.disabled = busy;
    button.textContent = busy ? "Please wait..." : button.dataset.label;
}

// If a valid session already exists, go straight to the app.
async function redirectIfAuthenticated() {
    if (!StudentAuth.isLoggedIn()) {
        return;
    }

    try {
        const response = await StudentAuth.apiFetch("/auth/me");

        if (response.ok) {
            window.location.replace("/");
            return;
        }
    } catch (err) {
        // fall through and clear the stale session
    }

    StudentAuth.clearSession();
}

// Show why the user was sent here, then tidy the URL.
const reason = new URLSearchParams(window.location.search).get("reason");

if (reason === "expired") {
    setMessage("Your session expired. Please log in again.", "error");
} else if (reason === "login-required") {
    setMessage("Please log in to continue.", "info");
}

if (reason) {
    window.history.replaceState({}, "", "/login.html");
}

loginTab.addEventListener("click", () => {
    showTab("login");
    document.getElementById("loginEmail").focus();
});

registerTab.addEventListener("click", () => {
    showTab("register");
    document.getElementById("registerName").focus();
});

loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const email = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;

    if (!email || !password) {
        setMessage("Enter your email and password.", "error");
        return;
    }

    setBusy(loginForm, true);

    try {
        const response = await fetch("/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password }),
        });

        if (!response.ok) {
            setMessage(await StudentAuth.readError(response, "Unable to log in."), "error");
            return;
        }

        const data = await response.json();
        StudentAuth.setSession(data.token, data.user);
        window.location.replace("/");
    } catch (err) {
        console.error(err);
        setMessage("Server connection failed. Is the server running?", "error");
    } finally {
        setBusy(loginForm, false);
    }
});

registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const name = document.getElementById("registerName").value.trim();
    const email = document.getElementById("registerEmail").value.trim();
    const password = document.getElementById("registerPassword").value;
    const confirm = document.getElementById("registerConfirm").value;

    if (name.length < 2) {
        setMessage("Enter your name (at least 2 characters).", "error");
        return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setMessage("Enter a valid email address.", "error");
        return;
    }

    if (password.length < 8) {
        setMessage("Password must be at least 8 characters.", "error");
        return;
    }

    if (password !== confirm) {
        setMessage("Passwords do not match.", "error");
        return;
    }

    setBusy(registerForm, true);

    try {
        const response = await fetch("/auth/register", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, email, password }),
        });

        if (!response.ok) {
            setMessage(
                await StudentAuth.readError(response, "Unable to create the account."),
                "error"
            );
            return;
        }

        const data = await response.json();
        StudentAuth.setSession(data.token, data.user);
        window.location.replace("/");
    } catch (err) {
        console.error(err);
        setMessage("Server connection failed. Is the server running?", "error");
    } finally {
        setBusy(registerForm, false);
    }
});

redirectIfAuthenticated();
