# Cab registration — setup

When a cab owner submits the form on `cab-booking.html`:

1. The details are saved in a Google Sheet, marked **not approved**.
2. You get a WhatsApp message with the details and **Approve** / **Reject** links.
3. Once approved, the cab appears on the Cab Booking page automatically.

The page shows cabs from `assetes/cabs.json` (anything you add by hand) **plus** approved cabs from the Sheet.

Setup takes about 15 minutes and is free.

---

## 1. Get your CallMeBot API key (WhatsApp alerts)

1. Save **+34 644 66 32 62** in your phone contacts (name it e.g. *CallMeBot*).
   Check the current number on https://www.callmebot.com/blog/free-api-whatsapp-messages/ — it changes occasionally.
2. From your WhatsApp, send this message to that contact:
   `I allow callmebot to send me messages`
3. You will receive a reply with your **API key**. Keep it private.

CallMeBot is a free, unofficial service. It can only send messages to the number that activated it — which is what we want here.

## 2. Create the Google Sheet and script

1. Go to https://sheets.google.com and create a blank sheet, e.g. **Rajrappa Cab Registrations**.
2. Open **Extensions → Apps Script**.
3. Delete the sample code, paste the full contents of [`Code.gs`](Code.gs), and click **Save**.

## 3. Add your private settings

In the Apps Script editor: **Project Settings (⚙) → Script Properties → Add script property**. Add three:

| Property | Value |
|---|---|
| `CALLMEBOT_PHONE` | Your WhatsApp number with country code, digits only, e.g. `91XXXXXXXXXX` |
| `CALLMEBOT_APIKEY` | The key from step 1 |
| `ADMIN_KEY` | Any long random text, e.g. 30+ letters and numbers. It protects the Approve/Reject links. |

These stay in your Google account. Never put them in `Code.gs` or the website files — this repository is public.

## 4. Run setup once

1. In the editor, choose the function **`setup`** in the toolbar and click **Run**.
2. Google asks for permission — click **Review permissions**, choose your account, then **Advanced → Go to (project name) → Allow**.
   (The script needs access to this sheet, to send the WhatsApp alert, and to cache/lock for spam protection.)
3. The sheet now has a **Cabs** tab with headings and tick boxes in the *Approved* column.

## 5. Deploy as a web app

1. Click **Deploy → New deployment**.
2. Select type **Web app**.
3. Set **Execute as: Me** and **Who has access: Anyone**.
4. Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).

## 6. Connect the website

In `cab-booking.html`, find this line near the bottom and paste the URL between the quotes:

```js
const CAB_API_URL = "";
```

Commit and push. That's it.

---

## Day-to-day use

- **Approve** — tap *Approve* in the WhatsApp message, or tick the box in the *Approved* column.
- **Reject** — tap *Reject* (deletes the row), or delete the row in the sheet.
- **Hide a cab later** — untick *Approved*.
- **Edit details** — edit the cell in the sheet; the website reads the latest data on each visit.

## Updating the script later

After changing `Code.gs`, use **Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy**.
This keeps the same URL. (A *New deployment* creates a new URL, which you would then need to update in `cab-booking.html`.)

## Spam protection included

- Hidden "honeypot" field that bots fill in and people don't.
- One submission per phone number every 10 minutes.
- Same phone number + car model can only be registered once.
- Input is checked again on the server (valid mobile number, car type, seats 1–20, text length).
- Nothing is shown publicly until you approve it.

## Troubleshooting

| Problem | Fix |
|---|---|
| No WhatsApp message | Check the Script Properties spelling and values; open **Executions** in Apps Script to see logs. Make sure CallMeBot activation was completed. |
| Form says "could not submit" | Check `CAB_API_URL` is the `/exec` URL and the deployment access is **Anyone**. |
| Approve link says "not valid" | `ADMIN_KEY` was changed after the message was sent; approve by ticking the box instead. |
| Changes to `Code.gs` not taking effect | Deploy a **New version** (see above). |

---

# Hotel listings — setup

`hotel-listings.html` (free basic hotel listings) works the same way as the cab page, using [`HotelListings.gs`](HotelListings.gs).

Use a **separate** Google Sheet and Apps Script project, because each web app can only handle one form.

1. Create a new blank sheet, e.g. **Rajrappa Hotel Listings**, and open **Extensions → Apps Script**.
2. Paste the full contents of `HotelListings.gs` and click **Save**.
3. Add the same three Script Properties as above (`CALLMEBOT_PHONE`, `CALLMEBOT_APIKEY`, `ADMIN_KEY`). You can reuse the CallMeBot key.
4. Run **`setup`** once. The sheet gets a **Hotels** tab.
5. **Deploy → New deployment → Web app**, Execute as **Me**, access **Anyone**. Copy the `/exec` URL.
6. In `hotel-listings.html`, paste the URL into `const HOTEL_API_URL = "";` and push.

Until the URL is added, the form opens WhatsApp with the owner's details filled in, and you can add listings by hand in `assetes/hotels.json`.
Approve, reject, hide and edit listings exactly as described for cabs above.
