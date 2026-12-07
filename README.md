# J.A.R.V.I.S. — AI Work Assistant

**Created and developed by Sokhoeurn Ham**

J.A.R.V.I.S. is an AI-powered work-support assistant created and developed by Sokhoeurn Ham, a member of the Property Setup and IT Department at ZAP ZEAL ASPIRATION PARTNER ASIA CO., LTD.

The system is designed to improve workplace productivity, support property setup and IT operations, streamline guest communication, assist team collaboration, and centralize business workflows through artificial intelligence.

### Developer Profile
- **Name:** Sokhoeurn Ham
- **Department:** Property Setup and IT Department
- **Organization:** ZAP ZEAL ASPIRATION PARTNER ASIA CO., LTD.
- **Project Role:** Creator, Developer & Project Owner
- **Project:** J.A.R.V.I.S. — ZAP AI Work Assistant

### Core Mission
To build an intelligent workplace assistant that connects AI, property operations, technology, automation, and team collaboration into one centralized workspace.

A Next.js web app and Electron Windows desktop application powered by Gemini AI and MySQL.

## Requirements
- Windows 10/11
- Node.js 20.9 or later (Node 22 or 24 LTS is recommended)
- npm
- Google AI Studio API key: https://aistudio.google.com/api-keys

## 1. Install
Open CMD in this folder:

```cmd
npm install
```

## 2. Configure Gemini
Copy `.env.example` to `.env.local`:

```cmd
copy .env.example .env.local
```

Open `.env.local` and replace `replace_with_your_gemini_api_key` with your own key. Keep this file private. Do not upload it to GitHub or share screenshots containing the key.

The default model is `gemini-2.5-flash`. If your AI Studio account does not offer it, use a model name currently available to your account.

## 3. Run the web app
```cmd
npm run dev
```
Open http://localhost:3000

## 4. Run the desktop development app
Stop the web server first, then run:

```cmd
npm run desktop:dev
```

This starts Next.js and opens an Electron window. The desktop development app uses the local Next.js server.

## Default Login Accounts
Sign in on the login screen using **Login ID or Username** and **Password**:

| Login ID | Password | Role | Permissions |
| --- | --- | --- | --- |
| `Admin1` | `AdminPassword123!` | Admin | Create groups, add/remove members across all groups, chat with AI & teams |
| `Manager1` | `ManagerPassword123!` | Manager | Create groups, add/remove members in managed groups, chat with AI & teams |
| `Staff1` | `StaffPassword123!` | Staff | Chat with AI and participate in assigned groups |

> Change these default passwords before deploying beyond local development.

## 5. Build Windows installer
```cmd
npm run build:desktop
```
The installer will be generated in the `release` folder. Test the installer on your Windows computer before distributing it.

## Project layout
- `src/app/page.tsx`: assistant dashboard
- `src/app/api/chat/route.ts`: server-side Gemini API route
- `src/lib/knowledge.ts`: starter ZAP knowledge and response rules
- `desktop/main.cjs`: Electron desktop wrapper
- `.env.local`: private Gemini API configuration

## Current limitations
This is a local-development starter, not a production-ready multi-user company system.
- Gmail, Slack, Airbnb, Booking.com and Mstay are NOT connected.
- The assistant drafts content only; it does not send messages.
- There is no user login, role management, database, audit log or rate limiting yet.
- Do not enter real guest personal data or confidential company information until access controls, data retention and security are implemented.
- Before deploying publicly, add authentication, server-side authorization, rate limiting, secure persistent storage, audit logging and an approved company data policy.
- Do not expose the API endpoint publicly without those protections.

## Troubleshooting
- `GEMINI_API_KEY is not configured`: check `.env.local`, then restart `npm run dev`.
- Model unavailable: set `GEMINI_MODEL` to a model listed for your AI Studio account.
- Quota or billing error: check AI Studio usage and project billing.
- Port 3000 in use: stop the other Next.js process.


## Desktop app API key
The packaged Windows desktop app reads its private Gemini settings from a file in your Windows user profile. On first launch it shows the exact file path. Create `config.env` at that path with:

```env
GEMINI_API_KEY=your_real_key
GEMINI_MODEL=gemini-2.5-flash
```

This keeps the key outside the installed application folder. Do not share this file.
