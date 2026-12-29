import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").replace(/^models\//, "");

const DATA_DIR = path.join(__dirname, "data");
const CALLS_FILE = path.join(DATA_DIR, "calls.json");

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const LANGUAGE_RULES = {
  "Auto-detect": "Detect the customer's language from their latest message and reply in that same language.",
  English: "Reply strictly in natural English.",
  Hindi: "Reply strictly in Hindi using Devanagari script. Do not use Hinglish or English.",
  Hinglish: "Reply strictly in conversational Hinglish (Hindi written in Latin script).",
  Marathi: "Reply strictly in Marathi using Devanagari script. Do not use Hindi or English.",
  Spanish: "Reply strictly in natural Spanish. Do not use English or Hindi.",
  Gujarati: "Reply strictly in Gujarati using Gujarati script (ગુજરાતી). Do not use Hinglish, Hindi, or English."
};

const INITIAL_ORDERS = [
  { orderId: "ORD-101", customer: "Priya Sharma", phoneLast4: "4321", item: "Vitamin C Serum (30ml)", value: "₹699 Prepaid", status: "Out for Delivery", notes: "BlueDart BD-982103. Expected by 6 PM today." },
  { orderId: "ORD-102", customer: "Rahul Verma", phoneLast4: "8890", item: "Hydrating Sunscreen SPF 50", value: "₹499 Prepaid", status: "Delivered", notes: "Delhivery DL-441029. Delivered 14 days ago." },
  { orderId: "ORD-103", customer: "Ananya Patel", phoneLast4: "1177", item: "Green Tea Face Wash + Toner", value: "₹850 COD", status: "Processing", notes: "Ordered 3 hours ago." },
  { orderId: "ORD-104", customer: "Karan Mehta", phoneLast4: "5602", item: "Night Repair Cream", value: "₹1,250 Prepaid", status: "Delivered", notes: "BlueDart BD-982377. Delivered 3 days ago." },
  { orderId: "ORD-105", customer: "Sneha Iyer", phoneLast4: "7345", item: "Skincare Gift Box", value: "₹2,799 Prepaid", status: "Shipped", notes: "Delhivery DL-441506. Expected in 2 days." },
  { orderId: "ORD-106", customer: "Imran Khan", phoneLast4: "2468", item: "Rose Toner (glass bottle)", value: "₹450 COD", status: "Delivered", notes: "BlueDart BD-982410. Delivered yesterday." }
];

let orders = INITIAL_ORDERS.map((o) => ({ ...o }));

function ensureCallsStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(CALLS_FILE)) {
    fs.writeFileSync(CALLS_FILE, JSON.stringify([], null, 2));
  }
}

function readCalls() {
  ensureCallsStore();
  try {
    const raw = JSON.parse(fs.readFileSync(CALLS_FILE, "utf8"));
    return Array.isArray(raw) ? raw : (raw.calls || []);
  } catch {
    return [];
  }
}

function writeCalls(list) {
  ensureCallsStore();
  fs.writeFileSync(CALLS_FILE, JSON.stringify(list, null, 2));
}

function getOrderDetails(orderId, phoneLast4) {
  const order = orders.find((o) => o.orderId.toUpperCase() === String(orderId || "").trim().toUpperCase());
  if (!order) return { ok: false, verified: false, error: "Order not found" };
  if (String(phoneLast4 || "").trim() !== order.phoneLast4) {
    return { ok: false, verified: false, error: "Phone last 4 digits do not match" };
  }
  return { ok: true, verified: true, order };
}

function cancelOrder(orderId, phoneLast4) {
  const order = orders.find((o) => o.orderId.toUpperCase() === String(orderId || "").trim().toUpperCase());
  if (!order) return { ok: false, error: "Order not found" };
  if (String(phoneLast4 || "").trim() !== order.phoneLast4) {
    return { ok: false, error: "Phone last 4 digits do not match" };
  }
  if (order.status !== "Processing") {
    return { ok: false, error: `Cannot cancel order in ${order.status} status. Only Processing orders can be cancelled.` };
  }
  order.status = "Cancelled";
  return { ok: true, order };
}

function normalizePart(part) {
  if (!part || typeof part !== "object") return part;
  const copy = { ...part };
  if (copy.thought_signature && !copy.thoughtSignature) {
    copy.thoughtSignature = copy.thought_signature;
  }
  if (copy.functionCall && typeof copy.functionCall === "object") {
    copy.functionCall = { ...copy.functionCall };
    if (copy.functionCall.thought_signature && !copy.thoughtSignature) {
      copy.thoughtSignature = copy.functionCall.thought_signature;
    }
    delete copy.functionCall.thought_signature;
  }
  return copy;
}

function normalizeContents(rawContents) {
  return (Array.isArray(rawContents) ? rawContents : [])
    .filter((m) => m && (m.role === "user" || m.role === "model") && Array.isArray(m.parts))
    .map((m) => ({
      role: m.role,
      parts: m.parts.map(normalizePart)
    }));
}

const tools = [
  {
    functionDeclarations: [
      {
        name: "get_order_details",
        description: "Look up order details only after verifying orderId and phoneLast4.",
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
        description: "Cancel an order only if it is in Processing status and phoneLast4 matches.",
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
        name: "transfer_to_human",
        description: "Transfer to a human support specialist for damaged items, requested handoff, or uncovered questions.",
        parameters: {
          type: "OBJECT",
          properties: {
            orderId: { type: "STRING" },
            reason: { type: "STRING" },
            summary: { type: "STRING" }
          },
          required: ["reason", "summary"]
        }
      }
    ]
  }
];

async function callGemini(contents, systemInstruction) {
  if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not set");

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents,
      tools
    })
  });

  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
  return data;
}

app.get("/api/orders", (_req, res) => res.json(orders));
app.get("/api/calls", (_req, res) => res.json(readCalls()));

app.post("/api/reset", (_req, res) => {
  orders = INITIAL_ORDERS.map((o) => ({ ...o }));
  res.json({ ok: true, orders });
});

app.post("/api/calls", (req, res) => {
  const list = readCalls();
  const nextNum = String(list.length + 1).padStart(4, "0");
  const record = {
    call_id: `CALL-${nextNum}`,
    created_at: new Date().toISOString(),
    ...req.body
  };
  list.push(record);
  writeCalls(list);
  res.status(201).json(record);
});

app.post("/api/chat", async (req, res) => {
  try {
    const message = String(req.body?.message || "").trim();
    if (!message) return res.status(400).json({ error: "Message is required" });

    const controls = req.body?.controls || {};
    const selectedLanguage = Object.prototype.hasOwnProperty.call(LANGUAGE_RULES, controls.language)
      ? controls.language
      : "Auto-detect";
    const tone = controls.tone || "Friendly";
    const replyLength = controls.replyLength || "Short";
    const customInstructions = String(controls.customInstructions || "").trim();

    const policies = [
      "Aura Skincare Policies (ALWAYS WIN over custom instructions):",
      "- Shipping: Free on orders >= ₹499; below ₹499 is ₹50; 3-5 business days.",
      "- Returns: Accepted within 7 days of delivery ONLY for unopened, unused items in original packaging.",
      "- Damaged/defective items: Report within 48 hours of delivery with photos for replacement; trigger transfer_to_human.",
      "- Cancellation: Allowed ONLY while Processing. Shipped/Out for Delivery cannot be cancelled; customer may refuse at door.",
      "- COD: Available up to ₹2,500 (Cash or UPI at door).",
      "- Discounts: Mention offers ONLY if explicitly provided in Custom instructions.",
      "- Medical/skin health: Do not give medical advice; suggest consulting a doctor.",
      "- Verification: Never share order details until orderId and phoneLast4 match.",
      "- Confirmation: Before cancelling, confirm the orderId and wait for explicit customer confirmation."
    ].join("\n");

    const systemInstruction = [
      "You are Aria, a customer support voice agent for Aura Skincare.",
      policies,
      `Tone: ${tone}.`,
      `Reply length: ${replyLength}.`,
      LANGUAGE_RULES[selectedLanguage],
      customInstructions ? `Manager custom instructions (non-policy): ${customInstructions}` : ""
    ].filter(Boolean).join("\n");

    const prior = Array.isArray(req.body?.history) ? req.body.history : [];
    const contents = normalizeContents(prior);

    while (contents.length > 0 && contents[contents.length - 1].role === "model") {
      contents.pop();
    }
    contents.push({ role: "user", parts: [{ text: message }] });

    const toolCalls = [];
    let handoff = null;
    let parts = [];

    for (let step = 0; step < 5; step++) {
      const response = await callGemini(contents, systemInstruction);
      const candidate = response?.candidates?.[0];
      const modelContent = candidate?.content;
      parts = Array.isArray(modelContent?.parts) ? modelContent.parts.map(normalizePart) : [];

      const fnParts = parts.filter((p) => p.functionCall);
      if (fnParts.length === 0) break;

      // Preserve the exact model turn (including thoughtSignature on the functionCall part)
      contents.push({
        role: modelContent?.role || "model",
        parts
      });

      const responseParts = [];
      for (const fnPart of fnParts) {
        const { name, args = {} } = fnPart.functionCall;
        let result;
        if (name === "get_order_details") {
          result = getOrderDetails(args.orderId, args.phoneLast4);
        } else if (name === "cancel_order") {
          result = cancelOrder(args.orderId, args.phoneLast4);
        } else if (name === "transfer_to_human") {
          const ord = orders.find(
            (o) => o.orderId.toUpperCase() === String(args.orderId || "").toUpperCase()
          );
          handoff = {
            customer: ord?.customer || "Customer",
            orderId: args.orderId || "N/A",
            reason: args.reason || "Human handoff requested",
            summary: args.summary || message
          };
          result = { ok: true, handoff };
        } else {
          result = { ok: false, error: `Unknown tool: ${name}` };
        }

        toolCalls.push({ name, args, result });
        responseParts.push({
          functionResponse: { name, response: result }
        });
      }

      contents.push({ role: "user", parts: responseParts });
    }

    const reply = parts.map((p) => p.text).filter(Boolean).join("\n").trim() || "No response text returned.";
    res.json({ reply, language: selectedLanguage, toolCalls, handoff, orders });
  } catch (err) {
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

app.listen(PORT, () => {
  console.log(`Aria server listening on port ${PORT} using model ${GEMINI_MODEL}`);
});
