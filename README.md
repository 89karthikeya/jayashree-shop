# Jayashree Boutique – E-Commerce & AI Storefront

Live Website: **[https://www.jayashree.shop/#/](https://www.jayashree.shop/#/)**

An AI-powered e-commerce web application built for a boutique fashion store client in **Hyderabad**, showcasing Bridal Wear, Ethnic Wear, Womens Wear, Western Wear, and Kids Wear.

This project was built with an AI-first workflow using **Antigravity** for development and **Google Gemini** (`@google/genai`) on the backend, alongside Firebase and Express.

## Tech Stack

- **AI & Development:** Google Gemini (`@google/genai`), Antigravity
- **Frontend:** HTML5, CSS3, Tailwind CSS, React, TypeScript, Vite
- **Backend & Auth:** Node.js, Express, Firebase Auth, Cloud Firestore
- **Payments & Deployment:** Razorpay, Vercel, Firebase Hosting

## Key Features

- **Boutique Catalog:** Dedicated collections for Bridal, Ethnic, Womens, Western, and Kids wear.
- **AI & Chatbot Support:** Gemini-backed assistant with guardrails against prompt injection and admin/credential probing.
- **User & Admin Flows:** Google/Email sign-in, order tracking, customization requests, cancellation flows, and admin collection publishing.
- **End-to-End Tests:** Automated test scripts for cancellation, customization, collection publishing, chatbot guardrails, and user stories.

## Security & Hardening

Security was tested and hardened using open-source AppSec, LLM security, and defensive tooling:

- **AppSec & Code Auditing:** Semgrep, Trivy, Shinobi, Cloudflare Security Audit
- **Web & Pen Testing:** OWASP WSTG, sqlmap, MITRE Caldera, Strix
- **AI & LLM Security:** NVIDIA Garak, Microsoft PyRIT, Promptfoo, NVIDIA NeMo Guardrails
- **Defensive Monitoring & WAF:** CrowdSec, SafeLine, MobSF

## Running Locally

### Prerequisites

- Node.js 18+

### Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and add your environment variables (such as `GEMINI_API_KEY`).
3. Start the dev server:
   ```bash
   npm run dev
   ```
4. Or run the Express server:
   ```bash
   npm start
   ```

## Author

**PVSS. Karthikeya**
- GitHub: [@89karthikeya](https://github.com/89karthikeya)
- LinkedIn: [karthikeya-pasala-555620309](https://www.linkedin.com/in/karthikeya-pasala-555620309/)
- Email: luckyoct16@gmail.com
