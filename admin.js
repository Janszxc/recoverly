// Recoverly Private Admin
// Supabase client configuration
const SUPABASE_URL = "https://rzevlbadjseywfaadsye.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_FVKKywbBOro_2cjr30IGHg_acMoGcf5";

let db = null;
let currentUser = null;

const $ = (id) => document.getElementById(id);

const configured =
  SUPABASE_URL.startsWith("https://") &&
  !SUPABASE_URL.includes("PASTE_") &&
  !SUPABASE_ANON_KEY.includes("PASTE_");

function message(id, text, good = false) {
  const el = $(id);
  el.textContent = text;
  el.style.color = good ? "#71dfb1" : "#ffaaa0";
}

function toast(text) {
  const el = $("toast");
  el.textContent = text;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2600);
}

function showLogin() {
  $("loginView").classList.remove("hidden");
  $("dashboardView").classList.add("hidden");
}

function showDashboard() {
  $("loginView").classList.add("hidden");
  $("dashboardView").classList.remove("hidden");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
}

async function requireAdmin() {
  const { data: { user }, error } = await db.auth.getUser();

  if (error || !user) {
    currentUser = null;
    showLogin();
    return false;
  }

  const { data, error: roleError } =
    await db.rpc("is_recoverly_admin");

  if (roleError || data !== true) {
    await db.auth.signOut();
    message(
      "loginMessage",
      "This account is not authorized as a Recoverly admin."
    );
    showLogin();
    return false;
  }

  currentUser = user;
  $("connection").textContent = "Authenticated admin";
  showDashboard();

  await loadCases();
  return true;
}

async function loadCases() {
  $("casesList").innerHTML =
    '<p class="muted">Loading cases…</p>';

  const { data, error } = await db
    .from("recovery_cases")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    $("casesList").textContent =
      "Could not load cases: " + error.message;
    return;
  }

  const cases = data || [];

  $("totalCount").textContent = cases.length;

  $("progressCount").textContent =
    cases.filter(x => x.status === "In Progress").length;

  $("resolvedCount").textContent =
    cases.filter(x => x.status === "Resolved").length;

  $("pendingCount").textContent =
    cases.filter(x =>
      ["Unpaid", "Partially Paid"].includes(x.payment_status)
    ).length;

  if (!cases.length) {
    $("casesList").innerHTML =
      '<p class="muted">No cases yet. Add your first case using the form.</p>';
    return;
  }

  $("casesList").innerHTML = cases.map(c => `
    <article class="case" data-id="${escapeHtml(c.id)}">
      <div class="case-head">
        <div>
          <div class="case-title">
            ${escapeHtml(c.client_label)} · ${escapeHtml(c.platform)}
          </div>
          <div class="case-meta">
            ${escapeHtml(c.issue_type)} ·
            ${new Date(c.created_at).toLocaleString()}
          </div>
        </div>
        <strong>₱${Number(c.service_fee).toFixed(2)}</strong>
      </div>

      <div class="pills">
        <span class="pill">${escapeHtml(c.status)}</span>
        <span class="pill">${escapeHtml(c.payment_status)}</span>
      </div>

      ${c.notes
        ? `<p class="case-meta">${escapeHtml(c.notes)}</p>`
        : ""}

      <div class="case-controls">
        <select class="status-select" aria-label="Case status">
          ${[
            "Pending",
            "In Progress",
            "Waiting for Client",
            "Resolved",
            "Unable to Recover"
          ].map(s => `
            <option ${c.status === s ? "selected" : ""}>${s}</option>
          `).join("")}
        </select>

        <select class="payment-select" aria-label="Payment status">
          ${[
            "Unpaid",
            "Partially Paid",
            "Paid",
            "Refunded"
          ].map(s => `
            <option ${c.payment_status === s ? "selected" : ""}>${s}</option>
          `).join("")}
        </select>

        <button type="button" class="update-case">
          Update
        </button>
      </div>
    </article>
  `).join("");

  document.querySelectorAll(".update-case").forEach(btn => {
    btn.addEventListener("click", async () => {
      const card = btn.closest(".case");
      const id = card.dataset.id;

      const status =
        card.querySelector(".status-select").value;

      const payment_status =
        card.querySelector(".payment-select").value;

      btn.disabled = true;

      const { error } = await db
        .from("recovery_cases")
        .update({ status, payment_status })
        .eq("id", id);

      btn.disabled = false;

      if (error) {
        toast("Update failed: " + error.message);
      } else {
        toast("Case updated.");
        await loadCases();
      }
    });
  });
}

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!db) return;

  message("loginMessage", "Signing in…", true);

  const { error } = await db.auth.signInWithPassword({
    email: $("email").value.trim(),
    password: $("password").value
  });

  if (error) {
    message("loginMessage", error.message);
    return;
  }

  $("password").value = "";

  const ok = await requireAdmin();

  if (ok) {
    message("loginMessage", "");
  }
});

$("logoutBtn").addEventListener("click", async () => {
  await db.auth.signOut();

  currentUser = null;
  $("connection").textContent = "Signed out";

  showLogin();
  toast("You have signed out.");
});

$("refreshBtn").addEventListener("click", loadCases);

$("caseForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser) return;

  const record = {
    client_label: $("clientLabel").value.trim(),
    platform: $("platform").value,
    issue_type: $("issue").value,
    status: $("status").value,
    service_fee: Number($("fee").value),
    payment_status: $("payment").value,
    notes: $("notes").value.trim()
  };

  if (
    !record.client_label ||
    !Number.isFinite(record.service_fee) ||
    record.service_fee < 0
  ) {
    message(
      "caseMessage",
      "Check the client reference and service fee."
    );
    return;
  }

  const { error } = await db
    .from("recovery_cases")
    .insert(record);

  if (error) {
    message(
      "caseMessage",
      "Could not save: " + error.message
    );
    return;
  }

  $("caseForm").reset();
  $("fee").value = "0";

  message(
    "caseMessage",
    "Case saved successfully.",
    true
  );

  await loadCases();
});

(async function init() {
  if (!configured || !window.supabase) {
    $("setupNotice").classList.remove("hidden");
    $("connection").textContent = "Setup required";
    return;
  }

  db = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    }
  );

  $("connection").textContent = "Connecting…";

  await requireAdmin();

  db.auth.onAuthStateChange((_event, session) => {
    if (!session) {
      currentUser = null;
      showLogin();
      $("connection").textContent = "Signed out";
    }
  });
})();
