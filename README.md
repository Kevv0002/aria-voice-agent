Manager Dashboard (Option A)

I chose Option A (Manager Dashboard) because support leads need fast operational visibility—call volume, resolution share, top reasons, and calls needing follow-up—without reading every transcript. It helps managers spot escalations, policy refusals, and latency issues early so they can tune instructions and follow up on handoffs.

Features

Voice & Text Support Calls: Start/end call controls, live transcript with per-reply latency, voice preview, and silence/handoff flows.

Voice Control Panel: Speed (0.7x–1.3x), Tone (Friendly, Formal, Empathetic), Language (Auto-detect, English, Hindi, Hinglish, plus extended regional options), Reply length (Short, Detailed), Voice selector, and Custom instructions (persisted in localStorage with reset support).

Policy Guardrails & Tool Calling: get_order_details (requires order ID + last 4 phone digits), cancel_order (code-enforced for Processing orders after confirmation), and transfer_to_human (simulated handoff with context).

Persisted Call Records & Test Helper: Structured JSON call logs, call history across reloads, sample order reference (ORD-101–ORD-106), and a reset-demo-data action.

Architecture

Browser (public/index.html)
  ├─ SpeechRecognition / speechSynthesis (client OS voices)
  ├─ Control Panel + Test Helper + Manager Dashboard (Option A)
  └─ Fetch API ──▶ Express Backend (server.js)
                     ├─ Policy & language prompt builder
                     ├─ Tool executor (code-enforced order & handoff rules)
                     ├─ Gemini generateContent (preserves thoughtSignature)
                     └─ Call log store (data/calls.json)
Local Setup

Install dependencies:

npm install


Create .env from .env.example and add your GEMINI_API_KEY (and optional GEMINI_MODEL).

Start the server:

npm start


Open http://localhost:3000 in Chrome.

Known Limitations & What Still Needs Verification

Regional TTS audio: Text output follows configured languages reasonably well, though language switching/mixing can still fumble slightly, and spoken playback depends on OS-installed browser voices.

Live edge-case verification: Barge-in under background noise, silence check-in/hangup timing, measured sub-1.5s–2s latency, and full post-deploy end-to-end checks on Render are still being finalized.

Persistence: Local JSON/in-memory state is suitable for a demo, not multi-instance production concurrency.
