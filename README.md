# Cotton Gin Order Split

A buying tool for The Cotton Gin. Open a vendor's **Restocking List** PDF from the inventory system and it becomes a
store-by-store order split: stock, last sale and the order line for every item, for Corolla, Nags Head, Lighthouse,
Duck and Sanctuary Vineyards. Export the finished order as a PDF (or Excel) with only the lines being ordered, or print a paper worksheet
(More → Paper worksheet) with every item and empty boxes to write quantities in by hand.

## Works with no signal

Everything runs on the device: reading the PDF, the split, saving and exporting. Nothing is uploaded.

Install it once while online, then use the installed app:

- **iPad:** open the site in Safari, tap Share → Add to Home Screen.
- **MacBook:** open the site in Chrome and use the Install button on the start screen (or Install in Chrome's menu).

Use one browser per device. Each browser keeps its own saved splits, so a split saved in Chrome does not appear in
Safari. If the app is opened in Safari on a Mac, the start screen says so and points back to Chrome.

Splits save automatically inside the installed app on that device. Use **More → Save draft file** to keep a copy
of one split or AirDrop it to another buyer.

## Backup

Saved splits live only on the device they were written on. A backup file holds every split and vendor setting on
that device. To restore, choose **Open a draft or backup file**; splits on the device that are newer than the backup
are kept.

- **MacBook (Chrome): automatic.** On the start screen choose **Turn on automatic backup** once and pick a folder
  (one inside iCloud Drive or Documents). After that the app rewrites a backup file in that folder a couple of seconds
  after every save, with no clicks. It keeps one file per day, named `Order Split backup <date> <device code>.json`,
  and removes its own files beyond the newest 14. If the app can no longer write to the folder, the start screen turns
  amber and the sheet's saved line says the backup needs attention.
- **iPad: one tap.** Safari on iPad cannot write to a folder by itself. **Back up now** on the start screen (or More →
  Back up all splits) opens the share sheet; save the file to Files or iCloud Drive. The start screen says how many
  splits have changed since the last backup.

## Vendor details and buying rules

**Vendor details & buying rules** (order details bar, or the More menu) holds the vendor's address, phone, fax, e-mail
and rep, plus a case pack and an order minimum. They are remembered on the device for that vendor, saved with the
split, and printed on the order PDF, the Excel export and the paper worksheet.

- **Case pack:** a line's Qty turns green with a tick when it is a full multiple of the pack, and red with the nearest
  full totals when it is not. One item can have its own pack: use the Pack picker at the right end of its Order row.
- **Order minimum:** the totals bar shows whether the order has reached it.
- Exporting an order with off-pack lines or under the minimum asks first.
- **Suggest quantities** (toolbar) shows a grey suggested number in each empty order box: the better of this year's and
  last year's sales at that store, less what is on hand and on order. **Use** in the Qty box fills the line. Suggestions are not
  rounded to the case pack.

Before a trip, make sure the report PDFs are stored on the device (in Files, set iCloud Drive folders to Keep Downloaded).

## Updating

Every release must change two version strings together: `VERSION` at the top of `app.js` and `CACHE` at the top of `sw.js`.
Installed copies only notice an update when `sw.js` changes, so a push that leaves `CACHE` alone never reaches them.

When a new version is published, the app shows "New version ready: reload" the next time it opens online.
