
const prisma = require("../config/prisma");
const AppError = require("../utils/AppError");

const getQueueSnapshot = async (tx, queueId) => {
    const queue = await tx.queue.findUnique({
        where: { id: queueId },
        include: {
            business: {
                select: {
                    id: true,
                    name: true,
                    averageServiceTime: true
                }
            },
            tickets: {
                where: {
                    status: {
                        in: ["WAITING", "SERVING"]
                    }
                },
                orderBy: {
                    tokenNumber: "asc"
                },
                include: {
                    customer: {
                        select: {
                            id: true,
                            name: true
                        }
                    }
                }
            }
        }
    });

    if (!queue) {
        throw new AppError("Queue not found", 404);
    }

    const servingTicket = queue.tickets.find(
        (ticket) => ticket.status === "SERVING"
    );

    const waitingTickets = queue.tickets.filter(
        (ticket) => ticket.status === "WAITING"
    );

    const average = queue.business.averageServiceTime;

    return {
        businessId: queue.businessId,
        businessName: queue.business.name,
        status: queue.status,
        servingTicket,
        waitingCount: waitingTickets.length,
        tickets: queue.tickets.map((ticket, index) => ({
            id: ticket.id,
            tokenNumber: ticket.tokenNumber,
            customer: ticket.customer
                ? ticket.customer
                : { id: null, name: ticket.customerName || "Walk-in customer" },
            status: ticket.status,
            position: ticket.status === "SERVING"
                ? 0
                : waitingTickets.findIndex((item) => item.id === ticket.id) + 1,
            estimatedWaitMinutes: ticket.status === "SERVING"
                ? 0
                : waitingTickets.findIndex((item) => item.id === ticket.id) * average
        }))
    };
};

const joinQueue = async (businessId, customerId, entryMode) => {
    return prisma.$transaction(async (tx) => {
        const business = await tx.business.findFirst({
            where: {
                id: businessId,
                isActive: true
            },
            include: { queue: true }
        });

        if (!business || !business.queue) {
            throw new AppError("Business or queue not found", 404);
        }

        if (business.queue.status !== "ACTIVE") {
            throw new AppError("This queue is not accepting customers", 400);
        }

        const existingTicket = await tx.queueTicket.findFirst({
            where: {
                queueId: business.queue.id,
                customerId,
                status: {
                    in: ["WAITING", "SERVING"]
                }
            }
        });

        if (existingTicket) {
            throw new AppError("You already have an active ticket in this queue", 409);
        }

        const tokenNumber = business.queue.nextTokenNumber;

        await tx.queue.update({
            where: { id: business.queue.id },
            data: {
                nextTokenNumber: { increment: 1 }
            }
        });

        const waitingAhead = await tx.queueTicket.count({
            where: {
                queueId: business.queue.id,
                status: "WAITING"
            }
        });

        const serving = await tx.queueTicket.count({
            where: {
                queueId: business.queue.id,
                status: "SERVING"
            }
        });

        const ticket = await tx.queueTicket.create({
            data: {
                queueId: business.queue.id,
                customerId,
                tokenNumber,
                entryMode,
                estimatedWaitMinutes:
                    (waitingAhead + serving) * business.averageServiceTime
            }
        });

        return {
            ticket,
            businessId,
            queueId: business.queue.id
        };
    }, {
        isolationLevel: "Serializable"
    });
};

const getCustomerTicket = async (ticketId, customerId) => {
    const ticket = await prisma.queueTicket.findFirst({
        where: {
            id: ticketId,
            customerId
        },
        include: {
            queue: {
                include: {
                    business: true,
                    tickets: {
                        where: {
                            status: {
                                in: ["WAITING", "SERVING"]
                            }
                        },
                        orderBy: { tokenNumber: "asc" }
                    }
                }
            }
        }
    });

    if (!ticket) {
        throw new AppError("Ticket not found", 404);
    }

    const activeTickets = ticket.queue.tickets;
    const current = activeTickets.find((item) => item.id === ticket.id);

    let position = null;
    let estimatedWaitMinutes = null;

    if (current) {
        if (current.status === "SERVING") {
            position = 0;
            estimatedWaitMinutes = 0;
        } else {
            const waiting = activeTickets.filter(
                (item) => item.status === "WAITING"
            );

            position = waiting.findIndex(
                (item) => item.id === ticket.id
            ) + 1;

            const servingCount = activeTickets.filter(
                (item) => item.status === "SERVING"
            ).length;

            estimatedWaitMinutes =
                (position - 1 + servingCount) *
                ticket.queue.business.averageServiceTime;
        }
    }

    return {
        id: ticket.id,
        tokenNumber: ticket.tokenNumber,
        status: ticket.status,
        entryMode: ticket.entryMode,
        position,
        estimatedWaitMinutes,
        createdAt: ticket.createdAt,
        business: {
            id: ticket.queue.business.id,
            name: ticket.queue.business.name,
            address: ticket.queue.business.address
        }
    };
};

const cancelTicket = async (ticketId, customerId) => {
    const ticket = await prisma.queueTicket.findFirst({
        where: {
            id: ticketId,
            customerId
        }
    });

    if (!ticket) {
        throw new AppError("Ticket not found", 404);
    }

    if (!["WAITING"].includes(ticket.status)) {
        throw new AppError("Only waiting tickets can be cancelled", 400);
    }

    return prisma.queueTicket.update({
        where: { id: ticketId },
        data: { status: "CANCELLED" }
    });
};

const addWalkIn = async (businessId, ownerId, customerName) => {
    return prisma.$transaction(async (tx) => {
        const business = await tx.business.findFirst({
            where: {
                id: businessId,
                ownerId,
                isActive: true
            },
            include: { queue: true }
        });

        if (!business || !business.queue) {
            throw new AppError("Business not found", 404);
        }

        if (business.queue.status !== "ACTIVE") {
            throw new AppError("Queue is not accepting customers", 400);
        }

        const tokenNumber = business.queue.nextTokenNumber;

        await tx.queue.update({
            where: { id: business.queue.id },
            data: {
                nextTokenNumber: { increment: 1 }
            }
        });

        const waitingAhead = await tx.queueTicket.count({
            where: {
                queueId: business.queue.id,
                status: {
                    in: ["WAITING", "SERVING"]
                }
            }
        });

        const ticket = await tx.queueTicket.create({
            data: {
                queueId: business.queue.id,
                customerId: null,
                customerName: customerName || "Walk-in customer",
                tokenNumber,
                entryMode: "WALK_IN",
                estimatedWaitMinutes:
                    waitingAhead * business.averageServiceTime
            }
        });

        // Walk-in name is returned for the current owner session.
        return {
            ticket,
            customerName: customerName || "Walk-in customer",
            businessId
        };
    }, {
        isolationLevel: "Serializable"
    });
};

const getOwnerQueue = async (businessId, ownerId) => {
    const business = await prisma.business.findFirst({
        where: {
            id: businessId,
            ownerId
        },
        include: { queue: true }
    });

    if (!business || !business.queue) {
        throw new AppError("Business or queue not found", 404);
    }

    const tickets = await prisma.queueTicket.findMany({
        where: { queueId: business.queue.id },
        include: {
            customer: {
                select: {
                    id: true,
                    name: true,
                    phone: true
                }
            }
        },
        orderBy: { tokenNumber: "asc" }
    });

    return {
        business,
        queue: business.queue,
        tickets
    };
};

const changeQueueStatus = async (businessId, ownerId, status) => {
    const business = await prisma.business.findFirst({
        where: {
            id: businessId,
            ownerId
        },
        include: { queue: true }
    });

    if (!business || !business.queue) {
        throw new AppError("Business or queue not found", 404);
    }

    if (status === "CLOSED") {
        const serving = await prisma.queueTicket.findFirst({
            where: {
                queueId: business.queue.id,
                status: "SERVING"
            }
        });

        if (serving) {
            throw new AppError(
                "Complete or skip the currently serving customer before closing"
            );
        }
    }

    return prisma.queue.update({
        where: { id: business.queue.id },
        data: { status }
    });
};

const callNext = async (businessId, ownerId) => {
    return prisma.$transaction(async (tx) => {
        const business = await tx.business.findFirst({
            where: {
                id: businessId,
                ownerId,
                isActive: true
            },
            include: { queue: true }
        });

        if (!business || !business.queue) {
            throw new AppError("Business or queue not found", 404);
        }

        if (business.queue.status !== "ACTIVE") {
            throw new AppError("Queue must be active to call a customer", 400);
        }

        const currentlyServing = await tx.queueTicket.findFirst({
            where: {
                queueId: business.queue.id,
                status: "SERVING"
            }
        });

        if (currentlyServing) {
            throw new AppError("Complete or skip the current customer first", 409);
        }

        const nextTicket = await tx.queueTicket.findFirst({
            where: {
                queueId: business.queue.id,
                status: "WAITING"
            },
            orderBy: { tokenNumber: "asc" }
        });

        if (!nextTicket) {
            throw new AppError("There are no waiting customers", 404);
        }

        const updated = await tx.queueTicket.update({
            where: { id: nextTicket.id },
            data: { status: "SERVING", calledAt: new Date() }
        });

        return updated;
    }, {
        isolationLevel: "Serializable"
    });
};

const finishTicket = async (ticketId, ownerId, status) => {
    return prisma.$transaction(async (tx) => {
        const ticket = await tx.queueTicket.findUnique({
            where: { id: ticketId },
            include: {
                queue: {
                    include: { business: true }
                }
            }
        });

        if (!ticket || ticket.queue.business.ownerId !== ownerId) {
            throw new AppError("Ticket not found or access denied", 404);
        }

        if (ticket.status !== "SERVING" && status === "COMPLETED") {
            throw new AppError("Only a serving ticket can be completed", 400);
        }

        if (ticket.status !== "WAITING" && status === "SKIPPED") {
            throw new AppError("Only a waiting ticket can be skipped", 400);
        }

        return tx.queueTicket.update({
            where: { id: ticketId },
            data: {
                status,
                ...(status === "COMPLETED" ? { completedAt: new Date() } : {})
            }
        });
    }, {
        isolationLevel: "Serializable"
    });
};

module.exports = {
    getQueueSnapshot,
    joinQueue,
    getCustomerTicket,
    cancelTicket,
    addWalkIn,
    getOwnerQueue,
    changeQueueStatus,
    callNext,
    finishTicket
};
