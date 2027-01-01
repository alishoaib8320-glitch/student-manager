const crypto = require("node:crypto");

const User = require("../models/User");
const Institute = require("../models/Institute");
const config = require("../config");
const activity = require("../services/activity");
const { EMAIL_PATTERN, normalizeEmail } = require("../utils/validation");
const { signToken, toPublicUserWithInstitute, createInstituteWithRetry } = require("./authController");

const STATE_COOKIE_PREFIX = "sm_oauth_state_";
const EXCHANGE_COOKIE = "sm_oauth_exchange";
const pendingTickets = new Map();
const PROVIDERS = new Set(["google", "github"]);

function oauthLog(method, message, meta = {}) {
    if (config.isProduction) {
        console.log(`[oauth:${method}] ${message}`, JSON.stringify(meta));
    } else {
        console.log(`[oauth:${method}] ${message}`, meta);
    }
}

class OAuthFlowError extends Error {
    constructor(code) {
        super(code);
        this.code = code;
    }
}

function providerConfig(provider) {
    return PROVIDERS.has(provider) ? config.oauth.providers[provider] : null;
}

function cookieOptions(path, maxAge) {
    const options = {
        httpOnly: true,
        secure: config.isProduction,
        sameSite: "lax",
        path,
        maxAge,
    };
    if (config.oauth.cookieDomain) options.domain = config.oauth.cookieDomain;
    return options;
}

function readCookie(req, name) {
    const header = req.headers.cookie;
    if (typeof header !== "string") return "";

    for (const part of header.split(";")) {
        const separator = part.indexOf("=");
        if (separator < 0) continue;
        if (part.slice(0, separator).trim() !== name) continue;
        try {
            return decodeURIComponent(part.slice(separator + 1).trim());
        } catch {
            return "";
        }
    }
    return "";
}

function safeEqual(left, right) {
    if (typeof left !== "string" || typeof right !== "string") return false;
    const a = Buffer.from(left);
    const b = Buffer.from(right);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function frontendRedirect(req, res, { error, ticket } = {}) {
    const origin = config.oauth.clientUrl || `${req.protocol}://${req.get("host")}`;
    const target = new URL("/login", origin);
    if (error) target.searchParams.set("oauth_error", error);
    if (ticket) target.hash = new URLSearchParams({ oauth_ticket: ticket }).toString();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    return res.redirect(302, target.toString());
}

function oauthProviders(req, res) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
        providers: {
            google: Boolean(config.oauth.providers.google.enabled),
            github: Boolean(config.oauth.providers.github.enabled),
        },
    });
}

function authorizationUrl(provider, state, challenge, settings) {
    const url = provider === "google"
        ? new URL("https://accounts.google.com/o/oauth2/v2/auth")
        : new URL("https://github.com/login/oauth/authorize");

    url.searchParams.set("client_id", settings.clientId);
    url.searchParams.set("redirect_uri", settings.callbackUrl);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");

    if (provider === "google") {
        url.searchParams.set("scope", "openid email profile");
        url.searchParams.set("prompt", "select_account");
    } else {
        url.searchParams.set("scope", "read:user user:email");
    }
    return url.toString();
}

function start(req, res) {
    const provider = req.params.provider;
    const settings = providerConfig(provider);
    if (!settings || !settings.enabled) {
        oauthLog("start", "provider not configured or disabled", { provider });
        return frontendRedirect(req, res, { error: "not_configured" });
    }

    const state = crypto.randomBytes(32).toString("base64url");
    const verifier = crypto.randomBytes(32).toString("base64url");
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    res.cookie(
        `${STATE_COOKIE_PREFIX}${provider}`,
        `${state}.${verifier}`,
        cookieOptions("/auth/oauth", config.oauth.stateTtlMs)
    );
    res.setHeader("Cache-Control", "no-store");
    oauthLog("start", "initiating OAuth flow", { provider });
    return res.redirect(302, authorizationUrl(provider, state, challenge, settings));
}

async function fetchJson(url, options) {
    let response;
    try {
        response = await fetch(url, {
            ...options,
            signal: AbortSignal.timeout(10000),
        });
    } catch {
        throw new OAuthFlowError("provider_unavailable");
    }

    let payload;
    try {
        payload = await response.json();
    } catch {
        payload = null;
    }

    if (!response.ok || !payload || typeof payload !== "object") {
        throw new OAuthFlowError("provider_unavailable");
    }
    return payload;
}

async function exchangeProviderCode(provider, code, verifier, settings) {
    const tokenBody = new URLSearchParams({
        client_id: settings.clientId,
        client_secret: settings.clientSecret,
        code,
        redirect_uri: settings.callbackUrl,
        code_verifier: verifier,
    });

    const token = await fetchJson(
        provider === "google"
            ? "https://oauth2.googleapis.com/token"
            : "https://github.com/login/oauth/access_token",
        {
            method: "POST",
            headers: {
                Accept: "application/json",
                "Content-Type": "application/x-www-form-urlencoded",
                ...(provider === "github" ? { "User-Agent": "Student-Manager-OAuth" } : {}),
            },
            body: tokenBody,
        }
    );

    if (typeof token.access_token !== "string" || !token.access_token) {
        throw new OAuthFlowError("provider_unavailable");
    }

    if (provider === "google") {
        const profile = await fetchJson("https://openidconnect.googleapis.com/v1/userinfo", {
            headers: { Authorization: `Bearer ${token.access_token}` },
        });
        if (profile.email_verified !== true) throw new OAuthFlowError("email_unverified");
        return {
            id: profile.sub,
            email: profile.email,
            name: profile.name,
            verified: true,
        };
    }

    const githubHeaders = {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token.access_token}`,
        "User-Agent": "Student-Manager-OAuth",
        "X-GitHub-Api-Version": "2022-11-28",
    };
    const [profile, emails] = await Promise.all([
        fetchJson("https://api.github.com/user", { headers: githubHeaders }),
        fetchJson("https://api.github.com/user/emails", { headers: githubHeaders }),
    ]);
    const primaryEmail = Array.isArray(emails)
        ? emails.find((item) => item && item.primary === true && item.verified === true)
        : null;

    if (!primaryEmail) throw new OAuthFlowError("email_unverified");
    return {
        id: profile.id ? String(profile.id) : "",
        email: primaryEmail.email,
        name: profile.name || profile.login,
        verified: true,
    };
}

function cleanDisplayName(value, email) {
    let name = typeof value === "string" ? value.trim() : "";
    if (!name) name = email.split("@")[0];
    if (name.length < 2) name = `Student ${name}`;
    return name.slice(0, 80);
}

async function findOrCreateOAuthUser(provider, profile) {
    const email = normalizeEmail(profile.email);
    if (!profile.verified || !EMAIL_PATTERN.test(email) || email.length > 254 || !profile.id) {
        throw new OAuthFlowError("email_unverified");
    }

    const identityField = `${provider}Id`;
    let user = await User.findOne({ [identityField]: profile.id }).select(`+${identityField}`);
    if (user) {
        if (!user.authProviders.includes(provider)) {
            user.authProviders.addToSet(provider);
            await user.save();
        }
        return { user, created: false };
    }

    // Only link identities when the provider has positively verified the
    // email. Never allow a provider to alter an existing account's role.
    user = await User.findOne({ email }).select(`+${identityField}`);
    if (user) {
        if (user[identityField] && user[identityField] !== profile.id) {
            throw new OAuthFlowError("account_conflict");
        }
        user[identityField] = profile.id;
        user.authProviders.addToSet(provider);
        try {
            await user.save();
        } catch (err) {
            if (err && err.code === 11000) throw new OAuthFlowError("account_conflict");
            throw err;
        }
        return { user, created: false };
    }

    try {
        const displayName = cleanDisplayName(profile.name, email);
        // First-time OAuth users get their own institute (and admin it),
        // mirroring password registration's "create institute" mode.
        const institute = await createInstituteWithRetry(`${displayName} Institute`, null);
        user = await User.create({
            name: displayName,
            email,
            [identityField]: profile.id,
            authProviders: [provider],
            role: "admin",
            instituteId: institute._id,
        });
        // Link the new user as the creator of their institute.
        await Institute.updateOne({ _id: institute._id }, { $set: { createdBy: user._id } });
        return { user, created: true };
    } catch (err) {
        // A concurrent first login can race the unique email/provider index.
        if (err && err.code === 11000) {
            const existing = await User.findOne({ [identityField]: profile.id });
            if (existing) return { user: existing, created: false };
            throw new OAuthFlowError("account_conflict");
        }
        throw err;
    }
}

function pruneTickets(now = Date.now()) {
    for (const [ticket, item] of pendingTickets) {
        if (item.expiresAt <= now) pendingTickets.delete(ticket);
    }
    if (pendingTickets.size > 2000) pendingTickets.clear();
}

async function callback(req, res) {
    const provider = req.params.provider;
    const settings = providerConfig(provider);
    const stateCookieName = `${STATE_COOKIE_PREFIX}${provider}`;
    const stateCookie = readCookie(req, stateCookieName);

    if (!stateCookie) {
        oauthLog("callback", "missing state cookie", { provider });
        return frontendRedirect(req, res, { error: "invalid_state" });
    }

    const parts = stateCookie.split(".");
    if (parts.length !== 2) {
        oauthLog("callback", "malformed state cookie", { provider });
        return frontendRedirect(req, res, { error: "invalid_state" });
    }
    const [savedState, verifier] = parts;
    const state = typeof req.query.state === "string" ? req.query.state : "";
    res.clearCookie(stateCookieName, cookieOptions("/auth/oauth", 0));

    if (!settings || !settings.enabled) {
        oauthLog("callback", "provider not configured or disabled", { provider });
        return frontendRedirect(req, res, { error: "not_configured" });
    }
    if (!savedState || !verifier || !safeEqual(savedState, state)) {
        oauthLog("callback", "state mismatch", { provider });
        return frontendRedirect(req, res, { error: "invalid_state" });
    }
    if (req.query.error) {
        oauthLog("callback", "provider returned error", { provider, error: req.query.error });
        return frontendRedirect(req, res, { error: "cancelled" });
    }

    const code = typeof req.query.code === "string" ? req.query.code : "";
    if (!code || code.length > 4096) {
        oauthLog("callback", "invalid code", { provider });
        return frontendRedirect(req, res, { error: "provider_error" });
    }

    try {
        const profile = await exchangeProviderCode(provider, code, verifier, settings);
        const { user, created } = await findOrCreateOAuthUser(provider, profile);
        await activity.record({
            user,
            action: created ? "auth.oauth_register" : "auth.oauth_login",
            entity: "user",
            entityId: user._id,
            description: created
                ? `${user.name} created an account with ${provider === "google" ? "Google" : "GitHub"}.`
                : `${user.name} signed in with ${provider === "google" ? "Google" : "GitHub"}.`,
        });

        pruneTickets();
        const ticket = crypto.randomBytes(32).toString("base64url");
        const binding = crypto.randomBytes(32).toString("base64url");
        pendingTickets.set(ticket, {
            userId: user._id.toString(),
            provider,
            binding,
            expiresAt: Date.now() + config.oauth.ticketTtlMs,
        });

        res.cookie(
            EXCHANGE_COOKIE,
            `${ticket}.${binding}`,
            cookieOptions("/auth/oauth/exchange", config.oauth.ticketTtlMs)
        );
        res.setHeader("Cache-Control", "no-store");
        oauthLog("callback", "success, issuing ticket", { provider, userId: user._id.toString(), created });
        return frontendRedirect(req, res, { ticket });
    } catch (err) {
        const code = err instanceof OAuthFlowError ? err.code : "provider_error";
        oauthLog("callback", "flow error", { provider, code, error: err.message });
        return frontendRedirect(req, res, { error: code });
    }
}

async function exchange(req, res) {
    res.setHeader("Cache-Control", "no-store");
    const ticket = req.body && typeof req.body.ticket === "string" ? req.body.ticket : "";
    const cookieValue = readCookie(req, EXCHANGE_COOKIE);

    if (!ticket) {
        oauthLog("exchange", "missing ticket in request body");
        return res.status(400).json({ message: "Missing ticket parameter.", code: "OAUTH_TICKET_INVALID" });
    }

    if (!cookieValue) {
        oauthLog("exchange", "missing exchange cookie");
        return res.status(401).json({ message: "OAuth sign-in session has expired. Please try again.", code: "OAUTH_TICKET_INVALID" });
    }

    const separator = cookieValue.indexOf(".");
    if (separator <= 0) {
        oauthLog("exchange", "malformed exchange cookie");
        return res.status(401).json({ message: "OAuth sign-in session has expired. Please try again.", code: "OAUTH_TICKET_INVALID" });
    }

    const cookieTicket = cookieValue.slice(0, separator);
    const binding = cookieValue.slice(separator + 1);

    if (ticket.length > 128 || !safeEqual(ticket, cookieTicket)) {
        oauthLog("exchange", "ticket mismatch");
        return res.status(401).json({ message: "OAuth sign-in has expired. Please try again.", code: "OAUTH_TICKET_INVALID" });
    }

    const item = pendingTickets.get(ticket);
    if (!item) {
        oauthLog("exchange", "ticket not found or already used");
        return res.status(401).json({ message: "OAuth sign-in has expired. Please try again.", code: "OAUTH_TICKET_INVALID" });
    }

    if (item.expiresAt <= Date.now()) {
        pendingTickets.delete(ticket);
        oauthLog("exchange", "ticket expired");
        return res.status(401).json({ message: "OAuth sign-in has expired. Please try again.", code: "OAUTH_TICKET_INVALID" });
    }

    if (!safeEqual(item.binding, binding)) {
        oauthLog("exchange", "binding mismatch");
        return res.status(401).json({ message: "OAuth sign-in has expired. Please try again.", code: "OAUTH_TICKET_INVALID" });
    }

    // Tickets are one-use even if the account lookup or JWT signing fails.
    pendingTickets.delete(ticket);
    res.clearCookie(EXCHANGE_COOKIE, cookieOptions("/auth/oauth/exchange", 0));

    const user = await User.findById(item.userId);
    if (!user) {
        oauthLog("exchange", "user not found", { userId: item.userId });
        return res.status(401).json({ message: "This account no longer exists.", code: "USER_NOT_FOUND" });
    }
    if (user.disabledAt) {
        oauthLog("exchange", "user disabled", { userId: item.userId });
        return res.status(401).json({ message: "This account has been disabled.", code: "ACCOUNT_DISABLED" });
    }

    res.setHeader("Cache-Control", "no-store");
    oauthLog("exchange", "success", { provider: item.provider, userId: user._id.toString() });
    return res.status(200).json({
        message: `Signed in with ${item.provider === "google" ? "Google" : "GitHub"}.`,
        token: await signToken(user),
        user: await toPublicUserWithInstitute(user),
    });
}

module.exports = {
    providers: oauthProviders,
    start,
    callback,
    exchange,
    // Exported for focused unit tests without making provider network calls.
    _findOrCreateOAuthUser: findOrCreateOAuthUser,
};
