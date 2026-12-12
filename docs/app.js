"use strict";

const byId = (id) => document.getElementById(id);
const safe = (text) => String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const filters = [
  { name: "All tickets", match: () => true },
  { name: "Needs approval", match: (item) => item.review_required && reviewFor(item.ticket.id).decision !== "approved" },
  { name: "SLA risk", match: (item) => item.sla_status !== "on track" },
];
const storageKey = "support-relay-review-v2";
const localReviews = {};
try {
  const cached = JSON.parse(localStorage.getItem(storageKey) || "{}");
  const legacy = JSON.parse(localStorage.getItem("support-relay-decisions-v1") || "{}");
  for (const [id, decision] of Object.entries(legacy)) {
    if (["approved", "returned"].includes(decision)) localReviews[id] = { ...emptyReview(), decision };
  }
  for (const [id, review] of Object.entries(cached)) {
    if (review && Array.isArray(review.events) && Number.isInteger(review.revision)) localReviews[id] = review;
  }
} catch {}
let cases = [];
let selected = "SR-104";
let activeFilter = 0;
let openAIReady = false;
let serverLedger = false;
let serverReviews = {};
const saving = new Set();
const actionLabels = { approve: "Approved", return: "Returned", reopen: "Reopened", replace_draft: "Draft regenerated" };

function emptyReview() {
  return { revision: 0, draft_revision: 1, decision: "pending", draft: null, events: [] };
}

function reviewFor(id) {
  return (serverLedger ? serverReviews[id] : localReviews[id]) || emptyReview();
}

function reviewUrl(id) {
  return "/api/tickets/" + encodeURIComponent(id) + "/review";
}

async function requestJson(url, options) {
  const response = await fetch(url, options);
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(typeof result.detail === "string" ? result.detail : "Review request failed.");
    error.status = response.status;
    throw error;
  }
  return result;
}

function saveLocal(id, action, reason) {
  const last = reviewFor(id);
  const decision = { approve: "approved", return: "returned", reopen: "pending" }[action];
  const revision = last.revision + 1;
  localReviews[id] = {
    ...last, revision, decision,
    events: [{ action, revision, reason, draft_revision: last.draft_revision, at: new Date().toISOString() },
      ...last.events].slice(0, 12),
  };
  try { localStorage.setItem(storageKey, JSON.stringify(localReviews)); } catch {}
}

function tone(caseData) {
  if (caseData.sla_status === "breached") return "risk";
  return caseData.sla_status === "at risk" ? "warn" : "";
}

function initials(company) {
  return company.split(/\s+/).filter((part) => /[a-z]/i.test(part)).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

function renderMetrics() {
  const metrics = [
    ["In queue", cases.length, ""],
    ["Needs approval", cases.filter(filters[1].match).length, "warn"],
    ["SLA at risk or breached", cases.filter(filters[2].match).length, "risk"],
  ];
  byId("metrics").innerHTML = metrics.map(([label, value, style]) =>
    '<article class="metric ' + style + '"><div><small>' + label + '</small><strong>' + value +
    '</strong></div><i aria-hidden="true"></i></article>').join("");
}

function renderQueue() {
  const visible = cases.filter(filters[activeFilter].match);
  byId("visible-count").textContent = visible.length + " of " + cases.length;
  byId("filters").innerHTML = filters.map((item, index) =>
    '<button class="filter" data-filter="' + index + '" aria-pressed="' + (index === activeFilter) + '">' +
    item.name + '</button>').join("");
  byId("tickets").innerHTML = visible.length ? visible.map((item) => {
    const ticket = item.ticket;
    return '<li><button class="ticket" data-id="' + safe(ticket.id) + '" aria-pressed="' + (ticket.id === selected) +
      '"><span class="initials" aria-hidden="true">' + safe(initials(ticket.company)) + '</span><span><strong>' +
      safe(ticket.subject) + '</strong><small>' + safe(ticket.company) + ' · ' + safe(item.specialist) +
      '</small></span><span class="queue-tag ' + tone(item) + '">' + safe(item.priority) + '</span></button></li>';
  }).join("") : '<li class="empty">No matching tickets.</li>';
}

function renderCase() {
  const current = cases.find((item) => item.ticket.id === selected);
  if (!current) {
    byId("case").innerHTML = '<p class="empty">Choose a ticket to review.</p>';
    return;
  }
  const t = current.ticket;
  const e = current.evidence;
  const review = reviewFor(t.id);
  const decision = review.decision;
  const draft = review.draft;
  const active = decision === "pending";
  const disabled = saving.has(t.id) ? " disabled" : "";
  const trace = current.trace.map((step) => '<li><strong>' + safe(step.step) + '</strong><span>' +
    safe(step.detail) + '</span></li>').join("");
  byId("case").innerHTML =
    '<div class="case-meta"><span class="case-id">' + safe(t.id) + '</span><span>' + safe(t.company) +
    ' · ' + safe(t.plan) + ' · ' + safe(t.channel) + '</span><span class="badge ' + tone(current) + '">' +
    safe(current.priority + " · " + current.sla_status) + '</span></div>' +
    '<h2 class="case-title">' + safe(t.subject) + '</h2><p class="message">' + safe(t.body) + '</p>' +
    '<div class="detail-grid"><section class="inset"><h3>Policy evidence</h3><p class="policy-id">' +
    safe(e.id) + ' · ' + safe(e.title) + '</p><p>' + safe(e.summary) +
    '</p><p>' + t.waiting_minutes + ' min waiting / ' + current.sla_minutes + ' min SLA</p></section>' +
    '<section class="inset"><h3>Routing trace</h3><ol class="trace">' + trace + '</ol></section></div>' +
    '<section class="draft"><div class="draft-heading"><h3>' + (draft?.mode === "openai" ? 'OpenAI draft' : 'Customer reply draft') +
    '</h3><span class="badge">' + (decision === "approved" ? "Approved" : decision === "returned" ?
      "Returned for revision" : current.review_required ? "Human review" : "Ready to review") + '</span></div>' +
    '<p>' + safe(draft ? draft.body : current.reply) + '</p>' +
    (current.review_reason ? '<p class="review-reason">' + safe(current.review_reason) + '</p>' : "") +
    '<div class="actions"><button class="action" data-decision="' + (active ? "approve" : "reopen") +
    '"' + disabled + '>' + (active ? "Approve draft" : "Reopen review") + '</button>' +
    (active ? '<button class="action secondary" data-decision="return"' + disabled + '>Send back</button>' : "") +
    (openAIReady ? '<button class="action secondary" id="model-draft"' + disabled + '>Request OpenAI draft</button>' : "") +
    '</div></section>' + renderHistory(review);
}

function renderHistory(review) {
  const items = review.events.map((event) =>
    '<li><strong>' + safe(actionLabels[event.action]) + '</strong><span>Draft revision ' + event.draft_revision +
    ' · Event ' + event.revision + (event.reason ? ' · ' + safe(event.reason) : '') + '</span></li>').join("");
  return '<section class="review-history" aria-label="Review history"><div class="draft-heading"><h3>Review history</h3>' +
    '<span class="micro">' + (serverLedger ? "SQLite ledger" : "Browser demo") +
    ' · Draft revision ' + review.draft_revision + '</span></div>' +
    (items ? '<ol class="trace">' + items + '</ol>' : '<p class="micro">Approval, return, and reopen actions appear here.</p>') +
    '</section>';
}

function render() {
  renderMetrics();
  renderQueue();
  renderCase();
}

byId("filters").addEventListener("click", (event) => {
  const filter = event.target.closest("[data-filter]");
  if (!filter) return;
  activeFilter = Number(filter.dataset.filter);
  const visible = cases.filter(filters[activeFilter].match);
  if (!visible.some((item) => item.ticket.id === selected)) selected = visible[0]?.ticket.id || "";
  render();
});

byId("tickets").addEventListener("click", (event) => {
  const item = event.target.closest("[data-id]");
  if (!item) return;
  selected = item.dataset.id;
  renderQueue();
  renderCase();
  if (matchMedia("(max-width: 610px)").matches) byId("case").focus();
});

byId("case").addEventListener("click", async (event) => {
  const decision = event.target.closest("[data-decision]");
  const regenerate = event.target.id === "model-draft";
  if (!decision && !regenerate) return;
  const id = selected;
  if (saving.has(id)) return;
  const action = decision?.dataset.decision;
  const reason = action === "return" ? "Draft needs revision." : "";
  if (!serverLedger) {
    saveLocal(id, action, reason);
    byId("announce").textContent = "Review recorded for " + id + " in this browser.";
    render();
    return;
  }
  saving.add(id);
  renderCase();
  try {
    byId("announce").textContent = regenerate ? "Requesting a grounded draft for " + id + "…" : "Saving review…";
    const path = regenerate ? "/api/tickets/" + encodeURIComponent(id) + "/draft" : reviewUrl(id);
    const command = { request_id: crypto.randomUUID(), expected_revision: reviewFor(id).revision };
    const fields = regenerate ? { mode: "openai" } : { action, reason };
    const result = await requestJson(path, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...command, ...fields }),
    });
    serverReviews[id] = result.review;
    byId("announce").textContent = "Recorded event " + result.accepted_revision + " for " + id + ".";
  } catch (error) {
    if (error.status === 409) {
      try { serverReviews[id] = await requestJson(reviewUrl(id)); } catch {}
    }
    byId("announce").textContent = error.message;
  } finally {
    saving.delete(id);
    render();
  }
});

async function start() {
  try {
    const response = await fetch("./data.json");
    if (!response.ok) throw new Error("The demo queue could not be loaded.");
    const payload = await response.json();
    cases = payload.cases;
    byId("policy-label").textContent = "Policy v" + payload.policy_version;
    if (!location.hostname.endsWith(".github.io")) {
      try {
        const config = await requestJson("/api/status", { signal: AbortSignal.timeout(2000) });
        if (config.review_ledger) {
          const queue = await requestJson("/api/queue", { signal: AbortSignal.timeout(3000) });
          serverReviews = queue.reviews;
          serverLedger = true;
          openAIReady = config.openai_ready;
          byId("environment").textContent = openAIReady ? "OpenAI connected" : "Local review ledger";
        }
      } catch {
        byId("announce").textContent = "The server ledger is unavailable. Reviews will stay in this browser.";
      }
    }
    byId("workspace").setAttribute("aria-busy", "false");
    render();
  } catch (error) {
    if (!cases.length) byId("case").textContent = error.message;
  }
}
start();
