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
const { ENROLLMENT_STATUSES } = require("../constants/student");

function isValidObjectId(id) {
    return typeof id === "string" && OBJECT_ID_PATTERN.test(id);
}

function normalizeEmail(value) {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const STUDENT_PROFILE_RULES = {
    personalInfo: {
        profilePhotoUrl: { kind: "httpsUrl", max: 2048 },
        dateOfBirth: { kind: "date", notFuture: true },
        gender: { max: 40 },
        bloodGroup: { max: 12 },
        email: { kind: "email", max: 254 },
        phone: { kind: "phone", max: 25 },
        address: { max: 240 },
        city: { max: 100 },
        state: { max: 100 },
        postalCode: { kind: "postalCode", max: 24 },
    },
    guardianInfo: {
        name: { min: 2, max: 80 },
        relationship: { max: 50 },
        phone: { kind: "phone", max: 25 },
        email: { kind: "email", max: 254 },
        occupation: { max: 100 },
    },
    admissionInfo: {
        studentId: { min: 3, max: 48, uppercase: true },
        rollNumber: { max: 48, uppercase: true },
        registrationNumber: { max: 64, uppercase: true },
        admissionDate: { kind: "date" },
        admissionType: { max: 60 },
        enrollmentStatus: { kind: "enrollmentStatus" },
    },
    academicInfo: {
        department: { max: 120 },
        degree: { max: 120 },
        course: { max: 120 },
        specialization: { max: 120 },
        admissionBatch: { max: 40 },
        academicYear: { max: 40 },
        yearOfStudy: { kind: "yearOfStudy" },
        currentSemester: { max: 60 },
        section: { max: 40 },
        advisor: { max: 120 },
    },
};

function optionalValue(value, path, rule, { partial, errors, unset }) {
    if (value === undefined) return undefined;
    if (value === null) {
        if (partial) unset.push(path);
        return undefined;
    }

    if (rule.kind === "date") {
        if (typeof value !== "string" || !value.trim()) {
            if ((value === "" || (typeof value === "string" && !value.trim())) && partial) unset.push(path);
            else if (typeof value !== "string") errors.push({ field: path, message: "Enter a valid date." });
            return undefined;
        }
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) {
            errors.push({ field: path, message: "Enter a valid date." });
            return undefined;
        }
        if (rule.notFuture && date > new Date()) {
            errors.push({ field: path, message: "Date of birth cannot be in the future." });
            return undefined;
        }
        return date;
    }

    if (rule.kind === "yearOfStudy") {
        if (typeof value === "string" && !value.trim()) {
            if (partial) unset.push(path);
            return undefined;
        }
        const year = typeof value === "string" ? Number(value) : value;
        if (typeof year !== "number" || !Number.isInteger(year) || year < 1 || year > 12) {
            errors.push({ field: path, message: "Year of study must be a whole number from 1 to 12." });
            return undefined;
        }
        return year;
    }

    if (typeof value !== "string") {
        errors.push({ field: path, message: "Enter a valid text value." });
        return undefined;
    }

    let normalized = value.trim();
    if (!normalized) {
        if (partial) unset.push(path);
        return undefined;
    }
    if (rule.uppercase) normalized = normalized.toUpperCase();

    const min = rule.min || 1;
    const max = rule.max || 254;
    if (normalized.length < min || normalized.length > max) {
        errors.push({ field: path, message: `Must be between ${min} and ${max} characters.` });
        return undefined;
    }

    if (rule.kind === "email") {
        normalized = normalizeEmail(normalized);
        if (!EMAIL_PATTERN.test(normalized) || normalized.length > max) {
            errors.push({ field: path, message: "Enter a valid email address." });
            return undefined;
        }
    } else if (rule.kind === "phone") {
        const digits = normalized.replace(/\D/g, "");
        if (!/^[+0-9().\s-]+$/.test(normalized) || digits.length < 7 || digits.length > 18) {
            errors.push({ field: path, message: "Enter a valid phone number." });
            return undefined;
        }
    } else if (rule.kind === "postalCode" && !/^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(normalized)) {
        errors.push({ field: path, message: "Enter a valid postal code." });
        return undefined;
    } else if (rule.kind === "httpsUrl") {
        try {
            const parsed = new URL(normalized);
            if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
                throw new Error("unsupported URL");
            }
        } catch {
            errors.push({ field: path, message: "Profile photo URL must be a secure HTTPS URL." });
            return undefined;
        }
    } else if (rule.kind === "enrollmentStatus" && !ENROLLMENT_STATUSES.includes(normalized)) {
        errors.push({ field: path, message: "Choose a valid enrollment status." });
        return undefined;
    }

    return normalized;
}

function validateStudent(body, { partial = false } = {}) {
    const errors = [];
    const data = {};
    const unset = [];
    const source = body && typeof body === "object" && !Array.isArray(body) ? body : {};
    const has = (field) => Object.prototype.hasOwnProperty.call(source, field);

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

    for (const [section, rules] of Object.entries(STUDENT_PROFILE_RULES)) {
        if (!has(section)) continue;
        const sectionValue = source[section];
        if (sectionValue === null) {
            if (partial) unset.push(section);
            continue;
        }
        if (!sectionValue || typeof sectionValue !== "object" || Array.isArray(sectionValue)) {
            errors.push({ field: section, message: "Enter a valid profile section." });
            continue;
        }

        const normalizedSection = {};
        for (const [field, rule] of Object.entries(rules)) {
            if (!Object.prototype.hasOwnProperty.call(sectionValue, field)) continue;
            const value = optionalValue(sectionValue[field], `${section}.${field}`, rule, {
                partial,
                errors,
                unset,
            });
            if (value !== undefined) normalizedSection[field] = value;
        }
        if (Object.keys(normalizedSection).length > 0) data[section] = normalizedSection;
    }

    if (partial && Object.keys(data).length === 0 && unset.length === 0 && errors.length === 0) {
        errors.push({ field: "body", message: "Provide at least one student field to update." });
    }

    return { errors, data, unset: [...new Set(unset)] };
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

/**
 * One-time-code password flows: a 6-digit emailed code plus a strong new
 * password. The public reset additionally requires the account email.
 */
function validateOtpPassword(body, { requireEmail = false } = {}) {
    const errors = [];
    const source = body && typeof body === "object" ? body : {};
    const values = {};

    if (requireEmail) {
        const email = normalizeEmail(source.email);
        if (!EMAIL_PATTERN.test(email) || email.length > 254) {
            errors.push({ field: "email", message: "Enter a valid email address." });
        } else {
            values.email = email;
        }
    }

    const code = typeof source.code === "string" ? source.code.trim() : "";
    if (!/^\d{6}$/.test(code)) {
        errors.push({ field: "code", message: "Enter the 6-digit code from your email." });
    } else {
        values.code = code;
    }

    const newPassword = typeof source.newPassword === "string" ? source.newPassword : "";
    const strengthError = validatePasswordStrength(newPassword, "newPassword");
    if (strengthError) {
        errors.push(strengthError);
    } else {
        values.newPassword = newPassword;
    }

    return { errors, values };
}

/**
 * Email change confirmation: code + new email.
 */
function validateEmailChange(body) {
    const errors = [];
    const source = body && typeof body === "object" ? body : {};
    const values = {};

    const code = typeof source.code === "string" ? source.code.trim() : "";
    if (!/^\d{6}$/.test(code)) {
        errors.push({ field: "code", message: "Enter the 6-digit code from your email." });
    } else {
        values.code = code;
    }

    const email = typeof source.email === "string" ? source.email.trim().toLowerCase() : "";
    if (!EMAIL_PATTERN.test(email) || email.length > 254) {
        errors.push({ field: "email", message: "Enter a valid email address." });
    } else {
        values.email = email;
    }

    return { errors, values };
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
    validateOtpPassword,
    validateEmailChange,
};
