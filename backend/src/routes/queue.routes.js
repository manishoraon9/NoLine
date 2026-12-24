
const express = require("express");
const router = express.Router();

const queueController = require("../controllers/queue.controller");
const { protect, authorize } = require("../middleware/auth.middleware");

// Customer routes
router.post(
    "/:businessId/join",
    protect,
    authorize("CUSTOMER"),
    queueController.joinQueue
);

router.get(
    "/my-tickets",
    protect,
    authorize("CUSTOMER"),
    queueController.getMyTickets
);

router.get(
    "/tickets/:ticketId",
    protect,
    authorize("CUSTOMER"),
    queueController.getMyTicket
);

router.patch(
    "/tickets/:ticketId/cancel",
    protect,
    authorize("CUSTOMER"),
    queueController.cancelTicket
);

// Public queue information
router.get(
    "/:businessId",
    queueController.getPublicQueue
);

// Business owner routes
router.get(
    "/:businessId/owner",
    protect,
    authorize("BUSINESS_OWNER"),
    queueController.getOwnerQueue
);

router.patch(
    "/:businessId/open",
    protect,
    authorize("BUSINESS_OWNER"),
    queueController.openQueue
);

router.patch(
    "/:businessId/pause",
    protect,
    authorize("BUSINESS_OWNER"),
    queueController.pauseQueue
);

router.patch(
    "/:businessId/close",
    protect,
    authorize("BUSINESS_OWNER"),
    queueController.closeQueue
);

router.post(
    "/:businessId/next",
    protect,
    authorize("BUSINESS_OWNER"),
    queueController.callNext
);

router.post(
    "/:businessId/walk-in",
    protect,
    authorize("BUSINESS_OWNER"),
    queueController.addWalkIn
);

router.patch(
    "/tickets/:ticketId/complete",
    protect,
    authorize("BUSINESS_OWNER"),
    queueController.completeTicket
);

router.patch(
    "/tickets/:ticketId/skip",
    protect,
    authorize("BUSINESS_OWNER"),
    queueController.skipTicket
);

module.exports = router;
