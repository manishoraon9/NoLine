
const API_URL = "https://noline-backend.onrender.com/api";
const SOCKET_URL = "https://noline-backend.onrender.com";

let currentBusinessId = null;
let currentBusiness = null;
let currentDetailBusinessId = null;
let socket = null;
let toastTimeout = null;

let customerTicketsLoaded = false;
let customerTicketsLoading = false;
let customerTicketsRefreshPending = false;

const DAYS = [
    "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY",
    "FRIDAY", "SATURDAY", "SUNDAY"
];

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

function getBusinessObject(data) {
    const result = unwrap(data);
    return result?.business || result;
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
    return api(endpoint, { method: "DELETE" });
}

function showToast(message) {
    const toast = document.getElementById("toast");

    if (!toast) return;

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(toastTimeout);

    toastTimeout = setTimeout(() => {
        toast.classList.remove("show");
    }, 3000);
}

function showMessage(id, message, success = false) {
    const element = document.getElementById(id);

    if (!element) return;

    element.textContent = message;
    element.className = success ? "message success" : "message";
}

function formatMoney(value) {
    const amount = Number(value);

    if (!Number.isFinite(amount)) return "Price not specified";

    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2
    }).format(amount);
}

function setButtonLoading(button, loading, loadingText = "Please wait...") {
    if (!button) return;

    if (loading) {
        button.dataset.originalText = button.textContent;
        button.textContent = loadingText;
        button.disabled = true;
    } else {
        button.textContent = button.dataset.originalText || button.textContent;
        button.disabled = false;
    }
}

function normalizeStatus(status) {
    return String(status || "UNKNOWN").toUpperCase();
}

function statusMarkup(status) {
    const value = normalizeStatus(status);

    return `<span class="status ${escapeHTML(value.toLowerCase())}">${escapeHTML(value)}</span>`;
}

// ========================================
// PAGE NAVIGATION
// ========================================

const pages = {
    "home": "homePage",
    "business-details": "businessDetailsPage",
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
    // Automatic polling is intentionally disabled.
}

function updateNavigation() {
    const user = getUser();
    const loggedIn = Boolean(getToken() && user);

    document.querySelectorAll(".guest-nav-link").forEach(element => {
        element.style.display = loggedIn ? "none" : "";
    });

    document.querySelectorAll(".auth-nav-link").forEach(element => {
        element.style.display = loggedIn ? "inline-flex" : "none";
    });

    document.querySelectorAll(".customer-nav-link").forEach(element => {
        element.style.display =
            loggedIn && user.role === "CUSTOMER" ? "" : "none";
    });

    document.querySelectorAll(".owner-nav-link").forEach(element => {
        element.style.display =
            loggedIn && user.role === "BUSINESS_OWNER" ? "" : "none";
    });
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
        showPage("customer-login");
        showToast("Please log in first.");
        return;
    }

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

    const target = document.getElementById(targetId);

    if (!target) return;

    target.classList.add("active");

    document.getElementById("navLinks")?.classList.remove("open");

    updateNavigation();
    window.scrollTo({ top: 0, behavior: "smooth" });

    if (pageName === "home") {
        loadPublicBusinesses();
    }

    if (pageName === "customer-dashboard") {
        loadBusinesses();
        loadMyTickets();
    }

    if (pageName === "owner-dashboard") {
        loadOwnerBusinesses();
    }

    if (pageName === "manage-queue") {
        loadQueue();
        loadOwnerBusinessDetails();
        joinSocketBusinessRoom();
    }

    if (pageName === "create-business") {
        document.getElementById("businessForm")?.reset();
        showMessage("businessMessage", "");
    }
}

document.addEventListener("click", event => {
    const scrollButton = event.target.closest("[data-scroll]");

    if (scrollButton) {
        event.preventDefault();

        const sectionId = scrollButton.dataset.scroll;

        if (document.getElementById("homePage")?.classList.contains("active")) {
            document.getElementById(sectionId)?.scrollIntoView({
                behavior: "smooth"
            });
        } else {
            showPage("home");

            setTimeout(() => {
                document.getElementById(sectionId)?.scrollIntoView({
                    behavior: "smooth"
                });
            }, 100);
        }

        return;
    }

    const pageButton = event.target.closest("[data-page]");

    if (pageButton) {
        event.preventDefault();
        showPage(pageButton.dataset.page);
    }
});

document.getElementById("mobileMenu")?.addEventListener("click", () => {
    document.getElementById("navLinks")?.classList.toggle("open");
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
            `This account is not registered as a ${expectedRole.toLowerCase().replace("_", " ")}.`
        );
    }

    localStorage.setItem("noline_token", token);
    localStorage.setItem("noline_user", JSON.stringify(user));

    updateNavigation();
    showToast("Login successful!");

    if (expectedRole === "BUSINESS_OWNER") {
        showPage("owner-dashboard");
    } else {
        customerTicketsLoaded = false;
        showPage("customer-dashboard");
    }
}

function bindAuthForm(formId, messageId, endpoint, expectedRole) {
    const form = document.getElementById(formId);

    if (!form) return;

    form.addEventListener("submit", async event => {
        event.preventDefault();

        const body = Object.fromEntries(new FormData(form));

        try {
            showMessage(messageId, "Please wait...", true);

            const data = await post(endpoint, body);

            saveLogin(data, expectedRole);
            form.reset();

        } catch (error) {
            showMessage(messageId, error.message);
        }
    });
}

bindAuthForm(
    "customerLoginForm",
    "customerLoginMessage",
    "/auth/login",
    "CUSTOMER"
);

bindAuthForm(
    "ownerLoginForm",
    "ownerLoginMessage",
    "/auth/login",
    "BUSINESS_OWNER"
);

function bindRegisterForm(formId, messageId, endpoint, expectedRole, loginPage) {
    const form = document.getElementById(formId);

    if (!form) return;

    form.addEventListener("submit", async event => {
        event.preventDefault();

        const formData = new FormData(form);

        const body = {
            name: formData.get("name"),
            email: formData.get("email"),
            password: formData.get("password"),
            phone: formData.get("phone") || undefined
        };

        try {
            showMessage(messageId, "Creating account...", true);

            const data = await post(endpoint, body);
            const result = unwrap(data);

            if (result.token || result.accessToken) {
                saveLogin(data, expectedRole);
            } else {
                showMessage(
                    messageId,
                    "Account created successfully. Please log in.",
                    true
                );

                form.reset();

                setTimeout(() => showPage(loginPage), 1000);
            }

        } catch (error) {
            showMessage(messageId, error.message);
        }
    });
}

bindRegisterForm(
    "customerRegisterForm",
    "customerRegisterMessage",
    "/auth/register/customer",
    "CUSTOMER",
    "customer-login"
);

bindRegisterForm(
    "ownerRegisterForm",
    "ownerRegisterMessage",
    "/auth/register/owner",
    "BUSINESS_OWNER",
    "owner-login"
);

document.querySelectorAll(".logout-button").forEach(button => {
    button.addEventListener("click", () => {
        localStorage.removeItem("noline_token");
        localStorage.removeItem("noline_user");

        stopQueueRefresh();

        currentBusinessId = null;
        currentBusiness = null;
        customerTicketsLoaded = false;

        if (socket) {
            socket.disconnect();
            socket = null;
        }

        updateNavigation();
        showPage("home");
        showToast("Logged out successfully.");
    });
});

// ========================================
// BUSINESS CARDS / DISCOVERY
// ========================================

function businessCardMarkup(business, options = {}) {
    const status = business.queue?.status ||
        business.queueStatus ||
        "UNKNOWN";

    const waiting = business.queue?.waitingCount ??
        business.waitingCount ?? 0;

    const id = business.id;

    return `
        <article class="business-card">
            <span class="business-category">
                ${escapeHTML(business.category || "Business")}
            </span>

            <h3>${escapeHTML(business.name || "Unnamed business")}</h3>

            <p>${escapeHTML(business.address || "")}</p>
            <p>${escapeHTML(business.city || "")}</p>

            <p>Queue: ${statusMarkup(status)}</p>
            <p>People waiting: <strong>${escapeHTML(waiting)}</strong></p>

            <button
                class="btn btn-outline view-business-button"
                data-id="${escapeHTML(id)}"
                ${!id ? "disabled" : ""}
            >
                View details
            </button>

            ${options.showJoin ? `
                <button
                    class="btn join-queue-button"
                    data-id="${escapeHTML(id)}"
                    ${!id ? "disabled" : ""}
                >
                    Join queue
                </button>
            ` : ""}
        </article>
    `;
}

async function fetchBusinesses(search = "", city = "", category = "") {
    const params = new URLSearchParams();

    if (search) params.set("search", search);
    if (city) params.set("city", city);
    if (category) params.set("category", category);

    return get(`/businesses?${params.toString()}`);
}

async function loadPublicBusinesses() {
    const container = document.getElementById("publicBusinessResults");

    if (!container) return;

    container.innerHTML = "<p class='muted'>Loading businesses...</p>";

    try {
        const search = document.getElementById("publicSearchInput")?.value.trim() || "";
        const city = document.getElementById("publicCityInput")?.value.trim() || "";
        const category = document.getElementById("publicCategoryInput")?.value || "";

        const data = await fetchBusinesses(search, city, category);
        const businesses = getArray(data, "businesses");

        if (!businesses.length) {
            container.innerHTML = "<p class='muted'>No businesses found. Try another search.</p>";
            return;
        }

        container.innerHTML = businesses.map(business =>
            businessCardMarkup(business, {
                showJoin: getUser()?.role === "CUSTOMER"
            })
        ).join("");

    } catch (error) {
        container.innerHTML = `<p>${escapeHTML(error.message)}</p>`;
    }
}

document.getElementById("publicSearchForm")?.addEventListener(
    "submit",
    event => {
        event.preventDefault();
        loadPublicBusinesses();
    }
);

document.getElementById("refreshPublicBusinesses")?.addEventListener(
    "click",
    loadPublicBusinesses
);

async function loadBusinesses(search = "", city = "") {
    const container = document.getElementById("businessResults");

    if (!container) return;

    container.innerHTML = "<p class='muted'>Searching businesses...</p>";

    try {
        const data = await fetchBusinesses(search, city);
        const businesses = getArray(data, "businesses");

        if (!businesses.length) {
            container.innerHTML = "<p class='muted'>No businesses found.</p>";
            return;
        }

        container.innerHTML = businesses.map(business =>
            businessCardMarkup(business, { showJoin: true })
        ).join("");

    } catch (error) {
        container.innerHTML = `<p>${escapeHTML(error.message)}</p>`;
    }
}

document.getElementById("businessSearchForm")?.addEventListener(
    "submit",
    event => {
        event.preventDefault();

        const search = document.getElementById("searchInput").value.trim();
        const city = document.getElementById("cityInput").value.trim();

        loadBusinesses(search, city);
    }
);

// ========================================
// BUSINESS DETAILS
// ========================================

async function openBusinessDetails(businessId) {
    if (!businessId) return;

    currentDetailBusinessId = businessId;

    showPage("business-details");

    const container = document.getElementById("businessDetailsContent");

    container.innerHTML = "<p class='muted'>Loading business details...</p>";

    try {
        const [businessResponse, queueResponse] = await Promise.all([
            get(`/businesses/${encodeURIComponent(businessId)}`),
            get(`/queues/${encodeURIComponent(businessId)}`).catch(() => null)
        ]);

        const business = getBusinessObject(businessResponse);
        const queueResult = queueResponse ? unwrap(queueResponse) : {};
        const queue = queueResult.queue || queueResult;

        renderBusinessDetails(business, queue);

    } catch (error) {
        container.innerHTML = `
            <div class="detail-card">
                <h3>Unable to load business</h3>
                <p>${escapeHTML(error.message)}</p>
                <button class="btn" data-page="home">Back to explore</button>
            </div>
        `;
    }
}

function renderBusinessDetails(business, queue = {}) {
    const container = document.getElementById("businessDetailsContent");

    if (!business || !business.id) {
        container.innerHTML = "<p class='muted'>Business not found.</p>";
        return;
    }

    const queueData = business.queue || queue || {};
    const status = queueData.status || business.queueStatus || "UNKNOWN";
    const waiting = queueData.waitingCount ?? business.waitingCount ?? 0;

    const services = (business.services || []).filter(service => service.isActive !== false);
    const hours = business.businessHours || [];

    const serviceMarkup = services.length
        ? services.map(service => `
            <label class="service-choice">
                <input
                    type="radio"
                    name="selectedService"
                    value="${escapeHTML(service.id)}"
                >
                <span>
                    <strong>${escapeHTML(service.name)}</strong>
                    <small>
                        ${formatMoney(service.price)} ·
                        ${escapeHTML(service.durationMinutes)} minutes
                    </small>
                    ${service.description
                ? `<small>${escapeHTML(service.description)}</small>`
                : ""}
                </span>
            </label>
        `).join("")
        : "<p class='muted'>No services have been listed yet.</p>";

    const hoursMarkup = DAYS.map(day => {
        const entry = hours.find(item => item.dayOfWeek === day);

        let value = "Hours not provided";

        if (entry) {
            value = entry.isClosed
                ? "Closed"
                : `${entry.openTime || "--:--"} – ${entry.closeTime || "--:--"}`;
        }

        return `
            <div class="detail-stat">
                <span>${day.charAt(0) + day.slice(1).toLowerCase()}</span>
                <strong>${escapeHTML(value)}</strong>
            </div>
        `;
    }).join("");

    const customerCanJoin = getUser()?.role === "CUSTOMER";

    container.innerHTML = `
        <div class="detail-hero">
            <span class="business-category">${escapeHTML(business.category || "Business")}</span>
            <h1>${escapeHTML(business.name)}</h1>
            <p>${escapeHTML(business.description || "No business description provided.")}</p>
            <p>${escapeHTML(business.address || "")}${business.city ? `, ${escapeHTML(business.city)}` : ""}</p>
            <p>${business.contactNumber ? `Contact: ${escapeHTML(business.contactNumber)}` : ""}</p>
        </div>

        <div class="detail-grid">
            <article class="detail-card">
                <h3>Live queue status</h3>
                <div class="detail-stat">
                    <span>Status</span>
                    <strong>${statusMarkup(status)}</strong>
                </div>
                <div class="detail-stat">
                    <span>People waiting</span>
                    <strong>${escapeHTML(waiting)}</strong>
                </div>
                <div class="detail-stat">
                    <span>Average service time</span>
                    <strong>${escapeHTML(business.averageServiceTime ?? "-")} min</strong>
                </div>
                <div class="detail-stat">
                    <span>Currently serving</span>
                    <strong>${escapeHTML(queueData.servingTicket?.tokenNumber
        ? `Token #${queueData.servingTicket.tokenNumber}`
        : "Not available")}</strong>
                </div>
            </article>

            <article class="detail-card">
                <h3>Operating hours</h3>
                ${hoursMarkup}
            </article>
        </div>

        <article class="detail-card">
            <h3>Available services</h3>
            <div id="detailServices">
                ${serviceMarkup}
            </div>

            <button
                class="btn full-width"
                id="detailJoinButton"
                data-id="${escapeHTML(business.id)}"
                ${!customerCanJoin || !services.length && !business.averageServiceTime ? "disabled" : ""}
            >
                ${customerCanJoin ? "Join queue" : "Log in to join queue"}
            </button>

            ${!customerCanJoin
            ? `<p class="muted" style="margin-top:10px">You can browse business details without logging in. Customer login is required to join a queue.</p>`
            : ""}
        </article>
    `;

    document.getElementById("detailJoinButton")?.addEventListener(
        "click",
        () => joinBusinessQueue(business.id, true)
    );
}

document.addEventListener("click", event => {
    const viewButton = event.target.closest(".view-business-button");

    if (viewButton) {
        openBusinessDetails(viewButton.dataset.id);
    }
});

// ========================================
// JOIN QUEUE
// ========================================

async function joinBusinessQueue(businessId, useSelectedService = false) {
    const user = getUser();

    if (!getToken() || !user) {
        showToast("Please log in as a customer to join a queue.");
        showPage("customer-login");
        return;
    }

    if (user.role !== "CUSTOMER") {
        showToast("Only customer accounts can join a queue.");
        return;
    }

    let serviceId = null;

    if (useSelectedService) {
        serviceId = document.querySelector(
            'input[name="selectedService"]:checked'
        )?.value || null;
    }

    const button = document.querySelector(
        `#businessDetailsContent button[data-id="${CSS.escape(businessId)}"]`
    );

    if (button) setButtonLoading(button, true, "Joining...");

    try {
        const data = await post(
            `/queues/${encodeURIComponent(businessId)}/join`,
            {
                entryMode: "REMOTE",
                ...(serviceId ? { serviceId } : {})
            }
        );

        const result = unwrap(data);
        const ticket = result.ticket || result;

        showToast(
            `Queue joined successfully! Your token is #${ticket.tokenNumber ?? "-"}`
        );

        showPage("customer-dashboard");

    } catch (error) {
        showToast(error.message);

    } finally {
        if (button) setButtonLoading(button, false);
    }
}

document.addEventListener("click", async event => {
    const button = event.target.closest(".join-queue-button");

    if (!button) return;

    await joinBusinessQueue(button.dataset.id, false);
});

// ========================================
// CUSTOMER TICKETS
// ========================================

function normalizeCustomerTicket(item) {
    const nested = item.ticket || {};

    return {
        ...item,
        ...nested,

        business: nested.business || item.business,
        queue: nested.queue || item.queue,
        service: nested.service || item.service,

        position: nested.position ?? item.position,
        estimatedWaitMinutes:
            nested.estimatedWaitMinutes ??
            item.estimatedWaitMinutes,

        id: nested.id || item.id,
        status: nested.status || item.status,
        tokenNumber: nested.tokenNumber ?? item.tokenNumber
    };
}

function subscribeCustomerToBusinesses(tickets) {
    if (!socket?.connected) return;

    const businessIds = new Set();

    tickets.forEach(ticket => {
        if (!["WAITING", "SERVING"].includes(normalizeStatus(ticket.status))) {
            return;
        }

        const businessId =
            ticket.queue?.businessId ||
            ticket.queue?.business?.id ||
            ticket.business?.id;

        if (businessId) {
            businessIds.add(businessId);
        }
    });

    businessIds.forEach(businessId => {
        socket.emit("join-business-room", businessId);
    });
}

// Updates existing ticket elements instead of replacing the entire dashboard.
function updateTicketDOM(container, tickets) {
    const activeStatuses = ["WAITING", "SERVING"];

    const activeTickets = tickets.filter(ticket =>
        activeStatuses.includes(normalizeStatus(ticket.status))
    );

    const previousTickets = tickets.filter(ticket =>
        !activeStatuses.includes(normalizeStatus(ticket.status))
    );

    function formatToken(value) {
        if (value === undefined || value === null || value === "") {
            return "—";
        }

        return String(value).padStart(3, "0");
    }

    function renderTicket(ticket, isActive) {
        const status = normalizeStatus(ticket.status);

        const businessName =
            ticket.business?.name ||
            ticket.queue?.business?.name ||
            ticket.queue?.name ||
            "Business";

        const token = formatToken(ticket.tokenNumber);
        const position = ticket.position;
        const wait = ticket.estimatedWaitMinutes;
        const serviceName = ticket.service?.name;
        const ticketId = ticket.id;

        return `
            <article class="ticket-card ${
                isActive ? "ticket-active" : "ticket-history"
            }" data-ticket-id="${escapeHTML(ticketId)}">

                <div class="ticket-card-topline">
                    <span class="ticket-business-label">
                        ${isActive ? "YOUR ACTIVE TICKET" : "PREVIOUS TICKET"}
                    </span>

                    <span class="ticket-status status-${escapeHTML(status.toLowerCase())}">
                        ${escapeHTML(status)}
                    </span>
                </div>

                <h3 class="ticket-business-name">
                    ${escapeHTML(businessName)}
                </h3>

                <div class="ticket-token-block">
                    <span class="ticket-token-caption">
                        YOUR TOKEN NUMBER
                    </span>

                    <strong class="ticket-number">
                        #${escapeHTML(token)}
                    </strong>
                </div>

                <div class="ticket-info-grid">

                    <div class="ticket-info-item">
                        <span>Queue position</span>
                        <strong>
                            ${
                                position !== undefined && position !== null
                                    ? `#${escapeHTML(position)}`
                                    : status === "SERVING"
                                        ? "Now serving"
                                        : "—"
                            }
                        </strong>
                    </div>

                    <div class="ticket-info-item">
                        <span>Estimated wait</span>
                        <strong>
                            ${
                                wait !== undefined && wait !== null
                                    ? `${escapeHTML(wait)} min`
                                    : "—"
                            }
                        </strong>
                    </div>

                </div>

                ${
                    serviceName
                        ? `<p class="ticket-service">Service: ${escapeHTML(serviceName)}</p>`
                        : ""
                }

                ${
                    isActive && status === "WAITING" && ticketId
                        ? `
                            <button
                                type="button"
                                class="btn btn-danger cancel-ticket-button"
                                data-id="${escapeHTML(ticketId)}"
                            >
                                Cancel ticket
                            </button>
                        `
                        : ""
                }

            </article>
        `;
    }

    function renderSection(title, eyebrow, sectionTickets, isActive) {
        return `
            <section class="ticket-section" data-ticket-section="${isActive ? "active" : "previous"}">

                <div class="ticket-section-heading">
                    <div>
                        <span class="eyebrow">${eyebrow}</span>
                        <h3>${title}</h3>
                    </div>

                    <span class="ticket-count">${sectionTickets.length}</span>
                </div>

                ${
                    sectionTickets.length
                        ? `
                            <div class="ticket-grid">
                                ${sectionTickets.map(ticket =>
                                    renderTicket(ticket, isActive)
                                ).join("")}
                            </div>
                        `
                        : `
                            <div class="ticket-empty compact">
                                <p>${isActive
                                    ? "You don't have an active ticket right now."
                                    : "Your completed or cancelled tickets will appear here."
                                }</p>
                            </div>
                        `
                }

            </section>
        `;
    }

    // First render: build the dashboard structure.
    if (!customerTicketsLoaded) {
        if (!tickets.length) {
            container.innerHTML = `
                <div class="ticket-empty">
                    <div class="ticket-empty-icon">🎫</div>
                    <h3>No queue tickets yet</h3>
                    <p>Join a business queue and your ticket will appear here.</p>
                </div>
            `;
        } else {
            container.innerHTML =
                renderSection("Active tickets", "IN PROGRESS", activeTickets, true) +
                renderSection("Previous tickets", "YOUR ACTIVITY", previousTickets, false);
        }

        customerTicketsLoaded = true;
        return;
    }

    // Subsequent renders: preserve existing ticket card elements.
    if (!tickets.length) {
        const existingCards = container.querySelectorAll(".ticket-card");

        if (existingCards.length) {
            container.innerHTML = `
                <div class="ticket-empty">
                    <div class="ticket-empty-icon">🎫</div>
                    <h3>No queue tickets yet</h3>
                    <p>Join a business queue and your ticket will appear here.</p>
                </div>
            `;
        }

        return;
    }

    const desiredTickets = [...activeTickets, ...previousTickets];
    const desiredIds = new Set(
        desiredTickets.map(ticket => String(ticket.id))
    );

    // Update existing cards without removing the card element itself.
    desiredTickets.forEach(ticket => {
        const ticketId = String(ticket.id || "");
        if (!ticketId) return;

        const existing = [...container.querySelectorAll(".ticket-card")]
            .find(card => card.dataset.ticketId === ticketId);

        const isActive = activeStatuses.includes(normalizeStatus(ticket.status));
        const temporary = document.createElement("div");

        temporary.innerHTML = renderTicket(ticket, isActive).trim();

        const updatedCard = temporary.firstElementChild;

        if (existing) {
            existing.className = updatedCard.className;

            // Update only the contents inside the existing card.
            if (existing.innerHTML !== updatedCard.innerHTML) {
                existing.innerHTML = updatedCard.innerHTML;
            }

            // Move the same card element if its section changed.
            const sectionName = isActive ? "active" : "previous";
            const targetGrid = container.querySelector(
                `[data-ticket-section="${sectionName}"] .ticket-grid`
            );

            if (targetGrid && existing.parentElement !== targetGrid) {
                targetGrid.appendChild(existing);
            }
        } else {
            const sectionName = isActive ? "active" : "previous";
            const section = container.querySelector(
                `[data-ticket-section="${sectionName}"]`
            );

            if (section) {
                let grid = section.querySelector(".ticket-grid");

                if (!grid) {
                    const empty = section.querySelector(".ticket-empty");
                    grid = document.createElement("div");
                    grid.className = "ticket-grid";

                    if (empty) {
                        empty.replaceWith(grid);
                    } else {
                        section.appendChild(grid);
                    }
                }

                grid.appendChild(updatedCard);
            }
        }
    });

    // Remove tickets that no longer exist in the API response.
    container.querySelectorAll(".ticket-card").forEach(card => {
        if (!desiredIds.has(card.dataset.ticketId)) {
            card.remove();
        }
    });

    // Update section counters.
    const activeSection = container.querySelector(
        '[data-ticket-section="active"]'
    );

    const previousSection = container.querySelector(
        '[data-ticket-section="previous"]'
    );

    if (activeSection) {
        const count = activeSection.querySelector(".ticket-count");
        if (count) count.textContent = activeTickets.length;
    }

    if (previousSection) {
        const count = previousSection.querySelector(".ticket-count");
        if (count) count.textContent = previousTickets.length;
    }
}

async function loadMyTickets() {
    const container = document.getElementById("myTickets");

    if (!container) return;

    if (customerTicketsLoading) {
        customerTicketsRefreshPending = true;
        return;
    }

    customerTicketsLoading = true;

    if (!customerTicketsLoaded) {
        container.innerHTML =
            '<p class="ticket-loading">Loading your tickets...</p>';
    }

    try {
        const response = await get("/queues/my-tickets");
        const tickets = getArray(response, "tickets")
            .map(normalizeCustomerTicket);

        subscribeCustomerToBusinesses(tickets);
        updateTicketDOM(container, tickets);

    } catch (error) {
        console.error("Error loading customer tickets:", error);

        if (!customerTicketsLoaded) {
            container.innerHTML = `
                <div class="ticket-empty">
                    <h3>Couldn't load tickets</h3>
                    <p>${escapeHTML(error.message)}</p>
                </div>
            `;
        }
    } finally {
        customerTicketsLoading = false;

        if (customerTicketsRefreshPending) {
            customerTicketsRefreshPending = false;

            if (
                document.getElementById("customerDashboardPage")
                    ?.classList.contains("active")
            ) {
                loadMyTickets();
            }
        }
    }
}

document.getElementById("myTickets")?.addEventListener(
    "click",
    async event => {
        const button = event.target.closest(".cancel-ticket-button");

        if (!button) return;

        if (!confirm("Are you sure you want to cancel this ticket?")) return;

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

document.getElementById("refreshTickets")?.addEventListener(
    "click",
    loadMyTickets
);

// ========================================
// OWNER DASHBOARD
// ========================================

async function loadOwnerBusinesses() {
    const container = document.getElementById("ownerBusinesses");

    if (!container) return;

    container.innerHTML = "<p class='muted'>Loading your businesses...</p>";

    try {
        const data = await get("/businesses/mine");
        const businesses = getArray(data, "businesses");

        if (!businesses.length) {
            container.innerHTML = `
                <article class="business-card">
                    <h3>No businesses yet</h3>
                    <p>Create your first business profile.</p>
                    <button class="btn" data-page="create-business">Create business</button>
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
                    <span class="business-category">${escapeHTML(business.category || "Business")}</span>
                    <h3>${escapeHTML(business.name)}</h3>
                    <p>${escapeHTML(business.address || "")}</p>
                    <p>${escapeHTML(business.city || "")}</p>
                    <p>Queue: ${statusMarkup(status)}</p>
                    <button
                        class="btn manage-business-button"
                        data-id="${escapeHTML(business.id)}"
                    >
                        Manage business
                    </button>
                </article>
            `;
        }).join("");

    } catch (error) {
        container.innerHTML = `<p>${escapeHTML(error.message)}</p>`;
    }
}

document.getElementById("ownerBusinesses")?.addEventListener(
    "click",
    event => {
        const button = event.target.closest(".manage-business-button");

        if (!button) return;

        currentBusinessId = button.dataset.id;
        currentBusiness = null;

        showPage("manage-queue");
    }
);

// ========================================
// CREATE BUSINESS
// ========================================

document.getElementById("businessForm")?.addEventListener(
    "submit",
    async event => {
        event.preventDefault();

        const form = event.target;
        const data = new FormData(form);

        const body = {
            name: String(data.get("name") || "").trim(),
            category: data.get("category"),
            description: String(data.get("description") || "").trim(),
            address: String(data.get("address") || "").trim(),
            city: String(data.get("city") || "").trim(),
            contactNumber: String(data.get("contactNumber") || "").trim(),
            averageServiceTime: Number(data.get("averageServiceTime"))
        };

        const latitude = data.get("latitude");
        const longitude = data.get("longitude");

        if (latitude !== "") body.latitude = Number(latitude);
        if (longitude !== "") body.longitude = Number(longitude);

        try {
            showMessage("businessMessage", "Creating business...", true);

            const response = await post("/businesses", body);
            const result = unwrap(response);
            const business = result.business || result;

            if (!business.id) {
                throw new Error("Business was created but its ID was not returned.");
            }

            currentBusinessId = business.id;

            showMessage("businessMessage", "Business created successfully!", true);
            showToast("Your business has been created.");

            form.reset();

            setTimeout(() => showPage("owner-dashboard"), 800);

        } catch (error) {
            showMessage("businessMessage", error.message);
        }
    }
);

// ========================================
// OWNER BUSINESS DETAILS
// ========================================

async function loadOwnerBusinessDetails() {
    if (!currentBusinessId) return;

    try {
        const data = await get(
            `/businesses/${encodeURIComponent(currentBusinessId)}`
        );

        currentBusiness = getBusinessObject(data);

        document.getElementById("managedBusinessName").textContent =
            currentBusiness.name || "Manage business";

        renderOwnerServices(currentBusiness.services || []);
        renderBusinessHours(currentBusiness.businessHours || []);

        joinSocketBusinessRoom();

    } catch (error) {
        showToast(`Could not load business settings: ${error.message}`);
    }
}

// ========================================
// OWNER QUEUE MANAGEMENT
// ========================================

async function loadQueue() {
    const container = document.getElementById("queueList");

    if (!container || !currentBusinessId) {
        if (container) {
            container.innerHTML = "<p class='muted'>Select a business first.</p>";
        }
        return;
    }

    try {
        const data = await get(
            `/queues/${encodeURIComponent(currentBusinessId)}/owner`
        );

        const result = unwrap(data);
        const queue = result.queue || result;
        const tickets = result.tickets || queue.tickets || queue.entries || [];

        document.getElementById("managedBusinessName").textContent =
            queue.business?.name || currentBusiness?.name || "Manage queue";

        document.getElementById("queueStatus").innerHTML =
            `Queue status: ${statusMarkup(queue.status)}`;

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
            container.innerHTML = "<p class='muted'>No customers in the queue.</p>";
            return;
        }

        container.innerHTML = tickets.map(ticket => {
            const customerName =
                ticket.customer?.name ||
                ticket.customerName ||
                "Customer";

            const serviceName = ticket.service?.name || "General queue";

            return `
                <div class="queue-row">
                    <div>
                        <strong>Token #${escapeHTML(ticket.tokenNumber)}</strong>
                        <p>${escapeHTML(customerName)}</p>
                        <p>Service: ${escapeHTML(serviceName)}</p>
                        <p>Status: ${escapeHTML(ticket.status)}</p>
                        <p>Entry: ${escapeHTML(ticket.entryMode || "-")}</p>
                    </div>

                    <div class="queue-actions">
                        ${ticket.status === "WAITING" ? `
                            <button data-action="skip" data-id="${escapeHTML(ticket.id)}">Skip</button>
                        ` : ""}

                        ${["WAITING", "SERVING", "CALLED"].includes(ticket.status) ? `
                            <button data-action="complete" data-id="${escapeHTML(ticket.id)}">Complete</button>
                        ` : ""}
                    </div>
                </div>
            `;
        }).join("");

    } catch (error) {
        container.innerHTML = `<p>${escapeHTML(error.message)}</p>`;
    }
}

document.querySelectorAll("[data-queue-action]").forEach(button => {
    button.addEventListener("click", async () => {
        if (!currentBusinessId) {
            showToast("No business selected.");
            return;
        }

        const action = button.dataset.queueAction;

        if (!confirm(`Are you sure you want to ${action} the queue?`)) return;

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

document.getElementById("callNextButton")?.addEventListener(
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

document.getElementById("walkinForm")?.addEventListener(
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
                    customerName: String(formData.get("customerName") || "").trim()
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

document.getElementById("queueList")?.addEventListener(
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

document.getElementById("refreshQueue")?.addEventListener(
    "click",
    loadQueue
);

// ========================================
// OWNER SERVICE MANAGEMENT
// ========================================

function renderOwnerServices(services = []) {
    const container = document.getElementById("ownerServices");

    if (!container) return;

    if (!services.length) {
        container.innerHTML = "<p class='muted'>No services added yet.</p>";
        return;
    }

    container.innerHTML = services.map(service => `
        <article class="service-item">
            <div>
                <strong>${escapeHTML(service.name)}</strong>
                <p>${formatMoney(service.price)} · ${escapeHTML(service.durationMinutes)} minutes</p>
                <p>${escapeHTML(service.description || "")}</p>
                <p>${service.isActive === false ? "Inactive" : "Active"}</p>
            </div>

            <div class="service-item-actions">
                <button
                    type="button"
                    data-service-edit="${escapeHTML(service.id)}"
                >
                    Edit
                </button>

                <button
                    type="button"
                    data-service-toggle="${escapeHTML(service.id)}"
                    data-active="${service.isActive === false ? "false" : "true"}"
                >
                    ${service.isActive === false ? "Activate" : "Deactivate"}
                </button>
            </div>
        </article>
    `).join("");
}

function resetServiceForm() {
    const form = document.getElementById("serviceForm");

    form?.reset();

    if (form?.elements.serviceId) {
        form.elements.serviceId.value = "";
    }

    document.getElementById("saveServiceButton").textContent = "Add service";
    document.getElementById("cancelServiceEdit").classList.add("hidden");
    showMessage("serviceMessage", "");
}

document.getElementById("serviceForm")?.addEventListener(
    "submit",
    async event => {
        event.preventDefault();

        if (!currentBusinessId) {
            showToast("Select a business first.");
            return;
        }

        const form = event.target;
        const formData = new FormData(form);
        const serviceId = String(formData.get("serviceId") || "").trim();

        const body = {
            name: String(formData.get("name") || "").trim(),
            price: Number(formData.get("price")),
            durationMinutes: Number(formData.get("durationMinutes")),
            description: String(formData.get("description") || "").trim()
        };

        if (
            !body.name ||
            !Number.isFinite(body.price) ||
            body.price < 0 ||
            !Number.isInteger(body.durationMinutes) ||
            body.durationMinutes <= 0
        ) {
            showMessage("serviceMessage", "Enter a valid name, price and duration.");
            return;
        }

        try {
            showMessage("serviceMessage", "Saving service...", true);

            if (serviceId) {
                await patch(
                    `/businesses/${encodeURIComponent(currentBusinessId)}/services/${encodeURIComponent(serviceId)}`,
                    body
                );

                showToast("Service updated successfully.");
            } else {
                await post(
                    `/businesses/${encodeURIComponent(currentBusinessId)}/services`,
                    body
                );

                showToast("Service added successfully.");
            }

            resetServiceForm();
            await loadOwnerBusinessDetails();

        } catch (error) {
            showMessage("serviceMessage", error.message);
        }
    }
);

document.getElementById("ownerServices")?.addEventListener(
    "click",
    async event => {
        const editButton = event.target.closest("[data-service-edit]");
        const toggleButton = event.target.closest("[data-service-toggle]");

        if (editButton) {
            const service = (currentBusiness?.services || []).find(
                item => item.id === editButton.dataset.serviceEdit
            );

            if (!service) {
                showToast("Service details not found. Refresh and try again.");
                return;
            }

            const form = document.getElementById("serviceForm");

            form.elements.serviceId.value = service.id;
            form.elements.name.value = service.name || "";
            form.elements.price.value = service.price ?? "";
            form.elements.durationMinutes.value = service.durationMinutes ?? "";
            form.elements.description.value = service.description || "";

            document.getElementById("saveServiceButton").textContent = "Update service";
            document.getElementById("cancelServiceEdit").classList.remove("hidden");

            form.scrollIntoView({ behavior: "smooth", block: "center" });
            return;
        }

        if (toggleButton) {
            const serviceId = toggleButton.dataset.serviceToggle;
            const isActive = toggleButton.dataset.active === "true";

            try {
                if (isActive) {
                    await deleteRequest(
                        `/businesses/${encodeURIComponent(currentBusinessId)}/services/${encodeURIComponent(serviceId)}`
                    );
                } else {
                    await patch(
                        `/businesses/${encodeURIComponent(currentBusinessId)}/services/${encodeURIComponent(serviceId)}`,
                        { isActive: true }
                    );
                }

                showToast(isActive ? "Service deactivated." : "Service activated.");
                await loadOwnerBusinessDetails();

            } catch (error) {
                showToast(error.message);
            }
        }
    }
);

document.getElementById("cancelServiceEdit")?.addEventListener(
    "click",
    resetServiceForm
);

// ========================================
// OWNER BUSINESS HOURS
// ========================================

function renderBusinessHours(existingHours = []) {
    const container = document.getElementById("businessHoursEditor");

    if (!container) return;

    container.innerHTML = DAYS.map(day => {
        const entry = existingHours.find(item => item.dayOfWeek === day);

        const isClosed = entry?.isClosed ?? false;
        const openTime = entry?.openTime || "09:00";
        const closeTime = entry?.closeTime || "18:00";

        return `
            <div class="hours-row" data-day="${day}">
                <strong>${day.charAt(0) + day.slice(1).toLowerCase()}</strong>

                <input
                    type="time"
                    data-open-time
                    value="${escapeHTML(openTime)}"
                    ${isClosed ? "disabled" : ""}
                >

                <input
                    type="time"
                    data-close-time
                    value="${escapeHTML(closeTime)}"
                    ${isClosed ? "disabled" : ""}
                >

                <label>
                    <input
                        type="checkbox"
                        data-closed
                        ${isClosed ? "checked" : ""}
                    >
                    Closed
                </label>
            </div>
        `;
    }).join("");
}

document.getElementById("businessHoursEditor")?.addEventListener(
    "change",
    event => {
        if (!event.target.matches("[data-closed]")) return;

        const row = event.target.closest(".hours-row");
        const closed = event.target.checked;

        row.querySelector("[data-open-time]").disabled = closed;
        row.querySelector("[data-close-time]").disabled = closed;
    }
);

document.getElementById("hoursForm")?.addEventListener(
    "submit",
    async event => {
        event.preventDefault();

        if (!currentBusinessId) return;

        const rows = [...document.querySelectorAll(".hours-row")];

        const businessHours = rows.map(row => {
            const isClosed = row.querySelector("[data-closed]").checked;

            return {
                dayOfWeek: row.dataset.day,
                openTime: row.querySelector("[data-open-time]").value,
                closeTime: row.querySelector("[data-close-time]").value,
                isClosed
            };
        });

        for (const day of businessHours) {
            if (
                !day.isClosed &&
                (!day.openTime || !day.closeTime || day.openTime >= day.closeTime)
            ) {
                showMessage(
                    "hoursMessage",
                    `Check the opening and closing times for ${day.day.toLowerCase()}.`
                );
                return;
            }
        }

        try {
            showMessage("hoursMessage", "Saving operating hours...", true);

            await patch(
                `/businesses/${encodeURIComponent(currentBusinessId)}`,
                { businessHours }
            );

            showMessage("hoursMessage", "Operating hours saved successfully.", true);
            showToast("Business hours updated.");

            await loadOwnerBusinessDetails();

        } catch (error) {
            showMessage("hoursMessage", error.message);
        }
    }
);

// ========================================
// SOCKET.IO
// ========================================

function initializeSocket() {
    if (typeof io === "undefined") {
        console.warn("Socket.IO client was not loaded.");
        return;
    }

    if (socket) return;

    socket = io(SOCKET_URL, {
        transports: ["websocket", "polling"]
    });

    socket.on("connect", () => {
        console.log("Connected to NoLine live updates.");

        joinSocketBusinessRoom();

        if (
            document.getElementById("customerDashboardPage")
                ?.classList.contains("active")
        ) {
            loadMyTickets();
        }
    });

    socket.on("connect_error", error => {
        console.warn("Socket connection error:", error.message);
    });

    socket.on("queue-updated", () => {
        if (
            document.getElementById("manageQueuePage")
                ?.classList.contains("active")
        ) {
            loadQueue();
        }

        if (
            document.getElementById("customerDashboardPage")
                ?.classList.contains("active")
        ) {
            loadMyTickets();
        }

        if (
            document.getElementById("businessDetailsPage")
                ?.classList.contains("active") &&
            currentDetailBusinessId
        ) {
            openBusinessDetails(currentDetailBusinessId);
        }
    });
}

function joinSocketBusinessRoom() {
    if (!socket || !socket.connected) return;

    if (currentBusinessId) {
        socket.emit("join-business-room", currentBusinessId);
    }
}

// ========================================
// INITIALIZATION
// ========================================

document.addEventListener("DOMContentLoaded", () => {
    updateNavigation();
    initializeSocket();

    const user = getUser();

    if (!getToken() || !user) {
        showPage("home");
        return;
    }

    if (user.role === "BUSINESS_OWNER") {
        showPage("owner-dashboard");
    } else if (user.role === "CUSTOMER") {
        showPage("customer-dashboard");
    } else {
        showPage("home");
    }
});
