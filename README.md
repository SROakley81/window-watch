# Window Watch

Turns an old iPhone into a window camera. It runs in Safari, with nothing to build or install.
When something moves, the phone works out whether it is a person, dog, cat, other animal or vehicle,
saves a captioned snapshot, and sends it to your everyday phone through a Telegram bot. You can also watch live.

## Set up

1. **Everyday phone:** install Telegram, message **@BotFather**, send `/newbot`, and answer its two questions. Copy the token it gives you and get it to the camera phone, for example in a note. Treat the token like a password.
2. **Camera phone:** open the site in Safari, tap Share, then **Add to Home Screen**. Open it from the new icon.
3. Tap **Settings**, paste the token, tap **Connect**, and scan the code with your everyday phone. Tap **Start** in Telegram.
4. Tap **Done**, then **Start watching**, and allow the camera.
5. In the iPhone's own Settings, set **Display & Brightness > Auto-Lock** to **Never**. Keep the phone plugged in and the app on screen, because iOS turns the camera off when the phone locks or you switch apps. **Dark screen** blacks out the display while it keeps watching.

Put the lens right against the glass to avoid reflections, and keep the phone out of direct sun.

## From your everyday phone

When a person is detected, the alert has a **Watch live** button that opens the live view.

Send the bot `/photo` for a picture now, `/live` for the live link, `/status`, `/stop` or `/watch`.

To delete one snapshot, tap it in the list on the camera phone, then tap **Delete** twice. The copy in Telegram is separate, so delete that in Telegram.

## Where things go

- Identification happens on the camera phone. The page's code contains no passwords.
- Alerts and requested photos go through Telegram's servers.
- Live video goes between your phones, encrypted. PeerJS's free public server introduces them and relays the encrypted video when a direct route is not possible.
- The bot token, live link and newest 200 snapshots stay in the camera phone's browser storage.

## Limits

- There is no night vision, so it needs some outdoor light after dark.
- If the phone loses power or wifi, alerts wait until it is back. You are not told that it went offline, so use `/status` to check.
- It will sometimes be wrong or miss something. Do not rely on it as your only alarm.

## Parts

Detection: TensorFlow.js and COCO-SSD (Apache 2.0). Live view: PeerJS (MIT). Codes: qrcode-generator (MIT).
