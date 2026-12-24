
const prisma = require("../config/prisma");
const AppError = require("../utils/AppError");
const asyncHandler = require("../utils/asyncHandler");
const queueService = require("../services/queue.service");
const { notifyQueueUpdate } = require("../config/socket");

// Send updated queue information to connected clients.
const publishUpdate = async (businessId) => {
    const queue = await prisma.queue.findUnique({
        where: { businessId },
        select: { id: true }
    });

    if (!queue) return;

    const snapshot = await queueService.getQueueSnapshot(
        prisma,
        queue.id
    );

    notifyQueueUpdate(businessId, snapshot);
};

// ========================================
// CUSTOMER: JOIN QUEUE
// ========================================

const joinQueue = asyncHandler(async (req, res) => {
    const { businessId } = req.params;

    const entryMode = req.body.entryMode || "REMOTE";
    const serviceId = req.body.serviceId || null;

    if (!["REMOTE", "WALK_IN"].includes(entryMode)) {
        throw new AppError("Invalid queue entry mode.", 400);
    }

    // Customers join remotely. Walk-ins are added by business owners.
    if (entryMode === "WALK_IN") {
        throw new AppError(
            "Walk-in tickets must be created by the business owner.",
            400
        );
    }

    const ticket = await queueService.joinQueue(
        businessId,
        req.user.id,
        entryMode,
        serviceId
    );

    await publishUpdate(businessId);

    res.status(201).json({
        success: true,
        message: "You have joined the queue.",
        data: { ticket }
    });
});

// ========================================
// PUBLIC: GET QUEUE STATUS
// ========================================

const getPublicQueue = asyncHandler(async (req, res) => {
    const queue = await prisma.queue.findUnique({
        where: { businessId: req.params.businessId }
    });

    if (!queue) {
        throw new AppError("Queue not found.", 404);
    }

    const snapshot = await queueService.getQueueSnapshot(
        prisma,
        queue.id
    );

    // Do not expose customer names or ticket details publicly.
    const publicSnapshot = {
        businessId: snapshot.businessId,
        businessName: snapshot.businessName,
        status: snapshot.status,
        waitingCount: snapshot.waitingCount,
        servingTicket: snapshot.servingTicket
            ? {
                tokenNumber: snapshot.servingTicket.tokenNumber,
                status: snapshot.servingTicket.status
            }
            : null
    };

    res.status(200).json({
        success: true,
        data: { queue: publicSnapshot }
    });
});

// ========================================
// CUSTOMER: GET MY TICKETS
// ========================================

const getMyTickets = asyncHandler(async (req, res) => {
    const tickets = await prisma.queueTicket.findMany({
        where: {
            customerId: req.user.id
        },
        include: {
            service: true,
            queue: {
                include: {
                    business: {
                        select: {
                            id: true,
                            name: true,
                            category: true,
                            address: true,
                            city: true
                        }
                    }
                }
            }
        },
        orderBy: { createdAt: "desc" }
    });

    const formattedTickets = await Promise.all(
        tickets.map(async ticket => {
            if (
                !["WAITING", "SERVING"].includes(ticket.status)
            ) {
                return {
                    ...ticket,
                    business: ticket.queue.business,
                    position: null,
                    estimatedWaitMinutes: 0
                };
            }

            const details = await queueService.getCustomerTicket(
                ticket.id,
                req.user.id
            );

            return {
                ...details,
                business: ticket.queue.business
            };
        })
    );

    res.status(200).json({
        success: true,
        data: { tickets: formattedTickets }
    });
});

// ========================================
// CUSTOMER: GET SINGLE TICKET
// ========================================

const getMyTicket = asyncHandler(async (req, res) => {
    const ticket = await queueService.getCustomerTicket(
        req.params.ticketId,
        req.user.id
    );

    if (!ticket) {
        throw new AppError("Ticket not found.", 404);
    }

    res.status(200).json({
        success: true,
        data: { ticket }
    });
});

// ========================================
// CUSTOMER: CANCEL TICKET
// ========================================

const cancelTicket = asyncHandler(async (req, res) => {
    const ticket = await prisma.queueTicket.findFirst({
        where: {
            id: req.params.ticketId,
            customerId: req.user.id
        },
        include: {
            queue: true
        }
    });

    if (!ticket) {
        throw new AppError("Ticket not found.", 404);
    }

    const cancelledTicket = await queueService.cancelTicket(
        ticket.id,
        req.user.id
    );

    await publishUpdate(ticket.queue.businessId);

    res.status(200).json({
        success: true,
        message: "Ticket cancelled successfully.",
        data: { ticket: cancelledTicket }
    });
});

// ========================================
// OWNER: GET QUEUE
// ========================================

const getOwnerQueue = asyncHandler(async (req, res) => {
    const result = await queueService.getOwnerQueue(
        req.params.businessId,
        req.user.id
    );

    res.status(200).json({
        success: true,
        data: result
    });
});

// ========================================
// OWNER: OPEN / PAUSE / CLOSE QUEUE
// ========================================

const updateQueueStatus = (status) => asyncHandler(async (req, res) => {
    const queue = await queueService.changeQueueStatus(
        req.params.businessId,
        req.user.id,
        status
    );

    await publishUpdate(req.params.businessId);

    res.status(200).json({
        success: true,
        message: `Queue ${status.toLowerCase()} successfully.`,
        data: { queue }
    });
});

const openQueue = updateQueueStatus("ACTIVE");
const pauseQueue = updateQueueStatus("PAUSED");
const closeQueue = updateQueueStatus("CLOSED");

// ========================================
// OWNER: CALL NEXT CUSTOMER
// ========================================

const callNext = asyncHandler(async (req, res) => {
    const ticket = await queueService.callNext(
        req.params.businessId,
        req.user.id
    );

    await publishUpdate(req.params.businessId);

    res.status(200).json({
        success: true,
        message: ticket
            ? "Next customer called."
            : "There are no waiting customers.",
        data: { ticket }
    });
});

// ========================================
// OWNER: COMPLETE TICKET
// ========================================

const completeTicket = asyncHandler(async (req, res) => {
    const ticket = await prisma.queueTicket.findUnique({
        where: { id: req.params.ticketId },
        include: {
            queue: true
        }
    });

    if (!ticket) {
        throw new AppError("Ticket not found.", 404);
    }

    const completedTicket = await queueService.finishTicket(
        ticket.id,
        req.user.id,
        "COMPLETED"
    );

    await publishUpdate(ticket.queue.businessId);

    res.status(200).json({
        success: true,
        message: "Ticket completed.",
        data: { ticket: completedTicket }
    });
});

// ========================================
// OWNER: SKIP TICKET
// ========================================

const skipTicket = asyncHandler(async (req, res) => {
    const ticket = await prisma.queueTicket.findUnique({
        where: { id: req.params.ticketId },
        include: {
            queue: true
        }
    });

    if (!ticket) {
        throw new AppError("Ticket not found.", 404);
    }

    const skippedTicket = await queueService.finishTicket(
        ticket.id,
        req.user.id,
        "SKIPPED"
    );

    await publishUpdate(ticket.queue.businessId);

    res.status(200).json({
        success: true,
        message: "Ticket skipped.",
        data: { ticket: skippedTicket }
    });
});

// ========================================
// OWNER: ADD WALK-IN CUSTOMER
// ========================================

const addWalkIn = asyncHandler(async (req, res) => {
    const customerName = String(
        req.body.customerName || ""
    ).trim();

    if (!customerName) {
        throw new AppError("Customer name is required.", 400);
    }

    const ticket = await queueService.addWalkIn(
        req.params.businessId,
        req.user.id,
        customerName
    );

    await publishUpdate(req.params.businessId);

    res.status(201).json({
        success: true,
        message: "Walk-in customer added.",
        data: { ticket }
    });
});

module.exports = {
    joinQueue,
    getPublicQueue,
    getMyTickets,
    getMyTicket,
    cancelTicket,
    getOwnerQueue,
    openQueue,
    pauseQueue,
    closeQueue,
    callNext,
    completeTicket,
    skipTicket,
    addWalkIn
};
