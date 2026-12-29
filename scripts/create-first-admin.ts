import "dotenv/config";
import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const projectId = process.env.FIREBASE_PROJECT_ID;
const account = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64
  ? JSON.parse(Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64, "base64").toString("utf8"))
  : null;

if (!projectId && !account && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  throw new Error("Firebase Admin credentials are required to grant the first admin.");
}

if (!getApps().length) {
  initializeApp({
    credential: account ? cert(account) : applicationDefault(),
    ...(projectId ? { projectId } : {}),
  });
}

const uid = process.env.FIRST_ADMIN_UID;
if (!uid) throw new Error("Set FIRST_ADMIN_UID to the verified Firebase Auth user UID.");

const auth = getAuth();
const user = await auth.getUser(uid);
if (!user.emailVerified) throw new Error("The first admin account email must be verified.");
if (!user.multiFactor?.enrolledFactors?.length) {
  throw new Error("The first admin account must enroll in Firebase MFA before promotion.");
}

let pageToken: string | undefined;
do {
  const page = await auth.listUsers(1000, pageToken);
  if (page.users.some((candidate) => candidate.customClaims?.admin === true && candidate.uid !== uid)) {
    throw new Error("An admin already exists; this one-time bootstrap has been locked.");
  }
  pageToken = page.pageToken;
} while (pageToken);

await auth.setCustomUserClaims(uid, { ...user.customClaims, admin: true });
console.log(`Granted admin claim to verified Firebase user ${uid}. Ask them to refresh their ID token.`);
