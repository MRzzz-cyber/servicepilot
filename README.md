# ServicePilot

**What does your support agent say when the refund policy disappears?**

ServicePilot is a small, bilingual support framework for testing what an agent can answer from the evidence it has. Replay a ticket, remove one source and inspect the exact change in the reply.

**[Open the playground](https://mrzzz-cyber.github.io/servicepilot/?lang=en)** · [中文介绍](README.zh-CN.md) · [Architecture](docs/architecture.md) · [Import from Dify](docs/import.md) · [Cite this project](CITATION.cff)

[![Checks](https://github.com/MRzzz-cyber/servicepilot/actions/workflows/check.yml/badge.svg)](https://github.com/MRzzz-cyber/servicepilot/actions/workflows/check.yml) [![MIT](https://img.shields.io/badge/license-MIT-126353)](LICENSE) ![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-126353)

[![A four-issue ticket loses the refund source. Three answers remain and a specialist review is flagged.](docs/replay.gif)](https://mrzzz-cyber.github.io/servicepilot/?lang=en)

## Try one ticket

> I paid yesterday, my credits are missing, I want a refund and I can’t log in.

1. Open [the live example](https://mrzzz-cyber.github.io/servicepilot/?lang=en). Click a numbered citation to see the policy, version and effective date.
2. Switch off **Refund requests**. Three answers remain. The seven-day rule disappears, and the refund question is flagged for review. The old three-day policy stays retired.
3. Choose **Export run** and replay the JSON locally with `node tools/replay.js servicepilot-run.json`. A changed result exits with code 1. Exports include customer text, so use fictional examples.

The browser runs locally with fictional data and no API key. The ten active policies cover billing, membership, account access and data export. The demo makes no customer-service calls and submits no tickets.

## Run locally

Use Node.js 22 or newer. There are no runtime dependencies or install step.

```sh
git clone https://github.com/MRzzz-cyber/servicepilot.git
cd servicepilot
node server.js
```

Visit [127.0.0.1:4173](http://127.0.0.1:4173) for the playground. In another terminal, try the local API.

```sh
curl http://127.0.0.1:4173/api/answer \
  -H 'Content-Type: application/json' \
  -d '{"message":"Was my payment for SP-1042 successful?"}'
```

The API returns `status`, `answer`, structured `parts`, `sources`, evidence `gaps` and a `trace`. `handoff` contains review metadata when applicable. `SP-1042` is the only known fictional order.

## Embed the engine

```js
import { createPilot } from './core/pilot.js';
import { articles } from './knowledge/articles.js';

const pilot = createPilot({ articles });
const ticket = { message: 'I need a refund and an invoice.' };
const before = await pilot.run(ticket);
const after = await pilot.run({ ...ticket, disabled: ['REF-01'] });

console.log(before.status, after.status); // answer handoff
console.log(after.handoff.unresolved);    // ['refund']
```

| Capability | Default | Extension point |
| --- | --- | --- |
| Knowledge | English phrases, Chinese bigrams, version and date filters | [Reviewed Markdown or Dify drafts](docs/import.md) |
| Retrieval | Multi-topic lexical matching | Optional embedding fallback for missed paraphrases |
| Planning | Direct evidence lookup | Optional bounded chat model loop for extra searches, order reads and escalation |
| Replies | Verbatim policy excerpts and fixed status messages | Render `parts` in a support channel |
| Actions | Read a fictional payment state in the demo | Inject a user-scoped `lookup` in a trusted server |

The [integration guide](docs/architecture.md) covers model endpoints, data flow and limitations. The API can use your own knowledge and models. The public and local browser playgrounds always use the same offline fixtures for reproducible tests.

## Test a policy change

```sh
node --test
node tools/eval.js
node tools/build.js
```

The [30 synthetic cases](eval/cases.js) check routing, the exact set of cited topics, quote consistency and selected lookup outcomes. [Run them in your browser](https://mrzzz-cyber.github.io/servicepilot/?lang=en#tests). The unit tests also cover policy conflicts, expiry, model failures and import pagination. These fixtures measure regression on known examples. Real resolution rates and model quality require a separate, representative dataset.

## Contribute and cite

The most useful contribution is a small ticket that exposes a wrong citation or a missed escalation. [Add a regression case](CONTRIBUTING.md) with fictional data. If you use ServicePilot in an evaluation, cite the [software metadata](CITATION.cff) and include the commit, policy snapshot and model settings. Released under the [MIT license](LICENSE).
