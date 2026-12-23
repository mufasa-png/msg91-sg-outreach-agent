// The approved layout of the Singapore sheet (SHEET-COLUMNS.md). The app reads and writes by these headers.
export const TABS = [
  {
    name: 'Partner Master',
    columns: ['Org ID', 'Organisation', 'Programme / unit', 'Type', 'Country', 'City', 'Website', 'Fit Tier', 'Fit Reason',
      'Public email / contact form', 'Source', 'Owner', 'Target audience', 'Programme detail', 'Detail source URL', 'Found on']
  },
  {
    name: 'Outreach',
    columns: ['Org ID', 'Organisation', 'Owner', 'Org Stage', 'Stage Note', 'Hello link', "Email Id's", 'LinkedIn',
      'Follow-ups sent', 'Meeting booked', 'Meeting date', 'Sign Up link', 'Listing link', 'GTM link',
      'Next mail', 'Next mail date', 'Hold until', 'Do not contact', 'Hello chat ID', 'Last message ID', 'Mail 1 subject', 'Last update', 'Gmail thread ID']
  },
  {
    name: 'Mails',
    columns: ['Mail ID', 'Org ID', 'Step', 'Sender', 'To', 'Cc', 'Subject', 'Body', 'Status', 'Due date',
      'Approved by', 'Approved at', 'Sent at', 'Test mode', 'Sent to', 'Error']
  },
  {
    name: 'Contacts',
    columns: ['Org ID', 'Name', 'Title', 'Email', 'Role', 'LinkedIn', 'Source', 'Email status', 'Found on', 'Apollo credits used']
  },
  {
    name: 'Alerts',
    columns: ['Alert ID', 'Org ID', 'Type', 'From', 'Summary', 'Hello link', 'Received at', 'Handled by', 'Handled at']
  },
  {
    name: 'Runs',
    columns: ['Run ID', 'Type', 'Started', 'Finished', 'Result', 'Count', 'Apollo credits', 'Error']
  },
  {
    name: 'Meetings',
    columns: ['Meeting ID', 'Org ID', 'Organisation', 'Owner', 'Booked by', 'Booked email', 'Meeting time (IST)', 'Status',
      'Join link', 'Matched by', 'Booked at', 'Last update']
  }
]

export const OWNER_TABS = ['Shristi', 'Divyansh', 'Aditi']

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
  'MSG91 Singapore Partner Pipeline: how this sheet works',
  '',
  'Partner Master: one row per organisation, written by the research agent (Org IDs S001+).',
  'Outreach: the pipeline, one row per organisation. Owners edit Org Stage, Stage Note, LinkedIn, Meeting booked, Meeting date and the links. Columns O to W are written by the agent: do not edit them.',
  'Mails: every mail with its draft, approval and send. Approve, edit or reject mails in the app, not here.',
  'Contacts: one row per person found. Alerts: replies and problems. Runs: the agent log.',
  'Meetings: Discovery Call bookings from Calendly that match a Singapore lead, written by the agent.',
  'Shristi, Divyansh, Aditi: view-only copies of each owner\'s Outreach rows. Edit in Outreach or in the app.',
  'Lists: the dropdown values.',
  '',
  'Rules: mails go out only after approval in the app. While Test mode is on, every mail goes to the owner\'s test inbox.',
  'Follow-ups go every 2nd day; Saturday and Sunday move to Monday. A real reply stops the sequence.'
]
