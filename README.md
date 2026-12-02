# Arka

Local-only version of the yard-maintenance fee app (yearly fee per person + extra payments, UI in Albanian), with an assistant tab that runs on the phone's own AI model.

There is no backend and no login. Everything is stored on the device in a SQLite database (`expo-sqlite`, file `arka.db`).

## Run

```bash
npm install
npx expo start
```

Everything except the on-device model works in Expo Go. In Expo Go the assistant falls back to the built-in local assistant, which understands simple questions in Albanian and English ("Kush s'ka paguar ende?", "Arben Krasniqi pagoi 35 €", "shto personin Emri Babai Mbiemri").

The first launch fills the app with demo data: 22 people with random payments for last season and the current one, some still unpaid. After **Cilësimet → Të dhënat → Fshi të gjitha të dhënat** the app stays empty, and **Shto të dhëna prove** adds a fresh random set.

## On-device AI

The assistant uses [`expo-ai`](https://www.npmjs.com/package/expo-ai) (Expo SDK 58), which talks to the model that ships with the OS:

- **iPhone:** Apple Foundation Models (the Apple Intelligence model), iOS 26+. Works on iPhone 15 Pro / 15 Pro Max, all iPhone 16 and 17 models and iPhone Air. The regular iPhone 15 and 15 Plus are not supported. Apple Intelligence must be turned on in Settings.
- **Android:** Gemini Nano through ML Kit (Pixel 9/10, Galaxy S25/S26 and other AICore phones). The app can start the model download from the assistant tab.

Apple Intelligence does not support Albanian yet, so write to the device model in English. If a message fails on the device model (unsupported language, refusal, model not ready), the local assistant answers instead.

### Kujdestari (the guardian)

A card at the top of Ballina that checks the data on its own: amounts that look like typos (350 € when the fee is 35 €), payments entered twice within minutes, people who owe for two or more seasons, people who had paid by this time last season but not yet now, whether the season is on track for the goal, and long gaps without payments. Typos and double entries have one-tap fixes (with confirmation); anything can be dismissed and stays hidden. Before a payment is saved (payment screen, scanned list, assistant card) the same checks warn about repeats and odd amounts. The assistant can be asked "a ka gabime?" / "is anything wrong?" (`checkIssues` tool).

### Charts in the chat

Ask "how are we doing compared to last season?", "when do people pay?", "will we reach the goal?" and the answer comes with a live chart: season totals, money per month, seasons side by side, top payers, extras by reason, pace toward the goal with a forecast, and who still owes. The model only chooses which chart (`showChart` tool); the numbers are always computed by the app from SQLite, and charts in the history update when new payments come in. The quick buttons above the input and Albanian keywords in the local assistant ("grafik sipas muajve", "krahaso sezonet") work without any AI model.

### Scanning a paper list

**Skano listën** (on Home, Pagesat and Asistenti) turns a photo of a notebook page or printed list into payments. On iPhone the text is read on the device with Apple Vision (`expo-ai` OCR tool) and the model turns it into name / amount / type lines. The app then matches each name to a registered person itself, accent-insensitive and tolerant of common camera misreads ("Krasnigi", "Fatrnir"). Every line shows up as a card you can fix, remove, link to another person or register as new, and nothing is saved until **Ruaj**. Without a device model you can type or paste the list instead, one person per line ("Arben Krasniqi 35", "Drita Gashi 20 shtesë").

The model never writes to the database directly. Its tools can only read data and prepare a payment or a new person; you confirm the card before anything is saved.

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

- `src/app/` – screens (Expo Router). Tabs: Ballina, Pagesat, Asistenti, Cilësimet
- `src/db/` – SQLite schema and migrations, reads (`queries.ts`), writes (`actions.ts`), demo data
- `src/ai/` – assistant: device model + tools (`device.ts`), local fallback (`offline.ts`), payment drafts, chat history
- `src/charts/` – chart analyses computed from local data
- `src/guard/` – Kujdestari checks, fixes and pre-save warnings
- `src/scan/` – list scanning: photo reading (`read.ts`), text parser, name matcher, batch save
- `src/data/` – season info and stats
- `src/components/` – UI kit, rows, forms, chat cards
