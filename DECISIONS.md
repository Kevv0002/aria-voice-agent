# Decisions

- **Who uses this:** Aura Skincare customers (via voice/text) and support managers (via the control panel and dashboard).
- **Three choices and what we rejected:**
  1. Browser Web Speech API over paid realtime pipelines to keep setup free and fast.
  2. Server-side tool enforcement in server.js over prompt-only cancellation rules.
  3. JSON file persistence (data/calls.json) over a separate database for prototype simplicity.
- **One thing AI got wrong and how we caught it:** Early tests allowed cancellation attempts without verifying order status or last-4 phone digits in code; caught via API checks and enforced in execCancelOrder.
- **What breaks first at 50 concurrent calls:** In-memory order state, synchronous fs.writeFileSync on data/calls.json, and Gemini rate limits.
