import "server-only";
import Stripe from "stripe";
import { env } from "./env";

let client: Stripe | null = null;

export function stripe(): Stripe {
  if (!client) {
    client = new Stripe(env.stripeSecretKey(), {
      maxNetworkRetries: 2,
      appInfo: { name: "Agelli", version: "0.1.0" },
    });
  }
  return client;
}
