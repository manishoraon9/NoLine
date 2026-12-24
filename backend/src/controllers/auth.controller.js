
const bcrypt = require("bcrypt");
const prisma = require("../config/prisma");
const generateToken = require("../utils/generateToken");
const AppError = require("../utils/AppError");
const asyncHandler = require("../utils/asyncHandler");

const register = (role) => asyncHandler(async (req, res) => {
    const { name, email, phone, password } = req.body;

    if (!name || !email || !password) {
        throw new AppError("Name, email and password are required");
    }

    if (typeof password !== "string" || password.length < 8) {
        throw new AppError("Password must contain at least 8 characters");
    }

    if (typeof email !== "string") {
        throw new AppError("Invalid email");
    }

    const normalizedEmail = email.trim().toLowerCase();

    const existingUser = await prisma.user.findUnique({
        where: { email: normalizedEmail }
    });

    if (existingUser) {
        throw new AppError("Email is already registered", 409);
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const user = await prisma.user.create({
        data: {
            name: name.trim(),
            email: normalizedEmail,
            phone: phone || null,
            password: hashedPassword,
            role
        },
        select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            role: true,
            createdAt: true
        }
    });

    const token = generateToken(user.id, user.role);

    res.status(201).json({
        success: true,
        message: "Account created successfully",
        token,
        user
    });
});

const registerCustomer = register("CUSTOMER");
const registerOwner = register("BUSINESS_OWNER");

const login = asyncHandler(async (req, res) => {
    const { email, password, role } = req.body;

    if (!email || !password) {
        throw new AppError("Email and password are required");
    }

    const user = await prisma.user.findUnique({
        where: {
            email: String(email).trim().toLowerCase()
        }
    });

    if (!user) {
        throw new AppError("Invalid email or password", 401);
    }

    if (role && user.role !== role) {
        throw new AppError("Invalid account type", 403);
    }

    const passwordMatches = await bcrypt.compare(password, user.password);

    if (!passwordMatches) {
        throw new AppError("Invalid email or password", 401);
    }

    const token = generateToken(user.id, user.role);

    res.status(200).json({
        success: true,
        message: "Login successful",
        token,
        user: {
            id: user.id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            role: user.role
        }
    });
});

const getMe = asyncHandler(async (req, res) => {
    res.status(200).json({
        success: true,
        user: req.user
    });
});

module.exports = {
    registerCustomer,
    registerOwner,
    login,
    getMe
};
