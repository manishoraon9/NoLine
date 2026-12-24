
const express = require("express");
const cors = require("cors");

const authRoutes = require("./routes/auth.routes");
const businessRoutes = require("./routes/business.routes");
const queueRoutes = require("./routes/queue.routes");



const errorHandler = require("./middleware/error.middleware");

const app = express();

app.use(cors({
    origin: process.env.CLIENT_URL || "*"
}));

app.use(express.json({ limit: "1mb" }));

app.get("/", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Welcome to NoLine API",
        status: "Server is running"
    });
});

app.use("/api/auth", authRoutes);
app.use("/api/businesses", businessRoutes);
app.use("/api/queues", queueRoutes);

app.use((req, res, next) => {
    const error = new Error(`Route not found: ${req.originalUrl}`);
    error.statusCode = 404;
    next(error);
});

app.use(errorHandler);

module.exports = app;
