const Student = require("../models/Student");
const Activity = require("../models/Activity");

const AGE_BUCKETS = [
    { label: "14 & under", max: 14 },
    { label: "15\u201317", max: 17 },
    { label: "18\u201320", max: 20 },
    { label: "21+", max: Infinity },
];

function startOfWindow() {
    const start = new Date();
    start.setUTCDate(1);
    start.setUTCHours(0, 0, 0, 0);
    start.setUTCMonth(start.getUTCMonth() - 5); // first of the month, 5 months back
    return start;
}

function monthKeys(start) {
    const keys = [];
    const cursor = new Date(start);

    for (let i = 0; i < 6; i += 1) {
        keys.push(
            `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}`
        );
        cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }

    return keys;
}

/**
 * GET /stats/dashboard
 *
 * All aggregates run in parallel against MongoDB - no statistics are
 * computed or hardcoded on the client.
 */
async function dashboard(req, res, next) {
    try {
        const windowStart = startOfWindow();

        const [
            totalStudents,
            average,
            gradeGroups,
            ageGroups,
            monthlyGroups,
            recentStudents,
            recentActivity,
        ] = await Promise.all([
            Student.countDocuments(),
            Student.aggregate([
                { $group: { _id: null, avgAge: { $avg: "$age" } } },
            ]),
            Student.aggregate([
                { $group: { _id: "$grade", count: { $sum: 1 } } },
                { $sort: { count: -1, _id: 1 } },
            ]),
            Student.aggregate([
                {
                    $group: {
                        _id: {
                            $switch: {
                                branches: [
                                    { case: { $lte: ["$age", 14] }, then: "14 & under" },
                                    { case: { $lte: ["$age", 17] }, then: "15\u201317" },
                                    { case: { $lte: ["$age", 20] }, then: "18\u201320" },
                                ],
                                default: "21+",
                            },
                        },
                        count: { $sum: 1 },
                    },
                },
            ]),
            Student.aggregate([
                { $match: { createdAt: { $gte: windowStart } } },
                {
                    $group: {
                        _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
                        count: { $sum: 1 },
                    },
                },
            ]),
            Student.find().sort({ createdAt: -1 }).limit(5),
            Activity.find().sort({ createdAt: -1 }).limit(8),
        ]);

        const countsByAgeLabel = new Map(ageGroups.map((row) => [row._id, row.count]));

        const ageDistribution = AGE_BUCKETS.map((bucket) => ({
            label: bucket.label,
            count: countsByAgeLabel.get(bucket.label) || 0,
        }));

        const countsByMonth = new Map(monthlyGroups.map((row) => [row._id, row.count]));
        const monthlyAdds = monthKeys(windowStart).map((month) => ({
            month,
            count: countsByMonth.get(month) || 0,
        }));

        const avgAge = average.length > 0 ? Math.round(average[0].avgAge * 10) / 10 : 0;
        const thisMonth = monthlyAdds[monthlyAdds.length - 1];

        return res.status(200).json({
            totals: {
                students: totalStudents,
                grades: gradeGroups.length,
                avgAge,
                addedThisMonth: thisMonth ? thisMonth.count : 0,
            },
            gradeDistribution: gradeGroups.map((row) => ({
                grade: row._id,
                count: row.count,
            })),
            ageDistribution,
            monthlyAdds,
            recentStudents,
            recentActivity,
        });
    } catch (err) {
        return next(err);
    }
}

module.exports = { dashboard };
