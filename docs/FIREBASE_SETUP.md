# Firebase Setup

Student Digital Locker uses Firebase directly from the static GitHub Pages frontend.

## Services

- Firebase Authentication: student, teacher, and converted Alumni email/password login.
- Cloud Firestore: profiles, academic titles, document metadata, profile photo chunks, and uploaded document chunks.
- Firebase Storage: not required. The included Storage rules deny all reads and writes.
- Analytics: initialized only when the browser supports it.

## Local Setup

```bash
npm install
npm run config:firebase
npm run build
npm run dev
```

Open:

```text
http://localhost:5173
```

`.env.local` and `.env.production` are ignored by Git. Keep only Firebase Web SDK values there. Do not add Admin SDK service account files.

## GitHub Pages Config

GitHub Pages must use the GitHub Actions workflow in this repository. The workflow generates `js/firebase-config.js` during deployment and deploys it inside the clean `dist/` artifact. The generated config file is ignored by Git and must not be committed.

Local `.env.local` can override the public config with individual values:

```text
FIREBASE_API_KEY
FIREBASE_AUTH_DOMAIN
FIREBASE_PROJECT_ID
FIREBASE_MESSAGING_SENDER_ID
FIREBASE_APP_ID
FIREBASE_MEASUREMENT_ID
```

The Firebase browser API key is deliberately absent from tracked files. The Pages workflow reads it from the `FIREBASE_API_KEY` GitHub Actions secret and generates `js/firebase-config.js` only inside the deployment build. Firestore access remains protected by the security rules.

## Firebase Console (required manual steps)

1. Open the Firebase project `student-digi-locker-2-3293a` in Firebase Console.
2. Go to **Build > Authentication > Get started > Sign-in method**. Select **Email/Password**, enable **Email/Password** (leave Email link disabled unless deliberately needed), and click **Save**.
3. In **Authentication > Settings > Authorized domains**, click **Add domain**, enter only `anandhjeeva861-cmyk.github.io`, and save. Do not include `https://` or the repository path.
4. Go to **Build > Firestore Database** and create the database if it does not exist. Choose the region intentionally because it cannot be changed later.
5. Deploy the tracked rules and indexes from the repository with `npm run deploy:firebase` after authenticating the Firebase CLI (`npx firebase-tools login`). Alternatively, paste the complete contents of `firebase/firestore.rules` into **Firestore Database > Rules** and click **Publish**, then create the indexes described by `firebase/firestore.indexes.json`.
6. In GitHub, open **Repository Settings > Secrets and variables > Actions > New repository secret**. Create `FIREBASE_API_KEY` with the Firebase Web API key. Also confirm in Google Cloud Console that the key is restricted to the Firebase APIs used by this app.
7. Go to **Repository Settings > Pages** and set **Source** to **GitHub Actions**, then run the **Deploy GitHub Pages** workflow.
8. Optional hardening: publish `firebase/storage.rules` only if Firebase Storage is enabled later; the current app stores file chunks in Firestore.

Authorized domain value:

```text
anandhjeeva861-cmyk.github.io
```

Only add the host name, not the repository path. For a custom domain, add that host name too.

## Previously committed keys

If secret scanning reports a Firebase API key from repository history, restricting or deleting the current file is not enough. In Google Cloud Console, restrict the browser key to the required Firebase APIs and HTTP referrers, rotate it if exposure is unacceptable, update the GitHub Actions variable/secret, and purge the old generated file from Git history with `git filter-repo --path js/firebase-config.js --invert-paths`. History rewriting changes commit IDs and requires coordinating a force-push with every collaborator; do it deliberately, then revoke the old key.

## Deploy Firebase Rules

After changing rules locally, deploy them with:

```bash
npm run deploy:firebase
```

This uses `.firebaserc`, `firebase.json`, `firebase/firestore.rules`, and `firebase/firestore.indexes.json`.

## Allowed Academic Values

Departments:

```text
BSC CS
BSC AI&ML
BSC IT
CSDA
BCOM
BCOM CA
BCOM PA
CS&HM
BCOM IT
MBA
BBA
```

Academic Year:

```text
2025-2028
```

Department values are shared from `js/options.js`. New registrations must enter Academic Year in `YYYY-YYYY` shape; the frontend requires a 3-year range like `2025-2028`, and Firestore rules enforce the stored shape for new profile creates.

## Firestore Collections

- `profiles`: student, teacher, and converted Alumni profile records keyed by Firebase Auth UID.
- `profiles/{uid}/photoChunks`: profile photo base64 chunks stored in Firestore.
- `documents`: uploaded certificate metadata.
- `documents/{documentId}/fileChunks`: uploaded certificate base64 chunks stored in Firestore.
- `academicTitles`: teacher-added academic certificate requirements per department/academic year.
- `uniqueMobileNumbers`: mobile uniqueness guard.
- `uniqueRegisterNumbers`: student register number uniqueness guard.
- `uniqueTeacherScopes`: one teacher per department and `teachingBatch` guard. Existing teacher profiles may use `year` as a legacy fallback.
- `batches`: batch identity, department, admission/graduation years, status, and `assignedTeacherUid`.
- `alumniConversions`: immutable Student-to-Alumni conversion audit records.
- `batchGraduations`: immutable batch graduation audit records.
- `achievements`: Alumni-owned achievement metadata.

## Batch and Alumni Security

Deploy the rules and indexes before using Batch Management. Teachers can read and manage only batches whose `assignedTeacherUid` is their Firebase UID. Existing students are assigned manually and only when department and academic-year range exactly match the batch. Teacher graduation is allowed only from June 1 of the stored graduation year and changes the existing profile role; it does not modify Firebase Authentication or document ownership.

Bulk graduation is an atomic client write capped at 200 students. Rules verify the assigned teacher, active status, graduation date, allowed profile field diff, and required audit write, but Firestore rules cannot prove that a client-supplied batch includes every profile returned by a separate cohort query. For larger cohorts, multi-teacher authorization, approval chains, or institutionally authoritative completeness, implement a callable Cloud Function/Admin SDK transaction and deny direct client role conversion after that backend is deployed.

Batch documents use deterministic IDs such as `BSCCS_2023-2026` and contain:

```text
batchId, department, departmentKey, courseName
admissionYear, graduationYear, batchLabel
status: active | graduated | archived
assignedTeacherUid, createdAt, updatedAt
graduatedAt, graduatedBy (after graduation)
```

New Student profiles store the reliable years parsed from the Student-entered academic range (`batch`, `admissionYear`, `graduationYear`) but deliberately do not create a `batchId`. The Teacher Batch Management screen performs that association explicitly.

For existing data:

1. Create the correct department batch in the Teacher portal.
2. Use **Assign Existing Students**. Only unassigned `role: student` records with an exact department and `YYYY-YYYY` match are offered.
3. Student profiles must contain `batchId: ""` before they can appear in the secure unassigned-student query. For legacy profiles where that field is absent, an administrator using the Admin SDK or Firebase Console must add only `batchId: ""` after verifying the profile is still an unassigned student. Do not set it to an inferred batch ID.
4. A missing `departmentKey` can be deterministically restored from a recognized department during explicit assignment. Do not infer a batch for records that contain only `I`, `II`, or `III`, an unrecognized department, or another ambiguous year; an administrator must first verify and repair those institutional fields and any matching academic-document metadata.
5. After assignment, verify the batch roster before graduation. Graduation preserves UID, login credentials, profile history, document records, and file chunks.

The explicit empty `batchId` is required because Firestore rules cannot safely authorize a teacher's department/year query over documents that omit the field: such a query could also return students already assigned to another teacher's batch. The application therefore keeps those legacy records protected until an administrator verifies and normalizes them.

## Uploaded File Data

Uploaded binary files are base64 encoded and split into Firestore chunks. Firestore `documents/{documentId}` stores metadata:

- `id`
- `ownerId`, `userId`, `uploadedUserId`
- `uploadedUserEmail`
- `ownerName`, `ownerRegNo`
- `department`, `departmentKey`, `year` (`year` stores the Academic Year, for example `2025-2028`)
- `category`
- `title`
- `originalName`
- `fileName`
- `storageProvider`
- `fileDataVersion`
- `chunkCount`
- `fileType`
- `mimeType`
- `size`
- `description`
- `accessLevel`
- `status`
- `uploadedAt`, `createdAt`, `updatedAt`

New uploads use `storageProvider: "firestore"`, a non-empty `fileDataVersion`, and a positive `chunkCount`. If metadata saving fails, the frontend deletes the just-written Firestore chunks before showing the error.
