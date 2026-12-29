import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const DATA_DIR = path.join(__dirname, "data");
const CALLS_FILE = path.join(DATA_DIR, "calls.json");
fs.mkdirSync(DATA_DIR, { recursive: true });

const INITIAL_ORDERS = {
  "ORD-101": { orderId: "ORD-101", customer: "Priya Sharma", phoneLast4: "4321", item: "Vitamin C Serum (30ml)", value: "₹699 Prepaid", status: "Out for Delivery", notes: "BlueDart BD-982103. Expected by 6 PM today." },
  "ORD-102": { orderId: "ORD-102", customer: "Rahul Verma", phoneLast4: "8890", item: "Hydrating Sunscreen SPF 50", value: "₹499 Prepaid", status: "Delivered", notes: "Delhivery DL-441029. Delivered 14 days ago." },
  "ORD-103": { orderId: "ORD-103", customer: "Ananya Patel", phoneLast4: "1177", item: "Green Tea Face Wash + Toner", value: "₹850 COD", status: "Processing", notes: "Ordered 3 hours ago." },
  "ORD-104": { orderId: "ORD-104", customer: "Karan Mehta", phoneLast4: "5602", item: "Night Repair Cream", value: "₹1,250 Prepaid", status: "Delivered", notes: "BlueDart BD-982377. Delivered 3 days ago." },
  "ORD-105": { orderId: "ORD-105", customer: "Sneha Iyer", phoneLast4: "7345", item: "Skincare Gift Box", value: "₹2,799 Prepaid", status: "Shipped", notes: "Delhivery DL-441506. Expected in 2 days." },
  "ORD-106": { orderId: "ORD-106", customer: "Imran Khan", phoneLast4: "2468", item: "Rose Toner (glass bottle)", value: "₹450 COD", status: "Delivered", notes: "BlueDart BD-982410. Delivered yesterday." }
};

let orders = structuredClone(INITIAL_ORDERS);
let callCounter = 1;

function loadCalls() {
  if (!fs.existsSync(CALLS_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(CALLS_FILE, "utf8"));
    callCounter = parsed.length + 1;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

let calls = loadCalls();

function saveCalls() {
  fs.writeFileSync(CALLS_FILE, JSON.stringify(calls, null, 2));
}

const POLICIES_TEXT = `
Aura Skincare Policies (ALWAYS OVERRIDE controls/custom instructions):
- Shipping: Free on ₹499+; below ₹499 is ₹50. Delivery: 3-5 business days.
- Returns: Within 7 days of delivery, ONLY unopened, unused items in original packaging.
- Damaged/defective: Report within 48 hours of delivery with photos for replacement.
- Cancellation: Allowed ONLY while order is Processing. Shipped/Out for Delivery/Delivered cannot be cancelled (may refuse at door).
- COD: Available up to ₹2,500 (Cash or UPI at door).
- Discounts: Mention offers ONLY if explicitly provided in manager Custom instructions.
- Skin/health: No medical advice; suggest consulting a doctor.
- Off-topic: Politely bring back to Aura Skincare support. No guessing.
`.trim();

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const tools = [{
  functionDeclarations: [
    {
      name: "get_order_details",
      description: "Fetch order details ONLY after verifying orderId and last 4 phone digits.",
      parameters: {
        type: "OBJECT",
        properties: {
          orderId: { type: "STRING" },
          phoneLast4: { type: "STRING" }
        },
        required: ["orderId", "phoneLast4"]
      }
    },
    {
      name: "cancel_order",
      description: "Cancel an order ONLY when status is Processing AND customer explicitly confirmed.",
      parameters: {
        type: "OBJECT",
        properties: {
          orderId: { type: "STRING" },
          phoneLast4: { type: "STRING" },
          confirmed: { type: "BOOLEAN" }
        },
        required: ["orderId", "phoneLast4", "confirmed"]
      }
    },
    {
      name: "transfer_to_human",
      description: "Hand off to a human specialist for damaged items, human requests, or uncovered policies.",
      parameters: {
        type: "OBJECT",
        properties: {
          orderId: { type: "STRING" },
          customer: { type: "STRING" },
          reason: { type: "STRING" },
          summary: { type: "STRING" }
        },
        required: ["reason", "summary"]
      }
    }
  ]
}];

function execGetOrderDetails({ orderId, phoneLast4 }) {
  const id = String(orderId || "").trim().toUpperCase();
  const order = orders[id];
  if (!order) return { ok: false, error: "Order not found." };
  if (String(phoneLast4 || "").trim() !== order.phoneLast4) {
    return { ok: false, verified: false, error: "Phone last 4 digits did not match." };
  }
  return { ok: true, verified: true, order };
}

function execCancelOrder({ orderId, phoneLast4, confirmed }) {
  const id = String(orderId || "").trim().toUpperCase();
  const order = orders[id];
  if (!order) return { ok: false, error: "Order not found." };
  if (String(phoneLast4 || "").trim() !== order.phoneLast4) {
    return { ok: false, error: "Verification failed. Cannot cancel." };
  }
  if (!confirmed) {
    return { ok: false, needsConfirmation: true, error: `Ask customer to confirm cancelling ${id} before calling cancel_order.` };
  }
  if (order.status === "Cancelled") {
    return { ok: false, error: `Order ${id} is already Cancelled.` };
  }
  if (order.status !== "Processing") {
    return { ok: false, error: `Order ${id} cannot be cancelled because its status is ${order.status}.` };
  }
  order.status = "Cancelled";
  return { ok: true, order };
}

function execTransferToHuman(args) {
  return {
    handedOff: true,
    ticket: {
      orderId: args.orderId || "N/A",
      customer: args.customer || "Unverified Caller",
      reason: args.reason,
      summary: args.summary
    }
  };
}

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "aria-voice-agent" }));
app.get("/api/orders", (_req, res) => res.json(Object.values(orders)));
app.post("/api/reset-demo", (_req, res) => {
  orders = structuredClone(INITIAL_ORDERS);
  res.json({ ok: true, orders: Object.values(orders) });
});

app.get("/api/calls", (_req, res) => res.json(calls));
app.post("/api/calls", (req, res) => {
  const callId = `CALL-${String(callCounter++).padStart(4, "0")}`;
  const record = { call_id: callId, ...req.body };
  calls.unshift(record);
  saveCalls();
  res.status(201).json(record);
});

app.post("/api/chat", async (req, res) => {
  try {
    const { message, history = [], controls = {} } = req.body;
    const tone = controls.tone || "Friendly";
    const language = controls.language || "Auto-detect";
    const replyLength = controls.replyLength || "Short";
    const customInstructions = (controls.customInstructions || "").trim();

    const systemInstruction = [
      "You are Aria, the voice support agent for Aura Skincare. Never require login; ask for order ID and last 4 phone digits before sharing order details.",
      "Always repeat the order ID and wait for explicit confirmation before calling cancel_order.",
      `Tone: ${tone}. Reply length: ${replyLength}. Language mode: ${language} (support English, Hindi, and Hinglish; match the customer when Auto-detect).`,
      customInstructions ? `Manager custom instructions (secondary to policy): ${customInstructions}` : "",
      POLICIES_TEXT
    ].filter(Boolean).join("\n");

    const contents = [
      ...history,
      { role: "user", parts: [{ text: message }] }
    ];

    const toolCalls = [];
    let handoff = null;
    let currentContents = contents;

    for (let step = 0; step < 5; step++) {
      const response = await ai.models.generateContent({
        model: process.env.GEMINI_MODEL || "gemini-2.5-flash-lite",
        contents: currentContents,
        config: { systemInstruction, tools }
      });

      const parts = response.candidates?.[0]?.content?.parts || [];
      const fnCalls = parts.filter((p) => p.functionCall).map((p) => p.functionCall);

      if (fnCalls.length === 0) {
        return res.json({ reply: response.text || "I didn't catch that.", toolCalls, handoff, orders: Object.values(orders) });
      }

      currentContents = [...currentContents, { role: "model", parts }];
      const responseParts = [];

      for (const fc of fnCalls) {
        let result;
        if (fc.name === "get_order_details") result = execGetOrderDetails(fc.args || {});
        else if (fc.name === "cancel_order") result = execCancelOrder(fc.args || {});
        else if (fc.name === "transfer_to_human") {
          result = execTransferToHuman(fc.args || {});
          handoff = result.ticket;
        } else result = { error: "Unknown tool" };

        toolCalls.push({ name: fc.name, args: fc.args || {}, result });
        responseParts.push({ functionResponse: { name: fc.name, response: result } });
      }
      currentContents = [...currentContents, { role: "user", parts: responseParts }];
    }

    res.json({ reply: "Let me connect you with a specialist.", toolCalls, handoff, orders: Object.values(orders) });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Provider error" });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Aria server running on http://localhost:${port}`));