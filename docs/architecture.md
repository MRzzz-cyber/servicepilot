# How a ticket becomes a reply

```mermaid
flowchart TD
  A[Ticket and optional previous turn] --> B{Input checks}
  B -->|Needs clarification or human| H[Fixed response]
  B -->|Search| C[Topic discovery]
  C -->|No lexical hit| V[Optional vector fallback]
  C --> D[Policy eligibility]
  V --> D
  D --> E[Evidence and gaps]
  E --> F{Optional planner}
  F -->|New query within budget| C
  F -->|Read once| G[Scoped order lookup]
  G --> F
  F -->|Done or budget reached| I[Render approved quotes and tool status]
  I --> J[Answer or handoff summary]
```

## Boundaries

`createPilot({ articles, asOf, planner, lookup, maxSteps, embed, semanticOptions })` builds an in-memory snapshot. `run({ message, previous, lang, disabled })` returns a decision. Only `articles` and `message` are required. Treat the records as immutable. Rebuild the index after policy edits and at date boundaries. `asOf` defaults to the UTC date at construction. Historical replay can set it explicitly.

* The input is limited to 1,500 characters. `previous` is one previous **user** message, consulted for a small set of short follow-ups. A host should supply it from the same authenticated conversation. There is no durable session store.
* Discovery prioritizes the longest matching phrase. Remaining words and Han bigrams use inverse document frequency and must overlap a title or alias. Six topics per query can be cited. Overflow flags review. Ranking scores are heuristic, and negations or a mix of known and unknown issues can fool the matcher.
* The UTC validity window is `[effective, expires)`. The highest valid version wins. A tie at the top quarantines that topic. Discovery keeps one representative per topic to detect gaps. Only the active, enabled article can supply quoted text. `disabled` simulates an outage after resolution so an older policy cannot silently take over.
* A policy is an approved, customer-facing response. The engine copies its body verbatim. Review it for private text, contradictions and unsupported promises. It does not infer that a particular customer qualifies for a refund.
* Order IDs come from the request. A single ID matching `SP-` plus 4–10 digits permits at most one lookup, even when a planner proposes another ID. With a lookup configured, the runtime checks that ID before returning if the planner skipped it. Multiple IDs lead to clarification. Return `paid`, `pending`, `failed` or `null`. A missing or failed lookup gives no account-specific facts.
* The planner can suggest `search`, `order`, `handoff` or `finish`. It receives the question, topics, eligible excerpts, gaps and any order result. Up to four steps run by default, configurable from one to eight. Duplicate queries, malformed actions or model errors stop the loop. A useful lexical answer may still be returned. Arbitrary model prose never reaches the user. A suggested query can still retrieve irrelevant material.
* `handoff.submitted` is always false. The host owns escalation, authentication, tenant isolation, user confirmation and write access. The trace records decisions and tool outcomes. Keep internal traces and metadata out of customer messages.

## Local API configuration

Start `node server.js` from the checkout. The server binds `127.0.0.1` and accepts `POST /api/answer` with `Content-Type: application/json`. Send `message` and optionally `previous` and `lang` (`en` or `zh`). A client cannot supply a planner, tools, policy overrides or model credentials through the API. The static playground uses the bundled demo engine independently of these settings.

| Environment variable | Purpose |
| --- | --- |
| `PORT` | Local HTTP port, default `4173` |
| `SP_ARTICLES` | Reviewed UTF-8 JSON article array. Activating this disables the demo order lookup |
| `SP_MODEL`, `SP_BASE_URL`, `SP_API_KEY` | Optional chat planner. Specify an OpenAI-compatible model supporting JSON object mode and a base URL such as `http://127.0.0.1:8000/v1` |
| `SP_EMBED_MODEL`, `SP_EMBED_URL`, `SP_EMBED_KEY` | Optional embedding fallback. Supply an embeddings-compatible model and its own API base URL |

The adapters append `/chat/completions` or `/embeddings`. Both require HTTPS outside loopback, refuse redirects and set an eight-second timeout per request. Keys are optional for local providers. Inject environment variables through your process manager. There is no automatic `.env` loading.

Embeddings run only on an empty lexical result. The first miss builds a cached index of active titles and aliases in batches of 32. The engine compares the query to all vectors by cosine similarity, accepting one topic above a default threshold of 0.82 with a minimum lead of 0.05. These are starting values. Calibrate `semanticOptions: { threshold, margin }` on held-out positive and negative examples before enabling this path. The sample tests use fake vectors. For large catalogs, use a dedicated retrieval service.

## Scoped integration

```js
import { createPilot } from '../core/pilot.js';

// Construct within your authenticated request handler.
export function forCustomer(approvedArticles, orders, identity) {
  return createPilot({
    articles: approvedArticles,
    lookup: async (reference) => {
      const order = await orders.findOwned(identity.tenantId, identity.customerId, reference);
      return order?.paymentState ?? null;
    },
  });
}
```

This is an integration sketch. Supply `identity` from a trusted session and enforce ownership in the data layer. Give custom tools their own timeouts. Do not expose the local example server to the internet. Before production use add authentication, tenant controls, request and spending limits, retention policy, escalation delivery and independent testing.

## Privacy and evaluation

The browser demo keeps up to 12 displayed turns in memory. Export includes the input and prior user turn. Avoid customer data. Remote planning transmits ticket text and context to the configured provider. Embeddings transmit titles, aliases and queries. The input checks intercept some obvious codes and card-like strings and are **not comprehensive redaction**. Use approved providers and sanitize before calling this framework.

`node tools/eval.js` uses only the built-in local fixtures. To compare a model or a Dify flow, freeze the documents and test questions, use the same model where applicable and score the same expected topics and decisions. Add human review of relevance, completion and false promises. Record latency, tokens and cost separately. No model comparisons or production outcomes are claimed here.
