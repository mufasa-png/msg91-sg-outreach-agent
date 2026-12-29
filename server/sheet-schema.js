// The layout of the pipeline sheet (SHEET-COLUMNS.md). The app reads and writes by these headers. All countries share the tabs.
export const TABS = [
  {
    name: 'Partner Master',
    columns: ['Org ID', 'Organisation', 'Programme / unit', 'Type', 'Country', 'Website', 'Fit Tier', 'Fit Reason',
      'Public email / contact form', 'Source', 'Owner', 'Target audience', 'Programme detail', 'Found on']
  },
  {
    name: 'Outreach',
    columns: ['Org ID', 'Organisation', 'Country', 'Owner', 'Org Stage', 'Stage Note', 'Hello link',
      'Follow-ups sent', 'Meeting date', 'Listing link', 'GTM link',
      'Next mail', 'Next mail date', 'Hold until', 'Do not contact', 'Hello chat ID', 'Last message ID', 'Mail 1 subject', 'Last update', 'Gmail thread ID']
  },
  {
    name: 'Mails',
    columns: ['Mail ID', 'Org ID', 'Step', 'Sender', 'To', 'Cc', 'Subject', 'Body', 'Status', 'Due date',
      'Approved by', 'Approved at', 'Sent at', 'Test mode', 'Sent to', 'Error']
  },
  {
    name: 'Contacts',
    columns: ['Org ID', 'Name', 'Title', 'Email', 'Role', 'LinkedIn', 'Source', 'Email status', 'Found on']
  },
  {
    name: 'Alerts',
    columns: ['Alert ID', 'Org ID', 'Type', 'From', 'Summary', 'Received at', 'Handled by', 'Handled at']
  },
  {
    name: 'Runs',
    columns: ['Run ID', 'Type', 'Started', 'Finished', 'Result', 'Count', 'Apollo credits', 'Error']
  },
  {
    name: 'Meetings',
    columns: ['Meeting ID', 'Org ID', 'Organisation', 'Owner', 'Booked by', 'Booked email', 'Meeting time (IST)', 'Status',
      'Join link', 'Matched by', 'Last update']
  }
]

export const LISTS = {
  Type: ['Incubator', 'Accelerator', 'Government programme', 'Free zone / Business park', 'Startup platform', 'University',
    'Venture studio', 'VC', 'Corporate VC', 'Angel network', 'Co-working', 'Other'],
  'Fit Tier': ['High', 'Medium', 'Low', 'Drop'],
  'Org Stage': ['New', 'In outreach', 'In conversation', 'Won', 'Lost', 'Rejected'],
  'Follow-ups sent': ['Not sent', 'First email sent', 'Follow-up 1', 'Follow-up 2', 'Follow-up 3', 'Follow-up 4'],
  Owner: ['Shristi', 'Divyansh', 'Aditi'],
  'Mail status': ['Draft', 'Approved', 'Rejected', 'Sent', 'Failed', 'Skipped'],
  'Contact role': ['To', 'Cc', 'Senior Cc'],
  'Email status': ['verified', 'catch-all', 'bounced', 'left'],
  'Alert type': ['Reply', 'Possible reply', 'Out of office', 'Bounce', 'Unsubscribe', 'Referral', 'Failure', 'Meeting'],
  'Run type': ['Research', 'Contacts', 'Drafts', 'Send', 'Replies', 'Meetings'],
  'Meeting status': ['Upcoming', 'Done', 'Cancelled']
}

export const LEGEND = [
  'MSG91 Partner Pipeline: how this sheet works',
  '',
  'Partner Master: one row per organisation, written by the research agent (Org IDs S001+ for Singapore, UK001+ for the UK).',
  'Outreach: the pipeline, one row per organisation. Owners edit Org Stage, Stage Note and the links. Meeting date is the day the meeting takes place. Columns L to T are written by the agent: do not edit them.',
  'Mails: every mail with its draft, approval and send. Approve, edit or reject mails in the app, not here.',
  'Contacts: one row per person found, with email and LinkedIn. Alerts: replies and problems. Runs: the agent log.',
  'Meetings: Discovery Call bookings from Calendly that match a lead, written by the agent.',
  'One owner or one country only: in Outreach, open Data, Filter views, and pick a name.',
  'Lists: the dropdown values.',
  '',
  'Rules: mails go out only after approval in the app. While Test mode is on, every mail goes to the owner\'s test inbox.',
  'Follow-ups go every 2nd day; Saturday and Sunday move to Monday. A real reply stops the sequence.'
]
