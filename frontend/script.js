const API_URL = "https://noline-backend.onrender.com/api";

let currentBusinessId = null;
let refreshInterval = null;
let socket = null;

// ========================================
// COMMON HELPERS
// ========================================

function getToken() {
    return localStorage.getItem("noline_token");
}

function getUser() {
    try {
        return JSON.parse(localStorage.getItem("noline_user"));
    } catch {
        return null;
    }
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function unwrap(data) {
    return data?.data ?? data;
}

function getArray(data, key) {
    const result = unwrap(data);

    if (Array.isArray(result)) return result;
    if (Array.isArray(result?.[key])) return result[key];

    return [];
}

async function api(endpoint, options = {}) {
    const headers = {
        "Content-Type": "application/json",
        ...(options.headers || {})
    };

    const token = getToken();

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${API_URL}${endpoint}`, {
        ...options,
        headers
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(
            data.message ||
            data.error ||
            `Request failed (${response.status})`
        );
    }

    return data;
}

function get(endpoint) {
    return api(endpoint);
}

function post(endpoint, body = {}) {
    return api(endpoint, {
        method: "POST",
        body: JSON.stringify(body)
    });
}

function patch(endpoint, body = {}) {
    return api(endpoint, {
        method: "PATCH",
        body: JSON.stringify(body)
    });
}

function deleteRequest(endpoint) {
    return api(endpoint, {
        method: "DELETE"
    });
}

function showToast(message) {
    const toast = document.getElementById("toast");

    toast.textContent = message;
    toast.classList.add("show");

    setTimeout(() => {
        toast.classList.remove("show");
    }, 3000);
}

function showMessage(id, message, success = false) {
    const element = document.getElementById(id);

    if (!element) return;

    element.textContent = message;
    element.className = success ? "message success" : "message";
}

// ========================================
// PAGE NAVIGATION
// ========================================

const pages = {
    "home": "homePage",
    "customer-login": "customerLoginPage",
    "customer-register": "customerRegisterPage",
    "owner-login": "ownerLoginPage",
    "owner-register": "ownerRegisterPage",
    "customer-dashboard": "customerDashboardPage",
    "owner-dashboard": "ownerDashboardPage",
    "create-business": "createBusinessPage",
    "manage-queue": "manageQueuePage"
};

function stopQueueRefresh() {
    if (refreshInterval) {
        clearInterval(refreshInterval);
        refreshInterval = null;
    }
}

function showPage(pageName) {
    const targetId = pages[pageName];

    if (!targetId) return;

    const user = getUser();

    const protectedPages = [
        "customer-dashboard",
        "owner-dashboard",
        "create-business",
        "manage-queue"
    ];

    if (protectedPages.includes(pageName) && !getToken()) {
        showPage("home");
        showToast("Please log in first.");
        return;
    }

    // FIXED: Correct owner role
    if (
        ["owner-dashboard", "create-business", "manage-queue"].includes(pageName) &&
        user?.role !== "BUSINESS_OWNER"
    ) {
        showPage("home");
        showToast("Business owner access required.");
        return;
    }

    if (
        pageName === "customer-dashboard" &&
        user?.role !== "CUSTOMER"
    ) {
        showPage("home");
        showToast("Customer login required.");
        return;
    }

    stopQueueRefresh();

    document.querySelectorAll(".page").forEach(page => {
        page.classList.remove("active");
    });

    document.getElementById(targetId).classList.add("active");

    document.getElementById("navLinks").classList.remove("open");

    window.scrollTo(0, 0);

    if (pageName === "customer-dashboard") {
        loadBusinesses();
        loadMyTickets();
        startCustomerRefresh();
    }

    if (pageName === "owner-dashboard") {
        loadOwnerBusinesses();
    }

    if (pageName === "manage-queue") {
        loadQueue();
        startQueueRefresh();
    }

    if (pageName === "create-business") {
        document.getElementById("businessForm").reset();
    }
}

document.addEventListener("click", event => {
    const pageButton = event.target.closest("[data-page]");

    if (!pageButton) return;

    event.preventDefault();
    showPage(pageButton.dataset.page);
});

document.getElementById("mobileMenu").addEventListener("click", () => {
    document.getElementById("navLinks").classList.toggle("open");
});

// ========================================
// AUTHENTICATION
// ========================================

function saveLogin(data, expectedRole) {
    const result = unwrap(data);

    const token = result.token || result.accessToken;
    const user = result.user;

    if (!token || !user) {
        throw new Error("Login response is missing token or user information.");
    }

    if (user.role !== expectedRole) {
        throw new Error(
            `This account is not registered as a ${expectedRole.toLowerCase()}.`
        );
    }

    localStorage.setItem("noline_token", token);
    localStorage.setItem("noline_user", JSON.stringify(user));

    showToast("Login successful!");

    if (expectedRole === "BUSINESS_OWNER") {
        showPage("owner-dashboard");
    } else {
        showPage("customer-dashboard");
    }
}

// CUSTOMER LOGIN

document.getElementById("customerLoginForm").addEventListener(
    "submit",
    async event => {
        event.preventDefault();

        const form = event.target;
        const body = Object.fromEntries(new FormData(form));

        try {
            showMessage("customerLoginMessage", "Logging in...", true);

            const data = await post("/auth/login", body);

            saveLogin(data, "CUSTOMER");

            form.reset();

        } catch (error) {
            showMessage("customerLoginMessage", error.message);
        }
    }
);

// OWNER LOGIN

document.getElementById("ownerLoginForm").addEventListener(
    "submit",
    async event => {
        event.preventDefault();

        const form = event.target;
        const body = Object.fromEntries(new FormData(form));

        try {
            showMessage("ownerLoginMessage", "Logging in...", true);

            const data = await post("/auth/login", body);

            // FIXED
            saveLogin(data, "BUSINESS_OWNER");

            form.reset();

        } catch (error) {
            showMessage("ownerLoginMessage", error.message);
        }
    }
);

// CUSTOMER REGISTRATION

document.getElementById("customerRegisterForm").addEventListener(
    "submit",
    async event => {
        event.preventDefault();

        const form = event.target;
        const formData = new FormData(form);

        const body = {
            name: formData.get("name"),
            email: formData.get("email"),
            password: formData.get("password"),
            phone: formData.get("phone") || undefined
        };

        try {
            showMessage("customerRegisterMessage", "Creating account...", true);

            const data = await post("/auth/register/customer", body);

            const result = unwrap(data);

            if (result.token && result.user) {
                saveLogin(data, "CUSTOMER");
            } else {
                showMessage(
                    "customerRegisterMessage",
                    "Account created! Please log in.",
                    true
                );

                form.reset();

                setTimeout(() => showPage("customer-login"), 1200);
            }

        } catch (error) {
            showMessage("customerRegisterMessage", error.message);
        }
    }
);

// OWNER REGISTRATION

document.getElementById("ownerRegisterForm").addEventListener(
    "submit",
    async event => {
        event.preventDefault();

        const form = event.target;
        const formData = new FormData(form);

        const body = {
            name: formData.get("name"),
            email: formData.get("email"),
            password: formData.get("password"),
            phone: formData.get("phone") || undefined
        };

        try {
            showMessage("ownerRegisterMessage", "Creating account...", true);

            const data = await post("/auth/register/owner", body);

            const result = unwrap(data);

            if (result.token && result.user) {
                // FIXED
                saveLogin(data, "BUSINESS_OWNER");
            } else {
                showMessage(
                    "ownerRegisterMessage",
                    "Account created! Please log in.",
                    true
                );

                form.reset();

                setTimeout(() => showPage("owner-login"), 1200);
            }

        } catch (error) {
            showMessage("ownerRegisterMessage", error.message);
        }
    }
);

// LOGOUT

document.querySelectorAll(".logout-button").forEach(button => {
    button.addEventListener("click", () => {
        localStorage.removeItem("noline_token");
        localStorage.removeItem("noline_user");

        stopQueueRefresh();

        if (socket) {
            socket.disconnect();
            socket = null;
        }

        showPage("home");
        showToast("Logged out successfully.");
    });
});

// ========================================
// CUSTOMER DASHBOARD
// ========================================

async function loadBusinesses(search = "", city = "") {
    const container = document.getElementById("businessResults");

    if (!container) return;

    container.innerHTML = "<p>Searching businesses...</p>";

    try {
        const params = new URLSearchParams();

        if (search) params.set("search", search);
        if (city) params.set("city", city);

        const data = await get(`/businesses?${params.toString()}`);

        const businesses = getArray(data, "businesses");

        if (!businesses.length) {
            container.innerHTML = "<p>No businesses found.</p>";
            return;
        }

        container.innerHTML = businesses.map(business => {
            const status = business.queue?.status ||
                business.queueStatus ||
                "UNKNOWN";

            const waiting = business.queue?.waitingCount ??
                business.waitingCount ?? 0;

            return `
                <article class="business-card">
                    <span class="business-category">
                        ${escapeHTML(business.category || "Business")}
                    </span>

                    <h3>${escapeHTML(business.name)}</h3>

                    <p>${escapeHTML(business.address || "")}</p>
                    <p>${escapeHTML(business.city || "")}</p>

                    <p>
                        Queue status:
                        <span class="status ${String(status).toLowerCase()}">
                            ${escapeHTML(status)}
                        </span>
                    </p>

                    <p>People waiting: ${escapeHTML(waiting)}</p>

                    <button
                        class="btn join-queue-button"
                        data-id="${escapeHTML(business.id)}"
                        ${!business.id ? "disabled" : ""}
                    >
                        Join queue
                    </button>
                </article>
            `;
        }).join("");

    } catch (error) {
        container.innerHTML = `<p>${escapeHTML(error.message)}</p>`;
    }
}

// BUSINESS SEARCH

document.getElementById("businessSearchForm").addEventListener(
    "submit",
    event => {
        event.preventDefault();

        const search = document.getElementById("searchInput").value.trim();
        const city = document.getElementById("cityInput").value.trim();

        loadBusinesses(search, city);
    }
);

// JOIN QUEUE

document.getElementById("businessResults").addEventListener(
    "click",
    async event => {
        const button = event.target.closest(".join-queue-button");

        if (!button) return;

        const businessId = button.dataset.id;

        button.disabled = true;
        button.textContent = "Joining...";

        try {
            const data = await post(
                `/queues/${encodeURIComponent(businessId)}/join`,
                { entryMode: "REMOTE" }
            );

            const result = unwrap(data);
            const ticket = result.ticket || result;

            showToast(
                `Queue joined! Your token is #${ticket.tokenNumber ?? "-"}`
            );

            await loadMyTickets();

        } catch (error) {
            showToast(error.message);

        } finally {
            button.disabled = false;
            button.textContent = "Join queue";
        }
    }
);

// LOAD CUSTOMER TICKETS

async function loadMyTickets() {
    const container = document.getElementById("myTickets");

    if (!container) return;

    try {
        const data = await get("/queues/my-tickets");

        const tickets = getArray(data, "tickets");

        if (!tickets.length) {
            container.innerHTML =
                "<p>You haven't joined any queues yet.</p>";
            return;
        }

        container.innerHTML = tickets.map(ticket => {
            const status = ticket.status || "WAITING";

            const businessName =
                ticket.business?.name ||
                ticket.queue?.business?.name ||
                "Business";

            const canCancel = ["WAITING", "CALLED"].includes(status);

            return `
                <article class="ticket-card">
                    <p>${escapeHTML(businessName)}</p>

                    <div class="ticket-number">
                        #${escapeHTML(ticket.tokenNumber ?? "-")}
                    </div>

                    <p>Status: <strong>${escapeHTML(status)}</strong></p>

                    <p>Position: ${escapeHTML(ticket.position ?? "-")}</p>

                    <p>
                        Estimated wait:
                        ${escapeHTML(ticket.estimatedWaitMinutes ?? "-")} minutes
                    </p>

                    ${
                        canCancel
                        ? `
                            <button
                                class="btn btn-danger cancel-ticket-button"
                                data-id="${escapeHTML(ticket.id)}"
                            >
                                Cancel ticket
                            </button>
                        `
                        : ""
                    }
                </article>
            `;
        }).join("");

    } catch (error) {
        container.innerHTML = `<p>${escapeHTML(error.message)}</p>`;
    }
}

// CANCEL CUSTOMER TICKET

document.getElementById("myTickets").addEventListener(
    "click",
    async event => {
        const button = event.target.closest(".cancel-ticket-button");

        if (!button) return;

        if (!confirm("Are you sure you want to cancel this ticket?")) {
            return;
        }

        try {
            await patch(
                `/queues/tickets/${encodeURIComponent(button.dataset.id)}/cancel`
            );

            showToast("Ticket cancelled successfully.");

            await loadMyTickets();

        } catch (error) {
            showToast(error.message);
        }
    }
);

// ========================================
// OWNER DASHBOARD
// ========================================

async function loadOwnerBusinesses() {
    const container = document.getElementById("ownerBusinesses");

    if (!container) return;

    container.innerHTML = "<p>Loading your businesses...</p>";

    try {
        const data = await get("/businesses/mine");

        const businesses = getArray(data, "businesses");

        if (!businesses.length) {
            container.innerHTML = `
                <article class="business-card">
                    <h3>No businesses yet</h3>
                    <p>Create your first business profile.</p>
                    <button class="btn" data-page="create-business">
                        Create business
                    </button>
                </article>
            `;
            return;
        }

        container.innerHTML = businesses.map(business => {
            const status = business.queue?.status ||
                business.queueStatus ||
                "UNKNOWN";

            return `
                <article class="business-card">
                    <span class="business-category">
                        ${escapeHTML(business.category || "Business")}
                    </span>

                    <h3>${escapeHTML(business.name)}</h3>

                    <p>${escapeHTML(business.address || "")}</p>
                    <p>${escapeHTML(business.city || "")}</p>

                    <p>
                        Queue:
                        <span class="status ${String(status).toLowerCase()}">
                            ${escapeHTML(status)}
                        </span>
                    </p>

                    <button
                        class="btn manage-business-button"
                        data-id="${escapeHTML(business.id)}"
                    >
                        Manage queue
                    </button>
                </article>
            `;
        }).join("");

    } catch (error) {
        container.innerHTML = `<p>${escapeHTML(error.message)}</p>`;
    }
}

// OPEN BUSINESS QUEUE PAGE

document.getElementById("ownerBusinesses").addEventListener(
    "click",
    event => {
        const button = event.target.closest(".manage-business-button");

        if (!button) return;

        currentBusinessId = button.dataset.id;

        showPage("manage-queue");
    }
);

// ========================================
// CREATE BUSINESS
// ========================================

document.getElementById("businessForm").addEventListener(
    "submit",
    async event => {
        event.preventDefault();

        const form = event.target;
        const data = new FormData(form);

        const body = {
            name: data.get("name").trim(),
            category: data.get("category"),
            description: data.get("description").trim(),
            address: data.get("address").trim(),
            city: data.get("city").trim(),
            contactNumber: data.get("contactNumber").trim(),
            averageServiceTime: Number(data.get("averageServiceTime"))
        };

        const latitude = data.get("latitude");
        const longitude = data.get("longitude");

        if (latitude !== "") {
            body.latitude = Number(latitude);
        }

        if (longitude !== "") {
            body.longitude = Number(longitude);
        }

        try {
            showMessage("businessMessage", "Creating business...", true);

            const response = await post("/businesses", body);

            const result = unwrap(response);
            const business = result.business || result;

            showMessage(
                "businessMessage",
                "Business created successfully!",
                true
            );

            showToast("Your business has been created.");

            form.reset();

            setTimeout(() => {
                currentBusinessId = business.id || null;
                showPage("owner-dashboard");
            }, 1000);

        } catch (error) {
            showMessage("businessMessage", error.message);
        }
    }
);

// ========================================
// QUEUE MANAGEMENT
// ========================================

async function loadQueue() {
    const container = document.getElementById("queueList");

    if (!container || !currentBusinessId) {
        if (container) {
            container.innerHTML =
                "<p>Select a business from your dashboard first.</p>";
        }
        return;
    }

    try {
        const data = await get(
            `/queues/${encodeURIComponent(currentBusinessId)}/owner`
        );

        const result = unwrap(data);
        const queue = result.queue || result;

        const tickets = queue.tickets || queue.entries || [];

        document.getElementById("managedBusinessName").textContent =
            queue.business?.name || "Manage queue";

        document.getElementById("queueStatus").textContent =
            `Queue status: ${queue.status || "UNKNOWN"}`;

        const waitingCount = tickets.filter(
            ticket => ticket.status === "WAITING"
        ).length;

        const servingCount = tickets.filter(
            ticket => ["SERVING", "CALLED"].includes(ticket.status)
        ).length;

        document.getElementById("waitingCount").textContent =
            queue.waitingCount ?? waitingCount;

        document.getElementById("servingCount").textContent =
            servingCount;

        if (!tickets.length) {
            container.innerHTML = "<p>No customers in the queue.</p>";
            return;
        }

        container.innerHTML = tickets.map(ticket => {
            const customerName =
                ticket.customer?.name ||
                ticket.customerName ||
                "Customer";

            return `
                <div class="queue-row">
                    <div>
                        <strong>
                            Token #${escapeHTML(ticket.tokenNumber)}
                        </strong>

                        <p>${escapeHTML(customerName)}</p>

                        <p>Status: ${escapeHTML(ticket.status)}</p>

                        <p>Entry: ${escapeHTML(ticket.entryMode || "-")}</p>
                    </div>

                    <div class="queue-actions">
                        ${
                            ticket.status === "WAITING"
                            ? `
                                <button
                                    data-action="skip"
                                    data-id="${escapeHTML(ticket.id)}"
                                >
                                    Skip
                                </button>
                            `
                            : ""
                        }

                        ${
                            ["WAITING", "SERVING", "CALLED"].includes(ticket.status)
                            ? `
                                <button
                                    data-action="complete"
                                    data-id="${escapeHTML(ticket.id)}"
                                >
                                    Complete
                                </button>
                            `
                            : ""
                        }
                    </div>
                </div>
            `;
        }).join("");

    } catch (error) {
        container.innerHTML = `<p>${escapeHTML(error.message)}</p>`;
    }
}

// OPEN / PAUSE / CLOSE QUEUE

document.querySelectorAll("[data-queue-action]").forEach(button => {
    button.addEventListener("click", async () => {
        if (!currentBusinessId) {
            showToast("No business selected.");
            return;
        }

        const action = button.dataset.queueAction;

        if (!confirm(`Are you sure you want to ${action} the queue?`)) {
            return;
        }

        try {
            await patch(
                `/queues/${encodeURIComponent(currentBusinessId)}/${action}`
            );

            showToast(`Queue ${action} successful.`);

            await loadQueue();

        } catch (error) {
            showToast(error.message);
        }
    });
});

// CALL NEXT CUSTOMER

document.getElementById("callNextButton").addEventListener(
    "click",
    async () => {
        if (!currentBusinessId) return;

        try {
            const data = await post(
                `/queues/${encodeURIComponent(currentBusinessId)}/next`
            );

            const result = unwrap(data);
            const ticket = result.ticket || result;

            showToast(
                `Next customer called! Token #${ticket.tokenNumber ?? "-"}`
            );

            await loadQueue();

        } catch (error) {
            showToast(error.message);
        }
    }
);

// ADD WALK-IN CUSTOMER

document.getElementById("walkinForm").addEventListener(
    "submit",
    async event => {
        event.preventDefault();

        if (!currentBusinessId) return;

        const form = event.target;
        const formData = new FormData(form);

        try {
            const data = await post(
                `/queues/${encodeURIComponent(currentBusinessId)}/walk-in`,
                {
                    customerName: formData.get("customerName").trim()
                }
            );

            const result = unwrap(data);
            const ticket = result.ticket || result;

            showToast(
                `Walk-in added! Token #${ticket.tokenNumber ?? "-"}`
            );

            form.reset();

            await loadQueue();

        } catch (error) {
            showToast(error.message);
        }
    }
);

// COMPLETE / SKIP TICKET

document.getElementById("queueList").addEventListener(
    "click",
    async event => {
        const button = event.target.closest("[data-action]");

        if (!button) return;

        const action = button.dataset.action;
        const ticketId = button.dataset.id;

        try {
            await patch(
                `/queues/tickets/${encodeURIComponent(ticketId)}/${action}`
            );

            showToast(`Ticket ${action} successful.`);

            await loadQueue();

        } catch (error) {
            showToast(error.message);
        }
    }
);

// ========================================
// AUTOMATIC REFRESH
// ========================================

function startQueueRefresh() {
    stopQueueRefresh();

    refreshInterval = setInterval(() => {
        loadQueue();
    }, 5000);
}

function startCustomerRefresh() {
    stopQueueRefresh();

    refreshInterval = setInterval(() => {
        loadMyTickets();
    }, 10000);
}

// ========================================
// INITIALIZATION
// ========================================

document.addEventListener("DOMContentLoaded", () => {
    const user = getUser();

    if (!getToken() || !user) {
        showPage("home");
        return;
    }

    // FIXED: Correct owner role
    if (user.role === "BUSINESS_OWNER") {
        showPage("owner-dashboard");
    } else if (user.role === "CUSTOMER") {
        showPage("customer-dashboard");
    } else {
        showPage("home");
    }

    // Socket connection for live queue notifications.
    if (typeof io !== "undefined") {
        socket = io("https://noline-backend.onrender.com");

        socket.on("connect", () => {
            if (currentBusinessId) {
                socket.emit("join-business-room", currentBusinessId);
            }
        });

        socket.on("queue-updated", () => {
            if (document.getElementById("manageQueuePage").classList.contains("active")) {
                loadQueue();
            }

            if (document.getElementById("customerDashboardPage").classList.contains("active")) {
                loadMyTickets();
            }
        });
    }
});