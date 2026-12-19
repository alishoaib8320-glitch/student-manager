const crypto = require("node:crypto");

function createSessionId() {
    return crypto.randomBytes(32).toString("base64url");
}

function hashSessionId(sessionId) {
    return crypto.createHash("sha256").update(String(sessionId)).digest("hex");
}

module.exports = {
    createSessionId,
    hashSessionId,
};
