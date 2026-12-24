
require("dotenv").config();

const http = require("http");
const app = require("./app");
const prisma = require("./config/prisma");
const { initializeSocket } = require("./config/socket");

const PORT = process.env.PORT || 6001;

const server = http.createServer(app);

initializeSocket(server);

const startServer = async () => {
    try {
        if (!process.env.JWT_SECRET) {
            throw new Error("JWT_SECRET is missing from .env");
        }

        await prisma.$connect();

        console.log("Database connected successfully");

        server.listen(PORT, () => {
            console.log(`NoLine server running on port ${PORT}`);
        });

    } catch (error) {
        console.error("Server startup failed:", error);
        await prisma.$disconnect();
        process.exit(1);
    }
};

const shutdown = async () => {
    console.log("Shutting down NoLine...");

    server.close(async () => {
        await prisma.$disconnect();
        process.exit(0);
    });
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

startServer();
