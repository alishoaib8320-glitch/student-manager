/** Minimal RFC 4180-style CSV helpers (no dependency needed). */

function escapeCell(value) {
    const text = value === null || value === undefined ? "" : String(value);

    if (/[",\r\n]/.test(text)) {
        return `"${text.replace(/"/g, '""')}"`;
    }

    return text;
}

function toCsv(headers, rows) {
    const lines = [headers.map(escapeCell).join(",")];

    for (const row of rows) {
        lines.push(row.map(escapeCell).join(","));
    }

    // BOM so Excel detects UTF-8 correctly.
    return `\uFEFF${lines.join("\r\n")}\r\n`;
}

function studentsToCsv(students) {
    return toCsv(
        ["Name", "Age", "Grade", "Created"],
        students.map((student) => [
            student.name,
            student.age,
            student.grade,
            student.createdAt ? new Date(student.createdAt).toISOString() : "",
        ])
    );
}

module.exports = { escapeCell, toCsv, studentsToCsv };
