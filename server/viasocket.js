import { ViaSocket } from 'viasocket-apps'

export const viasocket = new ViaSocket({
  orgId: process.env.VIASOCKET_ORG_ID,
  projectId: process.env.VIASOCKET_PROJECT_ID,
  secret: process.env.VIASOCKET_EMBED_SECRET
})

// The app works for the company, so it uses one fixed viaSocket user id.
export const APP_USER_ID = 'msg91-sg-outreach'
export const vsUser = () => viasocket.user(APP_USER_ID)
