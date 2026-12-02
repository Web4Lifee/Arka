# Arka

Local-only version of the yard-maintenance fee app (yearly fee per person + extra payments, UI in Albanian), with an assistant tab that runs on the phone's own AI model.

There is no backend and no login. Everything is stored on the device in a SQLite database (`expo-sqlite`, file `arka.db`).

## Run

```bash
npm install
npx expo start
```

Everything except the on-device model works in Expo Go. In Expo Go the assistant falls back to the built-in local assistant, which understands simple questions in Albanian and English ("Kush s'ka paguar ende?", "Arben Krasniqi pagoi 35 €", "shto personin Emri Babai Mbiemri").

To try it quickly, open **Cilësimet → Të dhënat → Shto të dhëna prove** on an empty app.

## On-device AI

The assistant uses [`expo-ai`](https://www.npmjs.com/package/expo-ai) (Expo SDK 58), which talks to the model that ships with the OS:

- **iPhone:** Apple Foundation Models (the Apple Intelligence model), iOS 26+. Works on iPhone 15 Pro / 15 Pro Max, all iPhone 16 and 17 models and iPhone Air. The regular iPhone 15 and 15 Plus are not supported. Apple Intelligence must be turned on in Settings.
- **Android:** Gemini Nano through ML Kit (Pixel 9/10, Galaxy S25/S26 and other AICore phones). The app can start the model download from the assistant tab.

Apple Intelligence does not support Albanian yet, so write to the device model in English. If a message fails on the device model (unsupported language, refusal, model not ready), the local assistant answers instead.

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
- `src/data/` – season info and stats
- `src/components/` – UI kit, rows, forms, chat cards
