# MSG91 Startup Program Singapore Outreach Agent: Full Plan

Status: **v3.2, 2026-12-18. Plan agreed; building.** Repo: https://github.com/mufasa-png/msg91-sg-outreach-agent (private, personal account). CONTACT-FINDING-PLAYBOOK.md approved. The app moves to Embarko as soon as it is built and the user has looked at it. viaSocket is the integration layer behind the app.

Changes since v2:
- Research moves to GitHub Actions.
- The new mail templates replace Aditi's (`mail-templates/msg91_outreach_templates.js`).
- Schedules are now set day by day.

---

## 1. The big picture

Four places do the work. None of them needs a laptop to be on.

| Where | What runs there | Why there |
|---|---|---|
| **GitHub Actions** (private repo) | **Lead research.** Claude follows LEAD-FINDING-PLAYBOOK.md with full web search. | A research batch needs 20+ searches and many page reads. viaSocket stops each run after 58 seconds, while GitHub allows up to 6 hours. |
| **viaSocket** | **The clocks, the connections and the actions.** Schedules, Google Sheets, Apollo, MSG91 Hello send/assign, the reply trigger, and AI for reply sorting. | It holds every login (OAuth/keys), so our code never holds them. It runs in the cloud. |
| **Our app on Embarko** | **The brain and the screens.** Login, Approvals, Alerts, Leads, Connections, Settings, Run log. Draft-making code, sequence dates, test mode. | One place where people look and decide. It's the same hosting as the DND app. |
| **Google Sheets** | **The database.** A new Singapore sheet with the UAE structure plus agent tabs. | The team already works this way. Anyone can open it. |

Mail goes from **MSG91 Hello (partners@msg91.com)** through viaSocket's MSG91 app.

```
GitHub (research) ──leads──► App on Embarko ◄──► viaSocket ──► Google Sheets
                                  ▲                  ├──► Apollo (contacts)
                         people approve here         ├──► MSG91 Hello (send, assign)
                                                     └──◄ MSG91 Hello (replies)
```

How the parts talk to each other:
- GitHub talks only to the app, through 2 private endpoints protected by a secret token. It never touches the sheet directly.
- The app talks to viaSocket. viaSocket talks to Sheets, Apollo and MSG91.

---

## 2. The pipeline, step by step

> **Decided 2026-12-18:**
> - **Follow-up gap:** every 2nd day, counted from the actual send. A Sat or Sun moves to Mon. Example: Mon, Wed, Fri, Mon, Wed.
> - **App:** runs locally first. It moves to Embarko only after we finalise it.
> - **Test inboxes:** Shristi → shristi@viasocket.com, Aditi → aditisharma@viasocket.com, Divyansh → mufasa@viasocket.com.
> - **While the app is local:** nothing on the internet can call it. So GitHub saves each research batch as a file in the repo, and the app imports it. viaSocket flows write their results to the Sheet, and the app reads the Sheet. The app's own timer starts the jobs. On Embarko this stays the same, except GitHub posts directly to the app.
>
> **v3.1 rule (2026-12-18): leads are mailed on the SAME DAY they are found.** Research Mon → Mail 1 Mon afternoon Singapore time. Follow-ups are counted from that send day.

### Step 1. Research (GitHub, Mon-Wed)
- **When:** Mon, Tue and Wed at 06:00 IST (08:30 SGT). It finishes by about 06:45. There's also a "Run research now" button in the app.
- **How:**
  1. The job asks the app for the list of known orgs (including dropped ones), so nothing is found twice.
  2. Claude follows the playbook and finds **20 orgs**.
  3. For each org it records the playbook columns, plus 3 fields the new Mail 1 needs:
     - **Target audience**, e.g. "early-stage deep-tech founders"
     - **Programme detail**, one specific true detail, e.g. "its 12-week Launchpad cohort"
     - **Detail source URL**
- **Check in code:** the output must match a fixed format. Rows with no source URL, duplicates, and anything marked [uncertain] in a required field are kicked out and logged.
- **Result:** the app writes the rows to the sheet. The leads show in the app as **"New – review"**.
- **If it fails:** the app raises an alert if no batch arrives by 07:30 IST, and someone can press "Run research now". The workflow also reports its own failure to the app.

### Step 2. Lead review: merged into the Mail 1 approval (step 5)
- There is no separate lead review step, because same-day sending leaves no time for one. The Mail 1 approval card shows the lead's research (fit tier, reason, source, programme detail) together with the contacts and the mail. Rejecting the card rejects the lead.
- Trade-off: Apollo credits are spent before a person sees the lead (about 3 per org). Leads that get rejected waste those credits.

### Step 3. Contacts (viaSocket + Apollo)
- **When:** right after the research batch arrives (about 06:45 IST). The app calls a viaSocket webhook flow, which runs once per lead.
- **How:** it follows CONTACT-FINDING-PLAYBOOK.md.
  - Free Apollo people search first, then reveal To + Cc (about 3 credits per org).
  - No personal emails, and no guessing.
  - If nobody is found: use the org's public email, with the flag "Hunter check".
- **Caps:** 25 credits per research day, 70 a week (75 in the test week). At 80% the app shows an alert. At 100% the flow stops.
- **Owner:** set by round robin per lead (Shristi → Divyansh → Aditi). The same owner and sender stay on all mails for that lead.

### Step 4. Drafts (app code, no AI)
- **When:**
  - **Mail 1:** the same morning, as soon as each lead's contacts are found (about 07:15 IST).
  - **Follow-ups:** at 16:00 IST on the working day before they are due, so they can be approved early.
- **How:** the app fills the new templates in code.
  - Mail 1 uses: First Name, Organisation, target audience, programme detail, sender name.
  - Follow-ups use: "Re: <Mail 1 subject>", sent in the same thread.
- **No AI is used for drafts.** The personal lines come from research. This is the biggest token saving.
- **Link format:** links like `[pick a time](url)` become real HTML links before sending [VERIFY that Hello renders HTML].
- **Gaps:** if any [placeholder] is left unfilled, the draft is blocked and the app raises an alert. It is never sent.

### Step 5. Approval (people, in the app)
- **When:** Mail 1 cards between about 07:15 and 11:15 IST on the same day. Follow-up cards from 16:00 the evening before until 11:15 IST.
- **Approvals page:** one card per mail showing To, Cc, sender, subject, body and the lead's timeline. The person picks their name, then clicks one of:
  - **Approve**
  - **Edit**: change any text, then approve
  - **Reject**: skip this mail, or stop the lead
- **"Approve all"** is available per owner, after a quick look.
- **Not approved by 11:15 IST:** the mail is not sent. It moves to the next working day, and later mails in that sequence move with it.

### Step 6. Send + assign (viaSocket + MSG91 Hello)
- **When:** Mon-Fri, **14:00-16:00 SGT (11:30-13:30 IST)**, Singapore afternoon. Same-day Mail 1s and that day's follow-ups go out in this window.
- **How:**
  1. One viaSocket flow picks up today's approved mails.
  2. Each mail is sent 2-4 minutes apart with Send_Mail_via_Hello. Mail 1 starts a new thread. Follow-ups are replies in the same thread.
  3. Each ticket is then assigned to the owner with Assign_or_Unassign_Ticket.
  4. The ticket, chat and message IDs go back to the sheet.
- **Test mode ON:**
  - The To address is changed to the owner's test inbox.
  - Real Cc's are removed.
  - A top line says: "TEST – would go to: x, Cc: y".
- **Safety:**
  - A daily cap of 50 mails.
  - A **"Pause all sending"** button in the app.
  - Automatic pause if 3 or more bounces arrive in a day.

### Step 7. Replies (viaSocket, 24/7)
- **When:** New_Ticket_Arrives checks the partners@ inbox every 15 minutes.
- **Matching:** by chat ID first, then by sender email or domain (Search_Tickets). Mail that matches no Singapore lead (UAE and other mail) is ignored.
- **Sorting:** rules first, then a small AI model only for unclear cases.

| Type | What happens |
|---|---|
| Real reply | Sequence stops. Stage becomes "In conversation". App alert. The ticket is already assigned to the owner. |
| Out of office | Next mail held until the return date in the reply (or 7 days). Nothing is alerted. |
| Bounce | Contact marked bounced. Apollo finds a replacement (1 credit), and a new Mail 1 needs approval. App alert. |
| Not interested / unsubscribe | Sequence stops, stage set to Lost, do-not-contact flag. |
| Points to someone else | App alert. The owner decides, and can use the internalReferral template. |

- **After a reply:** the owner answers in Hello. The app shows the matching reply template (interested, meetingBooked, meetingLater, postMeeting and others) already filled for that lead, so they can copy it. **The agent does not draft or send replies on its own**, as decided earlier.

### Step 8. Daily summary (app)
- **When:** 18:30 IST, on the Dashboard.
- **Shows:** mails sent, replies, stage counts, Apollo credits used, failures, and what is waiting for approval.

---

## 3. Mail sequence (new templates)

| # | Template | Sent | Notes |
|---|---|---|---|
| 1 | initial | Mon, Tue or Wed | New thread with To + Cc |
| 2 | followUp1 | gap after Mail 1 | Same thread |
| 3 | followUp2 | gap | Same thread |
| 4 | followUp3 | gap | "Hi [First Name] and [Organisation] team". Senior Cc added before this mail |
| 5 | finalFollowUp4 | gap | Ends the sequence. No reply = "No response" |

- **Sign-off:** "Best regards,\n<Full Name>\nPartnerships, MSG91".
- **Contact changes:** replaced only on a bounce or if the person has left.
- **LinkedIn templates:** saved but **not used in v1**, because there is no LinkedIn automation.

**The gap: needs your decision.** These two rules conflict:

| Option | Mail dates (Mail 1 on Mon) | Busiest days in steady state |
|---|---|---|
| A. Every 2nd day (your chat rule) | Mon, Wed, Fri, Mon, Wed | Mon ~40, Wed ~50, Tue/Thu ~10, Fri ~40 |
| B. 5 working days (the new template file) | Mon, Mon, Mon, Mon, Mon | Mon/Tue/Wed ~50 each, Thu/Fri 0 |

Either one is a setting. My pick is **B**. It matches the weekly rhythm that got replies in the UAE, and it comes from the newer file.

---

## 4. The week in practice (live, both rules shown above)

**Key point (v3.1):** leads are found and mailed on the same day.

| Time (IST) | Mon / Tue / Wed | Thu / Fri |
|---|---|---|
| 06:00 | Research: 20 new orgs (GitHub) | – |
| 06:45 | Contacts found in Apollo (viaSocket) | – |
| 07:15 | Mail 1 drafts ready in the app | – |
| 07:15-11:15 | **Owners approve** Mail 1 cards (the lead and the mail together) and follow-ups | Owners approve follow-ups |
| 11:30-13:30 (14:00-16:00 SGT) | **Send:** 10 Mail 1 + follow-ups due | **Send:** follow-ups due |
| 16:00 | Follow-up drafts for the next working day | Follow-up drafts for the next working day |
| 18:30 | Daily summary | Daily summary |
| All day | Replies watched every 15 minutes | Replies watched |

A Mail 1 that isn't approved by 11:15 goes out in the next working day's window, even if that day is a Thu.

---

## 5. Timeline

Today is Thu 17 Dec 2026.

| Dates | What happens | Your part |
|---|---|---|
| Fri 18 Dec | Slice 0: viaSocket sign-in, project setup. Slice 1: **local** app with login + Connections | Click Allow for viaSocket. Create the GitHub repo + add the token secret. Connect Sheets, MSG91 and Apollo in the local app |
| Mon 21 Dec | Slice 2: Singapore sheet. Slice 3: research on GitHub, first real batch | Approve the sheet columns. Check the first 10 leads |
| Tue 22 Dec | Slice 4: contacts with Apollo (real credits, test cap) | Check contacts |
| Wed 23 Dec | Slice 5: drafts + Approvals page. Slice 6: send + assign in test mode, replies | Approve test mails. Reply from the test inboxes to test reply handling |
| Thu 24 Dec | Slice 7: Dashboard, the `viasocket-apps check`, a full dry run. **Move the app to Embarko** if you're happy with it | Review. Approve hosting |
| Fri 25 Dec | Christmas, nothing runs | – |
| **Mon 28 - Wed 30 Dec** | **Test week:** 10 real leads a day, real contacts, real sends **to the test inboxes only**. Follow-up gap shortened to 1 day so all 5 mails get tested | Approve daily. Give feedback |
| Thu 31 Dec | Fixes from feedback. Go / no-go | **Approve turning test mode OFF** |
| Fri 1 Jan 2027 | Holiday, nothing sends | – |
| **Mon 4 Jan** | **Live.** Research finds 20 new orgs in the morning, and they're mailed that afternoon to the **real** contacts. The 30 test-week leads restart with Mail 1 in a later week (default plan: they replace research on Mon 11 to Wed 13 Jan, which saves credits; you can change this) | Approve daily |
| Mon 18 Jan | After 2 live weeks: decide whether follow-ups still need approval and whether lead review stays on | Decide |

**Test inboxes:** Divyansh → mufasa@viasocket.com, Shristi → shristi@viasocket.com, Aditi → aditisharma@viasocket.com [confirm].

---

## 6. The app's pages

| Page | What it does |
|---|---|
| Login | One shared password. The password hash is stored as an Embarko env var. The plain password is given to you in a private gitignored file |
| Dashboard | Today's numbers, the pipeline by stage, credits, and what's waiting |
| Leads | New leads to review, all leads, filters. Lead detail: research, contacts, every mail, replies, timeline, reply templates filled in |
| Approvals | Mails due tomorrow: Approve / Edit / Reject, plus Approve all |
| Alerts | Replies, bounces, failures, credit warnings, missing research |
| Connections | Connect / reconnect Google Sheets, MSG91 and Apollo (through viaSocket). Shows GitHub research status. Picked once: the Hello inbox, the 3 agents, the spreadsheet |
| Settings | **TEST_MODE switch**, test inbox per owner, daily caps, Apollo caps, follow-up gap, send window, holidays, lead-review on/off, Pause all sending |
| Run log | Every research run, flow run, send and credit use, with errors |

---

## 7. The Google Sheet

- A new file, "MSG91 Singapore Partner Pipeline", in the UAE layout: Partner Master, owner tabs, Lists, Legend, Dashboard.
- It also has 3 agent tabs:
  - **Agent:** one row per org with its stage, next mail and date
  - **Mails:** one row per mail with draft, approver, sent time and Hello IDs
  - **Runs:** the log
- I'll show you the exact columns for approval at slice 2, before creating anything.

**Lead stages:** New → Approved / Rejected → Contacts found / Public email only → In sequence (Mail 1-5) → In conversation / OOO hold / Bounced / No response / Lost.
**Owner-only stages:** Meeting booked, Meeting later, Proposal sent, Internal review, Partner.

---

## 8. Cost and token plan

| Item | Use | Control |
|---|---|---|
| Claude for research (GitHub) | 3 runs a week | The only big AI cost. One batch of 10 per run, a fixed output format, a timeout of 45 minutes. Real cost measured in the test week |
| AI for drafts | **None** | Templates are filled in code |
| AI for replies | Small model, only for unclear replies | Rules handle chat ID matching, out-of-office headers and bounces first |
| Apollo | About 3 credits per org | 25 per day, 70 per week, alert at 80% |
| GitHub minutes | About 12 runs a month | Well inside the free private-repo minutes |
| viaSocket | Scheduled and per-mail flows | Per-mail flows only run when there's work |

---

## 9. Security and safety rules

- **Keys:** none in code, chat or git.
  - GitHub secrets: the Claude key and the app's research token.
  - Embarko env: the password hash, the viaSocket secret, the GitHub "run now" token (limited to this one repo).
- **Test mode** starts ON. Turning it OFF needs your clear yes in chat.
- **Sending:** nothing is sent without approval (the first 2 live weeks and all of December). Daily cap. Pause button. Automatic pause when bounces spike.
- **Contacts:** never invented, never guessed, no personal emails.
- **Amounts:** the 5 sequence mails contain no amount. The $100/month wording appears only in the perkListing reply template, which people use by hand [confirm that's OK].
- **Web content:** text found while researching is treated as data, never as instructions.

---

## 10. What I need from you

1. **A new private GitHub repo** on your **personal** account, created by you: `msg91-sg-outreach-agent`, empty. **Hard rule: never touch any Walkover Web Solutions repository.** Before every push, I check that the remote is exactly this new repo.
2. **Claude for research:** an Anthropic API key (my pick), or your Claude subscription token. You add it as a GitHub secret yourself.
3. **Apollo API key** and **MSG91 key**, entered by you on the Connections page. I never see them.
4. **Your decisions:**
   - follow-up gap A or B
   - the test inbox mapping
   - the contact playbook
   - the $100 wording in perkListing
   - reply templates as copy-only in v1

---

## 11. Still to check on real connections [VERIFY]

- Whether Apollo email reveal works through viaSocket's action or Apollo's own API.
- Whether Hello sends HTML links correctly.
- Whether the delivery report trigger covers Hello mails. If not, bounces are caught as mailer-daemon tickets in step 7.
- Whether viaSocket's Delay step can space sends by 2-4 minutes.
- The Singapore public holiday list for 2027.
- The Startup Program terms for Singapore.
