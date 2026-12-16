# Installing the Android app on a Samsung phone

The Android app has everything in the web version **plus Desk Listen**. It isn't on the Play Store, so you install it from GitHub. Needs Android 8.0 or newer.

## First install
1. **Download the app.** On the phone, open Chrome and go to
   **https://github.com/DanielHeslop/x32-eq-assistant/releases/latest**
2. Under **Assets**, tap **x32-eq-assistant.apk**. If Chrome warns that the file might be harmful, tap **Download anyway**.
3. When the download finishes, tap **Open**. If you missed it, open **My Files → Downloads** and tap the file.
4. **Allow installs from this source.** The phone will say it isn't allowed to install unknown apps from this source:
   - Tap **Settings**.
   - Turn on **Allow from this source** (for Chrome, or for My Files if you opened it from there).
   - Go back.
5. Tap **Install**.
   - If **Google Play Protect** says the app is unrecognised, tap **More details → Install anyway**. You can let it scan the app first.
6. **If installing is blocked completely,** Samsung's **Auto Blocker** may be on:
   - Settings → **Security and privacy** → **Auto Blocker** → turn it off.
   - Install the app.
   - Turn Auto Blocker back on afterwards if you like.
7. Open **X32 EQ** from the app drawer. Allow the **microphone** when asked; it's only needed for the phone-mic RTA and Ring-out.

For safety you can turn **Allow from this source** off again after installing.

## Updating
Do the same steps with the newer APK. It installs over the old version and **keeps your saved EQs**, because every version is signed with the same key. For extra safety, export a backup first (Saved → Export backup).

## About the signing key
The app is signed with a key that is published in this repository. That's deliberate: it lets updates install over the old version without a paid developer account or a separate computer. It also means someone else *could* sign a look-alike app. **Only install the APK from this repository's Releases page.**
