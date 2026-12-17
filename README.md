# COOLFLEX Division Letter System

Responsive, phone-authenticated workspace for preparing English disciplinary letters from the supplied BRYN Construction examples. Staff can explain incidents in English, Hindi, or Odia. Odia is voice-only; every generated letter remains English. The letter layout keeps the source signoff, signature, and footer in place, uses an A4 page, and blocks export when body text overflows.

## Production setup

The default Firebase project is `ai-memo-gen`. Hosting serves the app. Firebase Phone Authentication verifies mobile ownership by SMS; active Firestore profiles determine access. Authenticated Cloud Functions hold the Gemini key and handle first-admin bootstrap, staff access, and employee imports.

1. In Firebase Console, enable Firebase Authentication and add `ai-memo-gen.web.app` to authorized domains. Staff sign in with the registered phone number and administrator-provisioned password; accounts cannot self-register.
2. Enable the [Cloud Firestore API](https://console.developers.google.com/apis/api/firestore.googleapis.com/overview?project=ai-memo-gen), then create the default Firestore database in Mumbai (`asia-south1`). Deploy the rules in `firestore.rules` and `storage.rules`.
3. Configure the Functions runtime values expected by `functions/index.js` for Gemini and the administrator phone. Keep those values in Firebase server configuration and out of this repository.
4. Deploy Functions from `functions/` with the Firebase CLI. Cloud Functions may require a billing-enabled Firebase plan.
5. The administrator adds staff from **Users & access** with the role User, Coordinator, or Safety Officer. All active roles can read shared letters and employees; only administrators can manage profiles, import employees, edit the employee directory, and finalize letters.
6. From **Employees**, the administrator imports the prepared file `private-data/manpower-import.csv`. It contains 403 rows and only employee code, name, designation, mobile, PSS, section, and voltage. Family names and home addresses from the source workbook are omitted. The file is outside `public/`, ignored by Git, and never hosted.

Letter location follows the roster voltage: 11kV letters show the Section name; 33kV letters show the PSS name. The employee roster has 250 11kV and 153 33kV entries. Reference numbering starts at `BRYN/08`, after the highest supplied sample, `BRYN/07`; confirm the organization's complete issued-letter register before first production use.

## Deploy

From the repository root, run `firebase deploy --only hosting,firestore:rules,storage,functions` after the API, database, phone provider, and secrets are ready. Never put the Gemini key in `public/`, source control, or Firebase client configuration.

## Local preview

Run `npm start` and open `http://localhost:4173`. This local Node server is a development preview; production API requests use the authenticated Cloud Functions. Microphone recording requires HTTPS or localhost. Browsers without `MediaRecorder` can upload an audio file instead.

## Source references

The supplied Word document, PDFs, employee workbook, and signature image are intentionally excluded from the public source repository. The signature asset must be provided from approved private storage before deployment. Available examples cover suspension letters, memos, and warnings; other formats stay unavailable until an approved reference is added. Gemini receives drafting instructions at request time; the project does not fine-tune a model.
