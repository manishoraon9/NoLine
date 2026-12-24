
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
        console.log("Client connected:", socket.id);

        socket.on("join-business-room", (businessId) => {
            if (!businessId) return;

            socket.join(`business-${businessId}`);
            console.log(`Socket ${socket.id} joined business ${businessId}`);
        });

        socket.on("disconnect", () => {
            console.log("Client disconnected:", socket.id);
        });
    });

    return io;
};

const notifyQueueUpdate = (businessId, data) => {
    if (!io) {
        console.warn("Socket.IO has not been initialized yet.");
        return;
    }

    io.to(`business-${businessId}`).emit("queue-updated", data);
};

module.exports = {
    initializeSocket,
    notifyQueueUpdate
};
