## publik
- Sign in with publik: `web/publik.ts` runs at start-up, before the first screen. The sign-in page opens inside the app (`embed_url`), never in a browser. It also sends the count of app opens.
- App token: `publik-app-token.txt` (public by design, committed), or `PUBLIK_APP_TOKEN` at build time.
- Key: one `pk_` key for each install, in the Keychain (iPhone) or a private file without backup (Android). Never print or log it.
- The app calls no AI model on a server. The Splitter has four trained nets as files of the app: `native/sounds/split-*.net`. `scripts/sounds/make-nets.py` made them, `native/core/src/unet.rs` runs them. Never make them again without a reason: each new version adds 33 MB to the repository.
- Updates on Android: `PublikUpdate.java` is a copy of the module for all apps, so change it there first. `LabBand.kt` starts it, `web/update.ts` tells it when the app must not close, `web/screens/Update.tsx` draws the card. New work that must not stop goes into `runs()` there. The iPhone gets its updates from Iris.
- Raise the version in `package.json`, `web/publik.ts` and the Xcode project together.
