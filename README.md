# Arka

A local-only app for collecting a yearly yard-maintenance fee from a group of people, plus extra payments, keeping track of what the money is spent on, with an assistant that runs on the phone's own AI model.

There is no backend and no login. Everything is stored on the device in a SQLite database (`expo-sqlite`, file `arka.db`).

## Run

```bash
npm install
npx expo start
```

Everything except the on-device model works in Expo Go. There the assistant falls back to the built-in local assistant, which understands simple questions and commands ("Who hasn't paid yet?", "Arben Krasniqi paid 35", "Delete the last payment").

The first launch fills the app with demo data: 22 people with random payments for last season and the current one, some still unpaid, plus a year of expenses (mowing, cleaning, lights, tools, a repair). After **Settings → Data → Delete all data** the app stays empty, and **Add demo data** brings back a fresh random set.

## What it does

- **Home** – collected vs. the season goal, who paid, what is still owed, extra payments, the fund (came in / spent / left), latest payments, and the Guardian card.
- **Payments** – search people, filter paid/unpaid, register people, open a person's card and receipts, mark paid/unpaid, print receipts (AirPrint, or a Bluetooth thermal printer on Android).
- **Expenses** – what was paid out of the fund, by category, with an optional receipt photo. Money left over (or missing) at the end of a season carries over to the next one.
- **Season report** – a one-page PDF for the neighbours: summary, money in and out, spending by category, every expense. Print it or share it.
- **Seasons** – a season starts on the 1st of the chosen month (or right away from Settings) and creates an unpaid yearly receipt for everyone.
- **Assistant** – questions, charts, payments and changes in plain English.
- **Settings** – your name, receipt title, goal, yearly fee, season start, payment reasons, expense categories, paper width, demo data.

## On-device AI

The assistant uses [`expo-ai`](https://www.npmjs.com/package/expo-ai) (Expo SDK 58), which talks to the model that ships with the OS:

- **iPhone:** Apple Foundation Models (the Apple Intelligence model), iOS 26+. Works on iPhone 15 Pro / 15 Pro Max, all iPhone 16 and 17 models and iPhone Air. The regular iPhone 15 and 15 Plus are not supported. Apple Intelligence must be turned on in Settings.
- **Android:** Gemini Nano through ML Kit (Pixel 9/10, Galaxy S25/S26 and other AICore phones). The app can start the model download from the assistant tab.

If a message fails on the device model (refusal, model not ready), the local assistant answers instead.

**The model never writes to the database itself.** Its tools read data and prepare cards; nothing is saved, deleted or changed until you confirm the card. Deleting a person who has receipts asks once more.

### What you can ask

| Ask | You get |
|---|---|
| "How much have we collected?", "Who hasn't paid?" | Answer with a live chart |
| "Arben Krasniqi paid 35", "Add person First Father Last" | Payment / new person card |
| "Delete the last payment", "Delete receipt #00045", "Delete Drita Gashi's 20 payment" | Delete payment card |
| "Change Drita Gashi's payment to 40", "Correct receipt #00012 from 350 to 35" | Change amount card |
| "Delete person Arben Krasniqi" | Delete person card (their receipts go too) |
| "Start the next season", "The season starts in November", "First season 2027" | Season card |
| "Set the yearly fee to 40", "Change the goal to 3000" | Settings card |
| "We paid the gardener 70 for mowing", "Spent 25 on light bulbs yesterday" | New expense card |
| "How much is left in the fund?", "What did we spend on cleaning?" | Answer from the fund and the expense list |
| "Delete the last expense", "Change the mowing expense to 45" | Delete / change expense card |
| "Make the season report" | Opens the report for that season |
| "Is anything wrong?" | What the Guardian found |

The device model reaches these through its tools (`findPeople`, `recentPayments`, `findExpenses`, `preparePayment`, `prepareExpense`, `prepareNewPerson`, `prepareChange`, `showChart`, `checkIssues`). The local assistant handles the same phrases without any model.

### Charts in the chat

Season totals, money per month, seasons side by side, top payers, extras by reason, pace toward the goal with a forecast, who still owes, what's in the fund, where the money went, and money in vs. out per month. The model only chooses which chart; the numbers are always computed by the app from SQLite, and charts in the history update when new payments come in. The quick buttons above the input work without any AI model.

### Guardian

A card at the top of Home that checks the data on its own: amounts that look like typos (€350 when the fee is €35), payments entered twice within minutes, people who owe for two or more seasons, people who had paid by this time last season but not yet now, whether the season is on track for the goal, long gaps without payments, expenses entered twice, expenses far above what that category usually costs (€450 for mowing that's normally €45), and when the fund will run out if last season's spending repeats and nobody else pays. Typos and double entries have one-tap fixes (with confirmation); anything can be dismissed and stays hidden. Before a payment or expense is saved (payment and expense screens, scanned list, assistant card) the same checks warn about repeats and odd amounts.

### Scanning a paper list

**Scan a list** (on Home, Payments and Assistant) turns a photo of a notebook page or printed list into payments. On iPhone the text is read on the device with Apple Vision (`expo-ai` OCR tool) and the model turns it into name / amount / type lines. The app then matches each name to a registered person itself, accent-insensitive and tolerant of common camera misreads ("Krasnigi", "Fatrnir"). Every line shows up as a card you can fix, remove, link to another person or register as new, and nothing is saved until **Save**. Without a device model you can type or paste the list instead, one person per line ("Arben Krasniqi 35", "Drita Gashi 20 extra").

### Reading a receipt

On the expense screen, **Take a photo** or **Photos** reads a shop receipt: amount, shop, date, what was bought, and a suggested category. On iPhone the text is read with Apple Vision and the device model fills in the fields; on Android the photo goes to Gemini Nano. The app then checks the result against the receipt text itself and doesn't take the model's word for it:

- the amount comes from the line that says total (in English and a few common receipt languages), and you're told if the model read something different
- an amount the model gives that isn't printed anywhere on the receipt is flagged
- a date is only used if it's printed on the receipt; otherwise it's set to today and you're told

Each check is shown as a green or orange line under the photo. Nothing is saved until you press **Save**, and the photo is kept on the phone with the expense.

### Season report

The report screen writes a short summary with the device model, then checks every number in it against your data. If any number isn't in the data, the model gets one more try, and after that the app uses a standard text instead. You can edit the summary before sharing; numbers you type that aren't in the data are pointed out. The list of people who still have to pay is off by default.

## Build

`expo-ai` is a native module, so the device model needs a development build:

```bash
npx expo run:ios       # needs a Mac with Xcode 26+
npx expo run:android
```

On Windows, build iOS in the cloud. Without an Apple Developer account you can build an unsigned .ipa and sign it with Sideloadly/AltStore:

```bash
npx eas-cli@latest build -p ios -e ios-unsigned
```

## Code

- `src/app/` – screens (Expo Router). Tabs: Home, Payments, Assistant, Settings
- `src/db/` – SQLite schema and migrations, reads (`queries.ts`), writes (`actions.ts`), demo data
- `src/ai/` – assistant: device model + tools (`device.ts`), local fallback (`offline.ts`), drafts for every change (`drafts.ts`), chat history
- `src/charts/` – chart analyses computed from local data
- `src/guard/` – Guardian checks, fixes and pre-save warnings
- `src/expenses/` – receipt reading (`read.ts`), receipt text checks (`parse.ts`), receipt photos
- `src/report/` – season report facts, summary writing and number check, PDF
- `src/scan/` – list scanning: photo reading (`read.ts`), text parser, name matcher, batch save
- `src/data/` – season info, stats and the fund
- `src/components/` – UI kit, rows, forms, chat cards
