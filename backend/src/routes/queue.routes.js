
const express = require("express");
const router = express.Router();

const {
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
} = require("../controllers/queue.controller");

const {
    protect,
    authorize
} = require("../middleware/auth.middleware");

// Customer routes
router.get("/my-tickets", protect, authorize("CUSTOMER"), getMyTickets);

router.get(
    "/tickets/:ticketId",
    protect,
    authorize("CUSTOMER"),
    getMyTicket
);

router.patch(
    "/tickets/:ticketId/cancel",
    protect,
    authorize("CUSTOMER"),
    cancelTicket
);

router.post(
    "/:businessId/join",
    protect,
    authorize("CUSTOMER"),
    joinQueue
);

// Owner routes
router.get(
    "/:businessId/owner",
    protect,
    authorize("BUSINESS_OWNER"),
    getOwnerQueue
);

router.patch(
    "/:businessId/open",
    protect,
    authorize("BUSINESS_OWNER"),
    openQueue
);

router.patch(
    "/:businessId/pause",
    protect,
    authorize("BUSINESS_OWNER"),
    pauseQueue
);

router.patch(
    "/:businessId/close",
    protect,
    authorize("BUSINESS_OWNER"),
    closeQueue
);

router.post(
    "/:businessId/next",
    protect,
    authorize("BUSINESS_OWNER"),
    callNext
);

router.post(
    "/:businessId/walk-in",
    protect,
    authorize("BUSINESS_OWNER"),
    addWalkIn
);

router.patch(
    "/tickets/:ticketId/complete",
    protect,
    authorize("BUSINESS_OWNER"),
    completeTicket
);

router.patch(
    "/tickets/:ticketId/skip",
    protect,
    authorize("BUSINESS_OWNER"),
    skipTicket
);

// Public route must come after the more specific routes.
router.get("/:businessId", getPublicQueue);

module.exports = router;
