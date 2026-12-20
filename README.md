# Four-player chess

Anyone with the link can play. No accounts, no dependencies, just Node 18+.

## Try it on your computer
    node server.js
Open http://localhost:3000. Friends on the same wifi can open http://YOUR-COMPUTER-IP:3000.

## Put it online (free hosts work)
Upload these files to a GitHub repo, then on Render, Railway or Fly.io create a
"Web Service" from it:
- Build command: leave empty
- Start command: `node server.js`
The host gives you a public https link. Send that link to your friends.

## Playing
Everyone opens the link, types a name, and taps a colour. Anyone seated presses Start
once all four seats are filled. Add `#anything` to the link for a separate table,
for example `https://your-site.onrender.com/#friday`.

Games are kept in memory and saved to data.json. Free hosts may wipe that file when the
server sleeps or restarts, which only affects games in progress.
