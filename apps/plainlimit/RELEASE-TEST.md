# Plainlimit release test

Run this on the iPhone before every App Store submission. Reply with the numbers, like "1–20 good, 21 bad: the badge was missing". A screenshot or a screen recording helps with any bad one.

**Builds.** Part A uses the App Store copy (version 1.1.0, the one that goes to Apple). Everything after uses the test copy (the top build in TestFlight, with Developer tools at the bottom of Settings). Both are built from the same code.

**Time.** Parts A to E take about 45 minutes with a full battery, at any time of day. Parts F and G run the battery down on purpose and take about 2 hours of normal phone use, so start them in the afternoon or evening. Part H is the next morning, after 6:00 AM. Part I is any time after that.

**Good to know**
- Deleting the app wipes its history and streak. That's expected.
- A fresh install has one emergency pass, and the next one comes on Monday. Check 49 uses it, so don't use it before then.
- The checks use a 3-hour goal and the 6:00 AM recharge as examples. Yours shows your own numbers.
- 🔋 marks checks that need an empty battery. 🌅 marks the next morning.
- Checks 4, 43, 49, 52, 54 and 57 block a release. If one of those fails, say so straight away.
- Not a fail: the widget running a few minutes behind the app, and a video that was already playing carrying on under a lock screen.

---

## A. Apple's copy, on the path Apple rejected (10 min)

**1. Install the App Store copy**
- Do: delete Plainlimit (hold its icon, Remove App, Delete App). In TestFlight open Plainlimit, tap Previous Builds, and install the newest 1.1.0 build. Open it.
- See: setup opens on "Your screen time is a battery".

**2. Turn Screen Time down**
- Do: Next through the three story screens. On Allow Screen Time tap Allow, then Don't Allow on Apple's sheet.
- See: an orange box, "Access wasn't given", with Try again and Skip for now.

**3. Skip the rest of setup**
- Do: Skip for now, then Next through the rest (allow notifications when asked), then Go to Today.
- See: the essentials screen says you can pick them once Screen Time is allowed; the goal screen shows a battery and "Six cells of 30 minutes each"; the last screen says "You're set"; Today says "Counting is off… Turn it on in Settings."

**4. Turn on Screen Time from Settings** (the button Apple said did nothing)
- Do: Settings tab, Turn on Screen Time, then Continue on Apple's sheet.
- See: the Screen Time card goes away. Today shows your time used today and a green "Pick your essential apps" card.

**5. Essentials from Today**
- Do: tap Choose essentials, then close Apple's list without ticking anything. Then Choose essentials again, tick Messages, tap ✓.
- See: after closing with nothing ticked, the green card is still there. After ticking Messages, the card goes, and Settings shows Essentials "1 app".

**6. Nothing from the test build**
- See: Settings ends at the Plainlimit Pro row. No Developer section.

**7. The Pro screen as Apple sees it**
- Do: Settings, Plainlimit Pro. Swipe through the cards.
- See: five cards (Second thought, Your recharge time, Sum difficulty, Large widget, Your own lock message), "Unlock all five · $9.99", "One payment. No subscription.", Restore purchase, Not now, and no "Test build only" line.
- If it already says "Pro is unlocked", this Apple Account bought Pro on an earlier test build. Mark 7 and 8 good and go on.

**8. Restore, then buy**
- Do: tap Restore purchase. Then tap Unlock all five and confirm on Apple's sheet (TestFlight purchases are free).
- See: Restore says "This Apple Account hasn't bought Plainlimit Pro." After buying: "Pro is unlocked. Thank you." and the title changes to "Pro is unlocked".

---

## B. Setup on the test copy (10 min)

**9. Install the test copy**
- Do: delete Plainlimit again. Install the top build in TestFlight, open it, and Next through the story.
- See: "Your screen time is a battery", then "Your essential apps don't count", then "Full again every morning" with "Your battery recharges at 6:00 AM."

**10. Allow Screen Time**
- Do: Allow, then Continue on Apple's sheet.
- See: it moves on by itself to "Pick your essential apps".

**11. Pick essentials**
- Do: Choose essential apps. Tick your essentials, but leave out one app you'd normally make an essential (Spotify, say): check 36 adds it. Tap ✓.
- See: Apple's list starts "Tick your essential apps (up to 50), then ✓ at the top right." After ✓, "Saving…", then the next screen by itself.

**12. Notifications**
- Do: Allow notifications, then Allow.
- See: it moves on by itself.

**13. The goal screen's figures**
- Do: wait, then tap "Why is this lower than Screen Time?"
- See: within about 30 seconds, "Your phone time" with Today so far, 7-day average and seven bars with your goal's line ("Loading your last 7 days" until then). The question opens three short lines, and closes.

**14. Pick the goal**
- Do: tap − and + at the bottom. Set your normal goal and tap Next.
- See: "Apps lock after 3 hours of use a day" changes by 15 minutes a tap, straight away, and the line on the chart moves with it.

**15. Ready**
- Do: wait for the figure, then Start counting.
- See: the battery, "Ready", and your figure "used today of 3 hours" (dots and "Reading today so far. Nothing locks yet." for up to 30 seconds first). It is close to Today so far on the goal screen, and no digits touch each other.
- If it says "Already past your goal" instead: tap Raise my goal, pick a goal above today's use, Next, then Start counting.

**16. Today**
- See: the lit cells match the used figure; a word (Plenty left, Half gone…); "Recharges at 6:00 AM" and how long until; "used of 3:00" with the same figure as Ready; a flame with "1 day streak, without a pass"; seven bars; History; a grey row "Emergency pass, When your battery is empty, 1 saved"; and Apple's list of what used it at the bottom. No essentials card.

**17. Pro came back by itself**
- See: the Settings Pro row says "Unlocked" and "Thank you", and Developer: Pro says "Pro is bought."
- If not: Plainlimit Pro, Restore purchase. It should say "Pro is back on this iPhone."

---

## C. Full battery, first day (10 min)

**18. On the first day the goal changes at once**
- Do: Settings, Daily goal, tap + once. Then − to put it back.
- See: "Your first day: changes start now" under the goal. The goal goes up at once and the six cells stay (no Today and Tomorrow tiles).

**19. Essentials**
- Do: Settings, Essentials.
- See: the row shows your own app icons and "N apps, never counted". The screen shows "Always open" with your icons and "Never counted", "Everything else, Uses your battery", and Change essentials.

**20. Essentials don't count**
- Do: use Messages or Maps for 3 minutes and look at Today. Then use a counted app for 3 minutes and look again.
- See: the used figure stays put after the essential, and goes up by about 3 minutes after the counted app.

**21. The free version (pretend)**
- Do: Settings, Developer: Pro, Act as the free version. Then open Second thought, Recharge time, and Sums (tap Hard).
- See: PRO badges on Second thought, Sums and Recharge time, and $9.99 on the Pro row. Second thought says "Second thought is part of Plainlimit Pro." Recharge time opens the Pro screen on "Your recharge time". Hard opens it on "Sum difficulty".
- If Developer: Pro said "Pro is not bought", use Pretend Pro is bought and Stop pretending Pro for 21 and 22 instead.

**22. Back to Pro**
- Do: Back to Pro.
- See: the badges go, and the Pro row says Unlocked.

**23. Widgets**
- Do: Settings, Add the widget, and follow its three pictures to add the small, medium and large Plainlimit widgets.
- See: each shows the same lit cells and word as Today, and "Recharges 6:00 AM". The large one adds "1 day streak", "1 pass saved" and this week.

**24. History and tips**
- Do: Today, History. Then Settings, Use your phone less.
- See: History shows a big 1, "day without an emergency pass", today ringed, "Emergency passes, Next one on Monday, 1 saved" and "Perfect weeks 0". The tips open.

---

## D. Pro features, full battery (20 min)

**25. Easy sums**
- Do: Settings, Sums, Easy.
- See: the sample reads "47 + 8" and the tile says Easy. (Easy makes the later sums quicker.)

**26. Your own lock message**
- Do: Settings, Lock message, and write your own line.
- See: "The locked app will say" shows "Battery's empty" with your words in quotes above "Solve 3 sums for 15 more minutes, or wait until it recharges at 6:00 AM." The tile says On.

**27. Turn Second thought on**
- Do: Settings, Second thought. Flip the switch, tick one app you open on reflex that isn't an essential (Instagram, say), tap ✓.
- See: before, "Off", "Pick apps and it turns on" and "Until I leave it" already chosen. After, "On", "1 app asks first", "Your apps, 1 picked", and a list under "You open these first". The Settings tile says "On, until I leave it".

**28. Second thought asks**
- Do: open that app, tap Solve one sum, then tap the notification. Answer the sum, tap Done, and go back to the app.
- See: a "Second thought" screen: "One sum, then Instagram stays open until you leave it, while your battery has charge." The notification opens "One sum to open". A right answer goes through by itself to "Open until you leave it". The app then opens.

**29. It asks again once you've left**
- Do: leave the app for 3 minutes (lock the phone or use another app), then open it again.
- See: the Second thought screen again.

**30. A timed open**
- Do: on Second thought pick 5 min. Open the app, solve the sum, and stay in the app. Afterwards pick Until I leave it again.
- See: "Open for 5 minutes" and the time it's open until. At that time the app locks again by itself, within a minute.

**31. Warn (test tool)**
- Do: Settings, When the battery is empty, Warn. At the bottom, Developer: Screen Time, Lock now (test). Open a counted app. Afterwards tap Unlock (test).
- See: "Battery's empty", your message, "You're past your 3 hours. It recharges at 6:00 AM.", Close this app and Keep going anyway. Keep going anyway opens the app.

**32. Locked (test tool)**
- Do: pick Locked, Lock now (test), open a counted app. Afterwards Unlock (test), and pick Work for it again.
- See: "Locked until it recharges at 6:00 AM. Apps that don't count still open." and only Close this app.

---

## E. Normal-day rules (5 min)

On the first day every change starts at once. This part ends the first day early.

**33. End the first day**
- Do: Developer: Screen Time, Start the day over.
- See: a full battery, about 0:00 used, and no "Your first day" note under Daily goal. This plays the 6 AM recharge now: today keeps the normal rules from here and counts from now. Until tomorrow, Today's number moves in steps of a few minutes instead of every minute. That's expected.

**34. A higher goal waits**
- Do: Daily goal, tap + once. Then − once.
- See: "Starts tomorrow. Today keeps its goal." with two tiles, Today 3:00 and Tomorrow 3:15 from 6:00 AM. Today still says "used of 3:00". After −, the tiles go and the six cells come back.

**35. A new recharge time waits**
- Do: Settings, Recharge time, tap + once. Then − back to 6:00 AM, and leave it there.
- See: "6:30 AM" and "This battery runs on until 6:30 AM." Back at 6:00 AM the note goes.

**36. A new essential waits**
- Do: Settings, Essentials, Change essentials. Tick the app you left out in check 11, tap ✓. Use that app for 2 minutes, no more.
- See: a dashed card "Joining tomorrow" with its icon and "Counted until 6:00 AM". The Settings row says "1 more tomorrow". Its 2 minutes add to the used figure. Leave it waiting: check 50 needs it.

**37. Taking one out is at once**
- Do: Change essentials, untick one essential (not the joining one), ✓. Then Change essentials again, tick it back, ✓.
- See: it leaves "Always open" at once, and comes back at once, with no Joining card for it.

---

## F. Run the battery down (about 45 minutes of use)

**38. A short goal**
- Do: Daily goal, tap − down to 0:45. If more than 0:25 is used already, stop at about 20 minutes above the used figure.
- See: Today says "used of 0:45" and the cells match. Settings says "6 cells of 7½ minutes".

**39. Use the phone**
- Do: use counted apps as usual, plus at least 5 minutes in an essential (Messages, Maps) along the way.
- See: cells go dark one at a time, on Today and on the widget, and today's bar grows.

**40. Lowering can't empty it**
- Do: once more than 0:30 is used, tap − on the goal.
- See: the − is greyed and the goal stays at 0:45.

**41. Last cell**
- Do: at about 0:38 used, use a counted app.
- See: the orange "Last cell" screen: "Your battery is nearly out. It recharges at 6:00 AM." Keep going is easy to read and takes the screen away.

**42. Nearly out**
- See: at about 0:40 used, a notification: "Nearly out. Your battery is about to run out for today."

**43. It locks on time** (the late-lock bug)
- Do: keep using a counted app past 0:45.
- See: within a minute or two of 0:45 the "Battery's empty" screen covers it, with your message, "Solve 3 sums for 15 more minutes, or wait until it recharges at 6:00 AM.", Close this app and I need more time. Today says "Empty", with the goal or a minute over used.

---

## G. Empty battery 🔋 (about 45 minutes, mostly waiting)

**44. Everything that counts is locked**
- Do: open three counted apps, then the app under "Joining tomorrow", then an essential, then Plainlimit.
- See: each counted app shows "Battery's empty", the joining app too (it still counts). The essential and Plainlimit open.

**45. Settings are locked**
- See: a red card in Settings: "The battery is empty, so these settings are locked until it recharges at 6:00 AM. An emergency pass, on Today, opens them for 15 minutes." The goal's − and + are greyed, the three empty choices are dimmed, and Essentials says "Locked while the battery is empty".

**46. Second thought on an empty battery**
- Do: open your Second thought app and solve its sum.
- See: its screen says "Battery's empty. Apps that count stay locked until 6:00 AM. One sum still opens the Second thought apps that don't count." After the sum it says apps that also count stay locked, and the app stays locked.

**47. Today when empty**
- See: "Empty", a big "Solve 3 sums for 15 more minutes" button, and a red row "Emergency pass, 15 min of everything. Ends your streak., 1 saved".

**48. The pass screen**
- Do: tap the red Emergency pass row.
- See: "Use an emergency pass?", "Passes left after this 0", "Next pass Monday", "Your streak, Ends at 1 day" in red, Open everything for 15 minutes, and Not now.

**49. The pass opens at once and stays open** (the pass bug)
- Do: tap Open everything for 15 minutes, then straight away open a counted app. Keep using counted apps for the 15 minutes.
- See: the app opens at once and nothing locks for the 15 minutes. Your Second thought app opens without a sum too. Today says "Emergency pass: everything is open until" a time, "settings too".

**50. The waiting essential joined**
- See: Settings, Essentials: the app from check 36 is under "Always open", with no Joining card. The used figure dropped by the few minutes it used.

**51. Settings open during the pass**
- See: no red card. Under Daily goal, "Emergency pass: more time starts today", and the + isn't greyed. Don't tap +: it would refill the battery and skip the next checks.

**52. The pass ends**
- See: at the time it named, counted apps lock again by themselves, within a minute, without opening Plainlimit (the pass's 15 minutes of use have run the battery past the goal again). Today's pass row turns grey, "Used today. One a day.", and the streak is a grey 0, "starts again tomorrow".

**53. Earn time from a locked app**
- Do: on a locked app tap I need more time, then tap the notification ("Earn more time"). Type one wrong answer, then the right ones. Tap Done.
- See: "Earn 15 minutes" with 3 sums. The wrong answer says "Not" your number, "Try again". Right answers move on by themselves. Then "15 minutes earned. Your apps open until" a time, "The battery is still empty", and "Next time it's 5 sums for 10 minutes." Counted apps open.

**54. Earned time ends by itself**
- See: at that time, counted apps lock again within a minute, even if you're in one, without opening Plainlimit.

**55. Sums get harder**
- Do: tap Today's button, which now says "Solve 5 sums for 10 more minutes".
- See: 5 sums, then "10 minutes earned" and "Next time it's 7 sums for 5 minutes."

**56. History after a pass**
- Do: Today, History.
- See: a grey 0 and "A pass was used today. A new streak starts tomorrow."; today's light has an orange dot; "Emergency passes, 0 saved, Next one on Monday". Under Today's bars, a line says what the dot means.

The rest of the evening stays locked apart from sums. That's the setup for check 57.

---

## H. Next morning 🌅 (after 6:00 AM, 5 min)

The goal is still 0:45 from last night; check 59 puts it back.

**57. Apps open at 6 AM by themselves**
- Do: before opening Plainlimit, open a counted app after 6:00 AM.
- See: it opens with no lock screen, and the widget shows a full battery.

**58. A fresh battery**
- Do: open Plainlimit.
- See: a full battery, "Plenty left", little or nothing used, "Recharges at 6:00 AM" a day away. The streak is 1, "without a pass". A grey pass row, "When your battery is empty, 0 saved". Yesterday's bar is coral, with a dot.

**59. Put the goal back**
- Do: Daily goal, + up to your normal goal. Then Developer: Screen Time, Start the day over.
- See: first "Starts tomorrow" with the two tiles (today started at 0:45, so a raise waits). After Start the day over the tiles are gone and your normal goal is today's.

---

## I. When something's off (any time after H, 5 min)

**60. Notifications off**
- Do: in the iPhone's Settings, Notifications, Plainlimit, turn off Allow Notifications. Go back to Plainlimit. Then turn them back on.
- See: an amber row on Today: "Notifications are off. Asking for more time won't work." Tapping it opens Plainlimit's page in Settings. Once they're back on, the row goes.

**61. Screen Time access off**
- Do: in the iPhone's Settings, Screen Time, turn off Plainlimit's Screen Time access. Go back to Plainlimit without closing it. Tap Turn it back on, then Continue.
- See: Today shows "Not counting" with Turn it back on. After Continue the card goes and Today counts again.

**62. No false alarms, the whole time**
- See: no "Wrong reading caught" notification, no "The phone miscounted today" card, and Today's number never cut off, stuck on dots, or with digits touching.
