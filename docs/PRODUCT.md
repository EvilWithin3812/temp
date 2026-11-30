# Product

**Bennett Circle**: a mobile-first app only for people with a Bennett account (students, staff and faculty). Campus
conversation, rides, buying and selling, sports and lost & found, all in one place.

## Screens

The source screens for design B are in `design/screens/` (reference only, not runnable).
Live canvas: https://claude.ai/artifact/Q34ebYsyN5j38X5YTv7D3h (page B, private).

- **Navigation:** a floating dark pill with Feed · Explore · **+** · Plans · You.
  - **+** opens a Create menu: Post (includes polls), Ride, Sell, Lost / Found, Find players.
  - Notifications drop down from the Feed bell.
  - Chats are private one-to-one DMs (no group chats), under Plans → Messages.
- **Sign in:** "Where campus actually talks." **Continue with Microsoft** is the only way in.
  - Welcome copy: "Bennett accounts only." Students, staff and faculty can join.
  - Only Bennett accounts (`@bennett.edu.in`) are accepted. Personal Microsoft accounts and any
    other organisation are rejected.
  - There is no email-code sign-in. The mockup in `design/screens/PSignIn.dc.html` still shows
    "Email me a code instead"; ignore those screens.
  - Then **confirm details**: the name (from Microsoft), course and year
    from the enrollment number. Staff see no course or batch.
  - Rides, matches, plans and chats show **first name only** (no surname or initial).
- **Feed:** a large "Campus" title, a topic picker, search and the bell.
  - Each post card shows: topic · time · text · optional photo or poll · author · replies · upvote.
  - The ••• menu: Save, Show less, Block, Report.
- **Compose:** an Anonymous / enrollment-number switch, text (500 characters), topic, photo,
  and poll (2–4 options).
- **Thread:**
  - Replies sorted by Top or Newest, with one level of nesting.
  - Per-thread labels (Anon 1, Anon 2…), and **OP** for the original poster.
  - The reply box has a small **Anonymous** switch, on by default, with a warning when it's off.
- **Explore:** Rides · Buy & Sell · Sports · Lost & Found.
  - **Rides:** time-first cards; **Ask for a seat** opens a DM with the owner, who accepts (seats
    left −1) or declines. When full: "All seats full", nobody new can contact the owner, and only
    accepted riders keep chatting. Students book the cab and split
    the fare themselves.
  - **Buy & Sell:** a two-column grid showing price, title, condition, and the **seller's
    enrollment number with a verified check**. **Message seller**; sold items show SOLD.
  - **Sports:** matches with "need N" players and **I'm in**.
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
  or was accepted into. A Messages tab lists every DM with unread badges.
- **Ride detail:** time, destination, seats, who's going (first names), the note, and **Ask for a seat** (or "All seats full").
  - Organizer: edit, close, cancel.
- **You:** "Plan members see" switches (photo, course, year, interests), "Never shown" (email),
  your posts, blocked accounts, sign out.
- **Simulated in the prototype:** court booking.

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

## Privacy

| Where | Default | Can change? | Others see |
|---|---|---|---|
| Feed posts and polls | Anonymous | Per post | "Anonymous", or the enrollment number ✓ |
| Poll votes | Private | No | Totals only, after voting |
| Thread replies | Anonymous | Per reply | Anon N (resets per thread), OP, or the enrollment number ✓ |
| Lost & Found | Anonymous | Yes (staff: no) | "Anonymous", or the enrollment number ✓. In the reply chat: "Anonymous", or first name + enrollment number; the poster sees the replier's first name |
| **Buy & Sell** | **Enrollment number** | **No** | The enrollment number ✓ |
| Rides, matches, plans, chat | First name | Choose the profile fields shown | First name and allowed fields |

- **The email is never shown, to anyone.**
- **Staff and faculty always post anonymously** (they have no enrollment number).
- **Faculty** can't look up authors.
- **Sessions last 30 days**, then sign in with Microsoft again. **You** has "Sign out" and
  "Sign out from all devices".
- **Moderators** act on reports without seeing identity.
- **Blocking** is silent, and the blocked person stays unknown to you.
- **In the data:** identity lives separately from content. Content uses a random `author_id`.
  The link between the two is protected and every lookup is logged. Never log identity next to
  content.

## Open questions

- If a student's Microsoft `oid` ever changes, the enrollment-unique rule blocks them. Policy needed.
- Can staff use Buy & Sell? It always shows an enrollment number and staff have none.
- Keep the Feed's "Marketplace" topic now that Buy & Sell exists?
- Explore and ride detail still show a meeting point, and the Sports cards show venue and level,
  although the create sheets no longer collect them.
