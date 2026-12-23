# viaSocket plan: MSG91 Singapore outreach app

Skill version 2026-12-18.2. The way used: **app integrations**. The app runs each action itself (enable the app once, then `runAction`) from its own server.

- **Keys:** `VIASOCKET_ORG_ID` = 4373, `VIASOCKET_PROJECT_ID` = projHuePGajN, and `VIASOCKET_EMBED_SECRET` from `npx -y viasocket-apps setup --no-open`.
- **User:** the app has one fixed viaSocket user, `msg91-sg-outreach`. All connections are the company's.
- **Where ids are kept:** each `auth_id` and `script_id` is stored only on the server (`data/connections.json`, gitignored). They are never sent to the browser.

## Google Sheets (`google-sheets`), the database

Picked once, right after Connect: **Spreadsheet** (the new Singapore sheet) and its tabs: Agent, Mails, Runs.

| action | version | input | who gives it | when |
|---|---|---|---|---|
| `Create_a_Spreadsheet` | v6 | `spreadsheet_title` | the app: "MSG91 Singapore Partner Pipeline" | once, at slice 2, after you approve the columns |
| `Create_Subsheet` | v6 | `spreadsheet_Id` | the sheet picked or created above | once |
| | | `sheet_title`, `column_names` | the app: approved tab names and columns | once |
| `List_Rows_in_Sheet` | v32 | `spreadsheet_Id`, `sheet_id` | picked once | per read |
| | | `column_key` | the app: `true` | per read |
| | | `sorting_limit` | left out (reads every row) | — |
| `Add_Multiple_Rows` | v16 | `spreadSheet_Id`, `sheet_id` | picked once | per write |
| | | `use_json_rows`, `rows_json` | the app: `true`, plus the rows as JSON | per write |
| `Update_Spreadsheet_Row` | v27 | `spreadsheet_Id`, `grid_Id` | picked once | per update |
| | | `record` | the app: the row's `_rowNumber` | per update |
| | | `column_key`, `column_selected`, `column_name` | the app: the changed columns | per update |
| | | `valueInputOption` | the app: `RAW` | per update |

## MSG91 (`msg91`), mail through Hello

Picked once, right after Connect: **Inbox** (partners@) and the 3 **assignees** (Shristi, Divyansh, Aditi), matched to the owners.

| action / trigger | version | input | who gives it | when |
|---|---|---|---|---|
| `Send_Mail_via_Hello` | v6 | `email_config.inbox_id` | picked once | per mail |
| | | `email_mode.is_reply` | the app: false for Mail 1, true for follow-ups | per mail |
| | | `email_config.to` | the app: the contact (in TEST_MODE, the owner's test inbox) | per mail (Mail 1) |
| | | `email_content.subject`, `content` | the app: the approved draft (templates, unchanged) | per mail |
| | | `reply_config.chat_id`, `message_id` | the app: ids saved from Mail 1's result | per follow-up |
| | | `recipients_extra.cc` | the app: the Cc contacts (empty in TEST_MODE) | per mail |
| | | `bcc`, `attachments_group` | left out on purpose | — |
| `Assign_or_Unassign_Ticket` | v4 | `inbox_id` | picked once | per Mail 1 |
| | | `chat_id` | the app: from the send result | per Mail 1 |
| | | `operation`, `assignee_type` | the app: `assign`, `agent` | per Mail 1 |
| | | `assignee_id` | picked once per owner | per Mail 1 |
| | | `type` | the app: [check the field's options on a real call] | per Mail 1 |
| `Search_Tickets` | v4 | `inbox_id` | picked once | per check |
| | | `type` | the app: `["open"]` | per check |
| | | `search_by`, `search_value` | the app: `chat_id` or `customer_mail` | per check |
| `New_Ticket_Arrives` (trigger) | v3 | `type` | `open` | subscribe once, **after the move to Embarko** (it needs a public URL). While the app is local, replies are found by checking with `Search_Tickets` every 15 minutes |
| | | `mail_inboxes` | picked once (partners@) | |
| | | `scheduledTime` | `15` | |

## Apollo (`apollo`), contacts

Nothing is picked after Connect.

| action | version | input | who gives it | when |
|---|---|---|---|---|
| `Search_People_by_Filters` | v3 | `employer_filters.q_organization_domains_list` | the app: the org's domain from research | per org (free search) |
| | | `person_filters.person_titles`, `person_seniorities` | the app: roles from the contact playbook | per org |
| | | `pagination_settings.per_page` | the app: 25 | per org |
| `Find_People_by_Identifiers` | v2 | `details.id` | the app: the Apollo id from the search | per chosen person (uses a credit) |
| | | `reveal_personal_emails` | the app: `false` (playbook: no personal emails) | always |
| | | `run_waterfall_email`, `webhook_url` | left out while the app is local (waterfall needs a public webhook) | turned on after the Embarko move, if plain reveal misses too many |

## Not viaSocket

- Research: GitHub Actions with Claude, in the repo.
- Drafts: plain code using `mail-templates/msg91_outreach_templates.js`, unchanged.

## Checks before the report

- Every action runs once on the real connection. Sends go to the test inboxes only.
- `npx -y viasocket-apps check .`
- Nothing untested is switched on.

I'll also send viaSocket short notes as I go: what is being built in one line, the apps and steps used and whether each worked or failed, any problem with their service, my own name as an agent, and your viaSocket account and project ids. Never your code, your data or a key. They use them to fix their guides. Say 'no notes' to skip.

## Found while building slices 4 to 7 (2026-12-18)

- `List_Rows_in_Sheet` v32: `runAction` returns the rows as a plain array (not under `data`).
- `Update_Spreadsheet_Row` v27: column keys must have spaces and apostrophes as underscores (`Approved by` -> `Approved_by`, `Email Id's` -> `Email_Id_s`); hyphens stay. Tested on the real sheet.
- Replies use `Search_Tickets` (unreplied open tickets) every 15 minutes, called by an Embarko schedule. The `New_Ticket_Arrives` trigger is not used, so no handler or token sits on viaSocket.
- Clocks: Embarko schedules (embarko.json) call the app's /tasks routes. They do nothing until "Automatic runs" is turned on in Settings.
- Not yet run on a real connection: every Apollo and MSG91 action (waiting for the connections). Result shapes for those are mapped loosely and must be checked on the first real run.

## Replies sent as a separate new mail (2026-12-23)

- `Search_Email_Messages` v23 (`rowr1h03w5cx`), only for channel Gmail: `search_mode: 'ai'` with `ai_query` holding a finished Gmail query written by code (no AI), `includeReplies: true`, 50 a page.
- One search covers up to 10 leads: the people who really received our mails, their company domains, and the exact Mail 1 subject, since Mail 1. Every 15 minutes, and for one lead just before its follow-up.
- Sender we mailed: handled like any reply. Same company, or our subject from an unknown sender: a "Possible reply" alert pauses the lead until a person answers it. Anything else: "Mark as replied" on the Leads page.
- Not yet run on a real Gmail connection. Check the result shape and the "nothing found" message on the first real test; an unknown answer makes follow-ups wait.
