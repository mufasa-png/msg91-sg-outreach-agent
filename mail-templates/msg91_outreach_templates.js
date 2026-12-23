/**
 * MSG91 partnership outreach templates.
 * Import with: import('./msg91_outreach_templates.js')
 * Replace [Placeholders] with verified context before sending.
 * This module drafts messages only. It does not send email.
 */
const programUrl = 'https://msg91.com/startups';
const calendarUrl = 'https://calendly.com/tigermsg91/msg91-for-startups-discovery-call';
const signature = 'Best regards,\n[SENDER NAME]\nPartnerships, MSG91';
// Links are written out in full, never hidden behind text, and end their line.
const calendar = `You can pick a time that works for you here:\n${calendarUrl}`;
const body = (text) => `${text}\n\n${signature}`;
const follow = (text) => ({ subject: 'Re: [Original subject]', body: body(text) });

export const emails = {
  initial: {
    subject: 'MSG91 Startup Program for [Organisation] startups',
    body: body(`Hi [First Name],

I came across [Organisation]'s work supporting [target audience], particularly [one specific, relevant detail about their programme].

We’d like to explore partnering with [Organisation] to make MSG91’s Startup Program available to eligible startups in your network.

MSG91 helps businesses manage customer communications through tools like Hello for customer support, Segmento for customer data management and Campaign for customer engagement.

What we’d offer [Organisation] founders

- Six months of complimentary credits across SMS, OTP, WhatsApp and email, plus access to MSG91 tools
- Free access to Hello Premium and onboarding support from our team
- A founder session on user verification and customer messaging

You can find the MSG91 Startup Program details here:
${programUrl}

Would you be open to a short conversation about offering the program to eligible startups in [Organisation]'s network?

${calendar}

If someone else handles startup partnerships or founder benefits, I’d appreciate being directed to them.`)
  },
  followUp1: follow(`Hi [First Name],

I’m following up on my earlier email about partnering with [Organisation] to make MSG91’s Startup Program available to eligible founders in your network.

The program includes six months of complimentary communication credits, access to MSG91 tools and onboarding support from our team.

Would you be open to a short conversation about how this could support [Organisation]'s founders?

${calendar}`),
  followUp2: follow(`Hi [First Name],

Just checking back on my earlier emails about partnering with [Organisation] to make MSG91’s Startup Program available to eligible startups in your network.

Program details:
${programUrl}

Would this be worth exploring? I’d be glad to hear your thoughts and discuss next steps.

${calendar}

If someone else handles startup partnerships or founder benefits, I’d appreciate being directed to them.`),
  followUp3: follow(`Hi [First Name] and [Organisation] team,

Just checking in once more on my earlier emails about partnering with [Organisation] to make MSG91’s Startup Program available to eligible startups in your community.

Program details:
${programUrl}

Would you be open to a brief conversation to see whether this could be a fit?

${calendar}

If someone else handles [relevant partnerships or founder benefits], I’d appreciate being pointed in their direction.`),
  finalFollowUp4: follow(`Hi [First Name] and [Organisation] team,

I wanted to make one final check on my earlier emails about partnering with [Organisation] to make MSG91’s Startup Program available to eligible founders in your network.

Would this be worth exploring? If so, you can pick a time that works for you here:
${calendarUrl}

If the timing isn’t right, no problem. I’ll leave it here for now.`),
  interested: follow(`Hi [First Name],

Thank you for getting back to us. It’s great to hear you’re interested in exploring the MSG91 Startup Program for [Organisation]'s founders.

We’d be happy to discuss the benefits and next steps on a brief call. You can pick a convenient time here:
${calendarUrl}

Looking forward to speaking with you.`),
  meetingBooked: follow(`Hi [First Name],

Thank you for scheduling the meeting.

We’re looking forward to speaking with you on [confirmed date] and exploring how the MSG91 Startup Program could support [Organisation]'s founders.`),
  meetingLater: follow(`Hi [First Name],

Thank you for the update. That works well for us.

We’d be happy to reconnect in [agreed month or period] and discuss the partnership further.

Looking forward to speaking with you then.`),
  postMeeting: follow(`Hi [First Name],

Thank you for taking the time to connect today. It was great discussing how MSG91’s Startup Program could support [Organisation]'s startups.

As discussed, I’ve attached the program proposal for your reference.

Here’s the dedicated signup link for your eligible founders
[Confirmed dedicated signup link]

This link will help us track registrations from [Organisation].

Please let us know if you need any further information or materials from our side.`),
  postMeetingFollowUp: follow(`Hi [First Name],

I wanted to follow up on the MSG91 Startup Program proposal and dedicated signup link we shared after our discussion.

Could you share an update on whether [Organisation] would like to move forward with offering the program to eligible startups?

We’re happy to provide any additional information or materials needed for the next steps.`),
  perkListing: follow(`Hi [First Name],

Thank you for confirming. We’re happy to share the following details for [Organisation]'s startup benefits listing.

MSG91 Startup Program

MSG91 is a cloud communications platform that helps businesses engage with customers across 190+ countries. Its tools include Hello for customer support, Segmento for customer data management and Campaign for customer engagement.

Through the MSG91 Startup Program, eligible startups can receive $100 in credits each month for six months, along with access to MSG91 tools and onboarding support.

How to redeem
1. Sign up using [Organisation]'s dedicated link.
2. Complete the Startup Program application and submit the required documents.
3. Once approved, integrate and test MSG91 with onboarding guidance.
4. Credits are added after the integration is live and tested, subject to program terms.

Dedicated signup link
[Confirmed dedicated signup link]

Please let us know if your team needs the MSG91 logo or any additional materials for the listing.`),
  internalReview: follow(`Hi [First Name],

Thank you for the update. We appreciate your team taking the time to review the proposal.

Please let us know if you need any additional information from our side. We look forward to hearing from you once the review is complete.`),
  reviewFollowUp: follow(`Hi [First Name],

I wanted to check whether there’s an update on your team’s review of the MSG91 Startup Program proposal.

We’d be happy to discuss the next steps or provide any additional information if helpful.`),
  internalReferral: follow(`Hi [Original Contact] and [New Contact],

Thank you, [Original Contact], for looping [New Contact] in.

Hi [New Contact], lovely to connect. As shared below, we’d like to explore making MSG91’s Startup Program available to eligible startups in [Organisation]'s network.

I’ve attached the program overview, which covers the benefits, eligibility and onboarding process.

We’d appreciate your thoughts on whether this could be a useful benefit for your founders. Would you be open to a brief conversation?

${calendar}`),
  declined: follow(`Hi [First Name],

Thank you for letting us know. We appreciate you taking the time to consider the opportunity.

If a relevant opportunity comes up in the future, we’d be happy to reconnect.`),
  redemption: follow(`Hi [First Name],

Happy to share the redemption process for the MSG91 Startup Program.

1. Sign up using your dedicated partner link: [Confirmed dedicated signup link]
2. Complete the Startup Program application and submit the required documents.
3. Once approved, follow the onboarding steps to integrate and test MSG91.
4. After the integration is live and tested, eligible credits are added to the MSG91 wallet.

Our team will provide guidance throughout onboarding. Please let us know if you need any further details.`)
};

export const linkedin = {
  connection: 'Hi [First Name], I’m [Sender Name] from MSG91. I came across [Organisation]’s work supporting startups and would be glad to connect and explore potential collaboration.',
  inmail: {
    subject: 'MSG91 × [Organisation] | Startup Benefits',
    body: body(`Hi [First Name],

I’m [Sender Name] from MSG91. I came across [Organisation]'s [relevant programme or initiative]. We’d love to explore partnering with [Organisation] to offer MSG91’s Startup Program to eligible startups in your community.

The program includes six months of complimentary credits across SMS, OTP, WhatsApp and email, plus access to MSG91 tools and onboarding support.

Would you be open to a brief call to explore the partnership?

You can pick a convenient time here: ${calendarUrl}

Program overview: ${programUrl}`)
  }
};

export const agentRules = {
  sequence: ['initial', 'followUp1', 'followUp2', 'followUp3', 'finalFollowUp4'],
  suggestedBusinessDayGaps: [5, 5, 5, 5],
  stopOn: ['reply', 'meeting booked', 'opt out', 'decline', 'bounce', 'final follow-up sent'],
  instructions: [
    'Read the entire thread and prioritize the latest meaningful response.',
    'Verify the organization, programme, relevant contact and market. Personalize one specific detail.',
    'Use the configured sender name. Do not invent expansion plans or partnerships.',
    'Include To and Cc for email. Use verified current work addresses; do not guess.',
    'Keep follow-ups in the original thread. Do not add unrelated contacts.',
    'Use the applicable reply template once a partner responds. Respect agreed dates.',
    'Mention attachments only when actually attached. Supply only confirmed signup links.',
    'Describe $100 monthly credits for six months when useful, subject to eligibility and terms. Confirm product plans and session availability before promising them.',
    'Write URLs out in full in emails and LinkedIn messages; never hide them behind text.',
    'Use a short signature and one primary call to action.',
    'Check the current LinkedIn character limit for connection requests.',
    'Drafts require review before sending. Never claim a message was sent or a meeting booked without confirmation.'
  ]
};

/**
 * Render placeholders without changing unknown fields.
 * Example: renderEmail('initial', {'Organisation':'Example', 'First Name':'Alex',
 * 'SENDER NAME':'Shristi Singh Thakur', 'target audience':'founders',
 * 'one specific, relevant detail about their programme':'its startup accelerator'})
 */
export function renderEmail(key, values = {}) {
  if (!Object.hasOwn(emails, key)) throw new Error('Unknown email template: ' + key);
  const replace = (text) => Object.entries(values).reduce(
    (result, [name, value]) => result.split('[' + name + ']').join(String(value)), text
  );
  return { subject: replace(emails[key].subject), body: replace(emails[key].body) };
}
