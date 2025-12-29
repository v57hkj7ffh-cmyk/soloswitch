/* Solo Bill static demo router + state */
const STORAGE_KEY = "solobill_demo_state_v1";

function money(n){
  const v = Number(n || 0);
  return v.toLocaleString(undefined, { style:"currency", currency:"AUD", minimumFractionDigits:2, maximumFractionDigits:2 });
}

function loadSeed(){
  return fetch("./seed.json").then(r => r.json());
}


const CONFIG = (typeof window !== "undefined" && window.SOLO_CONFIG) ? window.SOLO_CONFIG : { apiBase:"", liveOffers:false };

function getApiBase(){
  const b = (CONFIG && CONFIG.apiBase) ? String(CONFIG.apiBase).trim() : "";
  return b.replace(/\/+$/,"");
}

function isLiveEnabled(){
  return !!(CONFIG && CONFIG.liveOffers && getApiBase());
}

async function runLiveInternetSearch(){
  const apiBase = getApiBase();
  const postcode = (STATE && STATE.postcode) ? STATE.postcode : "3013";

  // Try to infer speed tier from any internet bill plan, fall back to 500/50
  const internetBill = (STATE.bills || []).find(b => String(b.group||"").toLowerCase().includes("household") && String(b.name||"").toLowerCase().includes("internet"));
  const planText = internetBill ? (internetBill.plan || "") : "";
  let speed = "500_50";
  const m = String(planText).match(/(\d{2,4})\s*\/\s*(\d{1,3})/);
  if(m){ speed = `${m[1]}_${m[2]}`; }

  const url = `${apiBase}/offers/search?category=internet&postcode=${encodeURIComponent(postcode)}&speed=${encodeURIComponent(speed)}`;
  const res = await fetch(url, { headers: { "Accept": "application/json" } });
  if(!res.ok){
    const t = await res.text().catch(()=> "");
    throw new Error(`Offer search failed (${res.status}). ${t}`);
  }
  const data = await res.json();

  // Replace Internet offers with live results
  const incoming = Array.isArray(data.offers) ? data.offers : [];
  STATE.offers = (STATE.offers || []).filter(o => String(o.category||"").toLowerCase() !== "internet").concat(
    incoming.map(o => ({
      category: "Internet",
      provider: o.provider,
      plan: o.plan,
      monthly: Number(o.monthly),
      rating: (o.rating === null || o.rating === undefined) ? null : Number(o.rating),
      sourceUrl: o.sourceUrl || o.source_url || ""
    }))
  );

  saveState(STATE);
  renderSwitch();

  const msg = `Live search complete: ${incoming.length} plans (Internet)`;
  toast(msg);
}

function toast(message){
  const el = document.getElementById("toast");
  if(!el) return alert(message);
  el.textContent = message;
  el.classList.add("show");
  setTimeout(()=> el.classList.remove("show"), 2600);
}

function loadState(){
  try{
    const raw = localStorage.getItem(STORAGE_KEY);
    if(!raw) return null;
    return JSON.parse(raw);
  }catch(e){ return null; }
}

function saveState(state){
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function ensureState(seed){
  let state = loadState();
  if(!state){
    state = {
      postcode: seed.postcode,
      currency: seed.currency,
      bills: seed.bills.map((b, i) => ({ id: String(i+1), ...b, muted:false, basis:"monthly_avg", advancedOpen:false })),
      offers: seed.offers,
      notifications: [
        {
          id:"n1",
          title:"Daily roundup",
          unread:true,
          ts: new Date().toISOString(),
          items:[
            { type:"saving", text:"Internet: potential saving of $4.00/mo (Low confidence: demo data)" },
            { type:"renewal", text:"No renewals due in the next 14 days" },
          ]
        }
      ],
      settings:{
        pushEnabled:true,
        realtimeEnabled:false,
        perBillMute:true,
        tourSeen:false
      }
    };
    saveState(state);
  }
  return state;
}

function groupBills(bills){
  const groups = {};
  for(const b of bills){
    if(b.status === "Cancelled") continue;
    groups[b.group] ||= [];
    groups[b.group].push(b);
  }
  return groups;
}

function monthlyTotal(bills){
  return bills.filter(b => b.status !== "Cancelled").reduce((acc, b) => acc + Number(b.monthly || 0), 0);
}

function computeSavings(state){
  // compare offer monthly vs current matching bill name/category
  // demo: match by category in offer.category to bill.name
  const byName = new Map(state.bills.map(b => [b.name, b]));
  let total = 0;
  let confidence = "Low";
  for(const o of state.offers){
    const bill = byName.get(o.category);
    if(!bill) continue;
    const saving = Math.max(0, Number(bill.monthly) - Number(o.monthly));
    if(saving >= 5) total += saving;
  }
  // demo confidence: upgrade if postcode exists and at least 2 offers
  if(state.postcode && state.offers.length >= 2) confidence = "Medium";
  if(state.postcode && state.offers.length >= 4) confidence = "High";
  return { total, confidence };
}

/* UI rendering */
const main = document.getElementById("main");
const regionPill = document.getElementById("regionPill");
const demoResetBtn = document.getElementById("demoResetBtn");
const modalBackdrop = document.getElementById("modalBackdrop");
const modalBody = document.getElementById("modalBody");
const modalClose = document.getElementById("modalClose");
const modalCancel = document.getElementById("modalCancel");
const modalSave = document.getElementById("modalSave");
const modalSub = document.getElementById("modalSub");

let STATE = null;
let MODAL = { open:false, billId:null };

function setActiveNav(route){
  document.querySelectorAll(".nav-item").forEach(a => {
    if(a.dataset.route === route) a.classList.add("active");
    else a.classList.remove("active");
  });
}

function pageLayout(title, subtitle){
  return `
    <div>
      <div class="h1">${title}</div>
      <div class="sub">${subtitle}</div>
    </div>
  `;
}

function renderDashboard(){
  const total = monthlyTotal(STATE.bills);
  const savings = computeSavings(STATE);
  const groups = groupBills(STATE.bills);

  let breakdown = "";
  for(const [g, items] of Object.entries(groups)){
    const sum = items.reduce((a,b) => a + Number(b.monthly||0), 0);
    breakdown += `
      <div class="group-title">
        <div class="h2">${g}</div>
        <div class="group-total">${money(sum)} / mo</div>
      </div>
      <div class="card" style="padding:0;">
        <table class="table">
          <thead>
            <tr>
              <th>Bill</th>
              <th>Provider</th>
              <th>Plan</th>
              <th style="text-align:right;">Monthly (equiv)</th>
              <th style="text-align:right;">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${items.map(b => `
              <tr>
                <td>
                  <div style="font-weight:650;">${b.name}</div>
                  <div class="muted">${b.status}${b.muted ? " · Alerts muted" : ""}</div>
                  ${b.advancedOpen ? `<div class="muted">Basis: Monthly avg · Payment: Existing</div>` : ``}
                </td>
                <td>${b.provider || "<span class='muted'>—</span>"}</td>
                <td>${b.plan || "<span class='muted'>—</span>"}</td>
                <td style="text-align:right;">${money(b.monthly)}</td>
                <td style="text-align:right;">
                  <div class="row-actions">
                    <button class="btn ghost" data-action="toggle-advanced" data-id="${b.id}">${b.advancedOpen ? "Hide" : "Advanced"}</button>
                    <button class="btn ghost" data-action="mute" data-id="${b.id}">${b.muted ? "Unmute" : "Mute"}</button>
                    <button class="btn" data-action="edit" data-id="${b.id}">Edit</button>
                  </div>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  main.innerHTML = `
    ${pageLayout("Dashboard", "Your fixed expenses, normalised to monthly totals.")}
    <div class="grid">
      <div class="card" style="grid-column: span 6;">
        <div class="card-head">
          <div class="kpi">
            <div class="kpi-value">${money(total)}</div>
            <div class="kpi-label">Total fixed monthly cost</div>
            <div class="kpi-sub">Includes paused bills. Excludes cancelled.</div>
          </div>
        </div>
      </div>

      <div class="card" style="grid-column: span 6;">
        <div class="card-head">
          <div class="kpi">
            <div class="kpi-value">${money(savings.total)}</div>
            <div class="kpi-label">Switchable savings available</div>
            <div class="kpi-sub">Best available from our tracked providers (demo data).</div>
          </div>
          <div class="badge ${savings.confidence.toLowerCase()}"><span class="dot"></span>${savings.confidence} confidence</div>
        </div>
        <div class="notice">
          <div>Potential savings are based on postcode and quick inputs. Verify final pricing on the provider site before switching.</div>
        </div>
      </div>
    </div>

    <div style="margin-top:16px;">
      <div class="notice">
        <div><strong>What changed</strong><br>Demo mode: no changes detected yet.</div>
      </div>
    </div>

    <div style="margin-top:10px;">${breakdown}</div>
  `;

  bindDashboardActions();
}

function renderSwitch(){
  const savings = computeSavings(STATE);
  const trackedCounts = {
    Power:10, Gas:10, Internet:10, Mobile:10, Insurance:10, Finance:10
  };

  main.innerHTML = `
    ${pageLayout("Solo Switch", "Browse deals and track savings. Default notifications are a daily roundup at 8:00am.")}
    <div class="notice" style="margin-bottom:14px;">
      <div>
        <strong>Disclaimer</strong><br>
        Potential savings are based on inputs and publicly available pricing. Prices and availability can change. Verify final pricing on the provider site before switching.
      </div>
    </div>

    <div class="grid">
      <div class="card" style="grid-column: span 6;">
        <div class="card-head">
          <div class="kpi">
            <div class="kpi-value">${money(savings.total)}</div>
            <div class="kpi-label">Potential savings (monthly)</div>
            <div class="kpi-sub">From tracked providers only.</div>
          </div>
          <button class="btn" id="runSearchBtn">${isLiveEnabled() ? "Run search (live Internet)" : "Run search (demo)"}</button>
        </div>
        <div class="muted">Tracked providers: Power ${trackedCounts.Power}, Gas ${trackedCounts.Gas}, Internet ${trackedCounts.Internet}, Mobile ${trackedCounts.Mobile}, Insurance ${trackedCounts.Insurance}, Finance ${trackedCounts.Finance}</div>
      </div>

      <div class="card" style="grid-column: span 6;">
        <div class="card-head">
          <div class="kpi">
            <div class="kpi-value">3013</div>
            <div class="kpi-label">Postcode</div>
            <div class="kpi-sub">Used for offer searches.</div>
          </div>
          <span class="tag good">Daily monitoring</span>
        </div>
        <div class="muted">Offers expire after 3 days in MVP. Agent artifacts retained for 7 days.</div>
      </div>
    </div>

    <div class="card" style="margin-top:14px;">
      <div class="card-head">
        <div>
          <div class="h2">Offers ${isLiveEnabled() ? '<span class="tag good">LIVE</span>' : '<span class="tag warn">DEMO</span>'}</div>
          <div class="muted">Soft rating filter: show &lt; 4.0 as “Not recommended”.</div>
        </div>
      </div>
      <table class="table">
        <thead>
          <tr>
            <th>Bill</th>
            <th>Provider</th>
            <th>Plan</th>
            <th>Rating</th>
            <th style="text-align:right;">Monthly</th>
            <th style="text-align:right;">Saving</th>
            <th style="text-align:right;">Action</th>
          </tr>
        </thead>
        <tbody>
          ${STATE.offers.map((o, idx) => {
            const bill = STATE.bills.find(b => b.name === o.category);
            const saving = bill ? Math.max(0, Number(bill.monthly) - Number(o.monthly)) : 0;
            const hasRating = (typeof o.rating === "number") && !Number.isNaN(o.rating);
            const recTag = (hasRating && o.rating < 4) ? `<span class="tag bad">Not recommended</span>` : `<span class="tag good">Recommended</span>`;
            return `
              <tr>
                <td><div style="font-weight:650;">${o.category}</div></td>
                <td>${o.provider}</td>
                <td>${o.plan}</td>
                <td>${recTag} <span class="muted"> ${hasRating ? o.rating.toFixed(1) : "n/a"} / 5</span></td>
                <td style="text-align:right;">${money(o.monthly)}</td>
                <td style="text-align:right;">${money(saving)}</td>
                <td style="text-align:right;">
                  <button class="btn ghost" data-action="redirect" data-idx="${idx}">View & redirect</button>
                </td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;

  document.getElementById("runSearchBtn").addEventListener("click", async () => {
    try{
      if(isLiveEnabled()){
        await runLiveInternetSearch();
        return;
      }
      // demo fallback
      STATE.offers.unshift({ category:"Internet", provider:"TPG", plan:"NBN 500/50", monthly:60.90, rating:4.0 });
      saveState(STATE);
      renderSwitch();
    }catch(err){
      console.error(err);
      alert(String(err && err.message ? err.message : err));
    }
  });

  main.querySelectorAll("[data-action='redirect']").forEach(btn => {
    btn.addEventListener("click", (e) => {
      const idx = Number(e.currentTarget.dataset.idx);
      const offer = STATE.offers[idx];
      // demo redirect behaviour
      alert(`Redirect via Solo (demo):\n\n${offer.provider} – ${offer.plan}\n\nIn the real app this would log attribution, then forward to the provider site.`);
    });
  });
}

function renderImport(){
  main.innerHTML = `
    ${pageLayout("Upload/Import", "Add bills manually, upload bills, forward bills, or import a bank CSV.")}
    <div class="grid">
      <div class="card" style="grid-column: span 6;">
        <div class="card-head">
          <div>
            <div class="h2">Manual add</div>
            <div class="muted">Create a bill and keep the total transparent.</div>
          </div>
          <button class="btn" id="addBillBtn">Add bill</button>
        </div>
        <div class="muted">Demo: adds a placeholder subscription.</div>
      </div>
      <div class="card" style="grid-column: span 6;">
        <div class="card-head">
          <div>
            <div class="h2">Forward bills</div>
            <div class="muted">Forward bills to a Solo email address.</div>
          </div>
        </div>
        <div class="notice">
          <div><strong>Forwarding address (demo)</strong><br>forward+random@mail.solobill.app<br><span class="muted">Only accepts forwards from your signed-in email in the real app.</span></div>
        </div>
      </div>
    </div>

    <div class="card" style="margin-top:14px;">
      <div class="card-head">
        <div>
          <div class="h2">Bank CSV import (demo)</div>
          <div class="muted">Client-side parsing, private transactions deleted. Review bill vs not-bill.</div>
        </div>
      </div>
      <div class="notice">
        <div>Demo mode: CSV import UI is stubbed. In the full app this screen will show detected recurring transactions and allow “Bill / Not a bill” classification.</div>
      </div>
    </div>
  `;
  document.getElementById("addBillBtn").addEventListener("click", () => {
    const id = String(Date.now());
    STATE.bills.push({ id, group:"Subscriptions", name:"New Subscription", monthly:12.00, provider:"", plan:"", status:"Active", muted:false, basis:"monthly_avg", advancedOpen:false });
    saveState(STATE);
    location.hash = "#/dashboard";
  });
}

function renderNotifications(){
  const list = STATE.notifications || [];
  main.innerHTML = `
    ${pageLayout("Notifications", "Inbox with unread state. Daily roundup is the default.")}
    <div class="card">
      <div class="card-head">
        <div>
          <div class="h2">Inbox</div>
          <div class="muted">${list.filter(n=>n.unread).length} unread</div>
        </div>
        <button class="btn ghost" id="markAllRead">Mark all read</button>
      </div>
      <table class="table">
        <thead>
          <tr>
            <th>Status</th>
            <th>Notification</th>
            <th>Time</th>
            <th style="text-align:right;">Action</th>
          </tr>
        </thead>
        <tbody>
          ${list.map(n => `
            <tr>
              <td>${n.unread ? `<span class="tag warn">Unread</span>` : `<span class="tag">Read</span>`}</td>
              <td>
                <div style="font-weight:650;">${n.title}</div>
                <div class="muted">${(n.items||[]).map(i=>i.text).join(" · ")}</div>
              </td>
              <td class="muted">${new Date(n.ts).toLocaleString()}</td>
              <td style="text-align:right;"><button class="btn ghost" data-action="toggleRead" data-id="${n.id}">${n.unread ? "Mark read" : "Mark unread"}</button></td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
  document.getElementById("markAllRead").addEventListener("click", () => {
    for(const n of STATE.notifications) n.unread = false;
    saveState(STATE);
    renderNotifications();
  });
  main.querySelectorAll("[data-action='toggleRead']").forEach(btn => {
    btn.addEventListener("click", (e) => {
      const id = e.currentTarget.dataset.id;
      const n = STATE.notifications.find(x => x.id === id);
      if(n){ n.unread = !n.unread; saveState(STATE); renderNotifications(); }
    });
  });
}

function renderSettings(){
  main.innerHTML = `
    ${pageLayout("Settings", "Notifications, roadmap, and account deletion controls.")}
    <div class="grid">
      <div class="card" style="grid-column: span 6;">
        <div class="card-head">
          <div>
            <div class="h2">Notifications</div>
            <div class="muted">Daily roundup at 8:00am by default.</div>
          </div>
        </div>
        <div style="display:grid; gap:10px;">
          <div class="split">
            <span class="tag ${STATE.settings.pushEnabled ? "good":"bad"}">Push ${STATE.settings.pushEnabled ? "On":"Off"}</span>
            <button class="btn ghost" id="togglePush">Toggle push</button>
          </div>
          <div class="split">
            <span class="tag ${STATE.settings.realtimeEnabled ? "warn":"good"}">Real-time ${STATE.settings.realtimeEnabled ? "On":"Off"}</span>
            <button class="btn ghost" id="toggleRealtime">Toggle real-time</button>
          </div>
          <div class="muted">If real-time is on, immediate alerts trigger at ≥ $20/month saving.</div>
        </div>
      </div>
      <div class="card" style="grid-column: span 6;">
        <div class="card-head">
          <div>
            <div class="h2">Roadmap (coming soon)</div>
            <div class="muted">Open Banking, auto-switch execution (where permitted), Solo Pay.</div>
          </div>
        </div>
        <ul class="muted" style="margin:0; padding-left:16px;">
          <li>Open Banking connection</li>
          <li>Auto-switch execution (where permitted)</li>
          <li>Solo Pay for variable/non-recurring expenses</li>
        </ul>
      </div>
    </div>

    <div class="card" style="margin-top:14px;">
      <div class="card-head">
        <div>
          <div class="h2">Account deletion (demo)</div>
          <div class="muted">In the real app this deletes household data and attachments.</div>
        </div>
        <button class="btn ghost" id="deleteDemo">Delete demo data</button>
      </div>
      <div class="notice">
        <div>Deletes local demo state from your browser.</div>
      </div>
    </div>
  `;

  document.getElementById("togglePush").addEventListener("click", () => {
    STATE.settings.pushEnabled = !STATE.settings.pushEnabled;
    saveState(STATE);
    renderSettings();
  });
  document.getElementById("toggleRealtime").addEventListener("click", () => {
    STATE.settings.realtimeEnabled = !STATE.settings.realtimeEnabled;
    saveState(STATE);
    renderSettings();
  });
  document.getElementById("deleteDemo").addEventListener("click", () => {
    if(confirm("Delete demo data from this browser?")){
      localStorage.removeItem(STORAGE_KEY);
      location.reload();
    }
  });
}

function renderSoloPay(){
  main.innerHTML = `
    ${pageLayout("Solo Pay", "Coming soon. Variable / non-recurring expenses.")}
    <div class="card">
      <div class="notice">
        <div><strong>Coming soon</strong><br>Solo Pay will track variable spend and non-recurring bills. For now, Solo Bill focuses on fixed expenses and Solo Switch finds savings on those.</div>
      </div>
    </div>
  `;
}

function openEditModal(billId){
  const bill = STATE.bills.find(b => b.id === billId);
  if(!bill) return;
  MODAL = { open:true, billId };
  modalSub.textContent = bill.group;
  modalBody.innerHTML = `
    <div class="form-row">
      <div>
        <div class="label">Bill name</div>
        <input class="input" id="m_name" value="${bill.name.replaceAll('"','&quot;')}" />
      </div>
      <div>
        <div class="label">Monthly equivalent (AUD)</div>
        <input class="input" id="m_monthly" type="number" step="0.01" value="${Number(bill.monthly||0).toFixed(2)}" />
      </div>
    </div>
    <div class="form-row" style="margin-top:12px;">
      <div>
        <div class="label">Provider</div>
        <input class="input" id="m_provider" value="${(bill.provider||"").replaceAll('"','&quot;')}" />
      </div>
      <div>
        <div class="label">Plan</div>
        <input class="input" id="m_plan" value="${(bill.plan||"").replaceAll('"','&quot;')}" />
      </div>
    </div>
    <div class="form-row" style="margin-top:12px;">
      <div>
        <div class="label">Status</div>
        <select class="input" id="m_status">
          ${["Active","Paused","Cancelled"].map(s => `<option ${bill.status===s?"selected":""}>${s}</option>`).join("")}
        </select>
      </div>
      <div>
        <div class="label">Mute alerts</div>
        <select class="input" id="m_muted">
          <option value="false" ${!bill.muted?"selected":""}>No</option>
          <option value="true" ${bill.muted?"selected":""}>Yes</option>
        </select>
      </div>
    </div>
    <div style="margin-top:12px;" class="notice">
      <div><strong>Advanced details</strong><br>Demo assumes “Monthly (avg)” for amounts. In the full app, bills can store monthly averages or per-bill + frequency (from uploads and switch completion).</div>
    </div>
  `;
  modalBackdrop.classList.remove("hidden");
}

function closeModal(){
  MODAL = { open:false, billId:null };
  modalBackdrop.classList.add("hidden");
}

function saveModal(){
  const bill = STATE.bills.find(b => b.id === MODAL.billId);
  if(!bill) return;
  bill.name = document.getElementById("m_name").value.trim() || bill.name;
  bill.monthly = Number(document.getElementById("m_monthly").value || bill.monthly);
  bill.provider = document.getElementById("m_provider").value.trim();
  bill.plan = document.getElementById("m_plan").value.trim();
  bill.status = document.getElementById("m_status").value;
  bill.muted = document.getElementById("m_muted").value === "true";
  saveState(STATE);
  closeModal();
  route();
}

function bindDashboardActions(){
  main.querySelectorAll("[data-action='edit']").forEach(btn => {
    btn.addEventListener("click", e => openEditModal(e.currentTarget.dataset.id));
  });
  main.querySelectorAll("[data-action='mute']").forEach(btn => {
    btn.addEventListener("click", e => {
      const b = STATE.bills.find(x => x.id === e.currentTarget.dataset.id);
      if(b){ b.muted = !b.muted; saveState(STATE); renderDashboard(); }
    });
  });
  main.querySelectorAll("[data-action='toggle-advanced']").forEach(btn => {
    btn.addEventListener("click", e => {
      const b = STATE.bills.find(x => x.id === e.currentTarget.dataset.id);
      if(b){ b.advancedOpen = !b.advancedOpen; saveState(STATE); renderDashboard(); }
    });
  });
}

modalClose.addEventListener("click", closeModal);
modalCancel.addEventListener("click", closeModal);
modalSave.addEventListener("click", saveModal);
modalBackdrop.addEventListener("click", (e) => { if(e.target === modalBackdrop) closeModal(); });

demoResetBtn.addEventListener("click", async () => {
  localStorage.removeItem(STORAGE_KEY);
  const seed = await loadSeed();
  STATE = ensureState(seed);
  regionPill.textContent = `VIC · ${STATE.postcode} · ${STATE.currency}`;
  route();
});

function route(){
  const hash = location.hash || "#/dashboard";
  const route = hash.replace("#/","").split("?")[0];

  setActiveNav(route);
  if(route === "dashboard") renderDashboard();
  else if(route === "switch") renderSwitch();
  else if(route === "import") renderImport();
  else if(route === "notifications") renderNotifications();
  else if(route === "settings") renderSettings();
  else if(route === "solo-pay") renderSoloPay();
  else { location.hash = "#/dashboard"; }
}

/* Boot */
(async function(){
  const seed = await loadSeed();
  STATE = ensureState(seed);
  regionPill.textContent = `VIC · ${STATE.postcode} · ${STATE.currency}`;
  window.addEventListener("hashchange", route);
  if(!location.hash) location.hash = "#/dashboard";
  route();
})();
