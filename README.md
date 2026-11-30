# IAF Road Safety: Survey, Accident Reporting & Insights

Monorepo prototype with three modules:

| Folder | What it is |
|---|---|
| `mobile-app/` | React Native (Expo SDK 54) app: Dashboard, 4-step Survey (all 20 questions from the paper form), 3rd-party Accident Report, Insights (Overview / Survey / Accidents). Works fully offline (AsyncStorage) and includes an on-device copy of the statistics engine. |
| `backend-node/` | Express API: JSON-file storage (`data/surveys.json`, `data/accidents.json`, starting empty), validation, two-way sync, CSV export, and a bridge that runs the Java engine. |
| `analytics-java/` | Zero-dependency Java 17 statistics engine (CLI). Reads both JSON files and prints the full insight JSON. |

The JavaScript engine (`mobile-app/src/engine`) and the Java engine are line-for-line ports of each other, verified to give identical output on the seed data and on 40 random fuzz datasets.

## Statistics computed (classical statistics only, no AI/ML)
- **Survey:** Wilson 95% CIs for every proportion, t-based CIs for means, top-2-box / net scores, Tastle–Wierman consensus, Cronbach α with α-if-deleted and corrected item-total r, Spearman correlation matrix (Q6), paired **Wilcoxon signed-rank**, exact sign and **McNemar** tests for inside vs outside campus (Q7–Q16), a composite **Personal Risk Index** (0–100) with **Kruskal–Wallis** by age, experience and vehicle, **Mann–Whitney** for Officers vs Airmen, Spearman trends, a knowing–doing gap (perception vs own behaviour), human vs environmental attribution, χ² goodness-of-fit and independence with Cramér V (Q18), multi-select co-occurrence with lift (Q19), dictionary theme coding (Q20), and **Benjamini–Hochberg FDR** across the test battery.
- **Accidents:** EPDO severity-weighted harm, Poisson hotspot test and HIGH RISK / ELEVATED tags, Pareto concentration, **circular statistics** (mean time, Rayleigh test), peak 3-hour window, after-dark binomial test, weekend rate ratio, relative risk of injury in adverse conditions (Katz CI, Fisher exact), severity × vehicle/weather χ², OLS monthly trend, inter-arrival times, reporting lag.
- About 40 rule-based **plain-English insights**, prioritised, each with its statistical evidence.

---
## Windows (PowerShell) quick start

Prerequisites: Node 20+, JDK 17, Android Studio with the SDK, `ANDROID_HOME` and `JAVA_HOME` set, and an emulator (AVD) created.

> **Important:** copy the project to a short path such as `C:\iaf`. React Native native builds on Windows fail on long paths.
> ```powershell
> robocopy "$HOME\Desktop\IAF_road_safety\IAF_app" C:\iaf /E
> ```

### 1. Java engine
```powershell
cd C:\iaf\analytics-java
powershell -ExecutionPolicy Bypass -File .\build.ps1
java -jar build\iaf-analytics.jar --surveys ..\backend-node\data\seedSurveys.json --accidents ..\backend-node\data\seedAccidents.json
```

### 2. Backend (terminal 1)
```powershell
cd C:\iaf\backend-node
npm install
npm start
```
Check `http://localhost:4000/api/health` and `http://localhost:4000/api/insights` in a browser. Allow Node through the Windows Firewall when prompted.

### 3. Mobile app on the emulator (terminal 2)
```powershell
cd C:\iaf\mobile-app
npm install
npx expo install --fix         # aligns every native package with the installed Expo SDK
emulator -avd Pixel_7_API_35   # or start it from Android Studio > Device Manager (use: emulator -list-avds)
npx expo run:android           # first build takes 5-15 minutes; installs a dev build on the emulator
```
After that, `npx expo start` and press **a** for hot reload while you edit in VS Code.
The emulator reaches your PC's backend at `http://10.0.2.2:4000`, which is already the default (Settings ▸ Test).

### 4. Build the APK
```powershell
cd C:\iaf\mobile-app
npx expo prebuild --platform android --clean
cd android
.\gradlew.bat assembleRelease
```
APK: `mobile-app\android\app\build\outputs\apk\release\app-release.apk`. This is signed with the debug key, so it can be installed directly: `adb install -r app\build\outputs\apk\release\app-release.apk`. Copy it to any Android phone to install (allow "install unknown apps").
On a real phone, open **Settings** in the app and set the server to your PC's Wi-Fi IP (printed by `npm start`), e.g. `http://192.168.1.5:4000`. Phone and PC must be on the same Wi-Fi. Without a server the app still works fully offline.

Alternative cloud build (needs a free Expo account): `npx eas-cli build -p android --profile preview`.

### Other commands
- Quick UI check in a browser: `cd mobile-app ; npx expo start --web`
- Delete all server data: `cd backend-node ; npm run reset-data` (or Settings ▸ Delete all data in the app)
- Optional demo data (15 surveys + 8 reports): `node scripts/generate-seed.mjs`, then `cd backend-node ; npm run reset-data`, then rebuild the app. The seed files are empty by default, so the app and server start with no data.
- Ubuntu/WSL: same steps, using `./build.sh` and `./gradlew assembleRelease`.

## API
`GET /api/health` · `GET /api/rev` · `GET /api/schema` · `GET|POST /api/surveys` · `GET|POST /api/accidents` · `DELETE /api/{surveys|accidents}/:id` · `POST /api/sync` · `GET /api/insights?rank=all|Officers|Airmen&command=all|WAC…&days=0|30|90` · `GET /api/export/{surveys|accidents}.csv` · `POST /api/reset`

## Troubleshooting
- **`Filename longer than 260 characters` / CMake errors:** move the project to `C:\iaf` and enable long paths.
- **`SDK location not found`:** set `ANDROID_HOME`, or create `mobile-app\android\local.properties` with `sdk.dir=C:\\Users\\<you>\\AppData\\Local\\Android\\Sdk`.
- **Java version errors in Gradle:** set `JAVA_HOME` to JDK 17 (or Android Studio's `jbr` folder).
- **Expo package version warnings:** run `npx expo install --fix`.
- **App shows "Offline":** check that the backend is running and the firewall allows port 4000. The app keeps working on-device either way.
