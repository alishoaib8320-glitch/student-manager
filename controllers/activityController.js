const Activity = require("../models/Activity");

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

// GET /activity - paginated activity log
async function listActivity(req, res, next) {
    try {
        const rawPage = Number.parseInt(req.query.page, 10);
        const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

        const rawLimit = Number.parseInt(req.query.limit, 10);
        const limit = Number.isInteger(rawLimit)
            ? Math.min(MAX_LIMIT, Math.max(1, rawLimit))
            : DEFAULT_LIMIT;

        const scope = { instituteId: req.user && req.user.instituteId ? req.user.instituteId : null };

        const [total, items] = await Promise.all([
            Activity.countDocuments(scope),
            Activity.find(scope)
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit),
        ]);

        return res.status(200).json({
            items,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.max(1, Math.ceil(total / limit)),
            },
        });
    } catch (err) {
        return next(err);
    }
}

module.exports = { listActivity };
