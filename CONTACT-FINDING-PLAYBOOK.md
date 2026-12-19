# MSG91 Startup Program: Contact-Finding Playbook for the Singapore Agent

The Singapore version of the UAE/KSA contact-finder prompt, rewritten as a step the agent runs on its own. Read it together with LEAD-FINDING-PLAYBOOK.md (which org to pick) and the mail sequence (what gets sent).

Status: DRAFT, 2026-12-17. The user has not approved it yet.

---

## 1. Role

For each Singapore partner organisation, this step finds the right people at that partner and gets their emails from Apollo. It finds and records contacts. It never sends anything.

## 2. Context

- MSG91 is a cloud communication platform (CPaaS): SMS, OTP, WhatsApp, Email, Voice and RCS, plus Hello (an AI contact centre and helpdesk).
- Singapore facts (local entity, data centres, sender-ID rules): [VERIFY]. Never state any of them in a mail or note.
- Startup Program offer: use only the wording that is in the mail templates. Never add amounts.

## 3. Hard rules

- NEVER send, schedule or submit any email, LinkedIn message or form.
- NEVER invent a person, title or email. Report only emails that Apollo actually returns. If nothing is found, say "not found".
- NEVER spend a credit on someone who is already on the lead's thread (To or Cc) or already in the sheet.
- Before using any revealed email, check the person's current employer in Apollo (employment_history, current = true). If they have left, do not use them, and record that they left.
- Ignore personal addresses (gmail, hotmail, yahoo, outlook). Flag catch-all domains.
- Prefer people based in Singapore. If the best owner is based elsewhere (for example a regional head in another country), you may use them, but write "based in X".
- Count every credit. Stop at the run cap and the weekly cap (see section 7) and post the balance in Slack.
- Test week: contacts are real, but the send step sends every mail to the team's test inboxes, never to these contacts.

## 4. How to search

1. **Free search first.** Run Apollo people search on the organisation's domain (per_page up to 100). If that returns nothing, find the right domain with Apollo company search (free) and search again. Filter by title yourself, because Apollo's keyword filters are unreliable.
2. **Pick real owners.** Pick people who would own or route a startup-programme partnership: programme managers, partnerships or ecosystem leads, platform or portfolio support, community managers, heads of incubation, and managing or founding partners at small VCs. Do not pick marketing, finance, HR or admin people just to fill the list.
3. **Reveal.** Use Apollo people match by Apollo ID, with waterfall email on. The result is async: wait about 50 seconds, then poll, and poll again if it is still pending. The cost is 1 credit per email found and 0 if none is found.
4. Last names are masked in search results. The reveal shows the full name.

## 5. When this step runs

| Moment | What it does |
|---|---|
| **Before Mail 1** | Choose 1 to 3 people and reveal them: the best fit in To, up to 2 more in Cc. Fits are the partnerships, ecosystem or programme team and the CXOs (CEO, COO, founder, managing partner and similar). |
| **Before Mails 2 and 3** | Keep the same To and Cc. Act only if a mail bounced or the To has left: then find a replacement (1 reveal). |
| **Before Mail 4** (loop-in) | Keep the To and Cc. Add one senior person in Cc who is not on the thread yet (founder, chair, board member, managing partner, director, head of unit). If the CXO is already on the thread, look for someone else senior. If no senior person is left, add the most appropriate person not on the thread. They stay in Cc on Mail 4 and Mail 5. If no one is suitable, keep the thread as it is and record why. |

Always stay in the same thread and keep the current To. Only add new people, in Cc.

## 6. Fallbacks

- Apollo has no usable contacts: use the public email from the sheet as To and flag the lead in Slack with "Hunter check: `domain.sg`" so a person can run Hunter.
- Only a generic inbox was found: use it, and mark the lead "generic inbox only".
- The title is unclear, the person is not on the programme team, or there is a big jump in seniority: flag it on the Slack approval card.

## 7. Credit caps

| Phase | Cap |
|---|---|
| Per research day (20 orgs) | 70 |
| Per week | 240 (including the Mail 4 loop-in reveals) |
| Dry or test week | 75 (30 orgs) |

Expected use: up to 3 credits per org for Mail 1 plus about 1 for the Mail 4 loop-in. No alert is raised for the cap; reveals simply stop when it is reached.

## 8. What this step writes (for the sheet)

For each lead: To and Cc as name, title, email and status (verified / unverified / not found / left company / catch-all), the LinkedIn URL if Apollo gives one, flags, the Hunter domain, and credits used. Format the email cell like the UAE sheet: "email (Name, Title)", one per line.

## 9. Not in version 1

- LinkedIn connection requests (mode 3 of the UAE prompt). Add later if the user wants it.
- Hunter. The user runs it by hand, unless an API key is provided later.

## 10. Style for notes

Simple English, short sentences. No em dashes, no emojis, no hype words. Be decisive: name one person and say why.
