
const express = require("express");
const router = express.Router();

const {
    createBusiness,
    getBusinesses,
    getBusinessById,
    getMyBusinesses,
    updateBusiness,
    deleteBusiness,
    createService,
    updateService,
    deleteService
} = require("../controllers/business.controller");

const {
    protect,
    authorize
} = require("../middleware/auth.middleware");

// Public routes
router.get("/", getBusinesses);
router.get("/:id", getBusinessById);

// Owner business routes
router.get(
    "/mine",
    protect,
    authorize("BUSINESS_OWNER"),
    getMyBusinesses
);

router.post(
    "/",
    protect,
    authorize("BUSINESS_OWNER"),
    createBusiness
);

router.patch(
    "/:id",
    protect,
    authorize("BUSINESS_OWNER"),
    updateBusiness
);

router.delete(
    "/:id",
    protect,
    authorize("BUSINESS_OWNER"),
    deleteBusiness
);

// Owner service-management routes
router.post(
    "/:id/services",
    protect,
    authorize("BUSINESS_OWNER"),
    createService
);

router.patch(
    "/:id/services/:serviceId",
    protect,
    authorize("BUSINESS_OWNER"),
    updateService
);

router.delete(
    "/:id/services/:serviceId",
    protect,
    authorize("BUSINESS_OWNER"),
    deleteService
);

module.exports = router;
