# Staff Salary Book

Salary, attendance and incentive tracking for Lalitha Naturals stores (LN-1, LN-2).

The live app is hosted on Claude: open it from its claude.ai link. This repository keeps a copy of its source code (`index.html`).

## What it does

**Admin (owner)**
- Monthly payroll for each store: salary, absent deduction, store bills, advance, net salary to pay and incentive earned
- Mark salaries paid (cash, UPI or bank transfer), and copy salary slips for WhatsApp
- Incentives worked out over 3-month quarters (Nov–Jan, Feb–Apr, May–Jul, Aug–Oct) and paid in the 4th month
- Setup: stores and rent, salary rules, month locks, theme, and an on/off switch for each thing the manager can do
- "Preview as manager" to see exactly what the manager sees

**Manager**
- Enter monthly attendance: present days, absent days, week-offs taken, leave days worked, week-offs worked, advance, store bills
- Add new employees and upload their photo, Aadhaar card, bank passbook and other documents
- Never sees salaries, payments or incentives

## Calculation (same as the original Excel)

| Item | Formula |
|---|---|
| Per day | salary ÷ 30 |
| Absent amount | absent days × per day |
| Salary to pay | salary − absent amount − bills − advance |
| Incentive | (leave days worked × per day) + (week-offs worked × per day ÷ 2) |
| Store total | Σ salary to pay + Σ incentive + rent |

## How it runs

`index.html` is a single self-contained page. Its data storage (`db`), sign-in (`user`) and file uploads (`assets`) come from the Claude artifact runtime through `window.claude.use(...)`, which provides:

- a live database shared across devices
- access rules, so salary data (`p/admin/...`) can be read and written only by the owner
- document storage for Aadhaar and passbook uploads

Opened anywhere else (for example GitHub Pages), the page shows "Open this from its claude.ai link". To host it independently, those three calls would need to be replaced with another backend such as Firebase or Supabase.

### Data layout

| Path | Who can read / write |
|---|---|
| `employees/{id}` | manager and owner |
| `entries/{YYYY-MM}_{id}` (attendance) | manager and owner |
| `months/{YYYY-MM}` (sent-to-admin) | manager and owner |
| `p/stores`, `p/locks`, `p/config` | manager reads, owner writes |
| `p/admin`, `p/admin/pay`, `p/admin/paid`, `p/admin/cycles` | owner only |

Employee data and salaries are **not** stored in this repository.
