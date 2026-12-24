import {
  ApolloClient, ApolloLink, CombinedGraphQLErrors, HttpLink, InMemoryCache, ServerError, gql,
} from "@apollo/client/core";
import { RetryLink } from "@apollo/client/link/retry";
import { throwError } from "rxjs";

const submit = gql`
  mutation PlanCuts($id: ID!, $length: Int!, $cuts: [Int!]!) {
    planCuts(id: $id, length: $length, cuts: $cuts) { id state }
  }
`;
const read = gql`
  query CutPlan($id: ID!) { cutPlan(id: $id) { id state bars } }
`;

// This private client can issue just these two operations. Never enable
// blanket mutation retries on a shared Apollo client.
export function cutClient(http) {
  const retry = new RetryLink({
    attempts: (count, operation, error) => count === 1 &&
      operation.operationName === "PlanCuts" && ServerError.is(error) && error.statusCode === 504,
  });
  // The caller may have cancelled while RetryLink was waiting. An abort
  // event that fired before HttpLink subscribed won't fire a second time.
  const checkSignal = new ApolloLink((operation, forward) => {
    const signal = operation.getContext().fetchOptions?.signal;
    return signal?.aborted ? throwError(() => signal.reason) : forward(operation);
  });
  const client = new ApolloClient({
    cache: new InMemoryCache(),
    link: retry.concat(checkSignal).concat(new HttpLink(http)),
  });

  return {
    async submit(variables, signal) {
      const reply = await client.mutate({
        mutation: submit, variables: structuredClone(variables), fetchPolicy: "no-cache",
        context: { fetchOptions: { signal } },
      });
      return reply.data.planCuts;
    },
    async read(id) {
      const reply = await client.query({ query: read, variables: { id }, fetchPolicy: "no-cache" });
      return reply.data.cutPlan;
    },
    stop: () => client.stop(),
  };
}

// A disconnect, partial reply or failed status read says nothing definitive
// about the saved job. Only a single explicit rejection changes that.
export function classify(error) {
  if (CombinedGraphQLErrors.is(error) && error.errors.length === 1) {
    const code = error.errors[0].extensions?.code;
    if (code === "CONFLICT" || code === "INVALID") return code;
  }
  return "UNKNOWN";
}
