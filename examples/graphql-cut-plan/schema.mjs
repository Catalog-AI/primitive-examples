import { buildSchema, GraphQLError } from "graphql";

export const schema = buildSchema(`
  enum State { pending succeeded }
  type Receipt { id: ID!, state: State! }
  type Plan { id: ID!, state: State!, bars: [[Int!]!] }
  type Mutation { planCuts(id: ID!, length: Int!, cuts: [Int!]!): Receipt }
  type Query { cutPlan(id: ID!): Plan }
`);

function reject(code) {
  throw new GraphQLError("Could not confirm the cut plan.", { extensions: { code } });
}

// The server supplies a trusted shop token after authenticating the caller.
function key(shop, id) {
  if (typeof shop !== "string" || !/^[a-z0-9]{1,24}$/.test(shop) ||
      !/^[A-Za-z0-9_-]{1,32}$/.test(id)) reject("INVALID");
  return `${shop}.${id}`;
}

export function resolvers(jobs) {
  return {
    async planCuts({ id, length, cuts }, { shop }) {
      const job = key(shop, id);
      if (length < 1 || length > 1_000_000 || cuts.length < 1 || cuts.length > 12 ||
          cuts.some(n => n < 1 || n > length)) reject("INVALID");

      // Serialize in one fixed order, independent of GraphQL field order.
      const bytes = Buffer.from(JSON.stringify({ length, cuts }));
      const saved = await jobs.requestJobChecked(job, bytes);
      if (!saved.ok) reject(saved.outcome === "conflict" ? "CONFLICT" : "UNCONFIRMED");
      return { id, state: saved.receipt.status };
    },
    async cutPlan({ id }, { shop }) {
      const status = await jobs.readJobStatus(key(shop, id));
      if (!status.ok) reject("UNCONFIRMED");
      const { receipt } = status;
      if (receipt.status === "pending") return { id, state: "pending", bars: null };
      const result = await jobs.readJobResult(receipt);
      if (!result.ok) reject("UNCONFIRMED");
      return { id, state: "succeeded", bars: result.value };
    },
  };
}
