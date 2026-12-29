import { randomUUID } from "node:crypto";
import { firestore, firebaseReady, storage } from "./firebase.js";

type Data = Record<string, unknown>;

const memory = new Map<string, Map<string, Data>>();
const mockEnabled = process.env.MOCK_BACKEND === "true" && process.env.NODE_ENV !== "production";

function collectionMemory(name: string): Map<string, Data> {
  let docs = memory.get(name);
  if (!docs) {
    docs = new Map();
    memory.set(name, docs);
  }
  return docs;
}

export function backendReady(): boolean {
  return firebaseReady || mockEnabled;
}

export function requireBackend(): void {
  if (!backendReady()) throw new Error("BACKEND_NOT_CONFIGURED");
}

export async function getDocument(collection: string, id: string): Promise<Data | null> {
  requireBackend();
  if (!firebaseReady) return collectionMemory(collection).get(id) ?? null;
  const snapshot = await firestore!.collection(collection).doc(id).get();
  return snapshot.exists ? { id: snapshot.id, ...snapshot.data() } : null;
}

export async function createDocument(
  collection: string,
  data: Data,
  id = randomUUID(),
): Promise<Data> {
  requireBackend();
  const stored = { ...data, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  if (!firebaseReady) {
    if (collectionMemory(collection).has(id)) throw new Error("DOCUMENT_EXISTS");
    collectionMemory(collection).set(id, stored);
  } else {
    await firestore!.collection(collection).doc(id).create(stored);
  }
  return { id, ...stored };
}

export async function createBookingIdempotent(
  idempotencyId: string,
  bookingReference: string,
  requestFingerprint: string,
  data: Data,
): Promise<{ document: Data; created: boolean }> {
  requireBackend();
  const now = new Date().toISOString();
  if (!firebaseReady) {
    const bookings = collectionMemory("bookings");
    const references = collectionMemory("bookingReferences");
    const existing = bookings.get(idempotencyId);
    if (existing) {
      if (existing.requestFingerprint !== requestFingerprint) throw new Error("IDEMPOTENCY_KEY_REUSED");
      return { document: { id: idempotencyId, ...existing }, created: false };
    }
    if (references.has(bookingReference)) throw new Error("BOOKING_REFERENCE_COLLISION");
    const stored = { ...data, requestFingerprint, createdAt: now, updatedAt: now };
    bookings.set(idempotencyId, stored);
    references.set(bookingReference, { bookingId: idempotencyId, createdAt: now });
    await createDocument("bookingStatusHistory", {
      bookingId: idempotencyId,
      oldStatus: null,
      newStatus: "Pending",
      changedBy: data.customerId ?? null,
      changedAt: now,
    });
    return { document: { id: idempotencyId, ...stored }, created: true };
  }

  const bookingRef = firestore!.collection("bookings").doc(idempotencyId);
  const referenceRef = firestore!.collection("bookingReferences").doc(bookingReference);
  return firestore!.runTransaction(async (transaction) => {
    const [existingBooking, existingReference] = await Promise.all([
      transaction.get(bookingRef),
      transaction.get(referenceRef),
    ]);
    if (existingBooking.exists) {
      if (existingBooking.get("requestFingerprint") !== requestFingerprint) {
        throw new Error("IDEMPOTENCY_KEY_REUSED");
      }
      return {
        document: { id: idempotencyId, ...existingBooking.data() },
        created: false,
      };
    }
    if (existingReference.exists) throw new Error("BOOKING_REFERENCE_COLLISION");
    const historyRef = firestore!.collection("bookingStatusHistory").doc();
    transaction.create(bookingRef, { ...data, requestFingerprint, createdAt: now, updatedAt: now });
    transaction.create(referenceRef, { bookingId: idempotencyId, createdAt: now });
    transaction.create(historyRef, {
      bookingId: idempotencyId,
      oldStatus: null,
      newStatus: "Pending",
      changedBy: data.customerId ?? null,
      changedAt: now,
      createdAt: now,
    });
    return {
      document: { id: idempotencyId, ...data, requestFingerprint, createdAt: now, updatedAt: now },
      created: true,
    };
  });
}

export async function listDocuments(
  collection: string,
  options: {
    filters?: Record<string, unknown>;
    search?: string;
    searchFields?: string[];
    orderBy?: string;
    descending?: boolean;
    limit?: number;
  } = {},
): Promise<Data[]> {
  requireBackend();
  const { filters = {}, search, searchFields = [], orderBy = "createdAt", descending = true } = options;
  const max = Math.min(Math.max(options.limit ?? 1000, 1), 5000);
  let rows: Data[];
  if (!firebaseReady) {
    rows = [...collectionMemory(collection)].map(([id, value]) => ({ id, ...value }));
  } else {
    let query = firestore!.collection(collection);
    for (const [field, value] of Object.entries(filters)) {
      if (value !== undefined && value !== "") {
        query = query.where(field, "==", value);
      }
    }
    const snapshot = await query.limit(max).get();
    rows = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  }

  rows = rows.filter((row) =>
    Object.entries(filters).every(([field, value]) =>
      value === undefined || value === "" || row[field] === value
    )
  );
  if (search) {
    const needle = search.toLocaleLowerCase();
    rows = rows.filter((row) =>
      searchFields.some((field) => String(row[field] ?? "").toLocaleLowerCase().includes(needle))
    );
  }
  rows.sort((a, b) => {
    const left = String(a[orderBy] ?? "");
    const right = String(b[orderBy] ?? "");
    return (left < right ? -1 : left > right ? 1 : 0) * (descending ? -1 : 1);
  });
  return rows;
}

export async function updateDocument(collection: string, id: string, data: Data): Promise<Data | null> {
  requireBackend();
  if (!firebaseReady) {
    const docs = collectionMemory(collection);
    const existing = docs.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...data, updatedAt: new Date().toISOString() };
    docs.set(id, updated);
    return { id, ...updated };
  }
  const ref = firestore!.collection(collection).doc(id);
  const snapshot = await ref.get();
  if (!snapshot.exists) return null;
  await ref.set({ ...data, updatedAt: new Date().toISOString() }, { merge: true });
  return { id, ...(await ref.get()).data() };
}

export async function upsertDocument(collection: string, id: string, data: Data): Promise<Data> {
  requireBackend();
  if (!firebaseReady) {
    const docs = collectionMemory(collection);
    const current = docs.get(id);
    const now = new Date().toISOString();
    const stored = current
      ? { ...current, ...data, updatedAt: now }
      : { ...data, createdAt: now, updatedAt: now };
    docs.set(id, stored);
    return { id, ...stored };
  }
  const ref = firestore!.collection(collection).doc(id);
  return firestore!.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const now = new Date().toISOString();
    const stored = snapshot.exists
      ? { ...snapshot.data(), ...data, updatedAt: now }
      : { ...data, createdAt: now, updatedAt: now };
    transaction.set(ref, stored);
    return { id, ...stored };
  });
}

export async function deleteDocument(collection: string, id: string): Promise<boolean> {
  requireBackend();
  if (!firebaseReady) return collectionMemory(collection).delete(id);
  const ref = firestore!.collection(collection).doc(id);
  const existing = await ref.get();
  if (!existing.exists) return false;
  await ref.delete();
  return true;
}

export async function transitionBooking(
  id: string,
  expectedStatus: string,
  status: string,
  changedBy: string,
  note?: string,
): Promise<Data | null> {
  requireBackend();
  if (!firebaseReady) {
    const docs = collectionMemory("bookings");
    const current = docs.get(id);
    if (!current || current.status !== expectedStatus) return null;
    const now = new Date().toISOString();
    const updated = { ...current, status, updatedAt: now };
    docs.set(id, updated);
    await createDocument("bookingStatusHistory", {
      bookingId: id,
      oldStatus: expectedStatus,
      newStatus: status,
      changedBy,
      changedAt: now,
    });
    if (note?.trim()) await createDocument("bookingNotes", { bookingId: id, note: note.slice(0, 5000), createdBy: changedBy });
    await createDocument("auditLog", {
      actorId: changedBy,
      action: "booking.status_changed",
      recordType: "booking",
      recordId: id,
      details: { oldStatus: expectedStatus, newStatus: status },
    });
    return { id, ...updated };
  }

  const bookingRef = firestore!.collection("bookings").doc(id);
  return firestore!.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(bookingRef);
    if (!snapshot.exists || snapshot.get("status") !== expectedStatus) return null;
    const now = new Date().toISOString();
    const historyRef = firestore!.collection("bookingStatusHistory").doc();
    const auditRef = firestore!.collection("auditLog").doc();
    transaction.update(bookingRef, { status, updatedAt: now });
    transaction.create(historyRef, {
      bookingId: id,
      oldStatus: expectedStatus,
      newStatus: status,
      changedBy,
      changedAt: now,
      createdAt: now,
    });
    transaction.create(auditRef, {
      actorId: changedBy,
      action: "booking.status_changed",
      recordType: "booking",
      recordId: id,
      details: { oldStatus: expectedStatus, newStatus: status },
      occurredAt: now,
    });
    if (note?.trim()) {
      const noteRef = firestore!.collection("bookingNotes").doc();
      transaction.create(noteRef, {
        bookingId: id,
        note: note.slice(0, 5000),
        createdBy: changedBy,
        createdAt: now,
      });
    }
    return { id, ...snapshot.data(), status, updatedAt: now };
  });
}

export async function queryBookingsForCustomer(uid: string): Promise<Data[]> {
  requireBackend();
  if (!firebaseReady) {
    return [...collectionMemory("bookings")]
      .filter(([, value]) => value.customerId === uid)
      .map(([id, value]) => ({ id, ...value }));
  }
  const snapshot = await firestore!.collection("bookings").where("customerId", "==", uid).get();
  return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
}

export async function storeUpload(
  path: string,
  contentType: string,
  bytes: Buffer,
): Promise<{ path: string; url: string | null }> {
  requireBackend();
  if (!firebaseReady) return { path, url: `mock-storage://${path}` };
  const bucket = storageBucketOrThrow();
  const file = bucket.file(path);
  const isPublicAsset = /^(destination-images|tour-package-images|gallery-images|blog-images|company-assets)\//.test(path);
  const downloadToken = isPublicAsset ? randomUUID() : null;
  await file.save(bytes, {
    metadata: {
      contentType,
      cacheControl: isPublicAsset ? "public, max-age=3600" : "private, no-store",
      ...(downloadToken ? { metadata: { firebaseStorageDownloadTokens: downloadToken } } : {}),
    },
    resumable: false,
    validation: "crc32c",
  });
  if (isPublicAsset && downloadToken) {
    const bucketName = process.env.FIREBASE_STORAGE_BUCKET!;
    return {
      path,
      url: `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(path)}?alt=media&token=${downloadToken}`,
    };
  }
  const [url] = await file.getSignedUrl({
    action: "read",
    expires: Date.now() + 60 * 60 * 1000,
  });
  return { path, url };
}

export async function deleteUpload(path: string): Promise<void> {
  requireBackend();
  if (!firebaseReady) return;
  await storageBucketOrThrow().file(path).delete({ ignoreNotFound: true });
}

export function storageBucketOrThrow() {
  const bucketName = process.env.FIREBASE_STORAGE_BUCKET;
  if (!bucketName) throw new Error("FIREBASE_STORAGE_BUCKET is not configured");
  return storage!.bucket(bucketName);
}
