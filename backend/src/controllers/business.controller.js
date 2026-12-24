
const prisma = require("../config/prisma");
const AppError = require("../utils/AppError");
const asyncHandler = require("../utils/asyncHandler");

const validDays = [
    "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY",
    "FRIDAY", "SATURDAY", "SUNDAY"
];

const validateBusinessData = (data) => {
    if (!data.name || !data.category || !data.address ||
        !data.city || !data.contactNumber) {
        throw new AppError(
            "Name, category, address, city and contact number are required"
        );
    }

    if (!Number.isInteger(data.averageServiceTime) ||
        data.averageServiceTime < 1) {
        throw new AppError("Average service time must be a positive integer");
    }

    if (data.businessHours !== undefined) {
        if (!Array.isArray(data.businessHours)) {
            throw new AppError("Business hours must be an array");
        }

        const seenDays = new Set();

        for (const item of data.businessHours) {
            if (!validDays.includes(item.dayOfWeek) ||
                seenDays.has(item.dayOfWeek)) {
                throw new AppError("Invalid or duplicate business day");
            }

            seenDays.add(item.dayOfWeek);

            if (!item.isClosed &&
                (!/^\d{2}:\d{2}$/.test(item.openTime || "") ||
                 !/^\d{2}:\d{2}$/.test(item.closeTime || ""))) {
                throw new AppError("Opening and closing times must use HH:MM format");
            }
        }
    }
};

const createBusiness = asyncHandler(async (req, res) => {
    validateBusinessData(req.body);

    const {
        name,
        category,
        description,
        address,
        city,
        latitude,
        longitude,
        contactNumber,
        averageServiceTime,
        imageUrl,
        businessHours
    } = req.body;

    const business = await prisma.business.create({
        data: {
            ownerId: req.user.id,
            name: name.trim(),
            category: category.trim(),
            description,
            address: address.trim(),
            city: city.trim(),
            latitude,
            longitude,
            contactNumber,
            averageServiceTime,
            imageUrl,
            queue: {
                create: {
                    status: "CLOSED"
                }
            },
            businessHours: {
                create: (businessHours || []).map((day) => ({
                    dayOfWeek: day.dayOfWeek,
                    openTime: day.openTime || "00:00",
                    closeTime: day.closeTime || "00:00",
                    isClosed: Boolean(day.isClosed)
                }))
            }
        },
        include: {
            queue: true,
            businessHours: true
        }
    });

    res.status(201).json({
        success: true,
        message: "Business registered successfully",
        business
    });
});

const getBusinesses = asyncHandler(async (req, res) => {
    const { search, category, city } = req.query;

    const businesses = await prisma.business.findMany({
        where: {
            isActive: true,
            ...(search ? {
                name: { contains: String(search), mode: "insensitive" }
            } : {}),
            ...(category ? {
                category: { equals: String(category), mode: "insensitive" }
            } : {}),
            ...(city ? {
                city: { contains: String(city), mode: "insensitive" }
            } : {})
        },
        include: {
            queue: {
                include: {
                    tickets: {
                        where: { status: "WAITING" },
                        select: { id: true }
                    }
                }
            }
        },
        orderBy: { createdAt: "desc" }
    });

    const results = businesses.map((business) => {
        const waitingCount = business.queue?.tickets.length || 0;

        const { queue, ...details } = business;

        return {
            ...details,
            queueStatus: queue?.status || "CLOSED",
            waitingCount,
            estimatedWaitMinutes:
                waitingCount * business.averageServiceTime
        };
    });

    res.status(200).json({
        success: true,
        count: results.length,
        businesses: results
    });
});

const getBusinessById = asyncHandler(async (req, res) => {
    const business = await prisma.business.findUnique({
        where: { id: req.params.id },
        include: {
            businessHours: true,
            queue: {
                include: {
                    tickets: {
                        where: { status: "WAITING" },
                        select: { id: true }
                    }
                }
            }
        }
    });

    if (!business || !business.isActive) {
        throw new AppError("Business not found", 404);
    }

    const waitingCount = business.queue?.tickets.length || 0;

    const { queue, ...details } = business;

    res.status(200).json({
        success: true,
        business: {
            ...details,
            queueStatus: queue?.status || "CLOSED",
            waitingCount,
            estimatedWaitMinutes:
                waitingCount * business.averageServiceTime
        }
    });
});

const getMyBusinesses = asyncHandler(async (req, res) => {
    const businesses = await prisma.business.findMany({
        where: { ownerId: req.user.id },
        include: {
            queue: true,
            businessHours: true
        },
        orderBy: { createdAt: "desc" }
    });

    res.status(200).json({
        success: true,
        count: businesses.length,
        businesses
    });
});

const updateBusiness = asyncHandler(async (req, res) => {
    const existing = await prisma.business.findFirst({
        where: {
            id: req.params.id,
            ownerId: req.user.id
        }
    });

    if (!existing) {
        throw new AppError("Business not found or access denied", 404);
    }

    const allowed = [
        "name", "category", "description", "address", "city",
        "latitude", "longitude", "contactNumber",
        "averageServiceTime", "imageUrl", "isActive"
    ];

    const data = {};

    for (const key of allowed) {
        if (req.body[key] !== undefined) {
            data[key] = req.body[key];
        }
    }

    if (data.averageServiceTime !== undefined &&
        (!Number.isInteger(data.averageServiceTime) ||
         data.averageServiceTime < 1)) {
        throw new AppError("Average service time must be a positive integer");
    }

    if (data.name !== undefined) data.name = data.name.trim();
    if (data.category !== undefined) data.category = data.category.trim();
    if (data.city !== undefined) data.city = data.city.trim();
    if (data.address !== undefined) data.address = data.address.trim();

    const businessHours = req.body.businessHours;

    if (businessHours !== undefined) {
        validateBusinessData({
            name: existing.name,
            category: existing.category,
            address: existing.address,
            city: existing.city,
            contactNumber: existing.contactNumber,
            averageServiceTime: existing.averageServiceTime,
            businessHours
        });
    }

    const business = await prisma.$transaction(async (tx) => {
        if (businessHours !== undefined) {
            await tx.businessHours.deleteMany({
                where: { businessId: existing.id }
            });

            if (businessHours.length) {
                await tx.businessHours.createMany({
                    data: businessHours.map((day) => ({
                        businessId: existing.id,
                        dayOfWeek: day.dayOfWeek,
                        openTime: day.openTime || "00:00",
                        closeTime: day.closeTime || "00:00",
                        isClosed: Boolean(day.isClosed)
                    }))
                });
            }
        }

        return tx.business.update({
            where: { id: existing.id },
            data,
            include: { businessHours: true, queue: true }
        });
    });

    res.status(200).json({
        success: true,
        message: "Business updated successfully",
        business
    });
});

const deleteBusiness = asyncHandler(async (req, res) => {
    const business = await prisma.business.findFirst({
        where: {
            id: req.params.id,
            ownerId: req.user.id
        }
    });

    if (!business) {
        throw new AppError("Business not found or access denied", 404);
    }

    await prisma.business.update({
        where: { id: business.id },
        data: { isActive: false }
    });

    res.status(200).json({
        success: true,
        message: "Business deactivated successfully"
    });
});

module.exports = {
    createBusiness,
    getBusinesses,
    getBusinessById,
    getMyBusinesses,
    updateBusiness,
    deleteBusiness
};
