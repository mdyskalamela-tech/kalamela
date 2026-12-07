# Kalamela database rules test

Checks about 175 "who may read and change what" cases against `firestore.rules`, using Google's Firebase emulator on your laptop. **No real data is touched**: the emulator is a temporary database that exists only while the test runs.

## Once
1. Install **Node.js 20 or newer** (nodejs.org) and **Java 17 or newer** (adoptium.net, "Temurin").
2. Put this `test-rules` folder inside the website folder, next to `firestore.rules`.

## Run
Open a terminal in `test-rules` and run:

    npm install
    npm test

The first run downloads the emulator (about 65 MB). At the end you'll see `NNN passed, 0 failed`. Any line starting with "should ALLOW" or "should DENY" is a rule that doesn't behave as expected; send that output to whoever maintains the site.

This folder doesn't need to go on GitHub.
