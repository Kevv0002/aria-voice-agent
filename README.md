# Aria - Aura Skincare Voice Agent

## Setup
1. npm install
2. Copy .env.example to .env and set GEMINI_API_KEY.
3. npm start and open http://localhost:3000

## Architecture
Browser (Web Speech / Controls / Dashboard) -> Express (server.js) -> Gemini API -> Orders + data/calls.json

## Option A: Manager Dashboard
Built for Aura Skincare support managers to monitor call volume, resolution rate, top intents, average latency, and follow-up handoffs at a glance. It helps supervisors spot policy escalations and inspect past calls after a refresh without digging through raw logs.

## Known Gaps / Notes
- Browser SpeechRecognition and SpeechSynthesis vary by OS and Chrome voice availability.
