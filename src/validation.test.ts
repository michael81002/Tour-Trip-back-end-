import assert from "node:assert/strict";
import test from "node:test";
import { allowedTransitions, bookingSchema, parseDateInTanzania } from "./validation.js";

test("booking requires consent and exactly one product", () => {
  const base = {
    name: "Test Guest",
    email: "guest@example.com",
    preferredTravelDate: "2099-12-30",
    adults: 2,
    children: 0,
    consent: true,
  };
  assert.equal(bookingSchema.safeParse({ ...base, tourPackageId: "123e4567-e89b-12d3-a456-426614174000" }).success, true);
  assert.equal(bookingSchema.safeParse({ ...base }).success, false);
  assert.equal(bookingSchema.safeParse({
    ...base,
    tourPackageId: "123e4567-e89b-12d3-a456-426614174000",
    destinationId: "123e4567-e89b-12d3-a456-426614174001",
  }).success, false);
});

test("booking state graph forbids invalid transitions", () => {
  assert.equal(allowedTransitions.Pending.includes("Confirmed"), true);
  assert.equal(allowedTransitions.Completed.length, 0);
  assert.equal(allowedTransitions.Rejected.includes("Confirmed"), false);
});

test("travel date must be a real future date in Tanzania", () => {
  assert.equal(parseDateInTanzania("2099-02-29"), false);
  assert.equal(parseDateInTanzania("2099-12-30"), true);
});
