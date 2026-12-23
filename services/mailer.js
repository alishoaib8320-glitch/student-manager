const nodemailer = require("nodemailer");
const config = require("../config");

/**
 * Outbound email (Gmail SMTP by default, any SMTP server works).
 *
 * Credentials come from the environment only (SMTP_HOST / SMTP_PORT /
 * SMTP_USER / SMTP_PASS / SMTP_FROM) - never from git. When they are not
 * configured the caller falls back to dev behaviour (print the code) outside
 * production, and fails fast inside production, so a missing password can
 * never silently swallow a user's verification code.
 */
let transporter = null;

function isConfigured() {
    return Boolean(config.smtp.host && config.smtp.user && config.smtp.pass);
}

function getTransporter() {
    if (!isConfigured()) {
        return null;
    }

    if (!transporter) {
        transporter = nodemailer.createTransport({
            host: config.smtp.host,
            port: config.smtp.port,
            secure: config.smtp.secure,
            auth: {
                user: config.smtp.user,
                pass: config.smtp.pass,
            },
        });
    }

    return transporter;
}

const PURPOSE_SUBJECTS = {
    "password-change": "Your StudentHub password change code",
    "password-reset": "Your StudentHub password reset code",
};

function purposeLine(purpose) {
    return purpose === "password-reset"
        ? "Use this code to reset your StudentHub password."
        : "Use this code to confirm your StudentHub password change.";
}

/**
 * Send a 6-digit verification code. Resolves `{ delivered: true }` on
 * success; throws when SMTP is configured but delivery fails so the caller
 * can report a real error instead of pretending the code was sent.
 */
async function sendOtpEmail({ to, name, code, purpose }) {
    const transport = getTransporter();

    if (!transport) {
        const err = new Error("SMTP is not configured.");
        err.code = "SMTP_NOT_CONFIGURED";
        throw err;
    }

    const subject = PURPOSE_SUBJECTS[purpose] || "Your StudentHub verification code";
    const greeting = name ? `Hi ${name},` : "Hi,";
    const minutes = config.otp.ttlMinutes;

    await transport.sendMail({
        from: config.smtp.from,
        to,
        subject,
        text: [
            greeting,
            "",
            purposeLine(purpose),
            "",
            `Code: ${code}`,
            "",
            `The code expires in ${minutes} minutes and can only be used once.`,
            "If you did not request this, you can safely ignore this email - your password stays unchanged.",
            "",
            "StudentHub",
        ].join("\n"),
        html: `
            <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;color:#1f2937">
                <h2 style="margin-bottom:8px">StudentHub</h2>
                <p>${greeting}</p>
                <p>${purposeLine(purpose)}</p>
                <p style="font-size:32px;letter-spacing:8px;font-weight:bold;margin:24px 0">
                    <span style="background:#f3f4f6;padding:12px 20px;border-radius:8px">${code}</span>
                </p>
                <p style="color:#6b7280;font-size:14px">
                    The code expires in ${minutes} minutes and can only be used once.
                    If you did not request this, ignore this email - your password stays unchanged.
                </p>
            </div>`.trim(),
    });

    return { delivered: true };
}

module.exports = { isConfigured, sendOtpEmail };
