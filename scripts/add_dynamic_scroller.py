import os
import re

INDEX_PATH = r"C:\Users\user\AppData\Local\Z440_Monitor\index.html"
with open(INDEX_PATH, "r", encoding="utf-8") as f:
    html = f.read()

# 1. Ensure all cards have unambiguous IDs for scrolling targets
card_replacements = [
    ('<!-- A: SYSTEM OVERVIEW -->\n    <div class="hud-card span2">',
     '<!-- A: SYSTEM OVERVIEW -->\n    <div class="hud-card span2" id="cardOverview">'),
    ('<!-- B: CPU & THERMAL -->\n    <div class="hud-card">',
     '<!-- B: CPU & THERMAL -->\n    <div class="hud-card" id="cardCpu">'),
    ('<!-- C: MEMORY & COMMIT -->\n    <div class="hud-card">',
     '<!-- C: MEMORY & COMMIT -->\n    <div class="hud-card" id="cardMem">'),
    ('<!-- E: STORAGE & SMART -->\n    <div class="hud-card">',
     '<!-- E: STORAGE & SMART -->\n    <div class="hud-card" id="cardStorage">'),
    ('<!-- L & M: PERF LAB & ECC/SECURITY -->\n    <div class="hud-card">',
     '<!-- L & M: PERF LAB & ECC/SECURITY -->\n    <div class="hud-card" id="cardPerf">'),
    ('<!-- D: GPU & PCIE -->\n    <div class="hud-card">',
     '<!-- D: GPU & PCIE -->\n    <div class="hud-card" id="cardGpu">'),
    ('<!-- F & K: AI INFERENCE & INTELLIGENCE -->\n    <div class="hud-card">',
     '<!-- F & K: AI INFERENCE & INTELLIGENCE -->\n    <div class="hud-card" id="cardAi">'),
    ('<!-- G: SERVICES & MCP -->\n    <div class="hud-card">',
     '<!-- G: SERVICES & MCP -->\n    <div class="hud-card" id="cardServices">'),
    ('<!-- H: NETWORK, MINI-PC & SMB -->\n    <div class="hud-card">',
     '<!-- H: NETWORK, MINI-PC & SMB -->\n    <div class="hud-card" id="cardNetwork">'),
    ('<!-- I & N: INCIDENTS & WATCHDOG -->\n    <div class="hud-card span2">',
     '<!-- I & N: INCIDENTS & WATCHDOG -->\n    <div class="hud-card span2" id="cardIncidents">')
]

for old, new in card_replacements:
    if old in html:
        html = html.replace(old, new)
    elif old.replace('\n', '\r\n') in html:
        html = html.replace(old.replace('\n', '\r\n'), new.replace('\n', '\r\n'))

# 2. Add Dynamic Scroller CSS
SCROLLER_CSS = """
/* ============ DYNAMIC SCROLLER ("WHERE TO GO" NAVIGATOR) ============ */
.dyn-scroller {
  position: fixed;
  bottom: 54px;
  right: 14px;
  z-index: 999;
  background: rgba(12, 14, 18, 0.94);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(240, 168, 63, 0.55);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.65), 0 0 12px rgba(240, 168, 63, 0.12);
  padding: 6px 10px;
  font-family: var(--mono);
  color: var(--ink);
  transition: all 0.25s cubic-bezier(0.2, 0.8, 0.2, 1);
  max-width: min(92vw, 720px);
  pointer-events: auto;
}
.dyn-scroller.collapsed .ds-body {
  display: none !important;
}
.dyn-scroller.collapsed {
  border-color: rgba(236, 234, 222, 0.2);
  box-shadow: 0 4px 12px rgba(0,0,0,0.5);
  padding: 4px 8px;
}
.ds-head {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  user-select: none;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.08em;
}
.ds-compass {
  font-size: 13px;
  animation: pulseCompass 2.4s infinite ease-in-out;
}
@keyframes pulseCompass {
  0%, 100% { transform: scale(1) rotate(0deg); opacity: 0.9; }
  50% { transform: scale(1.15) rotate(15deg); opacity: 1; }
}
.ds-title {
  color: var(--amb2);
  font-family: var(--disp);
  font-size: 10px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.ds-loc {
  background: rgba(240, 168, 63, 0.15);
  border: 1px solid rgba(240, 168, 63, 0.4);
  color: var(--amb2);
  padding: 1px 6px;
  border-radius: 2px;
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
}
.ds-toggle-icon {
  margin-left: auto;
  font-size: 12px;
  color: var(--mut);
  width: 16px;
  text-align: right;
}
.ds-body {
  margin-top: 6px;
  border-top: 1px solid var(--line2);
  padding-top: 6px;
}
.ds-nav-row {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}
.ds-pill {
  background: rgba(236, 234, 222, 0.04);
  border: 1px solid var(--line);
  color: var(--mut);
  font-family: var(--mono);
  font-size: 9px;
  padding: 2.5px 6px;
  cursor: pointer;
  transition: all 0.15s;
  white-space: nowrap;
}
.ds-pill:hover, .ds-pill.active {
  border-color: var(--amb);
  color: var(--amb2);
  background: rgba(240, 168, 63, 0.15);
  font-weight: 600;
}
.ds-pill.teal {
  border-color: rgba(87, 199, 184, 0.45);
  color: var(--teal);
}
.ds-pill.teal:hover, .ds-pill.teal.active {
  border-color: var(--teal);
  background: rgba(87, 199, 184, 0.18);
  color: #a7fff1;
}
.ds-subnav-row {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  margin-top: 4px;
  padding-top: 4px;
  border-top: 1px dashed var(--line2);
}
.ds-sublabel {
  font-size: 8px;
  color: var(--dim);
  letter-spacing: 0.1em;
}
.ds-subpill {
  background: none;
  border: 1px solid var(--line2);
  color: var(--mut);
  font-size: 8.5px;
  padding: 1.5px 5px;
  cursor: pointer;
}
.ds-subpill:hover, .ds-subpill.active {
  border-color: var(--teal);
  color: var(--teal);
  background: rgba(87, 199, 184, 0.1);
}
.ds-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 5px;
  font-size: 9px;
}
.ds-arrow-btn {
  background: rgba(240, 168, 63, 0.1);
  border: 1px solid rgba(240, 168, 63, 0.35);
  color: var(--amb2);
  font-family: var(--mono);
  font-size: 8.5px;
  padding: 2px 7px;
  cursor: pointer;
}
.ds-arrow-btn:hover {
  background: rgba(240, 168, 63, 0.22);
}
.ds-progress {
  margin-left: auto;
  color: var(--dim);
  font-size: 9px;
}
.ds-target-pulse {
  animation: targetGlow 1.6s ease-out;
}
@keyframes targetGlow {
  0% { box-shadow: 0 0 0 2px var(--amb), 0 0 22px rgba(240, 168, 63, 0.7); }
  100% { box-shadow: none; }
}
"""

if "id=\"z440DynamicScrollerStyle\"" not in html:
    html = html.replace("</style>\n</head>", "<style id=\"z440DynamicScrollerStyle\">\n" + SCROLLER_CSS + "\n</style>\n</head>")

# 3. Add Dynamic Scroller HTML Markup just before the bottom dock or body close
SCROLLER_HTML = """
<!-- DYNAMIC SCROLLER DOCK ("WHERE TO GO" NAVIGATOR) -->
<div id="dynamicScrollerDock" class="dyn-scroller">
  <div class="ds-head" id="dsToggleBtn" title="Click to collapse / expand dynamic scroller">
    <span class="ds-compass">🧭</span>
    <span class="ds-title">WHERE TO GO</span>
    <span class="ds-loc" id="dsActiveLoc">OVERVIEW</span>
    <span class="ds-toggle-icon" id="dsToggleIcon">−</span>
  </div>
  <div class="ds-body" id="dsBody">
    <div class="ds-nav-row">
      <button type="button" class="ds-pill active" data-goto="cardOverview">A · OVERVIEW</button>
      <button type="button" class="ds-pill" data-goto="cardCpu">B · CPU</button>
      <button type="button" class="ds-pill" data-goto="cardMem">C · MEM</button>
      <button type="button" class="ds-pill" data-goto="cardGpu">D · GPU</button>
      <button type="button" class="ds-pill" data-goto="cardStorage">E · DISK</button>
      <button type="button" class="ds-pill" data-goto="cardAi">F · AI</button>
      <button type="button" class="ds-pill" data-goto="cardServices">G · SVCS</button>
      <button type="button" class="ds-pill" data-goto="cardNetwork">H · NET/SMB</button>
      <button type="button" class="ds-pill" data-goto="cardIncidents">I · INCIDENTS</button>
      <button type="button" class="ds-pill teal" data-goto="z440ReviewIntegratedPanel">★ REVIEW</button>
    </div>
    <div class="ds-subnav-row" id="dsReviewJumps">
      <span class="ds-sublabel">REVIEW CHECKS:</span>
      <button type="button" class="ds-subpill" data-goto="revCardConsistency">01 CONSISTENCY</button>
      <button type="button" class="ds-subpill" data-goto="revCardSmb">02 SMB</button>
      <button type="button" class="ds-subpill" data-goto="revCardPcie">03 PCIE</button>
      <button type="button" class="ds-subpill" data-goto="revCardAi">04 AI</button>
      <button type="button" class="ds-subpill" data-goto="revCardHealthScore">05 HEALTH</button>
      <button type="button" class="ds-subpill" data-goto="revCardDependencies">06 DEPS</button>
      <button type="button" class="ds-subpill" data-goto="revCardActionableIncident">07 INCIDENTS</button>
    </div>
    <div class="ds-controls">
      <button type="button" class="ds-arrow-btn" id="dsPrevBtn" title="Scroll to previous section">&uarr; PREV</button>
      <button type="button" class="ds-arrow-btn" id="dsNextBtn" title="Scroll to next section">&darr; NEXT</button>
      <button type="button" class="ds-arrow-btn" id="dsTopBtn" title="Scroll to top of dashboard">&uarr;&uarr; TOP</button>
      <button type="button" class="ds-arrow-btn" id="dsDockBtn" title="Focus module dock">&darr;&darr; DOCK</button>
      <span class="ds-progress" id="dsProgress">0%</span>
    </div>
  </div>
</div>
"""

if "id=\"dynamicScrollerDock\"" not in html:
    dock_idx = html.find("<footer id=\"dock\">")
    if dock_idx == -1:
        dock_idx = html.find("<nav id=\"dock\">")
    if dock_idx == -1:
        dock_idx = html.find("<!-- ============ DOCK ============ -->")
    if dock_idx != -1:
        html = html[:dock_idx] + SCROLLER_HTML + "\n" + html[dock_idx:]
    else:
        html = html.replace("</body>", SCROLLER_HTML + "\n</body>")

# 4. Add Dynamic Scroller JavaScript with Intelligent Cross-Container Navigation
SCROLLER_JS = """
/* ============ DYNAMIC SCROLLER ENGINE ============ */
(function initDynamicScroller(){
  const dock = document.getElementById('dynamicScrollerDock');
  const toggleBtn = document.getElementById('dsToggleBtn');
  const toggleIcon = document.getElementById('dsToggleIcon');
  const locLabel = document.getElementById('dsActiveLoc');
  const progLabel = document.getElementById('dsProgress');
  const prevBtn = document.getElementById('dsPrevBtn');
  const nextBtn = document.getElementById('dsNextBtn');
  const topBtn = document.getElementById('dsTopBtn');
  const dockBtn = document.getElementById('dsDockBtn');

  if (!dock) return;

  // Toggle Collapse / Expand
  toggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    dock.classList.toggle('collapsed');
    toggleIcon.textContent = dock.classList.contains('collapsed') ? '+' : '−';
  });

  const sequence = [
    { id: 'cardOverview', name: 'A · OVERVIEW' },
    { id: 'cardCpu', name: 'B · CPU' },
    { id: 'cardMem', name: 'C · MEMORY' },
    { id: 'cardStorage', name: 'E · STORAGE' },
    { id: 'cardPerf', name: 'L/M · PERF/ECC' },
    { id: 'cardGpu', name: 'D · GPU' },
    { id: 'z440ReviewIntegratedPanel', name: '★ REVIEW' },
    { id: 'cardAi', name: 'F · AI' },
    { id: 'cardServices', name: 'G · SERVICES' },
    { id: 'cardNetwork', name: 'H · NET/SMB' },
    { id: 'cardIncidents', name: 'I · INCIDENTS' }
  ];

  let currentIndex = 0;

  // Smart Cross-Container Scroller
  function navigateTo(targetId) {
    const el = document.getElementById(targetId);
    if (!el) {
      if (targetId === 'top') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        const hl = document.getElementById('hudL');
        const hr = document.getElementById('hudR');
        if (hl) hl.scrollTo({ top: 0, behavior: 'smooth' });
        if (hr) hr.scrollTo({ top: 0, behavior: 'smooth' });
        locLabel.textContent = 'TOP';
      }
      return;
    }

    // Determine container
    const hudL = document.getElementById('hudL');
    const hudR = document.getElementById('hudR');

    if (hudL && hudL.contains(el)) {
      const topOffset = Math.max(0, el.offsetTop - 12);
      hudL.scrollTo({ top: topOffset, behavior: 'smooth' });
    } else if (hudR && hudR.contains(el)) {
      const topOffset = Math.max(0, el.offsetTop - 12);
      hudR.scrollTo({ top: topOffset, behavior: 'smooth' });
    } else {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // Pulse highlight target
    el.classList.remove('ds-target-pulse');
    void el.offsetWidth;
    el.classList.add('ds-target-pulse');

    // Update active state in scroller
    const idx = sequence.findIndex(s => s.id === targetId);
    if (idx !== -1) {
      currentIndex = idx;
      locLabel.textContent = sequence[idx].name;
    } else {
      locLabel.textContent = targetId.replace('revCard', '').toUpperCase();
    }

    // Update active pill
    dock.querySelectorAll('.ds-pill, .ds-subpill').forEach(btn => {
      const g = btn.getAttribute('data-goto');
      btn.classList.toggle('active', g === targetId);
    });
  }

  // Bind click on all destination pills
  dock.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-goto]');
    if (btn) {
      const targetId = btn.getAttribute('data-goto');
      navigateTo(targetId);
    }
  });

  // Prev / Next buttons
  if (prevBtn) {
    prevBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      currentIndex = (currentIndex - 1 + sequence.length) % sequence.length;
      navigateTo(sequence[currentIndex].id);
    });
  }

  if (nextBtn) {
    nextBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      currentIndex = (currentIndex + 1) % sequence.length;
      navigateTo(sequence[currentIndex].id);
    });
  }

  if (topBtn) {
    topBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      navigateTo('top');
    });
  }

  if (dockBtn) {
    dockBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const d = document.getElementById('dock');
      if (d) d.scrollIntoView({ behavior: 'smooth', block: 'end' });
      locLabel.textContent = 'DOCK';
    });
  }

  // Scrollspy on HUD columns
  function updateScrollSpy() {
    const hudL = document.getElementById('hudL');
    const hudR = document.getElementById('hudR');
    let maxPct = 0;
    if (hudL) {
      const pct = (hudL.scrollTop / Math.max(1, hudL.scrollHeight - hudL.clientHeight)) * 100;
      maxPct = Math.max(maxPct, Math.round(pct));
    }
    if (hudR) {
      const pct = (hudR.scrollTop / Math.max(1, hudR.scrollHeight - hudR.clientHeight)) * 100;
      maxPct = Math.max(maxPct, Math.round(pct));
    }
    if (progLabel) progLabel.textContent = `${maxPct}%`;
  }

  const hudL = document.getElementById('hudL');
  const hudR = document.getElementById('hudR');
  if (hudL) hudL.addEventListener('scroll', updateScrollSpy, { passive: true });
  if (hudR) hudR.addEventListener('scroll', updateScrollSpy, { passive: true });
  window.addEventListener('scroll', updateScrollSpy, { passive: true });

  // Key navigation: Alt+ArrowUp, Alt+ArrowDown, or [ and ]
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.key === ']' || (e.altKey && e.key === 'ArrowDown')) {
      e.preventDefault();
      currentIndex = (currentIndex + 1) % sequence.length;
      navigateTo(sequence[currentIndex].id);
    } else if (e.key === '[' || (e.altKey && e.key === 'ArrowUp')) {
      e.preventDefault();
      currentIndex = (currentIndex - 1 + sequence.length) % sequence.length;
      navigateTo(sequence[currentIndex].id);
    }
  });
})();
"""

if "initDynamicScroller" not in html:
    html = html.replace("</body>", "<script id=\"z440DynamicScrollerScript\">\n" + SCROLLER_JS + "\n</script>\n</body>")

with open(INDEX_PATH, "w", encoding="utf-8") as f:
    f.write(html)

print("Dynamic scroller successfully installed into index.html.")
