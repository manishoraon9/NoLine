
const jwt = require("jsonwebtoken");
const prisma = require("../config/prisma");
const asyncHandler = require("../utils/asyncHandler");
const AppError = require("../utils/AppError");

const protect = asyncHandler(async (req, res, next) => {
    const header = req.headers.authorization;

    if (!header || !header.startsWith("Bearer ")) {
        throw new AppError("Authentication required", 401);
    }

    const token = header.split(" ")[1];

    let decoded;

    try {
        decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
        throw new AppError("Invalid or expired token", 401);
    }

    const user = await prisma.user.findUnique({
        where: { id: decoded.userId },
        select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            role: true
        }
    });

    if (!user) {
        throw new AppError("User account not found", 401);
    }

    req.user = user;
    next();
});

const authorize = (...roles) => (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
        return next(new AppError("You are not authorized to perform this action", 403));
    }

    next();
};

module.exports = { protect, authorize };
