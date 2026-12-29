import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";

const serviceAccountBase64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
const projectId = process.env.FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT;
const storageBucket = process.env.FIREBASE_STORAGE_BUCKET;

function decodeServiceAccount() {
  if (!serviceAccountBase64) return undefined;
  return JSON.parse(Buffer.from(serviceAccountBase64, "base64").toString("utf8"));
}

let firebaseConfigured = false;
if (!getApps().length && (serviceAccountBase64 || projectId || process.env.GOOGLE_APPLICATION_CREDENTIALS)) {
  const serviceAccount = decodeServiceAccount();
  initializeApp({
    credential: serviceAccount ? cert(serviceAccount) : applicationDefault(),
    ...(projectId ? { projectId } : {}),
    ...(storageBucket ? { storageBucket } : {}),
  });
  firebaseConfigured = true;
} else if (getApps().length) {
  firebaseConfigured = true;
}

export const firebaseReady = firebaseConfigured;
export const auth = firebaseConfigured ? getAuth() : null;
export const firestore = firebaseConfigured ? getFirestore() : null;
export const storage = firebaseConfigured ? getStorage() : null;
