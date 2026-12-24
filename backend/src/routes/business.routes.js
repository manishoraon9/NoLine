
const express = require("express");
const router = express.Router();

const {
    createBusiness,
    getBusinesses,
    getBusinessById,
    getMyBusinesses,
    updateBusiness,
    deleteBusiness
} = require("../controllers/business.controller");

const { protect, authorize } = require("../middleware/auth.middleware");

router.get("/", getBusinesses);
router.get("/mine", protect, authorize("BUSINESS_OWNER"), getMyBusinesses);
router.get("/:id", getBusinessById);

router.post("/", protect, authorize("BUSINESS_OWNER"), createBusiness);
router.patch("/:id", protect, authorize("BUSINESS_OWNER"), updateBusiness);
router.delete("/:id", protect, authorize("BUSINESS_OWNER"), deleteBusiness);

module.exports = router;
