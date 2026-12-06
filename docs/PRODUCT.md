# Product

**Bennett Circle**: a mobile-first app only for people with a Bennett account (students, staff and faculty). Campus
conversation, rides, buying and selling, sports and lost & found, all in one place.

## Screens

The source screens for design B are in `design/screens/` (reference only, not runnable).
Live canvas: https://claude.ai/artifact/Q34ebYsyN5j38X5YTv7D3h (page B, private).

- **Navigation:** a floating dark pill with Feed · Explore · **+** · Plans · You.
  - Each tab has an icon and a one-word label; the current tab sits in a soft capsule.
  - The pill floats over the content (only the pill is fixed, so the page scrolls under Safari's
    own toolbar). Scrolling down shrinks it to icons only; scrolling up or reaching the top brings
    the labels back. It never hides (Apple's tab bar guidance). No animation with Reduce Motion.
  - **+** opens a Create menu: Post (includes polls), Ride, Sell, Lost / Found, Find players.
  - Notifications drop down from the Feed bell. The bell and the Plans counts refresh on their own every 30 s while Circle is open, and at once when you come back to it.
  - Chats are private one-to-one DMs, under Plans → Messages, plus one group chat per ride and per game for the people in it, opened from that ride or game in Plans.
- **Sign in:** "Where campus actually talks." **Continue with Microsoft** is the only way in.
  - Welcome copy: "Currently for Bennett accounts only", and three promises: Anonymous by
    default · Not even we can see who posted · Every student is verified.
  - Staff and faculty can sign in, but **no student-facing text says so**: the app speaks to
    students. A test (`apps/web/src/app/userFacingCopy.test.ts`) blocks words like "faculty".
  - Only Bennett accounts (`@bennett.edu.in`) are accepted. Personal Microsoft accounts and any
    other organisation are rejected.
  - There is no email-code sign-in. The mockup in `design/screens/PSignIn.dc.html` still shows
    "Email me a code instead"; ignore those screens.
  - Then **confirm details**: the name (from Microsoft), course and year
    from the enrollment number. Staff see no course or batch.
  - Rides, matches, plans and chats show **first name only** (no surname or initial).
- **Feed (community):** a large "Campus" title, **Hot | New** tabs, a flair filter, search and
  the bell. Full rules in **Community feed** below.
  - Each post card shows: flair · time · text · optional photos, video or poll · author · replies · upvote.
  - **Save** is a bookmark icon on every post (filled when saved). The ••• menu is only on your own
    posts and holds Delete. No Show less, Block or Report for now.
- **Compose:** Threads style. An avatar and a small **Anonymous ⌄** chip beside the text; the chip
  opens Post as (Anonymous or your first name, and what stays private), text (500 characters), a flair, and up
  to 5 photos **or** 1 video **or** a poll (2–4 options).
- **Thread:**
  - Replies always Top first (most upvoted; no sort switch; a reply you just sent shows first
    until you leave), Instagram style: reply to anyone, shown flat under the
    first-level reply with "replying to Anonymous".
  - Anonymous repliers are all just **Anonymous** (no Anon 1, Anon 2: nobody can tell two
    anonymous people apart), and **OP** for the original poster.
  - The reply box has a small **Anonymous** switch, on by default, with a warning when it's off.
- **Explore:** Rides · Buy & Sell · Sports · Lost & Found.
  - **Rides:** time-first cards; **Ask for a seat** opens a private DM with the host, who accepts
    (seats left −1) or declines. When full: "All seats full" and nobody new can contact the host.
    Everyone accepted is in the ride's **group chat** with the host (first names only). The host can
    **remove** someone (their seat opens up again; they can't ask again). If the host leaves, the
    person accepted first becomes the host, and anyone still waiting asks the new host again. If
    nobody is left, the ride disappears. The group chat goes read-only 2 hours after departure.
    Students book the cab and split the fare themselves.
  - **Buy & Sell:** a two-column grid showing price, title, condition, and the **seller's
    enrollment number with a verified check**. **Message seller**; sold items show SOLD.
  - **Sports:** games with "need N" players and **I'm in**, which opens a private DM with the
    organizer, who accepts or declines. Tapping a game opens its page. It works like Rides:
    everyone accepted is in the game's **group chat** with the organizer (first names only); a
    player can **leave**; the organizer can **remove** someone (their spot opens up again; they
    can't ask again). If the organizer leaves, the player accepted first becomes the organizer,
    the friends the organizer brought stay counted, and anyone still waiting asks the new
    organizer again. With nobody else in it, the game disappears. The group chat goes read-only
    2 hours after the start.
  - **Lost & Found:** lost and found posts with an optional photo. Tapping one opens the post;
    **This is mine** (found items) or **I found it** (lost items) opens a private chat with the
    poster. A found item's check question is answered first, and only the poster sees the
    answer. The poster closes it (**Returned to owner** / **Got it back**); it shows for 3 days,
    then disappears. Open posts disappear after 30 days.
- **Create sheets:** chips instead of typing, a live summary line, and a primary button that
  names whatever is still missing.
  - **Ride:** leaving or returning, destination (with quick picks), date, time (a 30-min window
    or exact), seats, note.
  - **Sell:** up to 5 photos, title, ₹ price, category, condition, details. Not anonymous.
  - **Lost / Found:** lost or found, what it is, where (typed, e.g. "Library, 2nd floor"), when,
    one photo (location and camera details removed), a check question (found items), anonymous
    (on by default; staff and faculty always anonymous).
  - **Find players:** a sport dropdown (Badminton, Football, Cricket, Basketball, Volleyball,
    Table tennis, Lawn tennis, Padel, Squash, Pickleball, Swimming, Pool), when, total players,
    players already in, and "Need N".
- **Plans:** a dark Next-up card with a countdown, and a Later list: the rides and matches I own
  or was accepted into, each with a car or ball icon and my part in it ("You host", "You're in").
  A row opens the ride or game page; its round chat button opens its group chat, with an unread count.
  Group chats live here, with their plan.
- **Messages:** people only, one-to-one DMs. Swipe a chat left → **Delete** → confirm: it's removed
  for you only (the other person keeps it, and it comes back if they write again), with Undo. A
  request waiting for your answer can't be deleted; answer it first. **Requests** waiting for my answer ("Wants a seat",
  "Wants to join") come first, then **Chats** (Buy & Sell, Lost & Found, chats with a host). The
  Plans | Messages switch shows each tab's own unread count.
- **Ride detail:** time, destination, seats, who's going (first names), the note, and **Ask for a seat** (or "All seats full").
  Members see **Open group chat** and **Leave ride**.
  - Host: **Remove** next to each rider; leaving says who becomes host (or that the ride will be cancelled).
- **Game detail:** sport, time, players in (first names, plus "+N friends" the organizer brought), and
  **I'm in** (or full). Players see **Open group chat**, **Message organizer** and **Leave game**.
  - Organizer: **Remove** next to each player; leaving says who becomes organizer (or that the game will be cancelled).
- **You:** no profile photo (initials only, decision 27).
  - **Shown with your name:** switches for course and year, saved to your account at once, with a
    live preview line. They show next to your first name on posts, replies and Lost & Found you sign.
    Staff and faculty see a note that their posts are always anonymous instead.
  - **Kept private:** your Bennett email (never shown) and your enrollment number (only on Buy & Sell).
  - **Your posts** and **Saved:** a row each with a count; tapping opens a full page
    (`/you/posts`, `/you/saved`) with back. Only you can see which anonymous posts are yours.
  - **Notifications:** one switch per kind (Replies, Upvotes, Polls, Messages, Rides & sports,
    Lost & Found), all on by default, and "Notifications are cleared after 7 days."
  - A contact for reporting a harmful post, sign out, sign out from all devices.
- **Simulated in the prototype:** court booking.

## Community feed

Decided 2026-12-01 (Ansh). Build order and design: `docs/TECH.md` → Community feed.

- **Posts:** text up to 500 characters, exactly **one flair**, and optionally up to **5 photos**,
  **or 1 video**, **or a poll** (never two of these together). Anonymous by default; staff and
  faculty always anonymous. You can delete your own post (gone for everyone; replies stay).
- **Flairs** (fixed list, we manage it): Question, Discussion, Rant, Confession, Meme, Help,
  Event, Academics, Hostel, Food, Other (last, for anything else). They replace topics; there is no Marketplace or Lost & Found
  flair (Explore has both).
- **Feed order:** **Hot** (default: recent upvotes rise, old posts sink) and **New**. Flair
  filters work on both. 20 posts at a time, more as you scroll. When new posts arrive, a
  **New posts ↑** button appears (the feed never jumps while you read).
- **Replies:** Instagram style. Reply to the post or to any reply, without limit; on screen it
  stays flat under the first-level reply, each reply showing "replying to Anonymous". Text only,
  500 characters. You can delete your own reply: it disappears from the thread, and replies under it stay.
- **Upvotes:** posts and replies, one per person, tap again to remove. No downvotes. Counts shown.
- **Polls:** 2–4 options; open 1, 3 or 7 days (default 1). One vote, final. You see results after
  voting; once the poll closes, everyone sees them.
- **Photos:** up to 5 per post, shrunk on the phone before upload. Location data isn't a concern
  (we show what the user uploads).
- **Videos:** one per post. The phone makes a 720p copy (about 25 MB for 2 minutes) and uploads
  only that. If the phone can't (checked first), it uploads the original (max 1 GB) and the
  server makes the copy, then deletes the original.
- **Save:** a bookmark icon on each post (a Saved page from You). **•••** only on your own posts, for Delete. Show less, Block and Report come later.
- **Harmful posts:** no Report button for now. Students contact us (listed on You); Ansh or
  Nitesh can remove any post, without seeing who wrote it.
- **Notifications:** the in-app bell on the Feed (no push yet). One item for each of these:
  - **Replies:** a reply to your post, a reply to your reply.
  - **Upvotes:** every upvote on your post or reply (each time one is turned on).
  - **Polls:** your poll ended.
  - **Messages:** new messages in a DM or in a ride or game group chat you're in: **one item per
    chat** that counts ("3 new messages") and moves to the top; after you open the bell, the next
    message starts a new one.
  - **Rides & sports:** someone asks for a seat or a spot in your game; your request is accepted,
    declined, or the host removed you from a ride or the organizer from a game; the ride or game
    you're in has a new host or organizer (or you are it now).
  - **Lost & Found:** someone says your found item is theirs, or says they found your lost item.
  - **Never says who** (no name, enrollment or "Anonymous" label): only what happened, the start
    of your post or reply, or the subject (listing, ride, game, item), and a link.
  - Never for your own action. Each kind can be switched off on You; switched-off ones are never
    created. Every item is **deleted 7 days after it was created**, read or not.
  - Push notifications later (Android Chrome; iPhone only after "Add to Home Screen").
- **Spam limits (per account):** 5 posts and 60 replies an hour; 15 photos and 3 videos a day;
  300 upvotes an hour. Over the limit: "Slow down a bit, try again in N minutes."

## Design B

- **Feel:** one idea per screen, lots of space, no decoration (no gradients, no emoji).
- **Colours:**

| Name | Hex | Used for |
|---|---|---|
| Paper | `#F6F5F2` | App background |
| Card | `#FFFFFF` | Cards and sheets |
| Ink | `#121212` | Text, nav pill, selected chips |
| Muted | `#6B6A66` | Labels and secondary text |
| Hairline | `#E8E6E1` | Dividers |
| Chip | `#F3F2EF` | Unselected chips and inputs |
| Cobalt | `#2B44FF` | Primary actions; `#1F33D6` for text, `#EEF0FF` for soft backgrounds |
| Danger | `#C62828` | Destructive actions and errors |

- **Type:** Inter Tight (headings and big numbers, tight tracking) and Inter (body, 15–17 px).
- **Shape:** cards 22–24 px corners, sheets 28 px, pills fully round. Touch targets ≥ 44 px.
  Text contrast ≥ 4.5:1.
- **Parts:** floating nav pill and Create menu · sheets with a grabber · chips · segmented
  controls · switches · −/+ steppers · upvote pill · ink toast · cobalt verified check.

## Admin page

Private page at `/admin`, only for Ansh and Nitesh (others see the normal "page not found"). Mobile-first, four tabs: **Overview** (accounts, new, active, posts, errors, database, AWS cost, a sign-ups and active chart), **People** (who signed up: search, students or staff & faculty, course, batch, joined and last-seen dates), **Activity** (totals for every feature, top flairs, busiest hours, most used feature), **System** (health, speed, traffic, storage, cost, alerts, admin visits). Ranges: Today, 7d, 30d, 6m, All, with ▲/▼ vs the period before. Email alerts and a 9:00 daily summary go to both admins. It never shows who posted, replied or voted.

## Privacy

- **Shared links (decision 28):** a shared post's link preview shows its flair, first ~100 characters and first photo or video cover to anyone who has the link, never who wrote it. Everything else (the full post, replies, votes, people) needs a Bennett sign-in. Someone who opens the link signed out signs in and then lands on that post, not the feed. Sharing sends a short line with the link: `On Cirxle: "…"` (the start of the post). A post without a photo previews as a card of the post itself (flair, text, "cirxle."), never the author. Rides, games, Buy & Sell listings and Lost & Found items can be shared too: the preview says what it is (destination and seats left; sport and players needed; title, price and photo; lost or found, what and where), never who. A Lost & Found preview never shows the item's photo or the check question. The `cirxle.in` link itself previews as the Cirxle banner: "cirxle.", "Where campus actually talks." and "Only verified Bennett accounts".

| Where | Default | Can change? | Others see |
|---|---|---|---|
| Feed posts and polls | Anonymous | Per post | "Anonymous", or first name ✓ (+ course and year if you show them) |
| Poll votes | Private | No | Totals only, after voting |
| Thread replies | Anonymous | Per reply | Anonymous, OP, or first name ✓ (+ course and year if you show them) |
| Lost & Found | Anonymous | Yes (staff: no) | "Anonymous", or first name ✓ (+ course and year if you show them). In the reply chat: "Anonymous", or the first name; the poster sees the replier's first name |
| **Buy & Sell** | **Enrollment number** | **No** | The enrollment number ✓ |
| Rides, matches, plans, chat | First name | Choose the profile fields shown | First name and allowed fields |

- **Chats don't stay forever:** a chat is erased for both people 24 hours after its ride leaves or
  game starts (or it's cancelled), and 3 days after its Buy & Sell listing is sold or its Lost &
  Found item is resolved or expires. Until then you can screenshot or report anything you need.
- **The email is never shown, to anyone.**
- **Staff and faculty always post anonymously** (they have no enrollment number).
- **The enrollment number shows only on Buy & Sell.** It is the first half of the sign-in email, so
  posts, replies and Lost & Found show a first name instead (decision 39).
- **Nobody can look up who wrote a post**: not faculty, not moderators, not Ansh or Nitesh.
  We build no tool for it.
- **Sessions last 30 days**, then sign in with Microsoft again. **You** has "Sign out" and
  "Sign out from all devices".
- **Removing a harmful post** never shows who wrote it.
- **Blocking** (later) must not reveal that several anonymous posts share an author.
- **In the data:** identity lives separately from content. Content uses a random `author_id`
  (one per person). The link between the two exists only for "my posts", spam limits and the
  like, and nothing reads it to unmask anyone. Never log identity next to content.

## Open questions

- If a student's Microsoft `oid` ever changes, the enrollment-unique rule blocks them. Policy needed.
- Can staff use Buy & Sell? It always shows an enrollment number and staff have none.
- Feed Block: option (a) hides only the author's *future* posts, so old posts never vanish
  together and reveal a shared author. Decide when Block is built.
- Explore and ride detail still show a meeting point, and the Sports cards show venue and level,
  although the create sheets no longer collect them.
