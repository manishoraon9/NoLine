
const errorHandler = (err, req, res, next) => {
    console.error(err);

    let statusCode = err.statusCode || 500;
    let message = err.message || "Internal Server Error";

    if (err.code === "P2002") {
        statusCode = 409;
        message = "A record with this information already exists";
    }

    if (err.code === "P2025") {
        statusCode = 404;
        message = "Requested record not found";
    }

    if (err.code === "P2003") {
        statusCode = 400;
        message = "Invalid related record";
    }

    res.status(statusCode).json({
        success: false,
        message
    });
};

module.exports = errorHandler;
