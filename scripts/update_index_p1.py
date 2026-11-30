import re
import os

INDEX_PATH = r"C:\Users\user\AppData\Local\Z440_Monitor\index.html"
with open(INDEX_PATH, "r", encoding="utf-8") as f:
    html = f.read()

# 1. Add Review & Diagnostics Styles
REVIEW_STYLES = """
<style id="z440ReviewNativeStyle">
  .rev-inline-wrap{margin-top:8px;border:1px solid var(--line);background:var(--panel);backdrop-filter:blur(8px);padding:10px;font-family:var(--mono);color:var(--ink)}
  .rev-inline-head{display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid var(--line2);padding-bottom:6px;margin-bottom:8px;flex-wrap:wrap}
  .rev-inline-title{font-family:var(--disp);font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--amb2)}
  .rev-inline-sub{font-size:10px;color:var(--mut)}
  .rev-inline-actions{display:flex;align-items:center;gap:6px}
  .rev-btn{background:rgba(240,168,63,.12);border:1px solid rgba(240,168,63,.45);color:var(--amb2);font-family:var(--mono);font-size:10px;padding:3px 8px;cursor:pointer;text-decoration:none}
  .rev-btn:hover{background:rgba(240,168,63,.22)}
  .rev-btn.ghost{background:rgba(236,234,222,.04);border:1px solid var(--line);color:var(--mut)}
  .rev-btn.teal{border-color:rgba(87,199,184,.45);color:var(--teal)}
  .rev-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px}
  .rev-card{border:1px solid var(--line2);background:rgba(10,11,13,.65);padding:8px}
  .rev-card-top{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px}
  .rev-card-name{font-size:10px;font-weight:600;color:var(--ink);letter-spacing:.04em}
  .rev-pill{font-size:9px;padding:1px 6px;border:1px solid var(--line);color:var(--mut);text-transform:uppercase}
  .rev-pill.ok{border-color:rgba(79,213,152,.45);color:var(--ok)}
  .rev-pill.warn{border-color:rgba(240,168,63,.5);color:var(--amb2)}
  .rev-pill.crit{border-color:rgba(255,87,87,.5);color:var(--crit)}
  .rev-kv{font-size:10px;color:var(--mut);line-height:1.45}
  .rev-kv b{color:var(--ink);font-weight:500}
  .rev-subnote{margin-top:4px;font-size:9.5px;color:var(--dim);line-height:1.35}
  .rev-jump-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid var(--line2)}
  .rev-jump-btn{background:rgba(236,234,222,.03);border:1px solid var(--line);color:var(--mut);font-family:var(--mono);font-size:9.5px;padding:3px 7px;cursor:pointer}
  .rev-jump-btn:hover,.rev-jump-btn.active{border-color:var(--amb);color:var(--amb2);background:rgba(240,168,63,.1)}
  .rev-quick-btn{background:rgba(240,168,63,.12);border:1px solid rgba(240,168,63,.45);color:var(--amb2);font-family:var(--mono);font-size:9.5px;padding:3px 7px;cursor:pointer}
  .badge.health{border-color:var(--ok);color:var(--ok);cursor:pointer}
</style>
"""

if "id=\"z440ReviewNativeStyle\"" not in html:
    html = html.replace("</style>\n</head>", REVIEW_STYLES + "\n</style>\n</head>")

# 2. Add Health Score Badge and Review Button in Top Bar
TOPBAR_OLD = """  <span class="badge" id="sysBadge"><span class="led"></span><span id="sysBadgeT">WARNING</span></span>
  <div class="tb-sep"></div>"""

TOPBAR_NEW = """  <span class="badge" id="sysBadge"><span class="led"></span><span id="sysBadgeT">WARNING</span></span>
  <span class="badge ok" id="healthScoreBadge" title="System Health Intelligence · Click for breakdown"><span class="led"></span><span id="healthScoreT">94/100 · HEALTHY</span></span>
  <div class="tb-sep"></div>"""

if "id=\"healthScoreBadge\"" not in html and TOPBAR_OLD in html:
    html = html.replace(TOPBAR_OLD, TOPBAR_NEW)

DEV_BTN_OLD = """  <button class="ibtn" id="devBtn" title="Developer & diagnostics (J)"><svg class="icn"><use href="#i-code"/></svg></button>"""
DEV_BTN_NEW = """  <button class="ibtn" id="revNavBtn" title="Review & Architecture Diagnostics (Phase 1-4)"><svg class="icn"><use href="#i-mark"/></svg></button>
  <button class="ibtn" id="devBtn" title="Developer & diagnostics (J)"><svg class="icn"><use href="#i-code"/></svg></button>"""

if "id=\"revNavBtn\"" not in html and DEV_BTN_OLD in html:
    html = html.replace(DEV_BTN_OLD, DEV_BTN_NEW)

# 3. Update Memory Card to distinguish Hard Faults vs Soft Faults
MEM_CARD_OLD = """      <div class="hc-kv" style="margin-top:3px"><span>PG <b data-b="mem.page">198 /s</b></span><span>FAULTS <b data-b="mem.faults">1621 /s</b></span><span>FREE <b data-b="mem.avail">14.02</b> GB</span></div>"""
MEM_CARD_NEW = """      <div class="hc-kv" style="margin-top:3px" title="Hard faults require disk reads (0=nominal); Soft faults are normal memory page remapping."><span>HARD FLT <b style="color:var(--ok)" data-b="mem.hard_faults">0 /s</b></span><span>SOFT FLT <b data-b="mem.soft_faults">29.8k /s</b></span><span>FREE <b data-b="mem.avail">19.4</b> GB</span></div>"""

if MEM_CARD_OLD in html:
    html = html.replace(MEM_CARD_OLD, MEM_CARD_NEW)

# 4. Update GPU Card with PCIe ASPM Idle context
GPU_CARD_OLD = """      <div class="hc-kv"><span>GFX <b data-b="gpu.clk">1252</b></span><span>MEM <b data-b="gpu.mclk">2002</b> MHz</span><span>llama <b>613M</b></span></div>"""
GPU_CARD_NEW = """      <div class="hc-kv"><span>GFX <b data-b="gpu.clk">1252</b></span><span>MEM <b data-b="gpu.mclk">2002</b> MHz</span><span>llama <b>613M</b></span></div>
      <div class="hc-kv" style="margin-top:3px" title="Quadro P400 negotiates Gen1 at idle via ASPM power saving; upshifts to Gen3 under load."><span>PCIE <b data-b="gpu.pcie_mode">Gen1 ×4 (ASPM IDLE)</b></span><span>MAX <b>Gen3 ×16</b></span><span>LINK <b style="color:var(--ok)">OPTIMAL</b></span></div>"""

if GPU_CARD_OLD in html:
    html = html.replace(GPU_CARD_OLD, GPU_CARD_NEW)

# 5. Insert Integrated Review Diagnostics Panel after GPU card in HUD-L if not present
REVIEW_PANEL = """
<!-- Z440_REVIEW_INLINE_PANEL_START -->
<div class="hud-card span2 rev-inline-wrap" id="z440ReviewIntegratedPanel" style="position:relative;z-index:2;pointer-events:auto;margin-top:8px">
  <div class="rev-inline-head">
    <div>
      <div class="rev-inline-title">System Operations · Review Diagnostics &amp; Architecture Checks</div>
      <div class="rev-inline-sub">Live Production Supervised · Single Authoritative State Engine · Port :8110</div>
    </div>
    <div class="rev-inline-actions">
      <div class="rev-quick-nav" id="revQuickNav">
        <button type="button" class="rev-quick-btn" id="revBackToTopBtn" data-scroll-target="#topbar">&uarr; TOP</button>
        <button type="button" class="rev-quick-btn teal" id="revScrollToReviewBtn" data-scroll-target="#z440ReviewIntegratedPanel">&darr; REVIEW</button>
      </div>
      <button type="button" class="rev-btn" id="revSyncBtn">REFRESH STATE</button>
      <button type="button" class="rev-btn ghost" id="revTogglePanelBtn">COLLAPSE</button>
    </div>
  </div>

  <div id="revPanelContent">
    <div class="rev-jump-bar" id="revJumpBar" aria-label="Scroll to section">
      <button type="button" class="rev-jump-btn active" data-scroll-target="#z440ReviewIntegratedPanel">OVERVIEW</button>
      <button type="button" class="rev-jump-btn" data-scroll-target="#revCardConsistency">01 CONSISTENCY</button>
      <button type="button" class="rev-jump-btn" data-scroll-target="#revCardSmb">02 SMB</button>
      <button type="button" class="rev-jump-btn" data-scroll-target="#revCardPcie">03 PCIE</button>
      <button type="button" class="rev-jump-btn" data-scroll-target="#revCardAi">04 AI/VRAM</button>
      <button type="button" class="rev-jump-btn" data-scroll-target="#revCardHealthScore">05 HEALTH</button>
      <button type="button" class="rev-jump-btn" data-scroll-target="#revCardDependencies">06 DEPS</button>
      <button type="button" class="rev-jump-btn" data-scroll-target="#revCardActionableIncident">07 INCIDENT</button>
    </div>

    <div class="rev-grid">
      <!-- 01 Source & Incident Consistency -->
      <div class="rev-card" id="revCardConsistency">
        <div class="rev-card-top">
          <span class="rev-card-name">01 · SOURCE &amp; INCIDENT CONSISTENCY</span>
          <span class="rev-pill ok" id="revConsBadge">SYNCED</span>
        </div>
        <div class="rev-kv" id="revConsMetrics">Reading authoritative telemetry snapshot...</div>
        <div class="rev-subnote">Single-state rule: header, overview, incident panel, and footer ticker share one synchronized telemetry model.</div>
      </div>

      <!-- 02 Split SMB & Mini-PC Checks -->
      <div class="rev-card" id="revCardSmb">
        <div class="rev-card-top">
          <span class="rev-card-name">02 · SPLIT SMB &amp; MINI-PC CHECKS</span>
          <span class="rev-pill ok" id="revSmbBadge">SPLIT</span>
        </div>
        <div class="rev-kv" id="revSmbChecks">Checking host reachability, :445, share/auth, and mount state...</div>
        <div class="rev-subnote">5 conditions tracked independently: Host Ping &rarr; Port 445 &rarr; Share &rarr; Auth &rarr; Z: Drive Mount.</div>
      </div>

      <!-- 03 GPU PCIe Link & Load State -->
      <div class="rev-card" id="revCardPcie">
        <div class="rev-card-top">
          <span class="rev-card-name">03 · GPU PCIE LINK &amp; LOAD STATE</span>
          <span class="rev-pill ok" id="revPcieBadge">ASPM IDLE</span>
        </div>
        <div class="rev-kv" id="revPcieMetrics">Evaluating GPU load, VRAM, and PCIe link state...</div>
        <div class="rev-subnote">Quadro P400 idle Gen1 downshift is ASPM power-saving; Gen3 capability validated under load.</div>
      </div>

      <!-- 04 AI Server, Model & VRAM Separation -->
      <div class="rev-card" id="revCardAi">
        <div class="rev-card-top">
          <span class="rev-card-name">04 · AI SERVER, MODEL &amp; VRAM</span>
          <span class="rev-pill ok" id="revAiBadge">SEPARATED</span>
        </div>
        <div class="rev-kv" id="revAiMetrics">Separating inference endpoint, loaded model, and VRAM usage...</div>
        <div class="rev-subnote">Tracks llama.cpp :8089 reachability, loaded model state, generation token rate, and VRAM footprint independently.</div>
      </div>

      <!-- 05 System Health Score Breakdown -->
      <div class="rev-card" id="revCardHealthScore">
        <div class="rev-card-top">
          <span class="rev-card-name">05 · SYSTEM HEALTH SCORE BREAKDOWN</span>
          <span class="rev-pill ok" id="revHealthBadge">94 / 100</span>
        </div>
        <div class="rev-kv" id="revHealthFactors">Calculating weighted subsystem health...</div>
        <div class="rev-subnote" id="revHealthExplain">Weighted across Hardware, Thermal, Memory, Storage, Network, AI, and Freshness.</div>
      </div>

      <!-- 06 Component Dependency Map -->
      <div class="rev-card" id="revCardDependencies">
        <div class="rev-card-top">
          <span class="rev-card-name">06 · COMPONENT DEPENDENCY MAP</span>
          <span class="rev-pill ok" id="revDepBadge">MAPPED</span>
        </div>
        <div class="rev-kv" id="revDepChains">Tracing upstream-to-downstream dependencies...</div>
        <div class="rev-subnote">Highlights affected downstream consumers when an endpoint, share, or model state changes.</div>
      </div>

      <!-- 07 Actionable Incident Inspector -->
      <div class="rev-card" id="revCardActionableIncident">
        <div class="rev-card-top">
          <span class="rev-card-name">07 · ACTIONABLE INCIDENT FIELDS</span>
          <span class="rev-pill ok" id="revIncActionBadge">ACTIVE</span>
        </div>
        <div class="rev-kv" id="revIncFields">Inspecting active/latest incident record...</div>
        <div class="rev-subnote">Tracks event summary, detection sensor, root cause, blast radius, recommended runbook, and verification.</div>
      </div>
    </div>
  </div>
</div>
<!-- Z440_REVIEW_INLINE_PANEL_END -->
"""

if "id=\"z440ReviewIntegratedPanel\"" not in html:
    # insert after the GPU HUD card
    target_pos = html.find("<!-- D: GPU & PCIE -->")
    if target_pos != -1:
        # find closing </div> of that hud card
        card_end = html.find("</div>\n    </div>", target_pos)
        if card_end == -1:
            card_end = html.find("</div>\r\n    </div>", target_pos)
        if card_end != -1:
            split_idx = card_end + len("</div>")
            html = html[:split_idx] + "\n" + REVIEW_PANEL + html[split_idx:]

with open(INDEX_PATH, "w", encoding="utf-8") as f:
    f.write(html)

print("Step 1 of index.html update complete.")
