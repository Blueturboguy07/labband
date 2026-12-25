## publik
- Sign in with publik: `web/publik.ts` runs at start-up, before the first screen. The sign-in page opens inside the app (`embed_url`), never in a browser. It also sends the count of app opens.
- App token: `publik-app-token.txt` (public by design, committed), or `PUBLIK_APP_TOKEN` at build time.
- Key: one `pk_` key for each install, in the Keychain (iPhone) or a private file without backup (Android). Never print or log it.
- The app calls no AI model.
- Raise the version in `package.json`, `web/publik.ts` and the Xcode project together.
