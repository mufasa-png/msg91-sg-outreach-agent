# Singapore sheet: tabs and columns (DRAFT, waiting for approval)

File name: **MSG91 Singapore Partner Pipeline**, a new spreadsheet. The UAE sheet is not touched.
Based on the UAE sheet (Partner Master A-L, and the 15 Dec owner-tab layout and values), plus the fields the agent needs.

## 1. Partner Master: one row per organisation (written by research)

| Col | Header | Filled by |
|---|---|---|
| A | Org ID (S001, S002, ...) | research |
| B | Organisation | research |
| C | Programme / unit | research |
| D | Type (same 12 values as UAE) | research |
| E | Country | research |
| F | City | research |
| G | Website | research |
| H | Fit Tier (High / Medium / Low / Drop) | research |
| I | Fit Reason | research |
| J | Public email / contact form | research |
| K | Source | research |
| L | Owner (Shristi / Divyansh / Aditi, round robin) | app |
| M | Target audience (for Mail 1) | research |
| N | Programme detail (the one specific line in Mail 1) | research |
| O | Detail source URL | research |
| P | Found on (date) | research |

## 2. Outreach: one row per organisation (the pipeline; app + owners)

Uses the UAE owner-tab fields and values (15 Dec layout), plus the agent's fields.

| Col | Header | Values / who |
|---|---|---|
| A | Org ID | app |
| B | Organisation | app |
| C | Owner | app |
| D | Org Stage | New / In outreach / In conversation / Won / Lost / Rejected (UAE values) |
| E | Stage Note | owners |
| F | Hello link | app (after Mail 1) |
| G | Email Id's | app: `email (Name, Title)`, one per line, To first |
| H | LinkedIn | app / owners |
| I | Follow-ups sent | Not sent / First email sent / Follow-up 1-4 (UAE values) |
| J | Meeting booked | owners (checkbox) |
| K | Meeting date | owners |
| L | Sign Up link | owners |
| M | Listing link | owners |
| N | GTM link | owners |
| O | Next mail | app: Mail 1-5 or none |
| P | Next mail date | app |
| Q | Hold until | app (out-of-office return date) |
| R | Do not contact | app / owners (checkbox) |
| S | Hello chat ID | app |
| T | Last message ID | app (follow-ups reply to it) |
| U | Mail 1 subject | app |
| V | Last update | app |

Columns S-V are for the agent. They can be hidden.

## 3. Mails: one row per mail (drafts, approvals, sends)

| Col | Header |
|---|---|
| A | Mail ID |
| B | Org ID |
| C | Step (1-5) |
| D | Sender (owner) |
| E | To |
| F | Cc |
| G | Subject |
| H | Body |
| I | Status: Draft / Approved / Rejected / Sent / Failed / Skipped |
| J | Due date |
| K | Approved by |
| L | Approved at |
| M | Sent at |
| N | Test mode (Yes / No) |
| O | Sent to (the real address used: the test inbox in test mode) |
| P | Error |

## 4. Contacts: one row per person

| Col | Header |
|---|---|
| A | Org ID |
| B | Name |
| C | Title |
| D | Email |
| E | Role: To / Cc / Senior Cc |
| F | LinkedIn |
| G | Source: Apollo / Public |
| H | Email status: verified / catch-all / bounced / left |
| I | Found on |
| J | Apollo credits used |

## 5. Alerts: replies and problems

| Col | Header |
|---|---|
| A | Alert ID |
| B | Org ID |
| C | Type: Reply / Out of office / Bounce / Unsubscribe / Referral / Failure |
| D | From |
| E | Short summary (no full mail text) |
| F | Hello link |
| G | Received at |
| H | Handled by |
| I | Handled at |

## 6. Runs: the log

| Col | Header |
|---|---|
| A | Run ID |
| B | Type: Research / Contacts / Drafts / Send / Replies |
| C | Started |
| D | Finished |
| E | Result: OK / Failed |
| F | Count |
| G | Apollo credits |
| H | Error |

## 7. Owner tabs: Shristi, Divyansh, Aditi (view only)

Each owner's rows from Outreach, filled by a formula. Owners edit in the app or in the Outreach tab. Formula views can't be typed into.

## 8. Lists + Legend

Dropdown values (Type, Tier, Stage, Follow-ups sent, Owner) and a short guide, as in the UAE sheet.

Dashboard: later, once there is data.
