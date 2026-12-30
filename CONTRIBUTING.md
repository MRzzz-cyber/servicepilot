# Contributing a support case

Start with a failure you can reproduce in the [playground](https://mrzzz-cyber.github.io/servicepilot/). Use invented details. Never attach real tickets, API keys, order records or private knowledge exports.

1. Add a short question to `eval/cases.js` with the expected decision and a space-separated list of topics. For a policy outage, include `{ disabled: ['REF-01'] }` as the fourth field.
2. Run `node tools/eval.js` and inspect the unexpected decision or citation.
3. Make the smallest change that explains the failure. Include a negative test if a new alias could match unrelated requests. Update both languages when changing a policy.
4. Run `node --test`, `node tools/eval.js` and `node tools/build.js` with Node 22 or newer. For UI changes, start `node server.js` and check small screens, keyboard access and both languages.

In your pull request, describe the observed reply, the desired reply and why the quoted policy supports it. Keep the public fixture set fictional. Extend the list in `tools/public.js` only for assets intended for the public playground.
