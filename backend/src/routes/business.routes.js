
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

// IMPORTANT: Keep /mine BEFORE /:id
router.get(
    "/mine",
    protect,
    authorize("BUSINESS_OWNER"),
    getMyBusinesses
);

// Business details
router.get("/:id", getBusinessById);

// Create business
router.post(
    "/",
    protect,
    authorize("BUSINESS_OWNER"),
    createBusiness
);

// Update business
router.patch(
    "/:id",
    protect,
    authorize("BUSINESS_OWNER"),
    updateBusiness
);

// Delete business
router.delete(
    "/:id",
    protect,
    authorize("BUSINESS_OWNER"),
    deleteBusiness
);

// Service management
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
