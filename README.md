# Lalitha Naturals – Staff Salary Book

Salary, attendance, incentive and staff-document tracking for the LN-1 and LN-2 stores.

**App:** https://lalithanaturals.github.io/employee/. Open it on any phone or computer and choose *Add to Home screen* to install it like your other Lalitha Naturals apps.

## Who sees what

| | Admin PIN | Manager PIN |
|---|---|---|
| Payroll, salaries, payments, incentives | ✓ | never (not even sent to the phone) |
| Attendance entry | ✓ | per switch in Setup → Manager access |
| Add employees, upload Aadhaar / passbook / photo | ✓ | per switch |
| Edit staff, mark as left, see bank numbers, view or remove documents | ✓ | per switch (off by default) |
| Setup, themes, month locks, PINs, backup | ✓ | – |

The Google Apps Script checks every switch, so they are enforced on the server, not just hidden in the app.

## Calculation (same as the original Excel)

| Item | Formula |
|---|---|
| Per day | salary ÷ 30 |
| Absent amount | absent days × per day |
| Salary to pay | salary − absent amount − bills − advance |
| Incentive | (leave days worked × per day) + (week-offs worked × per day ÷ 2) |
| Store total | Σ salary to pay + Σ incentive + rent |

Incentives are paid every 3 months (Nov–Jan, Feb–Apr, May–Jul, Aug–Oct) with the salary of the 3rd month.

## Setup (one time)

1. Create a new Google Sheet, e.g. **LN Salary Book**.
2. **Extensions → Apps Script**, paste in all of [`SalaryBook-AppsScript.gs`](SalaryBook-AppsScript.gs), and set `ADMIN_PIN` and `MANAGER_PIN` (6+ digits, different from each other).
3. **Deploy → New deployment → Web app**, Execute as **Me**, Who has access **Anyone**, then authorize.
4. Copy the Web app URL (ends in `/exec`) and paste it into `SCRIPT_URL` near the bottom of `index.html` (or paste it into the app the first time it opens).
5. Open the app with the admin PIN → **Setup → Restore from backup** to load existing data.

To update the script later: Deploy → Manage deployments → ✏️ → Version: New version → Deploy (the URL stays the same).

## Where the data lives

- **Google Sheet, `Data` tab:** one row per record (`path`, `json`, `updated`, `by`). Salaries are under `p/admin/...`, and the script never returns those rows to the manager PIN.
- **Google Drive folder "LN Salary Book – Staff Documents":** Aadhaar, passbook, photos. The folder is private and files are served only through the script after a PIN check.
- **This repository:** app code only. No staff data, salaries or documents are stored here.

Phones check for changes every 15 seconds and whenever the app is reopened.

## Files

| File | Purpose |
|---|---|
| `index.html` | the app |
| `SalaryBook-AppsScript.gs` | Google Apps Script backend |
| `manifest.json`, `sw.js`, `icon-*.png` | install-to-home-screen and offline support |

## Managers and locking

Admin adds each manager in **Setup → Managers & auto-lock** with their name and a 4–8 digit PIN. The sign-in screen asks “Who’s using the app?”; managers sign in every time the app opens and are locked out again after the chosen idle time (1–30 minutes). Five wrong PINs pause that name for 5 minutes. Optionally, each manager sign-in also needs a 6-digit code emailed to the owner. Changing or removing a manager signs them out on every phone. Saved attendance and staff records show who saved them.

Manager PINs are stored hashed in the Apps Script's Script Properties, never in the Sheet. Until the first manager is added, the old shared manager PIN keeps working.

## Forgot the admin PIN?

On the sign-in screen tap **Forgot admin PIN? → Email me a code**. A 6-digit code goes to the Google account that owns the script (lalithanaturals@gmail.com). Enter it with a new admin PIN; your data and the manager PIN stay the same. Codes last 15 minutes, and 5 wrong codes cancel a code.
A manager who forgets their PIN asks the admin, who sets a new one in **Setup → Sharing, PINs and backup**.

## Version history

The app shows its version on the sign-in screen and in **Setup → App version**, next to the Google Script version.

| Version | Date | Changes |
|---|---|---|
| 1.7.0 | 13 Dec 2026 | Manager lock like Vendor Payments: each manager has their own name and PIN, “Who’s using the app?” sign-in, 5 wrong tries pause, optional emailed code, auto-lock after idle time, welcome card, “Saved by” names |
| 1.8.0 | 13 Dec 2026 | New “CRED NeoPOP” themes on the Design page (lime, purple, orange): pure black, white 3D press buttons, coloured card edges, Bodoni amounts |
| 1.9.0 | 13 Dec 2026 | NeoPOP themes in light and dark (Light / Dark / Auto), “Switch to Manager” button for the admin, “Log out” button for admin and managers |
| 1.9.1 | 13 Dec 2026 | Smoother menu changes on phones: highlight slides on the GPU, page appears without blur effects, no heavy page snapshot |
| 1.9.2 | 18 Dec 2026 | Sign-in screen closes straight after the PIN is accepted (no need to tap the background); admin and shared manager PINs can now be 4 to 12 digits (Google Script 1.7.1) |
| 1.6.0 | 13 Dec 2026 | Design page: 28 themes (Salary Book, Vendor Payments, My House), sharp or rounded corners, 6 fonts, light/dark/auto, animation level; sharp edges by default; smoother page transitions, scroll reveal, loading shimmer |
| 1.5.1 | 13 Dec 2026 | Clear message when Google hasn’t yet allowed reset emails |
| 1.5.0 | 13 Dec 2026 | Forgot-PIN email reset; app and script versions shown in the app |
| 1.4.0 | 1 Dec 2026 | Animations, coloured icon tiles, Sora headings |
| 1.3.0 | 1 Dec 2026 | Noir dark premium theme (default) |
| 1.2.0 | 1 Dec 2026 | GitHub Pages + Google Sheet backend, PIN logins, installable app |
| 1.1.0 | 1 Dec 2026 | Manager access switches, themes |
| 1.0.0 | 1 Dec 2026 | First version: payroll, attendance, staff documents, incentives |
