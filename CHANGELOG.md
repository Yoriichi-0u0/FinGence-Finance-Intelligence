# Changelog

All notable changes to FinGence are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Every pull request that changes what a user sees or what the system does adds one line under
**Unreleased**, in plain language, with its PR number. At a release, the Unreleased lines move under
the new version and its date.

## [Unreleased]

## [2.6.0] - 2027-01-02

### Added
- **FinGence has a bold new look on every page:** heavy black lines, square corners, large headings and a band in the color of each place, in the style called neo-brutalism. It follows one rule: only what is for you, or can be pressed, casts a hard shadow. What needs a person stays yellow, and nothing else is. Figures stand in equal boxes, tables have lines between their columns, and dark mode has light lines and shadows. Paper keeps its thin lines, and the design of the PDF is unchanged. (#284)
- **Today says what is left for you:** "one payment to check, and 17 entries to enter", with the entries right under it. "Done without you" is now "What FinGence did", because somebody still has to enter them. "On their way to the bank" sounded as if FinGence had sent payments; it now says "Not at the bank yet". (#284)
- **The next step on Anomalies has a button:** where a corrected ledger closes a payment, "Upload the new ledger" leads to Documents. (#284)
- **Check before you post a payment that may have gone out twice:** where the books miss a payment, but hold one of the same amount to the same payee from less than a week before or after, its prepared entry now says so, with the date. It stands with the entry on Today, on Reconciliation, in both reports and in the downloaded file, which gets one more column only then. It is no warning and opens nothing, because two orders can cost the same. (#280)
- **Signs that are known before they are read:** 21 drawings of FinGence's own mark the parts of a page, such as a receipt with a question mark for a payment nobody can explain. (#282)

### Changed
- **The same thing has the same number everywhere:** Today, Reconciliation, Documents, the reports, the PDF and Fin now give one number each for the payments and receipts on both sides, for the entries ready to enter, and for what is not at the bank yet. Before, one year could show 615, 609 and 608 for the same thing, and 17 or 18 entries. The list of every record keeps all its lines. (#285)
- **Fin always works with the newest Claude Opus:** it now runs on Claude Opus 5.6, and a newer Opus takes over by itself, usually within an hour or two of its release while people use FinGence. If that one cannot be used, the one FinGence was tested with answers. On FinGence's 50 test questions Opus 5.6 got all 50 right, where Opus 5.5 got 49, and a question costs about a third of what it did. A simple answer takes about 3 seconds instead of 2; Fin's review, the month-end check and the AI report take longer, about 20 to 45 seconds, because Anthropic does not offer its fast mode for this model yet. (#283)
- **Open records say what to do, and that it is for Finance:** for example "Find out what it was for and enter it in your accounting system" or "Upload the ledger of that month on Documents", where they said "Flagged for your technical team", a role that no longer exists. Saved runs open as before, with the same figures. (#284)
- **An open payment says what to do and how it gets closed:** the card names the places ("enter it in your accounting system", "upload the new ledger on Documents"), and Anomalies and Reconciliation say whether it closes by itself once the new ledger holds it, or waits for somebody who knows the payment. (#282)
- **A month agrees when bank and books agree:** a payment that both sides hold and that only looks unusual no longer keeps its month from agreeing. It still stands under what needs you, and the month says so. (#285)
- **FinGence is easier to read:** the page, its sections and the parts inside them now have three clear tones, in light and in dark, where the page and its sections had the same white before. What needs you stands on one yellow card right under the title of every page, with one button, and yellow means nothing else any more. A caution is orange. With nothing open, Today says so with a green tick. (#282)
- **Today starts with what counts:** the open payment, then what was done without you, the cash and the months. The woven picture of all payments and receipts now follows below, with the open payment and its month marked in yellow. (#282)
- **Today and the Inbox in the new look:** the entries to enter stand before Fin's cards, Fin's cards have signs of their own, and the parts of the Inbox stand in sections. (#285)
- **Reports mark what is open:** the unusual record that somebody has to check is yellow in the table, where it looked like the settled ones. (#285)
- **The public page shows how FinGence works step by step:** each step stands in a section of its own, and the one sample payment that needs a person is marked. (#284)
- **The candles are easier to find:** where a period has them, the button under the cash on Today now says "See the candles and the plan" and leads straight to the chart. Before, it said "See the plan", and nobody could know that the candles were there. (#281)

### Fixed
- **Fixed:** white words on pale buttons in the dark theme of the older pages could hardly be read, and a payment in a month without a ledger was called "not in the books". (#284)
- **Fixed: words nobody could read:** missing months on the team's calendar were yellow on white, and small print on a phone was under 14 px in many places. Some labels inside charts still are. (#282)

## [2.5.0] - 2026-12-30

### Added
- **Your cash as candles:** Forecasting shows the balance at the bank as solid candles, by week or by month, as traders know them: what a week began with, its highest, its lowest and what it ended with. So a deep dip in the middle of a month can be seen, which the line from month end to month end hid. The average, and the highest and lowest of the weeks before, can be shown or put away. Point at a candle, tap it or use the arrow keys to read its figures. The planned months go on as a dotted line, because nobody knows their highest and lowest. Where the bank's own balances are missing, the line stays. (#274)
- **Fin, Today and both reports speak of rising spending too:** ask Fin "Why did my costs go up?" and it names the category, what it costs a month now and in a usual month. Today has one calm line about it, and the PDF report and the report on screen show it with the same table. While spending runs high, no page says any more that nothing needs your attention; it is still no open item. (#278)
- **See why spending is called high:** Anomalies draws the months behind it, up to a year before and the last three, with a line for the usual month. (#275)

### Changed
- **FinGence finds more payments that may be wrong:** on 1,000 made-up companies it had never seen, it found 80 of 100 planted ones, where the rules before found 57, and 95 of 100 warnings were right, as before. New: an invoice number in more styles, such as "T-80134"; the same exact amount up to five weeks later, where that payee's amounts hardly ever repeat; two and a half times the most ever paid, for a payee who always gets about the same; a first payment of a round sum that no text explains; and three payments just under one round sum. A regular payment that comes again counts within 10 days now, and within 20 for rent, loans and salaries. (#277)
- **Warnings about rising spending are right far more often:** on 1,000 made-up companies FinGence had never seen, 86 of 100 warnings were right, where the old rule reached 39. One very large bill no longer looks like three dear months, nor does it hide a real rise after it, and a cost that swings from month to month has to rise further before it is named. A small bill that doubles now counts too, from 0.5% of all payments. It still finds only about half of all rises. (#275)
- **Find a record by what you know about it:** the search on Transactions now understands amounts ("2,921.74" or "RM 2921.74"), dates ("13 Nov", "13/11/2025", "2025-11-13") and several things at once, in any order, such as "showroom 13 Nov". A line under it says how many records fit, and whether the other document has some. Before, it knew only names, the bank's words and references, and people had to turn pages. (#276)

## [2.4.0] - 2026-12-30

### Added
- **Tell Fin what to watch for:** write it in your own words on Today, such as "Tell me if rent is ever above 3,500" or "Warn me if rent is not paid by the 5th". Fin shows how it understood you and what it finds, in every period you open, for the whole team. The team can also set a goal. When no rule fits, Fin says that it cannot check the sentence and keeps it as a note. (#258)
- **Fin asks what only you can know:** on Today, one question at a time, such as "What was the MYR 7,450.00 to Kilat Demo Trading for?". Answer in your own words, or skip it. The next time that payee comes up, everyone in the team sees what was said, by whom and when, and Fin can use it in its answers and in the month-end check. FinGence chooses the question from your records, and asks nothing twice. An answer can be changed or removed. It closes no item and changes no figure. (#259)
- **An inbox that Fin checks every morning:** the bank statement and the books of a made-up company come in every working day, under Documents, Inbox. Each morning Fin looks at them and Today opens with at most three new things: which record, what stands out, and what to compare or which paper to find. It also looks for what the team asked to be told. Nothing is said twice, and a morning without anything new makes no AI call. An Admin turns the inbox on and off, anyone can ask Fin to look now or put something away as not useful, and pausing Fin stops it. (#261)
- **FinGence on your home screen, and a notification when something needs you:** FinGence has its own icon on a phone or a computer and opens without the browser's bars. On Your account you can turn on notifications for the device you are on: at most one a day, sent on working days between 8 and 9 in the morning, and only when Fin found something new. It says how many things need you, and never an amount, a name or a company. On an iPhone or iPad, add FinGence to the home screen first. Signing out turns them off there, and so does pausing Fin for the whole team. (#263)
- **See what Fin did, and pause it:** "What Fin did" in the account menu lists Fin's work of the last 30 days, with the period, who started it, how long it took and what it cost. One button there stops everything Fin does by itself, for the whole team and also halfway: the month-end check, the review and the matching suggestions. Your questions and every button still work. Whoever paused it, or an Admin, lets it go on. (#260)
- **Fin starts the month-end check by itself:** right after you process documents, Fin looks into up to five open items and says what to compare or which paper to find. One click goes on with the rest. A run opened from History still waits for you. Nothing is settled or changed. (#251)
- **Comments on a payment:** anyone in the team can write beside an open payment on Today, Unusual and Matching, and on the morning cards, and more than one person can. A comment belongs to the payment, so it is there again in tomorrow's papers and in another upload. Today shows the latest from the team. Fin reads the comments and passes them on with the name of who wrote them. (#264)
- **"This is normal" settles what only looks unusual:** where bank and books agree on the amount, someone can say why a payment is normal. Then nobody is asked about it any more, on any page, in the report or in the morning, and its place says who explained it. Anyone can ask again: then it is back, and the words stay with who asked. A difference between bank and books stays open whatever is said, and Fin shows the two amounts. (#264)
- **Fin shows you round:** press Show me, and Fin walks to the first payment that needs somebody, stands on its card, says what to do and why, and leads on to the next, also on another page. It never presses a button for you, one press sends it away, and with motion off it is simply there. Tap Fin and it answers with a heart; while your documents are read it holds the paper. (#266)
- **Use cases:** a new page under Documents tells sixteen things that happen in an office, such as an invoice paid twice, a name slightly off or two digits swapped. FinGence works out four alone, by matching them or by preparing the entry that Finance then posts, and twelve reach a person. Each is a story told day by day, made to be shown on a projector: what the papers brought, what Fin saw, what the made-up colleagues said and how it ended, with bank and books drawn side by side. Go on with Next or the arrow keys, and stop wherever you like. Every story is checked anew while you look at it, and costs nothing. (#271)
- **More to find in the inbox:** from January the made-up company tells sixteen kinds of stories instead of four, such as a refund, a higher rent, rent paid twice, a name one letter off, one purchase paid in three parts, and a customer's money that never reached the bank. Some need a person, and some FinGence works out alone. An invoice paid twice no longer asks for anybody once the money is back and in your books. (#268)
- **Colleagues in the made-up company:** an accounts clerk, a kitchen manager and a finance lead now say something about what Fin found, over the following days, such as who ordered it or that the invoice turned up. They are marked as made up wherever they stand, also when Fin quotes them: each is a little creature in blocks, with its role and the words “made up” beside it, and the Inbox says who they are. No AI writes their words, they settle nothing, they are counted nowhere, and they are quiet about a payment once a real person has written. (#270)
- **Each person can choose the AI model:** Claude, which stays the usual one, or one of Groq's models for answers and the AI report. Where FinGence runs inside SAIC with a GB10, Qwen4 can do all of Claude's work there, and nothing the assistant reads goes to an outside AI company. The name under the message box in Fin opens the list, with what each model is good at, and FinGence says where your question goes and which model is working. The amounts and the checks are the same whichever model writes. (#246)
- **The Technical log says who started each AI call:** a person, or FinGence by itself. (#260)

### Changed
- **Your books, drawn:** Reconciliation shows bank and books as two sides with a thread for every record that agrees, and a loose yellow end for each one that needs you. Analytics shows your money as a river, from where it came to where it went. Forecasting draws the months that happened and the planned ones side by side. The number boxes they replace are gone. (#267)
- **Pages that show it instead of telling it:** the Inbox has a calendar of every morning, with what still needs you in yellow. Documents draws each file as the money in it, running into the result. Anomalies draws a payment beside everything the same payee was paid before. What Fin did has a pixel for each piece of work, and Fin stands large beside it. Today shows the team's work as pieces of the woven cloth, Your account uses the whole width, and the rules on Anomalies wait behind one line. Reports is green now, and the pages outside the five places are blue. (#265)
- **Fin moves like a small friend:** the page, Fin and its words now follow each other as one movement. Fin crouches, and then hops, leaps, turns a somersault, floats down on a sheet of paper or rides up on a balloon, whichever fits the way, and stands at another end of the card each time. To another page it runs off one side and comes in from the other. While it waits it looks at the card, points at the button, sits down and at last yawns. Pressing Next quickly never waits for it, and with less motion it is simply there. (#269)
- **Fin answers in about half the time:** Claude now runs in its fast mode, with as many right answers. The AI report, Fin's review and the month-end check are about twice as fast too. It costs twice as much for each question, and goes on at normal speed by itself when fast mode is full. (#247)
- **FinGence answers a tap sooner:** the live site now runs in Singapore, beside its database, instead of in the United States. (#247)
- **Pages open at once:** the pages in the menu are fetched before you tap them, so a tap no longer waits for the server. (#249)
- **Fin says what it is doing from the first moment:** "Reading the verified records" shows as soon as you ask, not after a few seconds. (#249)
- **One bad row no longer stops an Excel file:** as with a CSV, up to one row in ten is set aside, listed with its row in Excel, and left out of every total. This is for files with FinGence's own column names. (#253)
- **One bad row no longer stops a bank statement with its own headings:** when the statement has a running balance, up to one row in ten is set aside. The balance also tells what an unreadable amount was, and the page shows it. (#255)
- **One bad row no longer stops a ledger with its own headings either,** nor a bank statement without a running balance: up to one row in ten is set aside and listed. Nothing in such a file says what an unreadable amount was, so it is shown as unknown. (#256)
- **FinGence says which row stops a file:** for a CSV or Excel file with its own headings, "Row 20 stops it: the date “31 March?” cannot be read", where it used to say only that some dates could not be read. (#254)
- **"What Fin did" is shorter:** the two latest days stand open, and each older day is one line with how often, what it cost and whether something went wrong. (#261)
- **The sign-in page on a phone:** the dark band with the FinGence name stays at the top while you scroll, and never over the box you are typing in. (#263)

### Fixed
- **"The latest earlier payment" really is the latest:** when Fin goes through an open payment and names the one before it, FinGence now checks that no newer one went to the same payee. Fin once named a payment of December, though January had two more. (#272)
- **Fin stays when you have answered its last question:** on its round, Fin was gone at once when the last question on Today was answered or skipped, though the round went on. Now it stays, says that it was the last, and dances. (#272)
- **Both amounts, where the books hold another one:** an unusual payment that stands in the books with a different amount, such as a rent that went up, was called missing there. Fin, Today and Anomalies now name both amounts. (#271)
- **What is only prepared is no longer called settled:** Finance still posts the entry. So the drawing on Reconciliation says "explained by a rule", and Today says "Done without you" and "11 of 12 months agree". Beside "With the 4 entries FinGence prepared, they agree", the page now also says how many of them still wait for their account, so it no longer seems to say another number than Today. (#273)
- **"1 time", not "1 times":** a screen reader heard the wrong word on What Fin did. (#273)
- **Reports in the iPhone app:** printing does nothing in FinGence opened from an iPhone's home screen, so Print is not offered there, and Download report on Today opens the PDF. In Safari both work as before. (#263)
- **On an iPhone, the keyboard no longer covers Fin's message box:** Fin opens with its suggested questions in sight, and the keyboard comes when you tap the box. The name at the top, the button to close Fin, the conversation and the box then all stay above the keyboard, and the page behind Fin is where you left it when you close it. (#262)
- **A question about one payee no longer counts as a question about others:** "Kilat Demo Trading" was also read as "Demo Bank Malaysia", because both names hold the word "Demo", and Fin's answer was then refused. (#259)
- **Amounts in another currency are no longer added up as if they were the same:** in a file with its own headings, a row in US dollars could count as ringgit when AI did not mention the currency column. Such a file now stops, and the page names the row. The same goes for two businesses in one file. (#257)
- **A damaged first or last row is never left out unnoticed:** in a file with its own headings, such a row without a date, or cut off before its amount, used to be missing from the totals with only a small note. Now it is set aside and listed, or it stops the file. (#255)
- **Excel files saved from Excel itself can be read:** amounts such as 4200 and dates stored the Excel way used to stop a file with FinGence's own column names. (#253)
- **Fin no longer says the same thing twice:** the month-end check goes through the open items, and "What Fin found" now tells you about the rest of the period, such as a large change or a payment to a new payee. (#252)
- **No record IDs in what Fin writes:** the reason why the books confirm a payment could bring one in. It is now refused. (#252)
- **A tab left open starts afresh after your session ends:** signing in again no longer finds the last opened period, or a page that sends you back to sign in. (#249)
- **"The largest earlier payment" is now really an earlier one:** AI text that named the open payment itself, or a later one, is sent back. (#246)
- **The backup AI answers more questions:** Groq turned down a whole answer when its model added one meaningless field. FinGence now leaves that field out and checks the rest as always. (#246)
- **Groq's cost on the Technical log is right again:** its prices had gone up. (#246)

## [2.3.0] - 2026-12-25

### Added
- **Today shows the team's work your way:** before you open a period, choose tiles, a list or a calendar. Sort by date processed, period, company, person or confidence, and group by company or person. The calendar puts every company on one timeline, so a missing month shows as a gap. This browser remembers your choice. (#233)
- **Separate monthly files become one period:** choose all your monthly bank statements and ledgers at once, in any order, and FinGence joins them. A payment in one month then finds its entry in the next, so fewer items are left open for no reason. FinGence first checks that the files are the same account, with no month missing and no days twice. If they do not fit, it says which file and why, and processes nothing (#227).
- **Monthly PDFs, scans and other layouts join too:** files that AI has to read can now be put together like the others. FinGence keeps the account number and the balances each file prints, and checks that every month closes where the next one opens. When a bank prints no account number, that balance shows it is the same account. A file that does not fit is named, with the reason (#228).
- **Months you already processed can become one period:** History and Documents now offer to join saved months that follow each other. You choose where the period starts, and nothing is uploaded or read by AI again. The single months stay, each marked with the longer period it is part of, and the team's earlier notes appear beside the same payments. Where correcting entries are listed, a note says when another period prepares them too, so nothing is booked twice (#232).
- **FinGence warns you about payments that may be wrong:** the same invoice paid twice, a monthly payment made twice, the same amount twice in a week, a new supplier whose name is one letter off a known one, a large first payment without an invoice, several similar payments at once, and an amount five times higher than before. It compares each payment with what the same payee was paid earlier, and warns you even when your books already hold it. Each warning says what stands out and what to compare. The March sample now shows one such payment (#241).

- **Compare a budget or a management report with what really happened:** add a small table of month, category and amount to your documents. Analytics, the PDF report and Fin then show what was more or less than planned, and which reported figures do not match your bank and books. (#243)
- **Revenue has its own forecast:** Forecasting and the PDF report now show how much of the planned money comes from customers, month by month, beside the same month a year earlier, and how close earlier plans came. Fin knows it too. (#243)
- **FinGence says when a forecast hangs on a few large receipts:** if ten receipts make up 40% of a year's income or more, Forecasting and the PDF report warn that one coming late would change the picture. (#243)
- **FinGence points out spending that runs high:** when a kind of spending, such as electricity, has cost clearly more for three months in a row, Anomalies and the PDF report say so. It is kept apart from payments to check, and takes last year's season into account. (#243)

### Changed
- **Documents opens on the result:** once your files are processed, or when you open a saved run, the page starts with how it went and the button to what needs you. On a phone, both are on the first screen. The finished steps and the file chooser wait behind a line each, and Choose new files at the top takes you to the chooser. A document set aside, a row held back, files that could not be joined and a check that failed stay in sight, and what FinGence read from each document is still open at once. Printing still gives you the whole page (#239).
- **Today is shorter, and starts with what needs you:** on a phone, the payment nobody can explain now stands right under the headline, with its amount and what you can do. Before, it was below the first screen. Its string runs down to its place in the pattern. The entries and the checks wait behind lines that say their result, and a year of months fits in one row. Anything still open stays in sight, and printing still gives you the whole page (#237).
- **Shorter pages, above all on a phone:** Reconciliation, Transactions, Forecasting, Analytics and the report now open on what needs you and the main figures. Everything else waits behind lines that say what is inside, such as "12 months, every difference explained". Correcting entries stand in groups with a count and a total. Printing still gives you the whole page (#234).
- **A new look with much more contrast and color:** each of the five places now has its own color across the top of the page, and the pattern on Today hangs on a dark ground, so its threads stand out. Yellow now marks what needs a person: tags, counts and open items. Cash in is blue with an arrow down, and cash out is orange with an arrow up. Words, buttons and lines are darker in light mode and brighter in dark mode, on a phone too. No figure, wording of a result or address changed (#229).
- **One run takes up to 30 files,** as a first step towards putting separate monthly files together. With more, FinGence says so before it starts (#225).
- **AI is asked once for each layout, not once for each file:** when the next month has the same column headings, FinGence uses the layout it already has and runs every check again on that file. A year of PDFs from one bank now needs one AI call. One run can hold up to 8 scans or photos, with 20 scanned pages in all, and 8 layouts that are new to FinGence; PDFs with text no longer count towards a limit of 8 (#228).

### Fixed
- **The forecast no longer sees growth that is not there:** with a year of books and a longer bank history, customers and suppliers who come once made a category seem to grow, and the forecast could come out 67% too high. (#243)
- **The forecast no longer comes out far too low when you add only one month of books:** customers and suppliers that this month does not name were left out, often half of the money. They are now planned too, together as "Not classified", and only what does not look like it will come again, such as a loan, shares, a machine or a very large single amount, is left out. On our practice companies, the year's forecast was 42% to 78% too low with one month of books, and is now within 10%. (#242)
- **A payment is found when the bank prints another reference:** if it cleared on a different day, FinGence did not see that your books already had it, and prepared an entry that would have recorded it twice. It now goes by payee, amount and date, and only when nothing else fits. The same goes for money that reaches the bank more than a week late, and for one bank payment that covers several entries. Two different invoice numbers are never taken for one (#240).
- **A bank history that is not used says the right reason:** when its transactions do not match the bank statement, FinGence rightly left it out, but said that it did not know the layout. It now says what does not fit and what to do, also when the history is of another business, is empty, or has rows that cannot be read. A CSV that was not saved as UTF-8 now says so too, with how to save it (#239).
- **A period always opens at its top:** if you scrolled down the team's work before pressing Open, the period could open in the middle of its page, with the headline and what needs you above the screen. It now starts at the headline, also for a keyboard or a screen reader. Closing a period and Open another run do the same (#238).
- **Dropdowns are easy to tap in Safari:** on a Mac, Safari drew them at half their height. FinGence now draws them itself, the same in every browser (#234).
- **No file is left out without a word:** if you chose more than six files, FinGence kept the first six and said nothing. It now takes up to 30, and tells you when there are more. The stored record of a run also names every document, not only the first 20 (#225).
- **"Not joined" means nothing was joined:** when the ledgers did not fit together, the page still listed the bank statements as joined. It now shows only the reason (#228).
- **A backup that stops now leaves its reason in the server's log:** the page can only say that the connection broke. The log holds a code, never a name or a record. (#245)
- **Known faults in outside packages are closed:** the packages FinGence is built with are updated, and the audit now finds none with a known fault (8 before). On the live site only one small package changes (`semver`, which compares version numbers). Nothing looks or works differently (#226).

## [2.2.0] - 2026-12-22

Everything from 19 to 22 December 2026, after 2.1.0.

### Added
- **Close the month with Claude (on since 22 December):** one button on Today makes Claude look into every open item, and the page shows each step. Each item ends with one exact thing: what to compare, such as the same payment booked twice, or which paper to find. FinGence works that line out from the records itself. Nothing is settled or changed (#219).
- **Fin remembers for the team:** what Fin found in a run is kept, so a teammate who opens it reads the same findings at once. FinGence checks every figure in them again first, and does not ask Claude a second time (#219).
- **See who is handling what:** under each open payment you can press "I'll look into it", and everyone sees your name there. When you know what it was, mark it as done with a short note for the team. Only one person can have an item at a time. An Admin can take one over. It never changes a figure: the payment stays open until your books are right (#219).
- **The team shares its work:** History now shows everything the team has processed, for each business: which months are done, who did them, and which months in between are missing. Anyone signed in can open a teammate's run and carry on from it, and Fin can look at the team's other periods. Today starts with the team's latest work when nothing is open, and Documents tells you when someone already processed the same files. Only the person who ran it, or an Admin, can delete a run (#219).
- **A way back in when you forget your password:** ask your Admin for a reset code (an Admin asks a Superadmin, and a Superadmin asks the person who runs the database), choose **Forgot your password?** on the sign-in page, and enter the code with your email and a new password. A code works once, for 24 hours. Your old password works until you use it, and you are then signed out everywhere else. Your role and saved work stay (#221).
- **You can approve a suggested match when only the reference differs:** on Reconciliation, a suggestion with the same amount, currency and direction, dates at most two days apart and no other record that fits can now be approved or rejected. Before, Approve never appeared. Your decision is saved and changes no total (#217).

### Changed
- **A calmer Documents page:** it now starts with one question, which files to use. Your own files come first, the samples are small buttons below, and the checking panel appears once there is something to check. After a run, one button leads to what needs you. The safety line and the privacy details say the same as before (#219).

### Fixed
- **Three kinds of crafted CSV no longer hang FinGence:** the CSV reader (papaparse) is updated from 5.7.0 to 5.7.2, because a file made for the purpose could keep it busy for minutes. Ordinary files are read exactly as before (#222).
- **Joining asks for your email too,** so that a password manager saves your email with the new password, not the invitation code (#221).
- **Password managers work on the sign-in page again:** the list from Apple Passwords closed itself as soon as it opened, because FinGence's fade for its own account menu also reached it (#220).
- **A backup is really saved when Operations says so:** in Chrome and Edge, FinGence now asks where to save first, writes the file there and reads it back before it says Saved. Before, the browser could refuse the file without a word while the page said it was in your downloads. Other browsers get a link to save it. Making one is also faster (#218).
- **A document that was set aside says why in plain words beside the document too,** not only in the list above it (#216).

## [2.1.0] - 2026-12-19

Everything from 14 November to 19 December 2026.

### Added
- **More statements from other banks are read:** when a statement never says which currency it is in, Documents now asks you, then checks it again. FinGence also finds a table whose headings stand apart from it, and joins descriptions that run over several lines. Every document set aside now says why in plain words and what to do next. In our test with statements made by others, 10 of 11 valid ones are accepted (0 before), 9 of them after a person names the currency, and none is accepted wrongly. FinGence was improved on these same statements, so new ones are the real test (#214).
- **Backups and alerts:** a Superadmin can download everything the workspace holds from Operations, and a script proves that the file restores. The live site is checked every two hours, and the team gets an email when it is down, a request failed on the server or storage is nearly full. The release guide says what happens when AI runs out (#213).
- **Claude can write the AI report (on since 19 December):** it first studies the period's checked records, then writes all five sections together, so they explain what moved and do not repeat each other. FinGence still fills in every figure, and a section that fails a check shows FinGence's own summary. Groq takes over when Claude cannot be reached (#208).
- **Fin looks into each run by itself (on since 19 December):** after a run is processed, Claude decides what to check, follows up on what stands out, such as a payee's earlier payments or a possible match in the books, and Today shows the one to three things that matter. It can only read. FinGence fills in every figure, and what still needs a person always comes first (#207).
- **The public page follows the whole path, from documents to the report:** under the cloth, eight steps show what FinGence does with the same fictional month: choosing files, reading and checking, comparing, unusual payments, where the money went, the cash plan, questions, and the report, which can be downloaded as a PDF. It also says what comes with an account (#205).
- **A public page for people without an account:** opening FinGence without signing in now shows what it does instead of only a sign-in form. One button checks a fictional month in the visitor's own browser: the bank's records and the books' come together as one cloth, and each of the 8 differences gives its reason. It takes no documents, calls no AI and saves nothing. Everything else still needs an account (#203).
- **A Help page and a plain privacy notice:** Help, in the account menu, says what each page is for, what confidence and "set aside" mean and what to do about them, the roles, and what FinGence does not do. It also lists everything FinGence keeps, where, for how long and who can see it, how to delete a run, what stays afterwards, and what each AI feature sends. Documents links to it. A "Getting started" card on Documents and an empty Today gives the first steps, until you hide it in that browser (#201).
- **Claude can answer in Fin (on since 19 December):** Fin shows what it is looking up, then an answer whose figures FinGence filled in and checked, with the model that wrote it and where each figure came from. It can also answer about rent, loans, taxes, the cash flow statement and what to check first. If Claude cannot answer, Fin says why and uses the backup AI or its fixed rules. (#193).
- **The two local chats can use Claude too:** the finance chatbot and the notes chat answer straight away from checked figures, and say beforehand what is sent. Groq stays as the backup, with its review before sending. The finance chatbot also starts again on a Mac, and the notes chat can be read in the dark theme (#193).
- **Groundwork for Claude as the assistant:** the server can rebuild a saved period, look things up in it with read-only tools, and check an answer before anyone sees it. Nothing uses it yet, so every page works as before (#192).
- **One Reports workspace:** the verified report and AI-written management report now sit behind two clear tabs on Reports; the duplicate AI Report navigation item is gone, and old links open the AI tab automatically (#173).
- **Download the complete verified management report as a PDF:** Reports now exports its cash activity, period comparisons, reconciliation schedules, unusual-record dispositions, forecast evidence, sources, checks and limitations in one review-ready document (#172).
- **A complete standard management report:** Reports now labels the reporting period, shows every month and the equal-length comparison, keeps each proposed reconciliation statement, lists every unusual record with its disposition, and includes the processing checks behind the figures; the AI report also states when provider limits can leave its checked fallback in place (#171).
- **Groundwork for the assistant's investigations:** sixteen read-only tools it will use to look things up (exceptions and possible matches, anomalies, categories, the cash plan, confidence) and to compute any derived figure in code, each citing the records behind it. Nothing visible changes yet (#169).
- **The assistant narrates each run:** on Data, the assistant tells the processing stage by stage as it happens, with each stage's checks, then closes with how many checks passed and what needs you; the full list of checks is one click away (#170).
- **The assistant's mood on phones:** the assistant's tab shows its face in its current mood, "found something" is announced to screen readers on every screen size, and the pleased hop plays once per run (#167).
- **The assistant shows how things stand:** its face and a one-line status follow FinGence's own checks (working, found something with a count, unsure, paused, or pleased only when everything is verified), and each person can choose its tone, quiet mode, a plain icon instead of the character, and motion off. Needs `workspace-v10-assistant-controls.sql` on Production first (#166).
- **Livelier waiting:** while a page or the database loads, the assistant's mascot thinks beside a plain line saying what is loading, with typing dots and a shimmering outline of what is coming; if it takes a while, it says so honestly. Still for reduced motion (#165).
- **Name your assistant:** Fin is now the default name, and anyone can rename theirs with the pencil button in the panel or on the assistant's page; the name follows a signed-in person to every device. The assistant introduces itself as an AI, and what it knows about Analytics, Forecasting and the AI report is brought up to date. Needs `workspace-v9-assistant.sql` on Production first (#164).
- The **AI report** now reads like a Bursa-listed company's quarterly or annual report: a cover with highlights, an unaudited statement of cash flows against the corresponding period with opening and closing balances, Part A explanatory notes (seasonality, unusual items, capital spending, borrowings, receipts by segment), and Part B commentary written by AI, whose outlook now follows the six-month cash plan. Printing gives A4 pages with a running header and page numbers (#162).
- **Forecasting** is now a six-month cash plan: the cash balance month by month with the range past forecasts missed by, each category planned by how it behaves (every month, every few months, or left out as a one-off), the regular and scheduled payments coming up, and how accurate the plan has been on months already known (#161).
- **Analytics** now explains what drove your cash using the categories your own books use: net cash from operating, investing and financing activities, a statement of cash flows against the previous period, where cash went and came from, customer concentration, key cash ratios, the biggest changes, and operating cash month by month (#160).
- A Full-year sample on Data: a fictional furniture maker's whole 2025 financial year in ringgit, with two years of bank history, so every page, the annual AI report and the forecast can be shown on a busier, seasonal year (#158).
- **Testing checklist** (`/uat`) for SAIC's acceptance testing: every signed-in tester works through the UAT tasks and records a result, kind, severity and note per task, saved as they go; Admins and Superadmins see everyone's results, the sign-off criteria and the open issues, and download them as a CSV with testers numbered rather than named. Needs `workspace-v8-uat.sql` on Production first (#154).
- AI06 users can reject their own suggestions needing review and restore the saved decision, while unverified approval stays blocked (#150; refs #112).
- AI06 now shows safe review-only matching proposals without changing accounting entries, and prevents incomplete suggestions from being approved (#149; refs #112).
- AI report page (`/ai-report`): a quarterly or annual style cash report for any processed run, with a summary of results against the preceding period, five sections written by AI over verified facts (every figure filled in and checked by FinGence, or FinGence's own summary instead) and print to PDF; runs only on its own key `GROQ_API_KEY5`. Reports is unchanged (#145).
- AI06 now considers only final unexplained transactions, preserves failed checks alongside valid suggestions, and supports audited proposal review without changing financial totals (#141).
- AI06 GPT matching suggestions for unexplained reconciliation items, checked independently before they
  are shown and never changing a figure; owner-scoped role views and a categorised results table
  (#121, #122, #126, #129, #131, #132, #133).
- Experimental XGBoost forecast shown beside the six-month baseline on Forecasting, scored on the same
  backtest months; the baseline stays primary and the challenger runs only where its local worker is
  enabled, never on Vercel (#89).
- Jason's local C1 transaction and batch read API (`/api/transactions`, `/api/batches/[id]`): local M2 mode only,
  loopback requests and a loopback database, audited scoped reads; still needs its ownership SQL migration (#138).
- **Fin**, a named assistant on every page (floating button or Ctrl/⌘ K on desktop, the Chat tab on phones): a guide
  to FinGence and a colleague for your figures. Fin's own words never contain a figure; money questions go to the
  verified Q&A, which fills every figure from the records (#137).
- Jason's Finance chatbot integrated: one `/chatbot` route (the old `/ask` and `/finance-questions` redirect to it),
  with Groq chat over verified uploaded data in local mode (#134, #136).
- Changelog, pull request and issue templates, and a Definition of Done in `CONTRIBUTING.md` (#108, #115).

### Changed
- **Sign-in and roles are tighter:** an Admin's unused invitations end when their access does, a server job can be opened only by the person who sent it or an Admin, and passwords are stored with stronger hashing from your next sign-in. Reading a scan in the browser no longer loads anything from another site (#212).
- **One figure for next month, everywhere:** the PDF and Reports, Finance Q&A and the assistant now give the cash plan's figure, as Today, Documents, Forecasting and the AI report already did. Before, they gave a six-month average, so the March sample had two answers for April (35,230.80 and 35,446.45). The report now lists the planned months and how the plan did on months already known. Without a plan, every place gives the average and calls it that (#210).
- **Tighter limits on the server:** sign-in attempts are now counted for each person and place together, recording runs has an hourly limit for each person, a run saved from a browser is stored under the size and type its files really have, and a hosted app whose sign-in is not set up correctly closes instead of opening. Nothing changes in normal use (#209).
- **The first design's example pages are gone:** no page can show its made-up figures any more. A local mode without a page of its own now says so and points to Documents (#204).
- **An empty page no longer says things that are not so:** before anything is processed, signed-in pages no longer say that results are "computed in your browser" (the live site processes on the server), name a processing method, or offer the old prototype with made-up figures (#202).
- **One bad row no longer stops the whole run:** in a CSV bank statement or ledger, a row FinGence cannot read is now held back and the rest is processed. Documents lists each held row with its line and reason, Today counts it, confidence is at most "Check advised", and the reports say their totals leave it out. A record that row could have matched is flagged, not explained away. A file still stops when more than 10% of its rows are bad (#197).
- **A scan read a little below 90% lowers confidence in part, not to zero:** its money now counts at the confidence it was read with, so the Scanned sample shows 85% (Low) instead of 0%. The 90% bar is also listed as a check of its own, so the checks no longer read "all passed" beside a low figure (#194).
- **Fin dims only where it covers the sign-in words:** on screens like 1440x900, Fin now stays bright beside the headline and only goes quieter where it actually lies over a line of text (#190).
- **Fin eats the papers behind the sign-in page:** on a wide screen, the dark side of sign-in and joining shows Fin eating a bank statement or ledger, thinking while the AI reads it, and pleased only once code has checked its figures, which then go on to the books, reports and questions. Fin leans towards the pointer and a click feeds it. The headline now reads "Finance and accounting papers, read by AI and checked by code", other paper types are marked coming later, and with "reduce motion" it holds still (#189).
- **Only FinGence's own scripts can run:** every page now carries a strict Content Security Policy, so the browser refuses any script that FinGence did not stamp for that visit, as well as other sites framing it. Pages are now built for each visit, and reading scans in the browser still works (#188).
- **Standard browser protections on every page:** FinGence now tells browsers never to guess file types, never to show it inside another site, to send only its name to outside links, and to turn off the camera, microphone, location and payment features it never uses (#187).
- **The Technical log shows the speed of this visit:** Admins see how fast each page they opened in this browser tab loaded, answered clicks and kept still (LCP, INP and CLS), rated good, needs work or poor. The figures stay in the browser and are never sent or saved, so they clear when the tab reloads (#186).
- **Documents stays quick with long files:** the document and its verified records, at the bottom of Documents, are only drawn when you scroll near them, so a year of bank lines no longer slows the page. Choosing a line still brings its record into view (#185).
- **Google's Material colours in light and dark:** the dark theme is neutral grey instead of navy, with lighter grey for what sits higher and soft light accents; the light theme uses the same Material greys, and the dark band, tag and sign-in panel are charcoal instead of navy. Text stays readable in both, and chart colours and layouts are unchanged (#182).
- **Moving between places slides the page:** going further along Today, Documents, Books, Outlook and Reports (or the tabs inside them) slides the page left, going back slides it right, while the bar, the phone tabs and Fin stay still. The browser back button just swaps the page, and with "reduce motion" nothing slides (#183).
- **The account menu and Fin are the browser's own popover and dialog:** Esc, a tap elsewhere and the phone's back gesture close them, and on a phone the page behind Fin is out of reach (#181).
- **Forms say what is wrong after you use them:** on sign-in, joining and changing your password, nothing is red when the page opens. A field says what is wrong, in words above it, once you have left it or tried to send, and the words go as soon as it is right. Sending with a problem lists every problem at the top and puts the cursor in the first one. The password rule is now a hint above its field (#184).
- **Less motion keeps what shows a change:** with "reduce motion" on, nothing slides or scrolls smoothly, but colour and fade changes still show; dark devices no longer flash white while a page loads (#180).
- **Five places instead of fourteen menu pages:** Today, Documents (was Data), Books, Outlook and Reports, in a bar at the top or along the bottom of a phone. Reconciliation and Transactions are in Books; Forecasting, Analytics and Anomalies in Outlook; History in Reports; and Team, Operations, the Technical log and the Testing checklist in the account menu. The bar names the company and period you are looking at, and Fin opens beside the page instead of over it on a wide screen. Every old link still works, and no figure changed (#177).
- **Today is the new first page, in place of Overview:** it opens with the one thing to know, then shows every payment and receipt of the period as woven cloth, where a missing record is a gap and what needs you hangs from it. Below are what was settled without you, the prepared entries, the cash with its plan, the months and how it was all checked. Everyone sees the same page, so Customise dashboard is gone. Data's "Next month, expected net" now comes from the cash plan, as on Forecasting (#176).
- **One "Needs you" count, and fewer entries left to identify:** Overview, Reconciliation, Data, the menu, Fin's status and the report's action list now count the same records, each once: flagged payments, differences no rule explains, and money with no known purpose. A payment or receipt missing from your books takes the account your books always use for that payee, and says how FinGence knows; what is still open says who was paid and when (#175).
- **A new look, and Fin in pixels:** every page has new colours in light and dark, a new typeface and quieter buttons, and Fin is now a small block figure with the same six moods. On phones, dates in tables stay on one line, and printed reports no longer cut off table columns. Page layouts and figures are unchanged (#174).
- AI06 explains verified suggestions, suggestions needing review, abstentions and permanent review decisions using the approved notices (#153).
- Next.js 16.4.5 (from 16.4.1), clearing moderate advisory GHSA-mfr8-8qww-v76h; a local `next build` no longer stops
  with `SecurityFatalError` (#144).
- The Finance chatbot (`finance-chat`) runs on its own Groq key, `GROQ_API_KEY4`, like AI06 on key 3 (#138).
- "Signal ledger" design: the Overview, Anomalies and Reconciliation lead with what needs attention,
  with counts on the navigation and fewer status chips for Finance users (#123, #124, #125).

### Removed
- **The Testing checklist is gone:** acceptance testing has ended, so its page, its results page for Admins and their addresses are removed. The answers already given are kept, and Help says so (#211).

### Fixed
- **Saved runs open from History again:** on the hosted app, Open and Download report in History said "The saved run could not be opened". The strict security policy added in #188 stopped the browser from fetching the run's documents from FinGence's private storage. It now allows those short-lived links and nothing else there. No saved run was lost (#206).
- **An earlier amount that is not known no longer reads as zero:** when the older bank history names no payee on some payments, Analytics showed last year's "Payroll to receipts" as 0.0% and "Receipts cover regular costs" far too high, and called payroll new. Those ratios now say "not available", the statements in Analytics and the AI report show a dash, the page names the categories it could not compare, and Fin says they are not known (#200).
- **The largest-payee lists rank only real payees:** money with no payee on the bank statement no longer takes a place in Analytics, the AI report or Fin's answers as if it were one payee. Its total is shown on a line of its own, "No payee stated", so nothing disappears. Customer concentration no longer reads unnamed customers as one large customer, and says what share of receipts names no payer (#198).
- **A bank statement with no payee on some rows is processed instead of set aside:** rows such as payroll, statutory contributions, tax and bank charges often name no counterparty. They are now kept and recorded as "Not stated in source", the run says how many there were, and the unusual-transaction checks no longer treat them as one payee (#196).
- **Scanned documents pair a payment again when OCR misreads one character of its reference:** where the two OCR passes read a reference differently and the other document shows exactly one of those readings, that reading is used for matching and named in the run's checks. It is used only when neither record could be paired as first read. Amounts and dates are never changed this way. The Scanned (OCR) sample once more pairs and corrects the 239.54 against 235.94 payment, so it shows 59 payments and receipts and one open item, not 60 and three (#179).
- **No more cash plan of zeros when your books have no categories:** with a ledger that has no category column (as with the Unfamiliar CSV sample), Forecasting showed next month at MYR 0.00 and a tested accuracy of ±100%. It now says the cash plan needs your books' categories and shows the six-month average instead. Documents shows that average for next month, Today says why there is no plan, and the AI report no longer says the running balance was missing (#178).
- A payment (or receipt) the bank statement shows twice under the same reference, while the books record it once, is now reported as a duplicate payment with a prepared entry "to be recovered", instead of making that month's reconciliation stop on its own checks (#159).
- Testing checklist task 1 now asks testers to sign in with the account they were given, not an invitation code (#156).
- Testing checklist: answers still being saved when a tester closes or reloads the tab are no longer lost (#155).
- Signed-in users no longer see a moment of "Public demo" and "Public prototype" wording while their session loads (UAT finding, #147).
- AI answers that say "decreased by" or "increased by" a negative amount (a double negative) are now withheld, like "lower by" (UAT finding, #147).
- AI report: the review-of-performance section asks for at most three facts a sentence, after its reply was rejected as malformed twice (UAT finding, #147).
- AI report: a section stopped by FinGence's per-person limit of six AI calls a minute now waits and retries, like Groq's own rate limit, instead of showing "AI unavailable" (#146).
- AI06 evidence API no longer returns false "unavailable" errors; it uses its own Groq key and safe
  server-only diagnostics, honours the Finance preview, and polls until saved evidence is ready
  (#127, #128, #130).

## [2.0.0] - 2026-11-13

Everything from the 16 October 2026 SAIC demonstration (`fingence-saic-demo-2026-10-16`) to 13 November 2026. Tagged on 19 December 2026.

### Added
- FinGence 2.0 ingestion baseline and Phase 1 processing workflow on synthetic data (#4, #13, #15, #16, #21, #29, #52, #55).
- AI layout interpretation with deterministic acceptance gates: the AI proposes, code verifies (#56, #63).
- Grounded Finance Q&A: answers come only from verified records, with numbers filled in by code (#58, #83).
- Excel workbooks (one document per worksheet), PDF statements and scanned documents with browser OCR
  anchored by arithmetic checks (#64, #71, #81).
- AI-written management commentary on Reports, checked by the same gates (#67, #69).
- A proposed bank reconciliation statement that proves the difference (#68).
- Ingestion layer v1 with a Supabase store and a benchmark; reconciliation layer v1 that resolves every
  exception by rule or leaves it visibly unexplained (#73, #75).
- Several months and any currency end to end; anomalies resolved against the books (#79).
- Server processing jobs with stored results, including hosted PDF and OCR reading (#80, #81, #85).
- Document evidence view: the document and what FinGence read, side by side (#84).
- Automated ingestion evaluation with fixed targets and held-out layouts; runs 4, 5 and 6 and an
  external-documents test, all with 0 false acceptances (#76, #86, #90).
- Workspace for SAIC users only: sign-in with Finance user, Admin and Superadmin roles, a role preview,
  and changing your own password (#74, #91, #118).
- Technical log: every AI call goes through one logging door and appears on a log page for Admins (#97).
- Customisable Overview, a processing confidence figure, previews on Data, and History, where every run
  is saved per person and can be reopened exactly (#98, #100, #101, #103).

### Changed
- Frontend redesign with light and dark themes and phone-first layouts; Sapphire brand colour; account
  menu, status chips and branded sign-in; Overview as a finance dashboard; one pattern for results pages
  (#87, #92, #93, #94, #95, #96).
- Sidebar collapses to an icon rail and can be resized (#99, #102).
- Phone and accessibility pass after Apple's Human Interface Guidelines, then a simpler look with
  stronger contrast (#119, #120).
- Deployed function code halved, from 590 MB to 299 MB per deployment (#104).
- AI calls alternate across two Groq keys and retry after a rate limit (#66, #70, #72).

### Fixed
- Processing waits for the AI status check before starting (#62).
- Data shows the real check count right after a server job (#88).
- Codex review findings: side-bound totals, opening-balance anchor, OCR choice uniqueness and
  appositive ranks (#77).
- Tests start a disposable PostgreSQL under the C locale (#65).
- AI budget accepts a custom-prefixed Upstash store (#60, #61).

### Security
- Next.js patched to 16.4.1 (#3).
- Local scoped backend reads, and private machine-local artefacts kept out of the repository (#11, #12).

[Unreleased]: https://github.com/Yoriichi-0u0/FinGence-Finance-Intelligence/compare/v2.6.0...main
[2.6.0]: https://github.com/Yoriichi-0u0/FinGence-Finance-Intelligence/compare/v2.5.0...v2.6.0
[2.5.0]: https://github.com/Yoriichi-0u0/FinGence-Finance-Intelligence/compare/v2.4.0...v2.5.0
[2.4.0]: https://github.com/Yoriichi-0u0/FinGence-Finance-Intelligence/compare/v2.3.0...v2.4.0
[2.3.0]: https://github.com/Yoriichi-0u0/FinGence-Finance-Intelligence/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/Yoriichi-0u0/FinGence-Finance-Intelligence/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/Yoriichi-0u0/FinGence-Finance-Intelligence/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/Yoriichi-0u0/FinGence-Finance-Intelligence/compare/fingence-saic-demo-2026-10-16...v2.0.0
