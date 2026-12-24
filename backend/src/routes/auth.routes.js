
const express = require("express");
const router = express.Router();

const {
    registerCustomer,
    registerOwner,
    login,
    getMe
} = require("../controllers/auth.controller");

const { protect } = require("../middleware/auth.middleware");

router.post("/register/customer", registerCustomer);
router.post("/register/owner", registerOwner);
router.post("/login", login);
router.get("/me", protect, getMe);

module.exports = router;
