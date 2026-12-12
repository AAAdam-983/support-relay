"use strict";

const byId = (id) => document.getElementById(id);
const safe = (text) => String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const filters = [
  { name: "All tickets", match: () => true },
  { name: "Needs approval", match: (item) => item.review_required && decisions[item.ticket.id] !== "approved" },
  { name: "SLA risk", match: (item) => item.sla_status !== "on track" },
];
const storageKey = "support-relay-decisions-v1";
let decisions = {};
try {
  const cached = JSON.parse(localStorage.getItem(storageKey) || "{}");
  if (cached && typeof cached === "object" && !Array.isArray(cached)) decisions = cached;
} catch {}
let cases = [];
let selected = "SR-104";
let activeFilter = 0;
let openAIReady = false;
const liveDrafts = {};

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
  const decision = decisions[t.id];
  const draft = liveDrafts[t.id];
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
    '<section class="draft"><div class="draft-heading"><h3>' + (draft ? 'OpenAI draft' : 'Customer reply draft') +
    '</h3><span class="badge">' + (decision === "approved" ? "Approved locally" : decision === "returned" ?
      "Sent back locally" : current.review_required ? "Human review" : "Ready to review") + '</span></div>' +
    '<p>' + safe(draft ? draft.body : current.reply) + '</p>' +
    (current.review_reason ? '<p class="review-reason">' + safe(current.review_reason) + '</p>' : "") +
    '<div class="actions"><button class="action" data-decision="' + (decision === "approved" ? "reset" : "approved") +
    '">' + (decision === "approved" ? "Reset review" : "Approve draft") + '</button>' +
    '<button class="action secondary" data-decision="returned">Send back</button>' +
    (openAIReady ? '<button class="action secondary" id="model-draft">Request OpenAI draft</button>' : "") +
    '</div></section>';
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
  if (decision) {
    if (decision.dataset.decision === "reset") delete decisions[selected];
    else decisions[selected] = decision.dataset.decision;
    try { localStorage.setItem(storageKey, JSON.stringify(decisions)); } catch {}
    byId("announce").textContent = "Review updated for " + selected + ". This workspace does not send replies.";
    render();
    return;
  }
  if (event.target.id !== "model-draft") return;
  const id = selected;
  event.target.disabled = true;
  byId("announce").textContent = "Requesting a grounded draft for " + id + "…";
  try {
    const response = await fetch("/api/tickets/" + encodeURIComponent(id) + "/draft", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "openai" }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || "Draft request failed.");
    liveDrafts[id] = result.draft;
    delete decisions[id];
    try { localStorage.setItem(storageKey, JSON.stringify(decisions)); } catch {}
    byId("announce").textContent = "OpenAI draft received for " + id + ".";
  } catch (error) {
    byId("announce").textContent = error.message;
  }
  render();
});

async function start() {
  try {
    const response = await fetch("./data.json");
    if (!response.ok) throw new Error("The demo queue could not be loaded.");
    const payload = await response.json();
    cases = payload.cases;
    byId("policy-label").textContent = "Policy v" + payload.policy_version;
    byId("workspace").setAttribute("aria-busy", "false");
    render();
    if (location.hostname.endsWith(".github.io")) return;
    const status = await fetch("/api/status");
    if (status.ok) {
      openAIReady = (await status.json()).openai_ready;
      if (openAIReady) byId("environment").textContent = "OpenAI connected";
      renderCase();
    }
  } catch (error) {
    if (!cases.length) byId("case").textContent = error.message;
  }
}
start();
