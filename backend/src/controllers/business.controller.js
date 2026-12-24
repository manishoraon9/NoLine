
const prisma = require("../config/prisma");
const AppError = require("../utils/AppError");
const asyncHandler = require("../utils/asyncHandler");

const validDays = [
    "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY",
    "FRIDAY", "SATURDAY", "SUNDAY"
];

const validateBusinessData = (data) => {
    const requiredFields = [
        "name", "category", "address", "city", "contactNumber"
    ];

    for (const field of requiredFields) {
        if (
            typeof data[field] !== "string" ||
            !data[field].trim()
        ) {
            throw new AppError(`${field} is required.`, 400);
        }
    }

    if (
        !Number.isInteger(Number(data.averageServiceTime)) ||
        Number(data.averageServiceTime) <= 0
    ) {
        throw new AppError(
            "Average service time must be a positive integer.",
            400
        );
    }

    if (data.businessHours !== undefined) {
        if (!Array.isArray(data.businessHours)) {
            throw new AppError("Business hours must be an array.", 400);
        }

        const seenDays = new Set();

        for (const hour of data.businessHours) {
            if (!validDays.includes(hour.dayOfWeek)) {
                throw new AppError("Invalid day in business hours.", 400);
            }

            if (seenDays.has(hour.dayOfWeek)) {
                throw new AppError("Duplicate business-hour day.", 400);
            }

            seenDays.add(hour.dayOfWeek);

            if (typeof hour.isClosed !== "boolean") {
                throw new AppError(
                    `isClosed must be true or false for ${hour.dayOfWeek}.`,
                    400
                );
            }

            if (!hour.isClosed) {
                const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

                if (
                    !timePattern.test(hour.openTime || "") ||
                    !timePattern.test(hour.closeTime || "") ||
                    hour.openTime >= hour.closeTime
                ) {
                    throw new AppError(
                        `Invalid opening or closing time for ${hour.dayOfWeek}.`,
                        400
                    );
                }
            }
        }
    }
};

const replaceBusinessHours = async (tx, businessId, hours) => {
    await tx.businessHours.deleteMany({
        where: { businessId }
    });

    if (hours.length) {
        await tx.businessHours.createMany({
            data: hours.map(hour => ({
                businessId,
                dayOfWeek: hour.dayOfWeek,
                openTime: hour.isClosed ? null : hour.openTime,
                closeTime: hour.isClosed ? null : hour.closeTime,
                isClosed: hour.isClosed
            }))
        });
    }
};

// ========================================
// CREATE BUSINESS
// ========================================

const createBusiness = asyncHandler(async (req, res) => {
    const data = req.body;

    validateBusinessData(data);

    const existingBusiness = await prisma.business.findFirst({
        where: {
            ownerId: req.user.id,
            isActive: true
        }
    });

    if (existingBusiness) {
        throw new AppError(
            "You already have a business registered.",
            409
        );
    }

    const business = await prisma.$transaction(async tx => {
        const createdBusiness = await tx.business.create({
            data: {
                ownerId: req.user.id,
                name: data.name.trim(),
                category: data.category.trim(),
                description: data.description?.trim() || null,
                address: data.address.trim(),
                city: data.city.trim(),
                contactNumber: data.contactNumber.trim(),
                averageServiceTime: Number(data.averageServiceTime),
                latitude: data.latitude ?? null,
                longitude: data.longitude ?? null,
                imageUrl: data.imageUrl ?? null
            }
        });

        await tx.queue.create({
            data: {
                businessId: createdBusiness.id,
                status: "CLOSED",
                nextTokenNumber: 1
            }
        });

        if (Array.isArray(data.businessHours) && data.businessHours.length) {
            await replaceBusinessHours(
                tx,
                createdBusiness.id,
                data.businessHours
            );
        }

        return createdBusiness;
    });

    res.status(201).json({
        success: true,
        message: "Business created successfully.",
        data: { business }
    });
});

// ========================================
// PUBLIC BUSINESS DIRECTORY
// ========================================

const getBusinesses = asyncHandler(async (req, res) => {
    const { search, city, category } = req.query;

    const where = {
        isActive: true
    };

    if (search) {
        where.name = {
            contains: String(search),
            mode: "insensitive"
        };
    }

    if (city) {
        where.city = {
            contains: String(city),
            mode: "insensitive"
        };
    }

    if (category) {
        where.category = {
            equals: String(category),
            mode: "insensitive"
        };
    }

    const businesses = await prisma.business.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: {
            queue: {
                include: {
                    tickets: {
                        where: {
                            status: {
                                in: ["WAITING", "SERVING"]
                            }
                        },
                        select: {
                            id: true,
                            status: true
                        }
                    }
                }
            }
        }
    });

    const formattedBusinesses = businesses.map(business => {
        const activeTickets = business.queue?.tickets || [];

        const waitingCount = activeTickets.filter(
            ticket => ticket.status === "WAITING"
        ).length;

        const servingCount = activeTickets.filter(
            ticket => ticket.status === "SERVING"
        ).length;

        const { queue, ...businessData } = business;

        return {
            ...businessData,
            queue: queue ? {
                id: queue.id,
                status: queue.status,
                waitingCount,
                servingCount,
                estimatedWaitMinutes:
                    waitingCount * business.averageServiceTime
            } : null
        };
    });

    res.status(200).json({
        success: true,
        data: { businesses: formattedBusinesses }
    });
});

// ========================================
// GET SINGLE BUSINESS
// ========================================

const getBusinessById = asyncHandler(async (req, res) => {
    const business = await prisma.business.findFirst({
        where: {
            id: req.params.id,
            isActive: true
        },
        include: {
            services: {
                where: { isActive: true },
                orderBy: { createdAt: "asc" }
            },
            businessHours: {
                orderBy: { dayOfWeek: "asc" }
            },
            queue: {
                include: {
                    tickets: {
                        where: {
                            status: {
                                in: ["WAITING", "SERVING"]
                            }
                        },
                        orderBy: { tokenNumber: "asc" },
                        select: {
                            id: true,
                            tokenNumber: true,
                            status: true,
                            serviceDurationMinutes: true
                        }
                    }
                }
            }
        }
    });

    if (!business) {
        throw new AppError("Business not found.", 404);
    }

    const activeTickets = business.queue?.tickets || [];

    const waitingCount = activeTickets.filter(
        ticket => ticket.status === "WAITING"
    ).length;

    const servingCount = activeTickets.filter(
        ticket => ticket.status === "SERVING"
    ).length;

    const { queue, ...businessData } = business;

    res.status(200).json({
        success: true,
        data: {
            business: {
                ...businessData,
                queue: queue ? {
                    id: queue.id,
                    status: queue.status,
                    waitingCount,
                    servingCount,
                    servingTicket: activeTickets.find(
                        ticket => ticket.status === "SERVING"
                    ) || null,
                    estimatedWaitMinutes:
                        waitingCount * business.averageServiceTime
                } : null
            }
        }
    });
});

// ========================================
// OWNER'S BUSINESSES
// ========================================

const getMyBusinesses = asyncHandler(async (req, res) => {
    const businesses = await prisma.business.findMany({
        where: {
            ownerId: req.user.id
        },
        orderBy: { createdAt: "desc" },
        include: {
            services: {
                orderBy: { createdAt: "asc" }
            },
            businessHours: {
                orderBy: { dayOfWeek: "asc" }
            },
            queue: {
                include: {
                    tickets: {
                        where: {
                            status: {
                                in: ["WAITING", "SERVING"]
                            }
                        },
                        select: {
                            id: true,
                            status: true
                        }
                    }
                }
            }
        }
    });

    const formattedBusinesses = businesses.map(business => {
        const activeTickets = business.queue?.tickets || [];

        const { queue, ...businessData } = business;

        return {
            ...businessData,
            queue: queue ? {
                id: queue.id,
                status: queue.status,
                waitingCount: activeTickets.filter(
                    ticket => ticket.status === "WAITING"
                ).length,
                servingCount: activeTickets.filter(
                    ticket => ticket.status === "SERVING"
                ).length
            } : null
        };
    });

    res.status(200).json({
        success: true,
        data: { businesses: formattedBusinesses }
    });
});

// ========================================
// UPDATE BUSINESS
// ========================================

const updateBusiness = asyncHandler(async (req, res) => {
    const businessId = req.params.id;
    const data = req.body;

    const business = await prisma.business.findFirst({
        where: {
            id: businessId,
            ownerId: req.user.id
        }
    });

    if (!business) {
        throw new AppError("Business not found or access denied.", 404);
    }

    if (data.averageServiceTime !== undefined) {
        if (
            !Number.isInteger(Number(data.averageServiceTime)) ||
            Number(data.averageServiceTime) <= 0
        ) {
            throw new AppError(
                "Average service time must be a positive integer.",
                400
            );
        }
    }

    if (data.businessHours !== undefined) {
        validateBusinessData({
            name: business.name,
            category: business.category,
            address: business.address,
            city: business.city,
            contactNumber: business.contactNumber,
            averageServiceTime: business.averageServiceTime,
            businessHours: data.businessHours
        });
    }

    const allowedFields = [
        "name",
        "category",
        "description",
        "address",
        "city",
        "contactNumber",
        "averageServiceTime",
        "latitude",
        "longitude",
        "imageUrl"
    ];

    const updateData = {};

    for (const field of allowedFields) {
        if (data[field] !== undefined) {
            updateData[field] =
                field === "averageServiceTime"
                    ? Number(data[field])
                    : data[field];
        }
    }

    const updatedBusiness = await prisma.$transaction(async tx => {
        if (data.businessHours !== undefined) {
            await replaceBusinessHours(
                tx,
                businessId,
                data.businessHours
            );
        }

        return tx.business.update({
            where: { id: businessId },
            data: updateData,
            include: {
                businessHours: true,
                services: true
            }
        });
    });

    res.status(200).json({
        success: true,
        message: "Business updated successfully.",
        data: { business: updatedBusiness }
    });
});

// ========================================
// DELETE BUSINESS (SOFT DELETE)
// ========================================

const deleteBusiness = asyncHandler(async (req, res) => {
    const business = await prisma.business.findFirst({
        where: {
            id: req.params.id,
            ownerId: req.user.id
        }
    });

    if (!business) {
        throw new AppError("Business not found or access denied.", 404);
    }

    await prisma.business.update({
        where: { id: business.id },
        data: { isActive: false }
    });

    res.status(200).json({
        success: true,
        message: "Business deactivated successfully."
    });
});

// ========================================
// CREATE SERVICE
// ========================================

const createService = asyncHandler(async (req, res) => {
    const business = await prisma.business.findFirst({
        where: {
            id: req.params.id,
            ownerId: req.user.id,
            isActive: true
        }
    });

    if (!business) {
        throw new AppError("Business not found or access denied.", 404);
    }

    const { name, description, price } = req.body;
    const durationMinutes = Number(
        req.body.durationMinutes ?? req.body.duration
    );

    const servicePrice = Number(price);

    if (!name || !String(name).trim()) {
        throw new AppError("Service name is required.", 400);
    }

    if (!Number.isFinite(servicePrice) || servicePrice < 0) {
        throw new AppError("Enter a valid service price.", 400);
    }

    if (!Number.isInteger(durationMinutes) || durationMinutes <= 0) {
        throw new AppError("Service duration must be a positive integer.", 400);
    }

    const service = await prisma.service.create({
        data: {
            businessId: business.id,
            name: String(name).trim(),
            description: description ? String(description).trim() : null,
            price: servicePrice,
            durationMinutes
        }
    });

    res.status(201).json({
        success: true,
        message: "Service created successfully.",
        data: { service }
    });
});

// ========================================
// UPDATE SERVICE
// ========================================

const updateService = asyncHandler(async (req, res) => {
    const business = await prisma.business.findFirst({
        where: {
            id: req.params.id,
            ownerId: req.user.id
        }
    });

    if (!business) {
        throw new AppError("Business not found or access denied.", 404);
    }

    const service = await prisma.service.findFirst({
        where: {
            id: req.params.serviceId,
            businessId: business.id
        }
    });

    if (!service) {
        throw new AppError("Service not found.", 404);
    }

    const data = {};

    if (req.body.name !== undefined) {
        if (!String(req.body.name).trim()) {
            throw new AppError("Service name cannot be empty.", 400);
        }

        data.name = String(req.body.name).trim();
    }

    if (req.body.description !== undefined) {
        data.description = req.body.description
            ? String(req.body.description).trim()
            : null;
    }

    if (req.body.price !== undefined) {
        const price = Number(req.body.price);

        if (!Number.isFinite(price) || price < 0) {
            throw new AppError("Enter a valid service price.", 400);
        }

        data.price = price;
    }

    if (
        req.body.durationMinutes !== undefined ||
        req.body.duration !== undefined
    ) {
        const duration = Number(
            req.body.durationMinutes ?? req.body.duration
        );

        if (!Number.isInteger(duration) || duration <= 0) {
            throw new AppError(
                "Service duration must be a positive integer.",
                400
            );
        }

        data.durationMinutes = duration;
    }

    if (req.body.isActive !== undefined) {
        if (typeof req.body.isActive !== "boolean") {
            throw new AppError("isActive must be true or false.", 400);
        }

        data.isActive = req.body.isActive;
    }

    const updatedService = await prisma.service.update({
        where: { id: service.id },
        data
    });

    res.status(200).json({
        success: true,
        message: "Service updated successfully.",
        data: { service: updatedService }
    });
});

// ========================================
// DELETE SERVICE (SOFT DELETE)
// ========================================

const deleteService = asyncHandler(async (req, res) => {
    const business = await prisma.business.findFirst({
        where: {
            id: req.params.id,
            ownerId: req.user.id
        }
    });

    if (!business) {
        throw new AppError("Business not found or access denied.", 404);
    }

    const service = await prisma.service.findFirst({
        where: {
            id: req.params.serviceId,
            businessId: business.id
        }
    });

    if (!service) {
        throw new AppError("Service not found.", 404);
    }

    await prisma.service.update({
        where: { id: service.id },
        data: { isActive: false }
    });

    res.status(200).json({
        success: true,
        message: "Service deactivated successfully."
    });
});

module.exports = {
    createBusiness,
    getBusinesses,
    getBusinessById,
    getMyBusinesses,
    updateBusiness,
    deleteBusiness,
    createService,
    updateService,
    deleteService
};
