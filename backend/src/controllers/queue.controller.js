
const prisma = require("../config/prisma");
const queueService = require("../services/queue.service");
const asyncHandler = require("../utils/asyncHandler");
const AppError = require("../utils/AppError");
const { emitQueueUpdate } = require("../config/socket");

const publishUpdate = async (businessId) => {
    const queue = await prisma.queue.findUnique({
        where: { businessId }
    });

    if (!queue) return;

    const snapshot = await queueService.getQueueSnapshot(
        prisma,
        queue.id
    );

    emitQueueUpdate(businessId, snapshot);
};

const joinQueue = asyncHandler(async (req, res) => {
    const { entryMode = "REMOTE" } = req.body;

    if (!["REMOTE", "WALK_IN"].includes(entryMode)) {
        throw new AppError("Invalid entry mode");
    }

    if (entryMode === "WALK_IN") {
        throw new AppError("Use the owner's walk-in endpoint for walk-in customers");
    }

    const result = await queueService.joinQueue(
        req.params.businessId,
        req.user.id,
        entryMode
    );

    await publishUpdate(result.businessId);

    res.status(201).json({
        success: true,
        message: "Successfully joined the queue",
        ticket: result.ticket
    });
});

const getPublicQueue = asyncHandler(async (req, res) => {
    const business = await prisma.business.findUnique({
        where: { id: req.params.businessId },
        include: { queue: true }
    });

    if (!business || !business.queue) {
        throw new AppError("Business or queue not found", 404);
    }

    const snapshot = await queueService.getQueueSnapshot(
        prisma,
        business.queue.id
    );

    res.status(200).json({
        success: true,
        queue: {
            ...snapshot,
            tickets: undefined
        }
    });
});

const getMyTickets = asyncHandler(async (req, res) => {
    const tickets = await prisma.queueTicket.findMany({
        where: {
            customerId: req.user.id
        },
        include: {
            queue: {
                include: {
                    business: {
                        select: {
                            id: true,
                            name: true,
                            address: true,
                            city: true
                        }
                    }
                }
            }
        },
        orderBy: { createdAt: "desc" }
    });

    res.status(200).json({
        success: true,
        count: tickets.length,
        tickets
    });
});

const getMyTicket = asyncHandler(async (req, res) => {
    const ticket = await queueService.getCustomerTicket(
        req.params.ticketId,
        req.user.id
    );

    res.status(200).json({
        success: true,
        ticket
    });
});

const cancelTicket = asyncHandler(async (req, res) => {
    const ticket = await prisma.queueTicket.findFirst({
        where: {
            id: req.params.ticketId,
            customerId: req.user.id
        },
        include: { queue: true }
    });

    if (!ticket) {
        throw new AppError("Ticket not found", 404);
    }

    await queueService.cancelTicket(
        req.params.ticketId,
        req.user.id
    );

    await publishUpdate(ticket.queue.businessId);

    res.status(200).json({
        success: true,
        message: "Queue ticket cancelled"
    });
});

const getOwnerQueue = asyncHandler(async (req, res) => {
    const result = await queueService.getOwnerQueue(
        req.params.businessId,
        req.user.id
    );

    res.status(200).json({
        success: true,
        ...result
    });
});

const openQueue = asyncHandler(async (req, res) => {
    const queue = await queueService.changeQueueStatus(
        req.params.businessId,
        req.user.id,
        "ACTIVE"
    );

    await publishUpdate(req.params.businessId);

    res.status(200).json({
        success: true,
        message: "Queue opened successfully",
        queue
    });
});

const pauseQueue = asyncHandler(async (req, res) => {
    const queue = await queueService.changeQueueStatus(
        req.params.businessId,
        req.user.id,
        "PAUSED"
    );

    await publishUpdate(req.params.businessId);

    res.status(200).json({
        success: true,
        message: "Queue paused",
        queue
    });
});

const closeQueue = asyncHandler(async (req, res) => {
    const queue = await queueService.changeQueueStatus(
        req.params.businessId,
        req.user.id,
        "CLOSED"
    );

    await publishUpdate(req.params.businessId);

    res.status(200).json({
        success: true,
        message: "Queue closed",
        queue
    });
});

const callNext = asyncHandler(async (req, res) => {
    const ticket = await queueService.callNext(
        req.params.businessId,
        req.user.id
    );

    await publishUpdate(req.params.businessId);

    res.status(200).json({
        success: true,
        message: "Next customer called",
        ticket
    });
});

const completeTicket = asyncHandler(async (req, res) => {
    const ticket = await queueService.finishTicket(
        req.params.ticketId,
        req.user.id,
        "COMPLETED"
    );

    const queue = await prisma.queue.findUnique({
        where: { id: ticket.queueId }
    });

    await publishUpdate(queue.businessId);

    res.status(200).json({
        success: true,
        message: "Customer service completed",
        ticket
    });
});

const skipTicket = asyncHandler(async (req, res) => {
    const ticket = await queueService.finishTicket(
        req.params.ticketId,
        req.user.id,
        "SKIPPED"
    );

    const queue = await prisma.queue.findUnique({
        where: { id: ticket.queueId }
    });

    await publishUpdate(queue.businessId);

    res.status(200).json({
        success: true,
        message: "Customer skipped",
        ticket
    });
});

const addWalkIn = asyncHandler(async (req, res) => {
    const result = await queueService.addWalkIn(
        req.params.businessId,
        req.user.id,
        req.body.customerName
    );

    await publishUpdate(result.businessId);

    res.status(201).json({
        success: true,
        message: "Walk-in customer added",
        ticket: result.ticket,
        customerName: result.customerName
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
