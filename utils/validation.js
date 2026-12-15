/**
 * Shared input validation.
 *
 * Every validator returns `{ errors, data }` where errors is an array of
 * `{ field, message }` objects (the shape the API returns to clients) and
 * data contains only the whitelisted, normalized fields.
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

const MIN_PASSWORD_LENGTH = 8;
// bcrypt only hashes the first 72 bytes of a password; longer input would
// silently be truncated, so reject it instead of accepting something weaker.
const MAX_PASSWORD_BYTES = 72;

function isValidObjectId(id) {
    return typeof id === "string" && OBJECT_ID_PATTERN.test(id);
}

function normalizeEmail(value) {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function validateStudent(body, { partial = false } = {}) {
    const errors = [];
    const data = {};
    const source = body && typeof body === "object" ? body : {};

    const has = (field) => Object.prototype.hasOwnProperty.call(source, field);
    const provided = ["name", "age", "grade"].filter(has);

    if (partial && provided.length === 0) {
        errors.push({ field: "body", message: "Provide at least one of: name, age, grade." });
    }

    if (has("name")) {
        const name = typeof source.name === "string" ? source.name.trim() : "";
        if (name.length < 2 || name.length > 80) {
            errors.push({ field: "name", message: "Name must be between 2 and 80 characters." });
        } else {
            data.name = name;
        }
    } else if (!partial) {
        errors.push({ field: "name", message: "Name is required." });
    }

    if (has("age")) {
        const raw = source.age;
        const age = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;

        if (typeof age !== "number" || !Number.isInteger(age) || age < 1 || age > 120) {
            errors.push({ field: "age", message: "Age must be a whole number between 1 and 120." });
        } else {
            data.age = age;
        }
    } else if (!partial) {
        errors.push({ field: "age", message: "Age is required." });
    }

    if (has("grade")) {
        const grade = typeof source.grade === "string" ? source.grade.trim() : "";
        if (grade.length < 1 || grade.length > 30) {
            errors.push({ field: "grade", message: "Grade must be between 1 and 30 characters." });
        } else {
            data.grade = grade;
        }
    } else if (!partial) {
        errors.push({ field: "grade", message: "Grade is required." });
    }

    return { errors, data };
}

function validateRegistration(body) {
    const errors = [];
    const source = body && typeof body === "object" ? body : {};
    const name = typeof source.name === "string" ? source.name.trim() : "";
    const email = normalizeEmail(source.email);
    const password = typeof source.password === "string" ? source.password : "";

    if (name.length < 2 || name.length > 80) {
        errors.push({ field: "name", message: "Name must be between 2 and 80 characters." });
    }

    if (!EMAIL_PATTERN.test(email) || email.length > 254) {
        errors.push({ field: "email", message: "Enter a valid email address." });
    }

    const passwordError = validatePasswordStrength(password, "password");
    if (passwordError) {
        errors.push(passwordError);
    }

    return { errors, values: { name, email, password } };
}

/**
 * Password rules shared by registration and password changes.
 * Returns a single `{ field, message }` error, or null when valid.
 */
function validatePasswordStrength(password, field = "password") {
    if (password.length < MIN_PASSWORD_LENGTH) {
        return { field, message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` };
    }

    if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
        return { field, message: `Password must be at most ${MAX_PASSWORD_BYTES} bytes.` };
    }

    return null;
}

/** Profile update: name and/or email, at least one provided. */
function validateProfile(body) {
    const errors = [];
    const source = body && typeof body === "object" ? body : {};
    const data = {};

    const hasName = Object.prototype.hasOwnProperty.call(source, "name");
    const hasEmail = Object.prototype.hasOwnProperty.call(source, "email");

    if (!hasName && !hasEmail) {
        errors.push({ field: "body", message: "Provide at least one of: name, email." });
    }

    if (hasName) {
        const name = typeof source.name === "string" ? source.name.trim() : "";
        if (name.length < 2 || name.length > 80) {
            errors.push({ field: "name", message: "Name must be between 2 and 80 characters." });
        } else {
            data.name = name;
        }
    }

    if (hasEmail) {
        const email = normalizeEmail(source.email);
        if (!EMAIL_PATTERN.test(email) || email.length > 254) {
            errors.push({ field: "email", message: "Enter a valid email address." });
        } else {
            data.email = email;
        }
    }

    return { errors, data };
}

/** Password change: verify the current password, then apply new rules. */
function validatePasswordChange(body) {
    const errors = [];
    const source = body && typeof body === "object" ? body : {};

    const currentPassword = typeof source.currentPassword === "string" ? source.currentPassword : "";
    const newPassword = typeof source.newPassword === "string" ? source.newPassword : "";

    if (!currentPassword) {
        errors.push({ field: "currentPassword", message: "Enter your current password." });
    }

    const strengthError = validatePasswordStrength(newPassword, "newPassword");
    if (strengthError) {
        errors.push(strengthError);
    } else if (newPassword === currentPassword) {
        errors.push({
            field: "newPassword",
            message: "New password must be different from the current one.",
        });
    }

    return { errors, values: { currentPassword, newPassword } };
}

module.exports = {
    EMAIL_PATTERN,
    MIN_PASSWORD_LENGTH,
    MAX_PASSWORD_BYTES,
    isValidObjectId,
    normalizeEmail,
    escapeRegex,
    validateStudent,
    validateRegistration,
    validatePasswordStrength,
    validateProfile,
    validatePasswordChange,
};
