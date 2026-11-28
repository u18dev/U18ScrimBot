# Ranked 8s staging guide

## Setup
- Same Railway service and SQLite volume; new tables are created automatically.
- Grant bot Manage Channels, Move Members, View Channel, Connect, Send Messages, Embed Links, and Read Message History. Ensure voice category overrides permit the bot. Do not grant ordinary players management permissions.
- Optional EIGHTS_CHANNEL_ID: dedicated text channel for match controls (recommended).
- Optional EIGHTS_CATEGORY_ID: category for temporary voice channels.
- Refresh the shared /scrimcenter panel as a manager after deployment.

## Flow
1. Eight distinct members connect to a voice channel, then Play 8s > Join Queue. Leave Queue is available before match creation.
2. At eight, bot creates restricted draft voice channel, moves connected players, and posts the match controls.
3. Each participant votes for one captain; all eight ballots are required. Top two win; ties use queue order. Self votes allowed.
4. Captains pick in A B B A A B order. Temporary teams have four players each.
5. Bot creates restricted team voice channels and moves connected players. Disconnected players can manually join their assigned rooms.
6. One captain reports the winner; other confirms or disputes. Staff can resolve disputes or cancel matches. Finished matches alone count: win +3, loss +0. Rankings are per Discord user and guild, independent of scrims.
7. Temporary rooms are deleted on completion/cancellation. Players can queue again manually.

## Staging acceptance
Test with eight real accounts, duplicate joins, outsiders voting/picking, wrong turn, captain self-confirmation, dispute/staff resolution, repeated confirmation, voice permissions, disconnects, and restart during voting/draft/play. Check existing scrim commands and rankings are unaffected.

## MVP limits
No automatic timeout/AFK penalty, substitution, result screenshot requirement, season reset, or automatic requeue. A stalled vote/draft can be cancelled by staff. Queue view is refreshed on demand, not a live public panel. Match records persist but interrupted channel creation and cleanup after a crash may require staff intervention. No external game API verification. Do not use for official competition until staging acceptance passes.
