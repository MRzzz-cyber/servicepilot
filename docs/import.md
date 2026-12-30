# Prepare a knowledge migration

Run the importer from the project root with Node.js 22 or later. It creates a UTF-8 JSON array for a reviewer. It never updates the running knowledge base or publishes a draft. Use only approved policy text. Keep customer records, conversations, credentials and other personal data out of both sources.

Use an existing private destination directory with local access controls. The examples use the Git-ignored `private/` directory and `*.draft.json` suffix. A Git ignore rule does not restrict access to a file. Keep drafts outside public assets and shared folders.

## Local Markdown

```sh
node tools/import.js --help
node tools/import.js --markdown ./private/policies --lang en --out ./private/policies.draft.json
```

This mode works offline. Put one policy per UTF-8 `.md` file directly in the chosen folder. The importer reads regular files in filename order, skipping dotfiles, subdirectories and symbolic links. It treats each file as one segment. It keeps the trimmed Markdown in the body and uses up to 100 characters from the first line as the title, removing a leading Markdown heading marker. It does not parse front matter, render HTML, follow links or download attachments.

For example, a fictional file named `shipping.md` containing these two lines produces the draft below.

```md
# Shipping
Standard delivery takes two business days.
```

```json
[
  {
    "id": "MD-2C63B4124E6344CA",
    "topic": "draft-2c63b4124e6344ca",
    "version": 1,
    "effective": "9999-12-31",
    "title": { "en": "Shipping", "zh": "" },
    "body": { "en": "# Shipping\nStandard delivery takes two business days.", "zh": "" },
    "aliases": []
  }
]
```

## Optional Dify Classic Knowledge Base

Only `--dify` makes HTTP requests. Have a secret manager inject `DIFY_DATASET_API_KEY` into the process environment. Use a knowledge base API key scoped to the intended dataset, with the least access your deployment offers. Keep it out of arguments, shell history, client code and version control. Verify the HTTPS API root before running the command. **The selected host receives the key.** Replace the sample UUID with your authorized dataset ID. For a self-hosted deployment, supply its own HTTPS API root including the version prefix.

```sh
node tools/import.js --dify 00000000-0000-4000-8000-000000000001 --base-url https://api.dify.ai/v1 --lang zh --out ./private/dify.draft.json
```

The importer uses bearer authentication and two read-only Dify operations documented in the official API reference.

| Operation | GET path relative to the API root |
| --- | --- |
| [List Documents](https://docs.dify.ai/en/api-reference/documents/list-documents.md) | `/datasets/{dataset_id}/documents` |
| [List Chunks](https://docs.dify.ai/en/api-reference/chunks/list-chunks.md) | `/datasets/{dataset_id}/documents/{document_id}/segments` |

Both lists start at `page=1` with `limit=100`. The importer follows `has_more` or the returned `total` when `has_more` is absent. It requests pages serially, refuses redirects and stops after 10,000 requests or a 30-second timeout on any request. Keep the dataset stable during the run. Pagination cannot guarantee a consistent snapshot while edits are in progress.

Each returned top-level segment becomes one draft. A nonempty Q&A `answer` follows `content` after a blank line. Document names, author fields, attachment metadata, child chunks and source status are omitted. **All returned segments are included, even those from disabled or archived material.** Check eligibility against the source before approving a policy. This tool does not recreate Dify retrieval settings or reconstruct original files.

## Trace and review each draft

The ID prefix identifies Markdown (`MD`) or Dify (`DF`). Its suffix is the first 16 hexadecimal characters of SHA-256 over the UTF-8 encoding of `JSON.stringify(["MD", filename])` or `JSON.stringify(["DF", datasetId, documentId, segmentId])`, in uppercase. Use the exact filename including case and extension. The provisional topic uses the same suffix in lowercase. Recompute an ID privately to match the source, or rerun against the same inputs with a new output name. Text edits retain the ID. Renames and new segment IDs change it. Equal filenames across different folders can produce equal IDs, so check for collisions when combining imports. These short hashes are identifiers, not a privacy guarantee.

1. Check the text against an authoritative policy. Remove sensitive material, markup, internal links and embedded paths. The tool copies source text and does no general redaction. Merge overlapping chunks, resolve contradictions and discard obsolete or unapproved content.
2. `--lang` selects the source language for the whole run (`en` by default, or `zh`). Translate and proofread both titles and bodies. The other language starts blank, so the index rejects an unreviewed draft. Add realistic search phrases in both languages to `aliases`.
3. Assign a stable policy `id` and `topic`, preserving any source mapping privately. Review `version`, a positive integer. Replace the `9999-12-31` placeholder with the actual inclusive UTC `effective` date and add an exclusive `expires` date where applicable. Use `YYYY-MM-DD`. Keep only one article effective per topic on any date. End an old version on the day its successor takes effect.
4. Validate the reviewed array with `createIndex` from `core/knowledge.js`. Check `active`, `conflicts` and real search examples in both languages at each date boundary. Check date overlaps separately because the index can select a higher version when two versions overlap. Incorporate only approved entries into the maintained knowledge source.

## Failures and tests

A run requires a new `.json` destination and reserves it exclusively before any network request. Results are assembled in memory. Use this tool for inputs that fit in memory. An existing output, empty input, malformed text, invalid response, duplicate ID, inconsistent page or HTTP error stops the command with a nonzero exit code. The importer tries to remove its own incomplete output on failure. Check for leftover files after interruption. For a 401 or 403, verify dataset access and key scope. For a 429, wait for the service limit to reset before retrying. No automatic retry runs.

Run `node --test test/import.test.js` for synthetic local fixtures and mocked HTTP responses. The tests need no service account or network connection.
