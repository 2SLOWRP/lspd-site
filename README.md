# LSPD Site

LSPD website + Discord bot backend (Node.js, no dependencies).

## One-click deploy on Render (free)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/2SLOWRP/lspd-site)

After deploy, set these env vars in Render dashboard:
- DISCORD_CLIENT_ID
- DISCORD_CLIENT_SECRET
- DISCORD_BOT_TOKEN
- DISCORD_REDIRECT_URI (your Render URL + /auth/discord/callback)
- PUBLIC_URL (your Render URL)
- ADMIN_IDS, DISCORD_GUILD_ID, ADMIN_ROLE_ID, ADMIN_CHANNEL_ID, ACCEPTED_ROLE_ID

Then add the redirect URI in Discord Developer Portal.
