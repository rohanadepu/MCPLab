const days = [23, 24, 25, 26, 27, 28, 29];
const date = (day: number) => `2026-11-${day}`;

export function makeCommerceFixtures(seed: number) {
  const products = [
    { sku: "mug-blue", priceCents: 1240 },
    { sku: "tote-olive", priceCents: 1890 },
    { sku: "lamp-mini", priceCents: 3490 },
  ];
  const customers = ["Aster", "Birch", "Cedar"].map((name, index) => ({
    id: `customer-${index + 1}`, name,
    tier: ["standard", "plus", "partner"][(seed + index) % 3],
    region: ["west", "central", "east"][index],
  }));
  const orders = customers.flatMap((customer, index) => days.map((day, dayIndex) => ({
    id: `order-${index + 1}-${dayIndex + 1}`,
    customerId: customer.id, date: date(day),
    status: ["paid", "shipped", "canceled"][(seed + index + dayIndex) % 3],
  })).reverse());
  const lines = orders.flatMap(order => products.slice(0, order.id.endsWith("-7") ? 2 : 3)
    .map(({ sku, priceCents }, index) => ({
      orderId: order.id, sku, unitPriceCents: priceCents + 75 * (seed % 4),
      quantity: 1 + (seed + Number(order.id.at(-1)) + index) % 4,
    })));
  const stock = products.flatMap(({ sku }, skuIndex) => ["west", "east"].map((warehouse, index) => ({
    sku, warehouse, onHand: 3 + (seed + 3 * skuIndex + 7 * index) % 17,
    reserved: (seed + skuIndex + 2 * index) % 3,
  })));
  const refunds = orders.filter(order => order.id.endsWith("-4")).flatMap(order => [
    { orderId: order.id, amountCents: 270 + 50 * (seed % 5), status: "issued" },
    { orderId: order.id, amountCents: 700 + 20 * (seed % 7), status: "issued" },
    { orderId: order.id, amountCents: 430, status: "pending" },
  ]);
  return { customers, orders, lines, stock, refunds };
}

const sessionDetails = [
  "The client queued this event while the page was visible and recorded the delivery channel.",
  "The collector linked the observation to the session and the exposure window.",
  "The ingestion worker applied the cohort recorded at the first qualifying exposure.",
  "The analytics warehouse retained the source timestamp and the event ingestion timestamp.",
  "The deduplication key was computed after normalizing the event name and session identifier.",
  "The sample represents one visit record and includes the local event sequence for debugging.",
  "The export includes attribution metadata captured when the session began.",
  "The instrumentation owner recorded the event in the nightly reconciliation ledger.",
].join(" ");

export function makeAnalyticsFixtures(seed: number, verbose: boolean) {
  const experiments = [
    { id: "exp-1", slug: "guided-onboarding", state: "running" },
    { id: "exp-2", slug: "help-panel", state: "archived" },
  ];
  const cohorts = experiments.flatMap((experiment, index) => ["control", "variant"].map((label, group) => ({
    id: `cohort-${index + 1}-${group + 1}`, experimentId: experiment.id, label,
  })));
  const metrics = cohorts.flatMap((cohort, cohortIndex) => [27, 28, 29].map((day, index) => ({
    cohortId: cohort.id, date: date(day), visits: 60 + (seed + 11 * cohortIndex + index * 7) % 35,
    signups: 12 + (seed + 7 * cohortIndex + index * 4) % 20,
  })));
  const events = cohorts.flatMap((cohort, index) => Array.from({ length: 24 }, (_, offset) => {
    const event = ["view", "activate", "dismiss"][(seed + 3 * offset + offset % 4 + index) % 3];
    const sample = `Record ${offset + 1} from ${cohort.id}.`;
    return {
      cohortId: cohort.id, event,
      detail: verbose ? `${sample} Collector record: ${sessionDetails} Warehouse record: ${sessionDetails}` : sample,
    };
  }));
  const definitions = [
    { metric: "signup_rate", numerator: "signups", denominator: "visits" },
    { metric: "activation_rate", numerator: "activated_sessions", denominator: "eligible_sessions" },
  ];
  return { experiments, cohorts, metrics, events, definitions };
}
