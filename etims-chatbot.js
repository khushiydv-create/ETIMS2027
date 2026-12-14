(function () {
  // 
const API_BASE =
  typeof window.getEtimsApiBase === "function"
    ? window.getEtimsApiBase()
    : window.location.origin.startsWith("http")
    ? window.location.origin
    : "http://localhost:5000";
  let lastQuestion = "";

  const style = document.createElement("style");
  style.textContent = `
    #etimsChatCircle {
      position: fixed;
      bottom: 24px;
      right: 24px;
      z-index: 9998;
      width: 58px;
      height: 58px;
      border-radius: 50%;
      background: radial-gradient(circle at 30% 30%, #38bdf8, #0284c7);
      color: #04101f;
      border: 1.5px solid rgba(186, 230, 253, 0.75);
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55), 0 0 22px rgba(56, 189, 248, 0.5);
      transition: transform 0.2s ease, box-shadow 0.2s ease;
    }
    #etimsChatCircle:hover {
      transform: scale(1.08);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.65), 0 0 30px rgba(56, 189, 248, 0.75);
    }
    #etimsChatBox {
      position: fixed;
      bottom: 94px;
      right: 24px;
      z-index: 9999;
      width: 370px;
      max-width: calc(100vw - 32px);
      height: 510px;
      max-height: calc(100vh - 120px);
      display: none;
      flex-direction: column;
      background: rgba(10, 18, 36, 0.97);
      border: 1px solid rgba(56, 189, 248, 0.42);
      border-radius: 16px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.65), 0 0 25px rgba(56, 189, 248, 0.18);
      font-family: system-ui, -apple-system, sans-serif;
      color: #e2e8f0;
      overflow: hidden;
    }
    #etimsChatBox.open { display: flex; }
    .etims-cb-head {
      padding: 13px 16px;
      background: rgba(15, 29, 58, 0.96);
      border-bottom: 1px solid rgba(56, 189, 248, 0.25);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .etims-cb-head strong { color: #38bdf8; font-size: 0.95rem; }
    .etims-cb-head small { display: block; color: #94a3b8; font-size: 0.74rem; }
    .etims-cb-close {
      background: none;
      border: none;
      color: #94a3b8;
      font-size: 1.25rem;
      cursor: pointer;
    }
    .etims-cb-body {
      flex: 1;
      padding: 14px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
      font-size: 0.88rem;
    }
    .etims-cb-msg {
      padding: 10px 13px;
      border-radius: 12px;
      max-width: 86%;
      line-height: 1.42;
      word-wrap: break-word;
    }
    .etims-cb-msg.bot {
      align-self: flex-start;
      background: rgba(30, 41, 59, 0.88);
      border: 1px solid rgba(56, 189, 248, 0.22);
    }
    .etims-cb-msg.user {
      align-self: flex-end;
      background: rgba(2, 132, 199, 0.35);
      border: 1px solid rgba(56, 189, 248, 0.45);
      color: #f0f9ff;
    }
    .etims-esc-box {
      background: rgba(15, 23, 42, 0.95);
      border: 1px solid rgba(56, 189, 248, 0.45);
      border-radius: 12px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .etims-esc-box input,
    .etims-esc-box select,
    .etims-esc-box textarea {
      width: 100%;
      box-sizing: border-box;
      background: rgba(2, 6, 23, 0.88);
      border: 1px solid rgba(148, 163, 184, 0.35);
      border-radius: 8px;
      padding: 7px 10px;
      color: #f8fafc;
      font-size: 0.82rem;
    }
    .etims-esc-submit {
      background: #38bdf8;
      color: #04101f;
      border: none;
      border-radius: 8px;
      padding: 8px 12px;
      font-weight: 700;
      font-size: 0.82rem;
      cursor: pointer;
    }
    .etims-cb-bar {
      padding: 6px 12px;
      border-top: 1px solid rgba(56, 189, 248, 0.15);
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: rgba(12, 22, 44, 0.92);
    }
    .etims-cb-link {
      background: none;
      border: none;
      color: #38bdf8;
      font-size: 0.78rem;
      font-weight: 600;
      text-decoration: underline;
      cursor: pointer;
      padding: 0;
    }
    .etims-cb-foot {
      padding: 10px;
      border-top: 1px solid rgba(56, 189, 248, 0.25);
      display: flex;
      gap: 8px;
      background: rgba(15, 29, 58, 0.96);
    }
    .etims-cb-foot input {
      flex: 1;
      background: rgba(2, 6, 23, 0.88);
      border: 1px solid rgba(56, 189, 248, 0.35);
      border-radius: 8px;
      padding: 9px 11px;
      color: #f8fafc;
      font-size: 0.86rem;
    }
    .etims-cb-foot button {
      background: #38bdf8;
      color: #04101f;
      border: none;
      border-radius: 8px;
      padding: 0 14px;
      font-weight: 700;
      cursor: pointer;
    }
/* ETIMS Chatbot — Mobile & Multi-Device Responsiveness */
    #etimsChatCircle {
      z-index: 2147483646 !important;
      touch-action: manipulation;
    }

    #etimsChatBox {
      z-index: 2147483647 !important;
    }

    @media (max-width: 768px) {
      #etimsChatCircle {
        width: 52px;
        height: 52px;
        left: 14px;
        bottom: 16px;

      }

      #etimsChatBox {
        right: 12px;
        left: 12px;
        bottom: 78px;
        width: auto;
        max-width: none;
        height: min(480px, calc(100dvh - 100px));
        max-height: calc(100dvh - 100px);
        border-radius: 14px;
      }

      /* Prevent iOS/Android mobile auto-zoom when tapping inputs */
      .etims-cb-foot input,
      .etims-esc-box input,
      .etims-esc-box select,
      .etims-esc-box textarea {
        font-size: 16px;
      }
    }

    @media (max-width: 400px) {
      #etimsChatCircle {
        width: 48px;
        height: 48px;
        right: 12px;
        bottom: 12px;
      }

      #etimsChatBox {
        right: 8px;
        left: 8px;
        bottom: 68px;
        height: calc(100dvh - 84px);
        max-height: calc(100dvh - 84px);
      }
}`;
  document.head.appendChild(style);

  const circle = document.createElement("button");
  circle.id = "etimsChatCircle";
  circle.setAttribute("aria-label", "Open ETIMS 2027 AI Chatbot");
  circle.title = "ETIMS 2027 AI & Committee Help";
  circle.innerHTML = `
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
    </svg>
  `;

  const box = document.createElement("div");
  box.id = "etimsChatBox";
  box.innerHTML = `
    <div class="etims-cb-head">
      <div>
        <strong>ETIMS 2027 AI Assistant</strong>
        <small>NSIT Bihta • AI + Conveners & Student Committee</small>
      </div>
      <button class="etims-cb-close" id="etimsCbClose" aria-label="Close">×</button>
    </div>
    <div class="etims-cb-body" id="etimsCbBody">
      <div class="etims-cb-msg bot">
        Welcome to ETIMS 2027! Ask me about dates, tracks, fees, or paste your <strong>PAY-REF-...</strong> / <strong>ETIMS27-...</strong> ID. If I can't answer your question, I'll let you send it directly to our <strong>Conference Conveners & Student Committee</strong>.
      </div>
    </div>
    <div class="etims-cb-bar">
      <span style="font-size: 0.74rem; color: #94a3b8;">Unanswered query?</span>
      <button type="button" class="etims-cb-link" id="etimsOpenEscBtn">Ask Conveners / Student Committee</button>
    </div>
    <form class="etims-cb-foot" id="etimsCbForm">
      <input type="text" id="etimsCbInput" placeholder="Type your question..." autocomplete="off" />
      <button type="submit">Send</button>
    </form>
  `;

  document.body.appendChild(circle);
  document.body.appendChild(box);

 // 

circle.style.display = "none";
box.classList.remove("open");

window.setEtimsMainSiteVisible = function (isVisible) {
  circle.style.display = isVisible ? "flex" : "none";
  if (!isVisible) {
    box.classList.remove("open");
  }
};

// Only show immediately on pages WITHOUT an intro/main-content gate (like submission.html & registration.html)
const mainContentEl = document.getElementById("main-content");
const introEl = document.getElementById("intro-overlay");

if (!introEl && !mainContentEl) {
  window.setEtimsMainSiteVisible(true);
} else if (mainContentEl && mainContentEl.classList.contains("active")) {
  window.setEtimsMainSiteVisible(true);
}

if (mainContentEl) {
  const syncVisibilityWithMain = () => {
    const isShown =
      mainContentEl.classList.contains("active") ||
      getComputedStyle(mainContentEl).display !== "none";
    if (isShown) {
      window.setEtimsMainSiteVisible(true);
    }
  };

  syncVisibilityWithMain();
  new MutationObserver(syncVisibilityWithMain).observe(mainContentEl, {
    attributes: true,
    attributeFilter: ["class", "style"]
  });
}


  const bodyEl = document.getElementById("etimsCbBody");
  const inputEl = document.getElementById("etimsCbInput");

  function addMsg(text, type) {
    const el = document.createElement("div");
    el.className = `etims-cb-msg ${type}`;
    el.textContent = text;
    bodyEl.appendChild(el);
    bodyEl.scrollTop = bodyEl.scrollHeight;
    return el;
  }

  function openEscalationForm(prefill) {
    const card = document.createElement("div");
    card.className = "etims-esc-box";
    card.innerHTML = `
      <strong style="color: #38bdf8; font-size: 0.84rem;">Send to Conference Conveners & Student Committee</strong>
      <select class="esc-team">
        <option value="Conference Conveners & Student Committee">Conference Conveners & Student Committee</option>
        <option value="Conference Conveners">Conference Conveners</option>
        <option value="Student Committee">Student Committee</option>
      </select>
      <input type="text" class="esc-name" placeholder="Your Name *" required />
      <input type="email" class="esc-email" placeholder="Your Email *" required />
      <textarea class="esc-q" rows="3" placeholder="Write your question...">${prefill || ""}</textarea>
      <button type="button" class="etims-esc-submit">Submit Question</button>
    `;

    const btn = card.querySelector(".etims-esc-submit");
    btn.addEventListener("click", async () => {
      const targetTeam = card.querySelector(".esc-team").value;
      const name = card.querySelector(".esc-name").value.trim();
      const email = card.querySelector(".esc-email").value.trim();
      const question = card.querySelector(".esc-q").value.trim();

      if (!name || !email || !question) {
        alert("Please fill in your name, email, and question.");
        return;
      }

      btn.disabled = true;
      btn.textContent = "Sending...";

      try {
        const res = await fetch(`${API_BASE}/api/chatbot/escalate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, email, targetTeam, question })
        });
        const data = await res.json();
        if (!data.ok) {
          alert(data.error || "Could not submit your question.");
          btn.disabled = false;
          btn.textContent = "Submit Question";
          return;
        }
        card.innerHTML = `
          <div style="color: #34d399; font-weight: 600; font-size: 0.84rem; line-height: 1.4;">
            ${data.message}
          </div>
        `;
      } catch {
        alert("Error: unable to send your question right now. Please try again.");
        btn.disabled = false;
        btn.textContent = "Submit Question";
      }
    });

    bodyEl.appendChild(card);
    bodyEl.scrollTop = bodyEl.scrollHeight;
  }

  circle.addEventListener("click", () => box.classList.toggle("open"));
  document.getElementById("etimsCbClose").addEventListener("click", () => box.classList.remove("open"));
  document.getElementById("etimsOpenEscBtn").addEventListener("click", () => openEscalationForm(lastQuestion));

  document.getElementById("etimsCbForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = inputEl.value.trim();
    if (!q) return;

    lastQuestion = q;
    addMsg(q, "user");
    inputEl.value = "";
    const loadingMsg = addMsg("Thinking...", "bot");

    try {
      const res = await fetch(`${API_BASE}/api/chatbot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: q })
      });
      const data = await res.json();
      loadingMsg.textContent = data.reply || "I couldn't answer that.";

      if (data.needsCommittee) {
        openEscalationForm(q);
      }
    } catch {
      loadingMsg.textContent =
        "I couldn't reach the server or answer that directly. Please fill out the form below so the Conference Conveners & Student Committee can reply shortly:";
      openEscalationForm(q);
    }
  });
})();