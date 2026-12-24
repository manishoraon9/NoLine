
const { Server } = require("socket.io");

let io;

const initializeSocket = (server) => {
    io = new Server(server, {
        cors: {
            origin: process.env.CLIENT_URL || "*",
            methods: ["GET", "POST", "PATCH"]
        }
    });

    io.on("connection", (socket) => {
        console.log("Socket connected:", socket.id);

        socket.on("join-business-room", (businessId) => {
            if (typeof businessId === "string" && businessId.length <= 100) {
                socket.join(`business:${businessId}`);
            }
        });

        socket.on("leave-business-room", (businessId) => {
            if (typeof businessId === "string") {
                socket.leave(`business:${businessId}`);
            }
        });

        socket.on("disconnect", () => {
            console.log("Socket disconnected:", socket.id);
        });
    });

    return io;
};

const getIO = () => {
    if (!io) {
        throw new Error("Socket.IO has not been initialized");
    }

    return io;
};

const emitQueueUpdate = (businessId, data) => {
    getIO().to(`business:${businessId}`).emit("queue-updated", data);
};

module.exports = {
    initializeSocket,
    getIO,
    emitQueueUpdate
};
