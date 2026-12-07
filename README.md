# BiteSplit

A mobile-first restaurant bill splitter with receipt scanning, per-dish assignments, and UPI payment QRs. The app uses React, TypeScript, and Vite. It has no backend, account setup, or API keys.

## Run locally

Use Node.js 20.19 or a newer Node 20 release, or Node.js 22.12 and later. The included `.nvmrc` selects Node 24 LTS. If you use nvm, run `nvm install` and `nvm use` from the project folder first.

```sh
npm ci --include=dev
npm run dev
```

Wait for `npm ci` to finish before running the development server or building. If either command reports missing OCR files, rerun `npm ci --include=dev` from the folder containing `package.json` and `package-lock.json`.

Open the URL Vite prints. Choose **Try a sample bill** to walk through a ₹1,534 dinner where one friend owes ₹188.

## Build for static hosting

```sh
npm run build
npm run preview
```

The build produces a self-contained `dist/` directory. Publish that directory to a static host with a free tier, such as GitHub Pages or Cloudflare Pages. Use `npm run build` as the build command and `dist` as the output directory. The build uses relative asset paths so it also works from a project subdirectory.

## How it works

- **Scan or enter items.** Tesseract.js reads English receipt images in the browser. Its worker, WebAssembly, and language files are served with the app and loaded when a scan starts. Use a clear photo. Check the extracted lines, quantities, taxes, and discounts before confirming. HEIC decoding depends on the browser.
- **Assign dishes.** Tap the people who had each dish. Shared dishes are divided equally by default, and users can adjust portion weights. The app allocates tax and discounts proportionally and rounds to the paise while keeping the shares equal to the bill total.
- **Share payment requests.** In Settle up, choose who paid and enter their UPI ID. Use **Share** next to a friend to send their UPI ID and exact amount. When the app is hosted on public HTTPS, the message can include a personal payment page with a UPI button and QR. It can be opened later without access to your receipt or split history. Send a new link if the amount or UPI details change.
- **Share to a WhatsApp group.** In Settle up, choose **Share whole split** to send a summary of everyone’s share, the payer, and the remaining balance. A public HTTPS deployment also supplies a group page where each unpaid friend can open their payment options. Share a fresh link when amounts or paid statuses change.
- **Choose a UPI app.** Payment pages offer Google Pay, PhonePe, Paytm, and the device’s default UPI handler. A browser can’t list installed UPI apps, so choose the one you use. The QR and UPI ID also work as fallbacks. The iOS links follow [PayU’s published intent prefixes](https://docs.payu.in/docs/upi-intent-server-to-server) and [Google Pay’s iOS integration guide](https://developers.google.com/pay/india/api/ios/in-app-payments).
- **Track delayed payments.** A completed split appears in **Split history** automatically. Reopen it, check your UPI app, and mark each friend paid as their payment arrives. Payment history and drafts live in this browser’s local storage. Receipt photos are held in memory while you review them. Clearing site data erases the local history.
