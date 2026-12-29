# The pipeline sheet: tabs and columns

All countries share these tabs. The Country column (and the start of the Org ID: S = Singapore, UK = United Kingdom) says which country a row belongs to. The same layout is in server/sheet-schema.js. Agreed on 29 Dec 2026.

## Partner Master (14)

One row per organisation, written by research. Source: the page behind the Mail 1 detail comes first.

Org ID | Organisation | Programme / unit | Type | Country | Website | Fit Tier | Fit Reason | Public email / contact form | Source | Owner | Target audience | Programme detail | Found on

## Outreach (20)

The pipeline, one row per organisation. Owners edit Org Stage, Stage Note, Hello link, Listing link and GTM link. Meeting date is the day the meeting takes place, not the day it was booked. Hello chat ID, Last message ID, Mail 1 subject and Gmail thread ID are for the bot and can be hidden.

Org ID | Organisation | Country | Owner | Org Stage | Stage Note | Hello link | Follow-ups sent | Meeting date | Listing link | GTM link | Next mail | Next mail date | Hold until | Do not contact | Hello chat ID | Last message ID | Mail 1 subject | Last update | Gmail thread ID

## Mails (16)

One row per mail: draft, approval and send.

Mail ID | Org ID | Step | Sender | To | Cc | Subject | Body | Status | Due date | Approved by | Approved at | Sent at | Test mode | Sent to | Error

## Contacts (9)

One row per person, with email and LinkedIn.

Org ID | Name | Title | Email | Role | LinkedIn | Source | Email status | Found on

## Alerts (8)

Replies and problems. A Gmail reply ends with the address of its mail.

Alert ID | Org ID | Type | From | Summary | Received at | Handled by | Handled at

## Runs (8)

The log. Apollo credits per run are counted here.

Run ID | Type | Started | Finished | Result | Count | Apollo credits | Error

## Meetings (11)

Discovery Calls from Calendly that match a lead.

Meeting ID | Org ID | Organisation | Owner | Booked by | Booked email | Meeting time (IST) | Status | Join link | Matched by | Last update

## Lists and Legend

The dropdown values and a short guide. To see one owner or one country in Outreach: Data, Filter views.
