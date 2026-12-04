import { config, isProductionEnvironment } from '../config.js';
import { buildSeedData } from '../seed/seed.js';
import { db } from '../store/db.js';
import { hub } from './realtime.js';

/**
 * Writes the deterministic demo dataset into every collection.
 * `POST /demo/reset` calls this so a rehearsal always starts from the same state.
 */
export async function seedDemoData(): Promise<{ trucks: number; shipments: number }> {
  const data = buildSeedData();

  await Promise.all([
    db.organizations.replaceAll(data.organizations),
    db.users.replaceAll(data.users),
    db.drivers.replaceAll(data.drivers),
    db.trucks.replaceAll(data.trucks),
    db.shipments.replaceAll(data.shipments),
    db.capacityOffers.replaceAll(data.capacityOffers),
    db.incidents.replaceAll(data.incidents),
    db.recoveryPlans.replaceAll(data.recoveryPlans),
    db.payments.replaceAll(data.payments),
    db.events.replaceAll(data.events),
    db.notifications.replaceAll(data.notifications),
  ]);

  return { trucks: data.trucks.length, shipments: data.shipments.length };
}

export async function resetDemo(): Promise<{ trucks: number; shipments: number }> {
  const result = await seedDemoData();
  hub.broadcast('demo.reset', { ...result, at: new Date().toISOString() });
  return result;
}

/** Seeds automatically on a fresh clone so the demo works with zero manual steps. */

/**
 * Remove only the known legacy demo fixtures from the production JSONB store.
 * These IDs are fixed by the original seed/import dataset; real user-created IDs
 * are never matched by prefix or pattern.
 */
async function removeLegacyProductionFixtures(): Promise<void> {
  const truckIds = new Set(['FG-027', 'FG-041', 'FG-052']);
  const userIds = new Set(['USR-DRIVER-01', 'USR-OPERATOR-01', 'USR-SHIPPER-01']);
  const driverIds = new Set(['DRV-001']);
  const shipmentIds = new Set(['SHP-1001', 'SHP-1002', 'SHP-1003', 'SHP-1004']);
  // This exact record was marked DELIVERED only 20 seconds after creation during the 4 Dec test.
  // Remove that test shipment, but preserve the real, verified driver and registered truck.
  const falseDelivery = (await db.shipments.find((item) =>
    item.id === 'SHP-1005' && item.truckId === 'FG-53' && item.status === 'DELIVERED' &&
    item.createdAt === '2026-12-04T15:49:34.561Z',
  ))[0];
  if (falseDelivery) shipmentIds.add(falseDelivery.id);

  const incidents = await db.incidents.find((item) => truckIds.has(item.truckId));
  const incidentIds = new Set(incidents.map((item) => item.id));
  const plans = await db.recoveryPlans.find((item) => incidentIds.has(item.incidentId));
  for (const item of plans) await db.recoveryPlans.delete(item.id);
  for (const item of incidents) await db.incidents.delete(item.id);

  const events = await db.events.find((item) =>
    Boolean(item.truckId && truckIds.has(item.truckId)) ||
    Boolean(item.shipmentId && shipmentIds.has(item.shipmentId)),
  );
  for (const item of events) await db.events.delete(item.id);

  const notifications = await db.notifications.find((item) =>
    userIds.has(item.recipientId) ||
    [...truckIds].some((id) => item.message.includes(id)) ||
    [...shipmentIds].some((id) => item.message.includes(id)),
  );
  for (const item of notifications) await db.notifications.delete(item.id);

  const offers = await db.capacityOffers.find((item) => truckIds.has(item.truckId));
  for (const item of offers) await db.capacityOffers.delete(item.id);
  for (const id of shipmentIds) await db.shipments.delete(id);
  for (const id of driverIds) await db.drivers.delete(id);
  for (const id of truckIds) await db.trucks.delete(id);
  if (falseDelivery) {
    await db.shipments.delete(falseDelivery.id);
    await db.trucks.update('FG-53', {
      status: 'AVAILABLE', lat: null, lng: null, speedKmph: null, heading: null,
      locationStatus: 'NOT_SHARED', lastLocationUpdate: null,
    });
  }
  for (const id of userIds) await db.users.delete(id);
}

export async function ensureSeeded(): Promise<{ seeded: boolean; trucks: number; shipments: number }> {
  // Never populate a production database with deterministic demo identities or fleet records.
  if (isProductionEnvironment()) {
    await removeLegacyProductionFixtures();
    return { seeded: false, trucks: (await db.trucks.get()).length, shipments: (await db.shipments.get()).length };
  }
  const existingTrucks = await db.trucks.get();
  if (existingTrucks.length > 0) {
    return { seeded: false, trucks: existingTrucks.length, shipments: (await db.shipments.get()).length };
  }
  if (!config.autoSeed) {
    return { seeded: false, trucks: 0, shipments: 0 };
  }
  const result = await seedDemoData();
  return { seeded: true, ...result };
}
