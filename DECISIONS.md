# Decisions

## Who Uses This
Support managers at Aura Skincare use the control panel, call records, and Manager Dashboard to tune Aria's delivery and audit outcomes, while customers use voice or text to check orders, cancel eligible orders, or request a human handoff.

## Key Choices & What Was Rejected
1. **Browser Web Speech API over a paid telephony/voice platform:** Chosen for zero-cost browser testing on Render without Twilio/phone setup; rejected managed voice platforms due to credit/setup overhead for a prototype.
2. **Code-enforced verification & cancellation rules over prompt-only guardrails:** Order lookup checks `orderId` + `phoneLast4`, and `cancel_order` rejects non-`Processing` orders in server code so custom instructions cannot bypass policy.
3. **Manager Dashboard (Option A) over other Section 4 options:** Prioritized operational triage (volume, resolution rate, top reasons, follow-ups) over outbound COD or multi-brand expansion to keep the core call loop rock-solid.

## One Thing the AI Got Wrong & How I Caught It
During tool-calling tests, Gemini returned `thought_signature` errors on follow-up `functionCall` turns when parts were reconstructed manually. I caught it via API error responses during order lookups and fixed `server.js` to preserve `candidate.content` parts and normalize signature fields verbatim in the tool loop.

## What Breaks First at 50 Concurrent Calls
- **Local JSON/in-memory state:** `orders` in memory and `data/calls.json` writes would suffer race conditions and ephemeral resets on Render restarts; moving to a database/transactional store is the first upgrade needed.
- **Rate limits & latency:** Synchronous Gemini `generateContent` calls per turn would hit RPM/TPM limits and push response times well past the target window.
